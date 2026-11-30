import type { SongText, SongType } from './SongSearch'

const EXTENSIONS: Record<SongType, readonly string[]> = {
  PDF: ['pdf'],
  CHORDPRO: ['cho', 'chopro', 'chordpro', 'crd'],
  TEXT: ['txt'],
}

export const BADGE: Record<SongType, string> = { PDF: 'PDF', CHORDPRO: 'CHO', TEXT: 'TXT' }

export function extension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.substring(dot + 1).toLowerCase()
}

/** The song type of a file name, or null if the library doesn't show it. */
export function typeOf(name: string): SongType | null {
  const ext = extension(name)
  for (const [t, exts] of Object.entries(EXTENSIONS)) if (exts.includes(ext)) return t as SongType
  return null
}

export function baseName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? name : name.substring(0, dot)
}

/**
 * One file in the music folder. [docId] is its path there. [text] is the searchable content
 * of a .cho or .txt file, null for PDFs and until it is read.
 */
export interface SongEntry {
  readonly docId: string
  readonly name: string
  /** Folder path relative to the music folder, e.g. "Sheet/Jazz". Empty for the root. */
  readonly folder: string
  readonly size: number
  readonly lastModified: number
  readonly text: SongText | null
  readonly type: SongType
  /** The `{title:}` of a ChordPro file, else the file name. */
  readonly title: string
  readonly artist: string | null
  readonly sortKey: string
  readonly searchKey: string
}

export function songEntry(docId: string, name: string, folder: string, size: number, lastModified: number, text: SongText | null = null): SongEntry {
  const title = text?.title ?? baseName(name)
  const artist = text?.artist ?? null
  return {
    docId, name, folder, size, lastModified, text,
    type: typeOf(name) ?? 'TEXT',
    title,
    artist,
    sortKey: title.toLowerCase(),
    searchKey: `${title} ${artist ?? ''} ${baseName(name)} ${folder}`.toLowerCase(),
  }
}

/** True when [b] is the same file version as [a], so its extracted text still applies. */
export function sameFile(a: SongEntry, b: { docId: string; size: number; lastModified: number }): boolean {
  return a.docId === b.docId && a.size === b.size && a.lastModified === b.lastModified
}
