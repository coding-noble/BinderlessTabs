import { idbDel, idbGet, idbSet } from './idb'
import { Observable } from './Observable'

/*
 * Where the songs live: a folder on this computer (File System Access API, desktop Chrome and
 * Edge) or the browser's own storage (Origin Private File System, everywhere). Both are a
 * directory handle, so the rest of the app doesn't care which. A song's ID is its path in the
 * folder, like `Chords/Wonderwall.cho`, as in the backup file the Android app writes.
 */

export type StorageKind = 'browser' | 'folder'

export const BACKUP_FILE = 'binderless-backup.json'
export const SHAPES_FILE = 'my-shapes.json'
/** Song files over this size are refused, as on Android. */
export const MAX_SONG_BYTES = 2 * 1024 * 1024

/** The folder in the browser's own storage that holds the songs. */
const BROWSER_DIR = 'music'

let worker: Worker | null = null
let nextWrite = 1
const waiting = new Map<number, { resolve: () => void; reject: (e: Error) => void }>()

/** Writes [data] at [path] (from the storage's root) in the browser's own storage, from a worker. */
function writeInWorker(path: string[], data: ArrayBuffer): Promise<void> {
  if (!worker) {
    worker = new Worker(new URL('./opfsWrite.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; error?: string }>) => {
      const w = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.error) w?.reject(new Error(e.data.error))
      else w?.resolve()
    }
  }
  const id = nextWrite++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    worker!.postMessage({ id, path, data }, [data])
  })
}

const KIND_KEY = 'binderless.storage'
const HANDLE_KEY = 'folderHandle'

export type StoreState =
  | { status: 'loading' }
  /** A folder was chosen before, but this visit needs the user's OK to open it again. */
  | { status: 'needs-permission'; name: string }
  | { status: 'ready'; kind: StorageKind; name: string }
  | { status: 'error'; message: string }

interface PermissionHandle extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
}

declare global {
  interface Window {
    showDirectoryPicker?: (o?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
  }
}

export const canPickFolder = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

class SongStoreImpl extends Observable {
  state: StoreState = { status: 'loading' }
  private root: FileSystemDirectoryHandle | null = null
  private pending: PermissionHandle | null = null

  private setState(s: StoreState) {
    this.state = s
    this.notify()
  }

  get kind(): StorageKind {
    return localStorage.getItem(KIND_KEY) === 'folder' ? 'folder' : 'browser'
  }

  /** Opens the storage used last time (the browser's own until a folder is chosen). */
  async open(): Promise<void> {
    try {
      if (this.kind === 'folder') {
        const handle = await idbGet<PermissionHandle>(HANDLE_KEY)
        if (handle) {
          const p = await handle.queryPermission({ mode: 'readwrite' })
          if (p === 'granted') return this.use(handle, 'folder')
          this.pending = handle
          return this.setState({ status: 'needs-permission', name: handle.name })
        }
        localStorage.setItem(KIND_KEY, 'browser')
      }
      await this.switchToBrowser()
    } catch (e) {
      this.setState({ status: 'error', message: String(e) })
    }
  }

  /** After a tap: asks again for the folder chosen before. */
  async reconnect(): Promise<boolean> {
    const h = this.pending
    if (!h) return false
    const p = await h.requestPermission({ mode: 'readwrite' })
    if (p !== 'granted') return false
    this.pending = null
    await this.use(h, 'folder')
    return true
  }

  /** Lets the user choose a folder on this computer to keep songs in. */
  async pickFolder(): Promise<boolean> {
    if (!window.showDirectoryPicker) return false
    let handle: FileSystemDirectoryHandle
    try {
      handle = await window.showDirectoryPicker({ id: 'binderless-music', mode: 'readwrite' })
    } catch {
      return false
    }
    await idbSet(HANDLE_KEY, handle)
    localStorage.setItem(KIND_KEY, 'folder')
    await this.use(handle, 'folder')
    return true
  }

  async switchToBrowser(): Promise<void> {
    const opfs = await navigator.storage.getDirectory()
    const music = await opfs.getDirectoryHandle(BROWSER_DIR, { create: true })
    localStorage.setItem(KIND_KEY, 'browser')
    await idbDel(HANDLE_KEY)
    // Ask the browser not to clear songs when space runs low.
    navigator.storage.persist?.().catch(() => {})
    await this.use(music, 'browser')
  }

  private async use(handle: FileSystemDirectoryHandle, kind: StorageKind) {
    this.root = handle
    this.setState({ status: 'ready', kind, name: kind === 'browser' ? 'This browser' : handle.name })
  }

  private requireRoot(): FileSystemDirectoryHandle {
    if (!this.root) throw new Error('No music folder open')
    return this.root
  }

  private async dir(folder: string, create = false): Promise<FileSystemDirectoryHandle> {
    let d = this.requireRoot()
    for (const part of folder.split('/').filter((p) => p.length > 0)) d = await d.getDirectoryHandle(part, { create })
    return d
  }

  private async fileHandle(path: string, create = false): Promise<FileSystemFileHandle> {
    const slash = path.lastIndexOf('/')
    const d = await this.dir(slash < 0 ? '' : path.substring(0, slash), create)
    return d.getFileHandle(path.substring(slash + 1), { create })
  }

  /** Every file under the folder, with its path, size and date. Hidden folders are skipped. */
  async list(): Promise<{ path: string; name: string; folder: string; size: number; lastModified: number }[]> {
    const out: { path: string; name: string; folder: string; size: number; lastModified: number }[] = []
    const walk = async (d: FileSystemDirectoryHandle, folder: string) => {
      for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (name.startsWith('.')) continue
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, folder ? `${folder}/${name}` : name)
        else {
          const f = await (h as FileSystemFileHandle).getFile()
          out.push({ path: folder ? `${folder}/${name}` : name, name, folder, size: f.size, lastModified: f.lastModified })
        }
      }
    }
    await walk(this.requireRoot(), '')
    return out
  }

  async file(path: string): Promise<File> {
    return (await this.fileHandle(path)).getFile()
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.fileHandle(path)
      return true
    } catch {
      return false
    }
  }

  /** A song's text: UTF-8, else Windows-1252, without a byte order mark. */
  async readText(path: string): Promise<string> {
    const f = await this.file(path)
    if (f.size > MAX_SONG_BYTES) throw new Error(`${f.name} is too big to open (over 2 MB).`)
    return decodeText(await f.arrayBuffer())
  }

  async write(path: string, data: string | Blob | ArrayBuffer): Promise<void> {
    const h = await this.fileHandle(path, true)
    if (typeof h.createWritable === 'function') {
      const w = await h.createWritable()
      await w.write(data)
      await w.close()
      return
    }
    // Safari (iPhone, iPad) has no createWritable: browser storage is written from a worker.
    if (this.state.status !== 'ready' || this.state.kind !== 'browser') throw new Error('This browser can’t save files here.')
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data).buffer as ArrayBuffer : data instanceof Blob ? await data.arrayBuffer() : data
    await writeInWorker([BROWSER_DIR, ...path.split('/').filter((p) => p.length > 0)], bytes)
  }

  async delete(path: string): Promise<void> {
    const slash = path.lastIndexOf('/')
    const d = await this.dir(slash < 0 ? '' : path.substring(0, slash))
    await d.removeEntry(path.substring(slash + 1))
  }

  /** Moves a file by copying it and deleting the original (works on every backend). */
  async move(from: string, to: string): Promise<void> {
    if (from === to) return
    const f = await this.file(from)
    await this.write(to, await f.arrayBuffer())
    await this.delete(from)
  }

  /** Every folder under the root, as paths. */
  async folders(): Promise<string[]> {
    const out: string[] = []
    const walk = async (d: FileSystemDirectoryHandle, folder: string) => {
      for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (name.startsWith('.') || h.kind !== 'directory') continue
        const p = folder ? `${folder}/${name}` : name
        out.push(p)
        await walk(h as FileSystemDirectoryHandle, p)
      }
    }
    await walk(this.requireRoot(), '')
    return out.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
  }

  async makeFolder(folder: string): Promise<void> {
    await this.dir(folder, true)
  }
}

export function decodeText(buf: ArrayBuffer): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    text = new TextDecoder('windows-1252').decode(buf)
  }
  return text.startsWith('﻿') ? text.substring(1) : text
}

export const SongStore = new SongStoreImpl()
