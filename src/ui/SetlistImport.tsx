import { useState } from 'react'
import { Genres, Setlists, SongSettings } from '../data/Stores'
import { Library } from '../data/Library'
import { Prefs } from '../data/Prefs'
import { NotAPackageError, openPackage, safeName, type OpenPackage, type PackageSong } from '../data/SetlistPackage'
import { extension, type SongEntry } from '../data/SongEntry'
import { SongStore } from '../data/SongStore'
import { navigate } from '../router'
import { alert, dialog, promptText, toast } from './common'

/**
 * Brings in a `.setlist` file from the Android app or another browser (see SetlistPackage):
 * shows what's in it, saves the songs that are new into a folder of the music folder, asks
 * about songs already here that differ, and makes the setlist in the same order with each
 * song's notes and settings. Songs already here unchanged are used as they are, with the
 * person's own settings. Same steps as the Android app's SetlistImportActivity.
 */

/** A song in the file, and the same-named song already in the library, if any. */
interface Match {
  readonly song: PackageSong
  readonly existing: SongEntry | null
  readonly identical: boolean
  /** The song here has no settings of its own, so the file's may fill them in. */
  readonly mineEmpty: boolean
}

type Duplicates = 'skip' | 'replace' | 'both'

const MAX_LISTED = 40
const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`

export async function importSetlistFile(file: File): Promise<void> {
  if (SongStore.state.status !== 'ready') {
    await alert('Open your music folder first', 'Open the music folder from the library, then import the setlist file again.')
    return
  }
  let pkg: OpenPackage
  try {
    pkg = await openPackage(file)
  } catch (e) {
    const message = e instanceof NotAPackageError
      ? 'This isn’t a setlist file. Setlist files end in .setlist and are made in the Android app with Share → To another tablet.'
      : `It couldn’t be read: ${(e as Error).message ?? e}`
    await alert('Can’t import this file', message)
    return
  }
  if (pkg.songs.length === 0) {
    toast('This setlist file has no songs in it.')
    return
  }
  // Songs already here are found by name, so the library is wanted first.
  if (Library.entries.length === 0) await Library.scan()

  const matches = await match(pkg)
  const choice = await preview(pkg, matches)
  if (!choice) return
  const unique = distinctByPath(matches)
  const differing = unique.filter((m) => m.existing && !m.identical)
  let duplicates: Duplicates = 'skip'
  if (differing.length > 0) {
    const r = await dialog({
      title: `${songs(differing.length)} ${differing.length === 1 ? 'is' : 'are'} different here`,
      body: (
        <>
          <p>Same file name, different contents. Yours may have your own changes or markings.</p>
          <p className="muted">{differing.slice(0, MAX_LISTED).map((m) => m.song.title).join(', ')}{differing.length > MAX_LISTED ? '…' : ''}</p>
        </>
      ),
      buttons: [
        { label: 'Keep both', value: 'both' },
        { label: 'Use theirs', value: 'replace' },
        { label: 'Keep mine', value: 'skip', primary: true },
      ],
    })
    if (r.button == null) return
    duplicates = r.button as Duplicates
  }
  Prefs.importFolder = choice.folder
  await save(pkg, choice, matches, duplicates)
}

function distinctByPath(matches: readonly Match[]): Match[] {
  const seen = new Set<string>()
  return matches.filter((m) => !seen.has(m.song.path) && !!seen.add(m.song.path))
}

/** Pairs each song in the file with one of the same name here, and checks whether they are the same file. */
async function match(pkg: OpenPackage): Promise<Match[]> {
  const byName = new Map<string, SongEntry[]>()
  for (const e of Library.entries) {
    const k = e.name.toLowerCase()
    byName.set(k, [...(byName.get(k) ?? []), e])
  }
  const checked = new Map<string, boolean>()
  const out: Match[] = []
  for (const song of pkg.songs) {
    const same = byName.get(song.name.toLowerCase()) ?? []
    const existing = same.find((e) => e.folder === song.folder) ?? same[0] ?? null
    let identical = false
    if (existing) {
      const key = `${song.path}\n${existing.docId}`
      if (!checked.has(key)) checked.set(key, await sameContents(pkg, song, existing))
      identical = checked.get(key)!
    }
    out.push({ song, existing, identical, mineEmpty: !!existing && Object.keys(SongSettings.get(existing.docId)).length === 0 })
  }
  return out
}

async function sameContents(pkg: OpenPackage, song: PackageSong, existing: SongEntry): Promise<boolean> {
  try {
    const size = pkg.sizeOf(song)
    if (existing.size > 0 && size >= 0 && size !== existing.size) return false
    const [theirs, mine] = await Promise.all([pkg.read(song), SongStore.file(existing.docId).then((f) => f.arrayBuffer())])
    if (theirs.length !== mine.byteLength) return false
    const m = new Uint8Array(mine)
    for (let i = 0; i < theirs.length; i++) if (theirs[i] !== m[i]) return false
    return true
  } catch {
    return false
  }
}

interface Choice {
  /** The setlist's name, or null for loose songs. */
  name: string | null
  folder: string
}

/** [name], or "name (2)" and so on if a setlist here already has it. */
function freeName(name: string): string {
  const taken = new Set(Setlists.list().map((s) => s.name.toLowerCase()))
  if (!taken.has(name.toLowerCase())) return name
  let n = 2
  while (taken.has(`${name} (${n})`.toLowerCase())) n++
  return `${name} (${n})`
}

/** What's in the file, the setlist's name to give it, and where new songs go. */
async function preview(pkg: OpenPackage, matches: Match[]): Promise<Choice | null> {
  const unique = distinctByPath(matches)
  const fresh = unique.filter((m) => !m.existing).length
  const same = unique.filter((m) => m.identical).length
  const differ = unique.length - fresh - same
  const summary = [
    songs(matches.length),
    fresh > 0 && `${fresh} new`,
    same > 0 && `${same} already here`,
    differ > 0 && `${differ} different here`,
  ].filter(Boolean).join(' · ')
  const isSetlist = pkg.name != null
  const choice: Choice = { name: pkg.name != null ? freeName(pkg.name) : null, folder: Prefs.importFolder }
  const folders = await SongStore.folders().catch(() => [] as string[])

  const r = await dialog({
    title: isSetlist ? 'Import setlist' : 'Import songs',
    wide: true,
    body: (
      <PreviewBody
        isSetlist={isSetlist}
        summary={summary}
        matches={matches}
        savesFiles={fresh + differ > 0}
        folders={folders}
        initial={choice}
        onChange={(c) => Object.assign(choice, c)}
      />
    ),
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Import', value: 'ok', primary: true }],
  })
  if (r.button !== 'ok') return null
  if (isSetlist) choice.name = choice.name?.trim() || freeName(pkg.name!)
  return choice
}

function PreviewBody({ isSetlist, summary, matches, savesFiles, folders, initial, onChange }: {
  isSetlist: boolean
  summary: string
  matches: Match[]
  savesFiles: boolean
  folders: string[]
  initial: Choice
  onChange: (c: Partial<Choice>) => void
}) {
  const [name, setName] = useState(initial.name ?? '')
  const [folder, setFolder] = useState(initial.folder)
  const [folderList, setFolderList] = useState(() => [...new Set([...folders, ...(initial.folder ? [initial.folder] : [])])].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())))
  const anySame = matches.some((m) => m.identical)
  const anyDiffer = matches.some((m) => m.existing && !m.identical)
  return (
    <>
      {isSetlist && (
        <label className="field">
          <span>Setlist name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              onChange({ name: e.target.value })
            }}
          />
        </label>
      )}
      <p className="muted" style={{ marginBottom: 4 }}>{summary}</p>
      <div style={{ maxHeight: '40vh', overflowY: 'auto', marginBottom: 8 }}>
        {matches.slice(0, MAX_LISTED).map((m, i) => (
          <div key={i}>
            {isSetlist && `${i + 1}. `}
            {m.song.title}
            {m.song.artist && <span className="muted"> — {m.song.artist}</span>}
            {m.existing && <span title={m.identical ? 'Already in your library' : 'You have a different version'}>{m.identical ? '  ✓' : '  •'}</span>}
          </div>
        ))}
        {matches.length > MAX_LISTED && <div className="muted">…and {matches.length - MAX_LISTED} more</div>}
      </div>
      {(anySame || anyDiffer) && (
        <p className="muted" style={{ fontSize: '0.85rem', marginTop: 0 }}>
          {[anySame && '✓ already in your library', anyDiffer && '• you have a different version'].filter(Boolean).join('   ')}
        </p>
      )}
      {savesFiles && (
        <label className="field">
          <span>Save new songs in</span>
          <select
            value={folder}
            onChange={async (e) => {
              let f = e.target.value
              if (f === '__new') {
                const n = await promptText('New folder', '', { label: 'Folder name' })
                if (!n?.trim()) return
                f = n.trim().replace(/[\\:*?"<>|]/g, '-')
                setFolderList((l) => [...new Set([...l, f])].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())))
              }
              setFolder(f)
              onChange({ folder: f })
            }}
          >
            <option value="">Top of the music folder</option>
            {folderList.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
            <option value="__new">New folder…</option>
          </select>
        </label>
      )}
    </>
  )
}

/** [path], or "name (2).ext" and so on if a file is already there. */
async function freePath(path: string): Promise<string> {
  if (!(await SongStore.exists(path))) return path
  const ext = extension(path)
  const base = ext ? path.substring(0, path.length - ext.length - 1) : path
  let n = 2
  while (await SongStore.exists(`${base} (${n})${ext ? `.${ext}` : ''}`)) n++
  return `${base} (${n})${ext ? `.${ext}` : ''}`
}

/** Where a song in the file ended up: its document ID and file name here, and whether its settings come too. */
interface Placed {
  docId: string
  name: string
  takeSettings: boolean
}

async function save(pkg: OpenPackage, choice: Choice, matches: Match[], duplicates: Duplicates): Promise<void> {
  const unique = distinctByPath(matches)
  const placed = new Map<string, Placed>()
  const failed: [string, unknown][] = []
  let n = 0
  for (const m of unique) {
    toast(`Saving the songs… ${++n} of ${unique.length}`, undefined, 60_000)
    const existing = m.existing
    try {
      if (existing && (m.identical || duplicates === 'skip')) {
        // Their settings only where there are none of ours, so nothing of ours is lost.
        placed.set(m.song.path, { docId: existing.docId, name: existing.name, takeSettings: m.mineEmpty })
      } else if (existing && duplicates === 'replace') {
        await SongStore.write(existing.docId, new Blob([await pkg.read(m.song)]))
        placed.set(m.song.path, { docId: existing.docId, name: existing.name, takeSettings: true })
      } else {
        const name = safeName(m.song.name)
        const path = await freePath(choice.folder ? `${choice.folder}/${name}` : name)
        await SongStore.write(path, new Blob([await pkg.read(m.song)]))
        placed.set(m.song.path, { docId: path, name: path.substring(path.lastIndexOf('/') + 1), takeSettings: true })
      }
    } catch (e) {
      failed.push([m.song.title, e])
    }
  }
  for (const m of unique) {
    const p = placed.get(m.song.path)
    if (!p) continue
    if (p.takeSettings && Object.keys(m.song.settings).length > 0) SongSettings.put(p.docId, m.song.settings)
    if (m.song.genres.length > 0) Genres.set(p.docId, [...Genres.of(p.docId), ...m.song.genres])
  }
  const setlist = choice.name != null
    ? Setlists.create(choice.name, matches.flatMap((m) => {
      const p = placed.get(m.song.path)
      return p ? [{ docId: p.docId, name: p.name }] : []
    }))
    : null
  await Library.scan()
  toast(setlist ? `Imported “${setlist.name}” with ${songs(setlist.items.length)}` : `Imported ${songs(placed.size)}`)
  if (failed.length > 0) {
    await alert(
      'Import finished',
      <>
        <p>These songs couldn’t be saved:</p>
        <ul>{failed.map(([t, e], i) => <li key={i}>{t}: {String((e as Error)?.message ?? e)}</li>)}</ul>
      </>,
    )
  }
  if (setlist) navigate('/setlist', { id: setlist.id })
  else navigate('/', {}, true)
}
