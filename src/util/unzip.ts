/*
 * A minimal zip reader: lists a zip's files from its central directory and reads one at a time,
 * stored or deflated (Java's ZipOutputStream, which the Android app writes .setlist files with).
 * Only the parts read are loaded, so a large zip of PDFs isn't read into memory at once.
 */

export interface ZipEntry {
  readonly name: string
  /** The size once unpacked, as the zip says. */
  readonly size: number
  readonly compressedSize: number
  readonly method: number
  readonly localOffset: number
}

export class ZipError extends Error {}

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50

async function bytes(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer())
}

/** The files in [zip], in the order the zip lists them. */
export async function listZip(zip: Blob): Promise<ZipEntry[]> {
  // The end record is in the last 22 bytes, plus up to 64 KB of comment.
  const tailStart = Math.max(0, zip.size - 22 - 0xffff)
  const tail = await bytes(zip, tailStart, zip.size)
  let at = -1
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD) {
      at = i
      break
    }
  }
  if (at < 0) throw new ZipError('not a zip file')
  const count = tail.getUint16(at + 10, true)
  const cdSize = tail.getUint32(at + 12, true)
  const cdOffset = tail.getUint32(at + 16, true)
  if (cdOffset === 0xffffffff || count === 0xffff) throw new ZipError('the zip is too big to read here')
  if (cdOffset + cdSize > zip.size) throw new ZipError('the zip is damaged')
  const cd = await bytes(zip, cdOffset, cdOffset + cdSize)
  const utf8 = new TextDecoder('utf-8')
  const entries: ZipEntry[] = []
  let p = 0
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== CENTRAL) throw new ZipError('the zip is damaged')
    const nameLen = cd.getUint16(p + 28, true)
    const extraLen = cd.getUint16(p + 30, true)
    const commentLen = cd.getUint16(p + 32, true)
    const name = utf8.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen))
    entries.push({
      name,
      method: cd.getUint16(p + 10, true),
      compressedSize: cd.getUint32(p + 20, true),
      size: cd.getUint32(p + 24, true),
      localOffset: cd.getUint32(p + 42, true),
    })
    p += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

/** Reads [entry] of [zip], refusing one that unpacks to more than [limit] bytes. */
export async function readZipEntry(zip: Blob, entry: ZipEntry, limit = Number.MAX_SAFE_INTEGER): Promise<Uint8Array<ArrayBuffer>> {
  if (entry.size > limit) throw new ZipError('too big')
  const local = await bytes(zip, entry.localOffset, entry.localOffset + 30)
  if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL) throw new ZipError('the zip is damaged')
  const start = entry.localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true)
  const raw = zip.slice(start, start + entry.compressedSize)
  if (entry.method === 0) {
    if (raw.size > limit) throw new ZipError('too big')
    return new Uint8Array(await raw.arrayBuffer())
  }
  if (entry.method !== 8) throw new ZipError('the zip uses a kind of compression this app can’t read')
  // Unpacked a piece at a time, stopping past the limit whatever the zip claims the size is.
  const reader = raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) {
      await reader.cancel()
      throw new ZipError('too big')
    }
    parts.push(value)
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const part of parts) {
    out.set(part, o)
    o += part.length
  }
  return out
}
