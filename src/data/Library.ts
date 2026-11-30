import { idbGet, idbSet } from './idb'
import { Observable } from './Observable'
import { extract, type SongText } from './SongSearch'
import { sameFile, songEntry, typeOf, type SongEntry } from './SongEntry'
import { MAX_SONG_BYTES, SongStore } from './SongStore'

const INDEX_KEY = 'libraryIndex'
const INDEX_VERSION = 2

interface SavedEntry {
  docId: string
  name: string
  folder: string
  size: number
  lastModified: number
  text: SongText | null
}

/**
 * The songs in the music folder. On start the saved index shows at once; then the folder is
 * listed and only new or changed text files are read again (compared by size and date).
 */
class LibraryStore extends Observable {
  entries: SongEntry[] = []
  scanning = false
  loaded = false
  error: string | null = null
  private byId = new Map<string, SongEntry>()
  private scanId = 0

  find(docId: string): SongEntry | null {
    return this.byId.get(docId) ?? null
  }

  private setEntries(entries: SongEntry[]) {
    this.entries = [...entries].sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.docId.localeCompare(b.docId))
    this.byId = new Map(this.entries.map((e) => [e.docId, e]))
    this.notify()
  }

  /** Shows the saved index, then scans the folder. */
  async load(): Promise<void> {
    const saved = await idbGet<{ version: number; root: string; entries: SavedEntry[] }>(INDEX_KEY).catch(() => undefined)
    const root = rootName()
    if (saved && saved.version === INDEX_VERSION && saved.root === root) {
      this.setEntries(saved.entries.map((e) => songEntry(e.docId, e.name, e.folder, e.size, e.lastModified, e.text)))
    } else this.setEntries([])
    this.loaded = true
    this.notify()
    await this.scan()
  }

  async scan(): Promise<void> {
    if (SongStore.state.status !== 'ready') return
    const id = ++this.scanId
    this.scanning = true
    this.error = null
    this.notify()
    try {
      const files = (await SongStore.list()).filter((f) => typeOf(f.name) != null)
      if (id !== this.scanId) return
      // Show the list first, with what's already known about each file.
      const listed = files.map((f) => {
        const old = this.byId.get(f.path)
        return old && sameFile(old, { docId: f.path, size: f.size, lastModified: f.lastModified })
          ? old
          : songEntry(f.path, f.name, f.folder, f.size, f.lastModified, null)
      })
      this.setEntries(listed)
      // Then read the text songs that are new or changed.
      const toRead = this.entries.filter((e) => e.type !== 'PDF' && e.text == null && e.size <= MAX_SONG_BYTES)
      let done = 0
      for (const e of toRead) {
        if (id !== this.scanId) return
        try {
          const text = extract(await SongStore.readText(e.docId), e.type)
          this.replaceQuietly(songEntry(e.docId, e.name, e.folder, e.size, e.lastModified, text))
        } catch {
          // Unreadable: it stays listed by its file name.
        }
        if (++done % 25 === 0) this.setEntries(this.entries)
      }
      this.setEntries(this.entries)
      await this.saveIndex()
    } catch (e) {
      this.error = String(e)
    } finally {
      if (id === this.scanId) {
        this.scanning = false
        this.notify()
      }
    }
  }

  private replaceQuietly(e: SongEntry) {
    const i = this.entries.findIndex((x) => x.docId === e.docId)
    if (i >= 0) this.entries[i] = e
    else this.entries.push(e)
    this.byId.set(e.docId, e)
  }

  /** Puts a new or changed song in the list at once, without a full scan. */
  async refresh(path: string): Promise<SongEntry | null> {
    try {
      const f = await SongStore.file(path)
      const slash = path.lastIndexOf('/')
      const name = path.substring(slash + 1)
      const folder = slash < 0 ? '' : path.substring(0, slash)
      const type = typeOf(name)
      if (type == null) return null
      const text = type !== 'PDF' && f.size <= MAX_SONG_BYTES ? extract(await SongStore.readText(path), type) : null
      const e = songEntry(path, name, folder, f.size, f.lastModified, text)
      this.replaceQuietly(e)
      this.setEntries(this.entries)
      await this.saveIndex()
      return e
    } catch {
      return null
    }
  }

  remove(path: string): void {
    this.setEntries(this.entries.filter((e) => e.docId !== path))
    void this.saveIndex()
  }

  /** The folders songs are in, sorted. */
  folders(): string[] {
    return [...new Set(this.entries.map((e) => e.folder).filter((f) => f.length > 0))].sort((a, b) =>
      a.toLowerCase().localeCompare(b.toLowerCase()),
    )
  }

  private async saveIndex() {
    const entries: SavedEntry[] = this.entries.map((e) => ({
      docId: e.docId, name: e.name, folder: e.folder, size: e.size, lastModified: e.lastModified, text: e.text,
    }))
    await idbSet(INDEX_KEY, { version: INDEX_VERSION, root: rootName(), entries }).catch(() => {})
  }
}

function rootName(): string {
  const s = SongStore.state
  return s.status === 'ready' ? `${s.kind}:${s.name}` : ''
}

export const Library = new LibraryStore()
