import type { PrefType, PrefValue } from './Prefs'
import type { Setlist } from './Stores'

/**
 * What binderless-backup.json in the music folder holds: each song's settings, genres and
 * star, the setlists, and the app's settings. Songs are named by their path in the music
 * folder (`Chords/Wonderwall.cho`), which is also their document ID here, so the same file
 * works in the Android app.
 */
export interface BackupData {
  /** When any of it last changed, in milliseconds; of two copies, the newer wins. */
  readonly updated: number
  readonly songs: Record<string, Record<string, unknown>>
  readonly genres: Record<string, string[]>
  readonly setlists: readonly Setlist[]
  readonly starred: ReadonlySet<string>
  readonly prefs: ReadonlyMap<string, PrefValue>
}

const VERSION = 1
/** Marks a song kept by document ID on Android, for folders whose IDs aren't paths. */
const ID = 'id:'
const TYPES: readonly PrefType[] = ['booleans', 'ints', 'longs', 'floats', 'strings']

const pathOf = (docId: string) => docId
const docIdOf = (path: string) => (path.startsWith(ID) ? path.substring(ID.length) : path)

export function toJson(b: BackupData): string {
  const byPath: Record<string, Record<string, unknown>> = {}
  const song = (docId: string) => (byPath[pathOf(docId)] ??= {})
  for (const [id, settings] of Object.entries(b.songs)) if (Object.keys(settings).length > 0) song(id).settings = settings
  for (const [id, list] of Object.entries(b.genres)) if (list.length > 0) song(id).genres = list
  for (const id of b.starred) song(id).starred = true

  const lists = b.setlists.map((s) => ({ id: s.id, name: s.name, songs: s.items.map((i) => pathOf(i.docId)) }))

  const settings: Partial<Record<PrefType, Record<string, unknown>>> = {}
  for (const key of [...b.prefs.keys()].sort()) {
    const v = b.prefs.get(key)!
    ;(settings[v.type] ??= {})[key] = v.value
  }
  return JSON.stringify({ version: VERSION, updated: b.updated, songs: byPath, setlists: lists, settings }, null, 1)
}

const obj = (v: unknown): Record<string, unknown> | null => (v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

export function fromJson(text: string): BackupData {
  const json = obj(JSON.parse(text))
  if (!json) throw new Error('Not a backup')
  const songs: Record<string, Record<string, unknown>> = {}
  const genres: Record<string, string[]> = {}
  const starred = new Set<string>()
  for (const [path, value] of Object.entries(obj(json.songs) ?? {})) {
    const s = obj(value)
    if (!s) continue
    const id = docIdOf(path)
    const settings = obj(s.settings)
    if (settings) songs[id] = settings
    if (Array.isArray(s.genres)) {
      const g = s.genres.map(String).filter((x) => x.length > 0)
      if (g.length > 0) genres[id] = g
    }
    if (s.starred === true) starred.add(id)
  }
  const setlists: Setlist[] = []
  for (const value of Array.isArray(json.setlists) ? json.setlists : []) {
    const o = obj(value)
    if (!o) continue
    const id = typeof o.id === 'string' ? o.id : ''
    if (!id || id.includes('/') || id.includes('\\')) continue
    const paths = (Array.isArray(o.songs) ? o.songs : []).map(String).filter((p) => p.length > 0)
    setlists.push({
      id,
      name: typeof o.name === 'string' ? o.name : '',
      items: paths.map((p) => ({ docId: docIdOf(p), name: p.substring(p.lastIndexOf('/') + 1) })),
    })
  }
  const prefs = new Map<string, PrefValue>()
  for (const [type, value] of Object.entries(obj(json.settings) ?? {})) {
    if (!TYPES.includes(type as PrefType)) continue
    for (const [key, v] of Object.entries(obj(value) ?? {})) {
      if (type === 'booleans') prefs.set(key, { type, value: v === true })
      else if (type === 'strings') prefs.set(key, { type, value: String(v ?? '') })
      else prefs.set(key, { type: type as PrefType, value: Number(v) || 0 })
    }
  }
  return { updated: typeof json.updated === 'number' ? json.updated : 0, songs, genres, setlists, starred, prefs }
}
