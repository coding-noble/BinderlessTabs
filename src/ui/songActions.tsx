import { useState } from 'react'
import { Library } from '../data/Library'
import { Prefs } from '../data/Prefs'
import { baseName, extension, type SongEntry } from '../data/SongEntry'
import { SongStore } from '../data/SongStore'
import { Genres, Setlists, SongSettings } from '../data/Stores'
import { navigate } from '../router'
import { alert, confirm, dialog, menu, promptText, toast } from './common'

/** Puts [e] in a setlist the user picks, or a new one. */
export async function addToSetlist(e: SongEntry): Promise<void> {
  const lists = Setlists.list()
  const v = await menu({ x: window.innerWidth / 2 + 140, y: window.innerHeight / 3 }, [
    ...lists.map((s) => ({ label: s.name, value: s.id, checked: s.items.some((i) => i.docId === e.docId) })),
    { label: 'New setlist…', value: '__new' },
  ])
  if (v == null) return
  if (v === '__new') {
    const name = await promptText('New setlist', '', { label: 'Name', ok: 'Create' })
    if (!name?.trim()) return
    Setlists.create(name.trim(), [{ docId: e.docId, name: e.name }])
    toast(`Added to ${name.trim()}`)
    return
  }
  const s = Setlists.get(v)
  if (!s) return
  Setlists.put({ ...s, items: [...s.items, { docId: e.docId, name: e.name }] })
  toast(`Added to ${s.name}`)
}

export async function editGenres(e: SongEntry): Promise<void> {
  const current = new Set(Genres.of(e.docId))
  const all = Genres.all()
  const r = await dialog({
    title: `Genres of ${e.title}`,
    body: (
      <div>
        <GenreChecks all={all} current={current} />
      </div>
    ),
    input: { value: '', label: 'New genre', placeholder: 'e.g. Jazz' },
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Save', value: 'ok', primary: true }],
  })
  if (r.button !== 'ok') return
  const added = r.text.split(',').map((g) => g.trim()).filter((g) => g.length > 0)
  Genres.set(e.docId, [...current, ...added])
}

function GenreChecks({ all, current }: { all: string[]; current: Set<string> }) {
  const [, setTick] = useState(0)
  return (
    <div className="chips" style={{ flexWrap: 'wrap' }}>
      {all.map((g) => (
        <button
          key={g}
          type="button"
          className={`chip${current.has(g) ? ' on' : ''}`}
          onClick={() => {
            if (current.has(g)) current.delete(g)
            else current.add(g)
            setTick((t) => t + 1)
          }}
        >
          {g}
        </button>
      ))}
    </div>
  )
}

/** Moves everything kept for a song from its old path to its new one. */
export function songMoved(from: string, to: string, name: string): void {
  SongSettings.rekey(from, to)
  Genres.rekey(from, to)
  Setlists.rekey(from, { docId: to, name })
  if (Prefs.starred.has(from)) {
    Prefs.setStarred(from, false)
    Prefs.setStarred(to, true)
  }
}

function FolderSelect({ folders, state }: { folders: string[]; state: { folder: string } }) {
  const [value, setValue] = useState(state.folder)
  return (
    <label className="field">
      <span>Folder</span>
      <select
        value={value}
        onChange={(e) => {
          state.folder = e.target.value
          setValue(e.target.value)
        }}
      >
        <option value="">(top of the music folder)</option>
        {folders.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
        <option value="__new">New folder…</option>
      </select>
    </label>
  )
}

/** Rename or move: the file name (the extension stays) and a folder. */
export async function renameOrMove(e: SongEntry): Promise<string | null> {
  const folders = await SongStore.folders()
  const state = { folder: e.folder }
  const ext = extension(e.name)
  let name = baseName(e.name)
  for (;;) {
    const r = await dialog({
      title: 'Rename or move',
      body: <FolderSelect folders={folders} state={state} />,
      input: { value: name, label: 'File name', suffix: `.${ext}` },
      buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Save', value: 'ok', primary: true }],
    })
    if (r.button !== 'ok') return null
    name = r.text.trim().replace(/[\\/:*?"<>|]/g, '-')
    if (!name) continue
    let folder = state.folder
    if (folder === '__new') {
      const f = await promptText('New folder', '', { label: 'Folder name' })
      if (!f?.trim()) continue
      folder = f.trim().replace(/[\\:*?"<>|]/g, '-')
    }
    const file = `${name}.${ext}`
    const path = folder ? `${folder}/${file}` : file
    if (path === e.docId) return path
    if (path.toLowerCase() !== e.docId.toLowerCase() && (await SongStore.exists(path))) {
      await alert('That name is taken', `There is already a ${file} in ${folder || 'the music folder'}.`)
      continue
    }
    try {
      await SongStore.move(e.docId, path)
    } catch (err) {
      await alert("Can't move the song", String(err))
      return null
    }
    songMoved(e.docId, path, file)
    Library.remove(e.docId)
    await Library.refresh(path)
    toast(`Saved as ${path}`)
    return path
  }
}

export async function deleteSong(e: SongEntry, after?: () => void): Promise<void> {
  if (!(await confirm(`Delete ${e.title}?`, `${e.name} is deleted from ${SongStore.state.status === 'ready' && SongStore.state.kind === 'folder' ? 'the folder' : 'this browser'}.`, 'Delete', true))) return
  try {
    await SongStore.delete(e.docId)
  } catch (err) {
    await alert("Can't delete the song", String(err))
    return
  }
  Library.remove(e.docId)
  if (Prefs.starred.has(e.docId)) Prefs.setStarred(e.docId, false)
  toast(`Deleted ${e.name}`)
  if (after) after()
  else navigate('/', {}, true)
}
