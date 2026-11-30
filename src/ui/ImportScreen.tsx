import { useEffect, useState } from 'react'
import * as TextToChordPro from '../chordpro/TextToChordPro'
import * as SongHeader from '../chordpro/SongHeader'
import * as Backup from '../data/Backup'
import { Library } from '../data/Library'
import { Prefs } from '../data/Prefs'
import { ShapeLibrary } from '../data/ShapeLibrary'
import { baseName, extension, typeOf } from '../data/SongEntry'
import { BACKUP_FILE, decodeText, SHAPES_FILE, SongStore } from '../data/SongStore'
import { navigate, type Route } from '../router'
import { alert, confirm, dialog, Header, IconButton, isIOS, pickFiles, promptText } from './common'
import { DRAFT_KEY, type Draft } from './EditorScreen'
import { isPackage } from '../data/SetlistPackage'
import { importSetlistFile } from './SetlistImport'
import { Icon } from './icons'

interface Item {
  file: File
  /** Where it goes under the chosen folder, subfolders kept from a folder import. */
  path: string
  kind: 'pdf' | 'cho' | 'txt' | 'backup' | 'shapes' | 'other'
}

function kindOf(name: string, top: boolean): Item['kind'] {
  if (top && name === BACKUP_FILE) return 'backup'
  if (top && name === SHAPES_FILE) return 'shapes'
  const t = typeOf(name)
  return t === 'PDF' ? 'pdf' : t === 'CHORDPRO' ? 'cho' : t === 'TEXT' ? 'txt' : 'other'
}

function itemsOf(files: File[]): Item[] {
  return files.map((file) => {
    // A folder import keeps its subfolders, without the folder's own name.
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || ''
    const path = rel.includes('/') ? rel.substring(rel.indexOf('/') + 1) : file.name
    return { file, path, kind: kindOf(file.name, !path.includes('/')) }
  })
}

const BECOMES: Record<Item['kind'], string> = {
  pdf: 'PDF, saved as it is',
  cho: 'ChordPro song, saved as it is',
  txt: '',
  backup: 'Backup: setlists, settings and stars',
  shapes: 'My shapes',
  other: 'Not a song file: left out',
}

export function ImportScreen({ route }: { route: Route }) {
  const [paste, setPaste] = useState(route.params.get('text') ?? '')
  const [items, setItems] = useState<Item[]>([])
  const [over, setOver] = useState(false)
  const [convertTxt, setConvertTxt] = useState(true)
  const [folder, setFolder] = useState(Prefs.importFolder)
  const [folders, setFolders] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (SongStore.state.status === 'ready') void SongStore.folders().then(setFolders)
  }, [])

  // Shared to the installed app (Android's share sheet): its text arrives as ?text=.
  useEffect(() => {
    const t = route.params.get('text')
    if (t) setPaste(t)
  }, [route])

  const convertPaste = (text: string) => {
    const imp = TextToChordPro.importSong(text)
    const draft: Draft = { title: imp.title, artist: imp.artist, body: imp.body }
    // A pasted ChordPro song brings its own header fields.
    if (!imp.body.trim() && text.trim()) draft.body = text
    const split = SongHeader.split(draft.body)
    if (split.time) draft.time = split.time
    if (split.tempo) {
      draft.tempo = split.tempo
      draft.tempoNote = split.tempoNote
    }
    if (split.time || split.tempo) draft.body = split.body
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    navigate('/edit', {}, true)
  }

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text.trim()) {
        await alert('The clipboard is empty', 'Copy a song from a web page first, or paste it into the box.')
        return
      }
      setPaste(text)
      if (TextToChordPro.looksLikeSong(text)) convertPaste(text)
    } catch {
      await alert("Can't read the clipboard", 'Paste the song into the box instead (Ctrl+V, or long-press → Paste).')
    }
  }

  const add = async (files: File[]) => {
    // A .setlist file brings its songs and setlist in its own steps.
    const packages = new Set<File>()
    for (const f of files) if (typeOf(f.name) == null && (await isPackage(f))) packages.add(f)
    for (const f of packages) await importSetlistFile(f)
    const list = itemsOf(files.filter((f) => !packages.has(f)))
    if (list.length === 0) return
    if (list.some((i) => i.path.includes('/'))) setConvertTxt(false)
    setItems((old) => [...old, ...list])
  }

  const runImport = async () => {
    const songs = items.filter((i) => i.kind === 'pdf' || i.kind === 'cho' || i.kind === 'txt')
    const target = (i: Item) => {
      const path = i.kind === 'txt' && convertTxt ? `${i.path.substring(0, i.path.length - extension(i.path).length - 1)}.cho` : i.path
      return folder ? `${folder}/${path}` : path
    }
    setBusy('Checking…')
    const existing: Item[] = []
    for (const i of songs) if (await SongStore.exists(target(i))) existing.push(i)
    let rule: 'skip' | 'replace' | 'both' = 'skip'
    if (existing.length > 0) {
      const r = await dialog({
        title: `${existing.length} ${existing.length === 1 ? 'song is' : 'songs are'} already there`,
        body: existing.slice(0, 8).map((i) => i.path).join(', ') + (existing.length > 8 ? '…' : ''),
        buttons: [{ label: 'Skip them', value: 'skip' }, { label: 'Keep both', value: 'both' }, { label: 'Replace', value: 'replace', danger: true }],
      })
      if (r.button == null) {
        setBusy(null)
        return
      }
      rule = r.button as typeof rule
    }
    let saved = 0
    let skipped = 0
    const failed: Item[] = []
    let n = 0
    for (const i of songs) {
      setBusy(`Importing ${++n} of ${songs.length}…`)
      let path = target(i)
      if (existing.includes(i)) {
        if (rule === 'skip') {
          skipped++
          continue
        }
        if (rule === 'both') {
          const ext = extension(path)
          const base = path.substring(0, path.length - ext.length - 1)
          let k = 2
          while (await SongStore.exists(`${base} (${k}).${ext}`)) k++
          path = `${base} (${k}).${ext}`
        }
      }
      try {
        if (i.kind === 'txt' && convertTxt) {
          const imp = TextToChordPro.importSong(decodeText(await i.file.arrayBuffer()))
          const title = imp.title || baseName(i.file.name)
          await SongStore.write(path, SongHeader.join(title, imp.artist, imp.body))
        } else {
          await SongStore.write(path, await i.file.arrayBuffer())
        }
        saved++
      } catch {
        failed.push(i)
      }
    }
    // A folder from the tablet brings its backup and saved shapes too.
    const backup = items.find((i) => i.kind === 'backup')
    let restored = false
    if (backup && (await confirm('Bring in the backup?', 'Its setlists, song settings, stars and app settings replace the ones in this browser.', 'Bring in'))) {
      try {
        const text = decodeText(await backup.file.arrayBuffer())
        await Backup.importFile(text)
        restored = true
      } catch (e) {
        await alert("Can't read the backup", String(e))
      }
    }
    const shapes = items.find((i) => i.kind === 'shapes')
    if (shapes) {
      try {
        await SongStore.write(SHAPES_FILE, await shapes.file.arrayBuffer())
        await ShapeLibrary.load()
      } catch {
        // Left as it was.
      }
    }
    Prefs.importFolder = folder
    setBusy(null)
    setItems(failed)
    await Library.scan()
    await alert(
      'Import finished',
      [
        `${saved} ${saved === 1 ? 'song' : 'songs'} imported.`,
        skipped > 0 ? `${skipped} skipped (already there).` : '',
        failed.length > 0 ? `${failed.length} failed; they are still on the list.` : '',
        restored ? 'The backup was brought in.' : '',
      ].filter(Boolean).join(' '),
    )
    if (failed.length === 0) navigate('/', {}, true)
  }

  const songCount = items.filter((i) => i.kind !== 'other').length
  const hasTxt = items.some((i) => i.kind === 'txt')

  return (
    <div className="screen">
      <Header title="Import" />
      <div className="screen-body">
        <div className="card">
          <h2>Paste a song</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Copy a song from a web page (chords above the lyrics, or ChordPro) and paste it here. The title, artist, capo and key are read from the page's header.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <button type="button" className="tonal-button" onClick={() => void pasteFromClipboard()}>
              <Icon name="paste" /> Paste from clipboard
            </button>
          </div>
          <textarea
            className="song-text"
            style={{ width: '100%', minHeight: 160, fontFamily: 'var(--song-font)', padding: 12, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', whiteSpace: 'pre' }}
            wrap="off"
            value={paste}
            placeholder="…or paste the song here"
            onChange={(e) => setPaste(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="filled-button" disabled={!paste.trim()} onClick={() => convertPaste(paste)}>
              Convert and edit
            </button>
          </div>
        </div>

        <div className="card">
          <h2>Songs from files</h2>
          <div
            className={`drop-zone${over ? ' over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              void add([...e.dataTransfer.files])
            }}
          >
            <p>Drop PDF, ChordPro (.cho), text (.txt) or setlist (.setlist) files here, or:</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="tonal-button" onClick={async () => void add(await pickFiles(''))}>
                <Icon name="upload" /> Choose files
              </button>
              {!isIOS && (
                <button type="button" className="outlined-button" onClick={async () => void add(await pickFiles('', true, true))}>
                  <Icon name="folder" /> Choose a whole folder
                </button>
              )}
            </div>
            <p style={{ fontSize: '0.85rem' }}>A whole folder keeps its subfolders: copy the tablet's music folder to bring everything over, backup included.</p>
          </div>
          {items.length > 0 && (
            <>
              <ul className="import-list">
                {items.map((i, k) => (
                  <li key={k}>
                    <span className={`type-tag ${i.kind === 'pdf' ? 'PDF' : i.kind === 'cho' ? 'CHORDPRO' : 'TEXT'}`}>{i.kind.toUpperCase()}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{i.path}</div>
                      <small className="muted">{i.kind === 'txt' ? (convertTxt ? 'Text: becomes a ChordPro song' : 'Text song, saved as it is') : BECOMES[i.kind]}</small>
                    </span>
                    <IconButton icon="close" label="Leave out" onClick={() => setItems(items.filter((_, j) => j !== k))} />
                  </li>
                ))}
              </ul>
              {hasTxt && (
                <label className="switch-row">
                  <span className="switch-text">
                    <span>Convert text files to ChordPro songs</span>
                    <small>Chords above lyrics are placed in the lyrics. Off keeps them as .txt.</small>
                  </span>
                  <input type="checkbox" role="switch" checked={convertTxt} onChange={(e) => setConvertTxt(e.target.checked)} />
                </label>
              )}
              <label className="field">
                <span>Save to</span>
                <select
                  value={folder}
                  onChange={async (e) => {
                    if (e.target.value === '__new') {
                      const f = await promptText('New folder', '', { label: 'Folder name' })
                      if (f?.trim()) {
                        const name = f.trim().replace(/[\\:*?"<>|]/g, '-')
                        setFolders([...new Set([...folders, name])].sort())
                        setFolder(name)
                      }
                    } else setFolder(e.target.value)
                  }}
                >
                  <option value="">Top of the music folder</option>
                  {folders.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                  <option value="__new">New folder…</option>
                </select>
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                {busy && <span className="muted" style={{ alignSelf: 'center' }}>{busy}</span>}
                <button type="button" className="filled-button" disabled={songCount === 0 || busy != null || SongStore.state.status !== 'ready'} onClick={() => void runImport()}>
                  Import ({songCount})
                </button>
              </div>
            </>
          )}
        </div>
        {SongStore.state.status !== 'ready' && <p className="muted">Open the music folder from the library first.</p>}
      </div>
    </div>
  )
}
