import { Observable, useObservable } from './Observable'

/** Called after any change to something the backup holds (set by Backup). */
export const backupHooks = { changed: () => {} }

type Json = Record<string, unknown>

function load<T>(key: string, def: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : def
  } catch {
    return def
  }
}

/**
 * Per-song settings (transpose, capo, PDF page and zoom, notes, Song details…) keyed by
 * document ID (the song's path in the music folder), as the Android app keeps them.
 */
class SongSettingsStore extends Observable {
  private static KEY = 'binderless.songSettings'
  private all: Record<string, Json> = load(SongSettingsStore.KEY, {})

  private save() {
    localStorage.setItem(SongSettingsStore.KEY, JSON.stringify(this.all))
    this.notify()
  }

  /** A copy of the saved settings for [docId], empty if none. */
  get(docId: string): Json {
    return structuredClone(this.all[docId] ?? {})
  }

  put(docId: string, settings: Json): void {
    if (Object.keys(settings).length === 0) delete this.all[docId]
    else this.all[docId] = structuredClone(settings)
    this.save()
    backupHooks.changed()
  }

  /** Changes one song's settings in place. */
  update(docId: string, change: (s: Json) => void): void {
    const s = this.get(docId)
    change(s)
    this.put(docId, s)
  }

  /** A song's artist from its Song details (PDFs). */
  artist(docId: string): string | null {
    const a = this.all[docId]?.artist
    return typeof a === 'string' && a.trim().length > 0 ? a.trim() : null
  }

  /** Moves a song's settings to its new document ID, after it was renamed or moved. */
  rekey(from: string, to: string): void {
    const s = this.all[from]
    if (!s) return
    delete this.all[from]
    this.all[to] = s
    this.save()
    backupHooks.changed()
  }

  everySong(): Record<string, Json> {
    return structuredClone(this.all)
  }

  replaceAll(settings: Record<string, Json>): void {
    this.all = structuredClone(settings)
    this.save()
  }
}

export const SongSettings = new SongSettingsStore()

/** A song in a setlist. [name] is the file name, used to find the file again if its ID changes. */
export interface SetlistItem {
  readonly docId: string
  readonly name: string
}

export interface Setlist {
  readonly id: string
  readonly name: string
  readonly items: readonly SetlistItem[]
}

class SetlistsStore extends Observable {
  private static KEY = 'binderless.setlists'
  private all: Record<string, Setlist> = load(SetlistsStore.KEY, {})

  private save() {
    localStorage.setItem(SetlistsStore.KEY, JSON.stringify(this.all))
    this.notify()
  }

  /** All setlists, sorted by name. */
  list(): Setlist[] {
    return Object.values(this.all).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
  }

  get(id: string): Setlist | null {
    return this.all[id] ?? null
  }

  create(name: string, items: readonly SetlistItem[] = []): Setlist {
    const s: Setlist = { id: crypto.randomUUID(), name, items }
    this.put(s)
    return s
  }

  put(s: Setlist): void {
    this.all[s.id] = s
    this.save()
    backupHooks.changed()
  }

  delete(id: string): void {
    delete this.all[id]
    this.save()
    backupHooks.changed()
  }

  /** Points every setlist's entries for [from] at the song's new ID and name. */
  rekey(from: string, to: SetlistItem): void {
    let any = false
    for (const s of Object.values(this.all)) {
      if (!s.items.some((i) => i.docId === from)) continue
      this.all[s.id] = { ...s, items: s.items.map((i) => (i.docId === from ? to : i)) }
      any = true
    }
    if (any) {
      this.save()
      backupHooks.changed()
    }
  }

  replaceAll(setlists: readonly Setlist[]): void {
    this.all = Object.fromEntries(setlists.map((s) => [s.id, s]))
    this.save()
  }
}

export const Setlists = new SetlistsStore()

/** Genre tags per song, keyed by document ID. */
class GenresStore extends Observable {
  private static KEY = 'binderless.genres'
  static DEFAULTS = ['Folk', 'Rock', 'Classical']
  private songs: Record<string, string[]> = load(GenresStore.KEY, {})

  private save() {
    localStorage.setItem(GenresStore.KEY, JSON.stringify(this.songs))
    this.notify()
  }

  of(docId: string): string[] {
    return this.songs[docId] ?? []
  }

  byDocId(): Record<string, string[]> {
    return this.songs
  }

  /** The defaults plus every genre in use, sorted. */
  all(): string[] {
    return distinctSorted([...GenresStore.DEFAULTS, ...Object.values(this.songs).flat()])
  }

  used(): string[] {
    return distinctSorted(Object.values(this.songs).flat())
  }

  set(docId: string, genres: string[]): void {
    const sorted = distinctSorted(genres)
    if (sorted.length === 0) delete this.songs[docId]
    else this.songs[docId] = sorted
    this.save()
    backupHooks.changed()
  }

  rekey(from: string, to: string): void {
    const g = this.songs[from]
    if (!g) return
    delete this.songs[from]
    this.songs[to] = g
    this.save()
    backupHooks.changed()
  }

  replaceAll(genres: Record<string, string[]>): void {
    this.songs = { ...genres }
    this.save()
  }
}

function distinctSorted(items: string[]): string[] {
  const seen = new Set<string>()
  return items
    .filter((g) => {
      const k = g.toLowerCase()
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
}

export const Genres = new GenresStore()

export function useStore<T extends Observable>(store: T): T {
  useObservable(store)
  return store
}
