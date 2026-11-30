import { listZip, readZipEntry, ZipError, type ZipEntry } from '../util/unzip'
import { typeOf } from './SongEntry'

/**
 * A `.setlist` file, as the Android app's Share → To another tablet makes it: a zip with
 * [MANIFEST] first (the setlist's name, and each song's name, settings and genres, in order),
 * then the song files exactly as they are under `songs/`. A song in the setlist twice is stored
 * once. Without a setlist name it holds loose songs. Same format as `SetlistPackage.kt`.
 */

/** One song in a package: its file, and what goes with it. */
export interface PackageSong {
  /** The file name it had, e.g. `Wonderwall.cho`; also the name it is saved under. */
  readonly name: string
  /** The folder it was in on the sending device, for information only. */
  readonly folder: string
  readonly title: string
  readonly artist: string | null
  /** Its song settings (transpose, capo, notes, PDF page and crop…), as SongSettings keeps them. */
  readonly settings: Record<string, unknown>
  readonly genres: readonly string[]
  /** Where its file is in the zip. */
  readonly path: string
}

/** What a package holds: a setlist (with a [name]) or loose songs ([name] null). */
export interface PackageContents {
  readonly name: string | null
  readonly songs: readonly PackageSong[]
}

export const EXTENSION = 'setlist'
export const MANIFEST = 'binderless-setlist.json'
const FORMAT = 'binderless-setlist'
const VERSION = 1
const SONGS_DIR = 'songs/'
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024
/** The most a song file may be once unpacked, so a bad file can't fill the device. */
export const MAX_SONG_BYTES = 200 * 1024 * 1024

export class NotAPackageError extends Error {
  constructor() {
    super('not a setlist file')
  }
}

/** True if [name] looks like a package (by extension). */
export function isPackageName(name: string | null | undefined): boolean {
  return name?.toLowerCase().endsWith(`.${EXTENSION}`) === true
}

/** [name] without folders or characters file systems refuse. */
export function safeName(name: string): string {
  return name
    .substring(name.lastIndexOf('/') + 1)
    .replace(/^.*\\/, '')
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+/, '')
}

/**
 * True if [file] starts like a package: a zip whose first entry is the manifest. A .setlist
 * file often loses its extension on the way (Drive, Downloads, email), so it is known by this.
 */
export async function sniffPackage(file: Blob): Promise<boolean> {
  const head = new DataView(await file.slice(0, 30 + MANIFEST.length).arrayBuffer())
  if (head.byteLength < 30 + MANIFEST.length || head.getUint32(0, true) !== 0x04034b50) return false
  const nameLen = head.getUint16(26, true)
  return nameLen === MANIFEST.length && new TextDecoder().decode(new Uint8Array(head.buffer, 30, nameLen)) === MANIFEST
}

/** True if [file] is a package, by its extension or its contents. */
export async function isPackage(file: File): Promise<boolean> {
  return isPackageName(file.name) || (await sniffPackage(file).catch(() => false))
}

const obj = (v: unknown): Record<string, unknown> | null => (v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))

/**
 * Reads a manifest. Songs whose file name isn't a song type, or whose file isn't under songs/,
 * are left out; names are cut to a plain file name, so nothing is saved outside the chosen folder.
 */
export function parseManifest(text: string): PackageContents {
  let root: Record<string, unknown> | null
  try {
    root = obj(JSON.parse(text))
  } catch {
    throw new NotAPackageError()
  }
  if (!root || root.format !== FORMAT) throw new NotAPackageError()
  if ((Number(root.version) || 0) > VERSION) throw new Error('made by a newer version of the app; update it to import this')
  const songs: PackageSong[] = []
  for (const value of Array.isArray(root.songs) ? root.songs : []) {
    const o = obj(value)
    if (!o) continue
    const name = safeName(str(o.name))
    const path = str(o.file)
    if (typeOf(name) == null || !name.includes('.')) continue
    if (!path.startsWith(SONGS_DIR) || path.split('/').includes('..')) continue
    const genres = (Array.isArray(o.genres) ? o.genres : []).map((g) => str(g).trim()).filter((g) => g.length > 0)
    songs.push({
      name,
      folder: str(o.folder),
      title: str(o.title) || name.substring(0, name.lastIndexOf('.')),
      artist: str(o.artist) || null,
      settings: obj(o.settings) ?? {},
      genres,
      path,
    })
  }
  const name = 'setlist' in root ? str(root.setlist).trim() || 'Setlist' : null
  return { name, songs }
}

/** An opened package: what it holds, and its song files to read one at a time. */
export interface OpenPackage extends PackageContents {
  /** The bytes of [song]'s file. */
  read(song: PackageSong): Promise<Uint8Array<ArrayBuffer>>
  /** The size of [song]'s file, as the zip says. */
  sizeOf(song: PackageSong): number
}

/** Opens the package in [file]. */
export async function openPackage(file: Blob): Promise<OpenPackage> {
  let entries: ZipEntry[]
  try {
    entries = await listZip(file)
  } catch (e) {
    throw e instanceof ZipError ? new NotAPackageError() : e
  }
  const byName = new Map(entries.map((e) => [e.name, e]))
  const manifest = byName.get(MANIFEST)
  if (!manifest) throw new NotAPackageError()
  if (manifest.size > MAX_MANIFEST_BYTES) throw new Error('the setlist file is damaged')
  const contents = parseManifest(new TextDecoder('utf-8').decode(await readZipEntry(file, manifest, MAX_MANIFEST_BYTES)))
  return {
    ...contents,
    async read(song) {
      const entry = byName.get(song.path)
      if (!entry) throw new Error('its file is missing from the setlist file')
      return readZipEntry(file, entry, MAX_SONG_BYTES)
    },
    sizeOf: (song) => byName.get(song.path)?.size ?? -1,
  }
}
