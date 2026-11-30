import { describe, expect, it } from 'vitest'
import { makeZip } from '../util/zip'
import { isPackageName, MANIFEST, NotAPackageError, openPackage, parseManifest, sniffPackage } from './SetlistPackage'

const enc = new TextEncoder()
const text = (b: Uint8Array) => new TextDecoder().decode(b)

/**
 * A zip as Java's ZipOutputStream writes it: deflated, with the sizes and CRC left out of the
 * local headers (bit 3) and given in a data descriptor after each file instead.
 */
async function javaZip(files: { path: string; body: string }[]): Promise<Blob> {
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.path)
    const raw = enc.encode(f.body)
    const data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0808, true)
    local.setUint16(8, 8, true)
    local.setUint16(26, name.length, true)
    const descriptor = new DataView(new ArrayBuffer(16))
    descriptor.setUint32(0, 0x08074b50, true)
    descriptor.setUint32(8, data.length, true)
    descriptor.setUint32(12, raw.length, true)
    parts.push(new Uint8Array(local.buffer), name, data, new Uint8Array(descriptor.buffer))
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true)
    c.setUint16(8, 0x0808, true)
    c.setUint16(10, 8, true)
    c.setUint32(20, data.length, true)
    c.setUint32(24, raw.length, true)
    c.setUint16(28, name.length, true)
    c.setUint32(42, offset, true)
    central.push(new Uint8Array(c.buffer), name)
    offset += 30 + name.length + data.length + 16
  }
  const size = central.reduce((s, c) => s + c.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[])
}

const manifest = JSON.stringify({
  format: 'binderless-setlist',
  version: 1,
  setlist: 'Friday Gig',
  songs: [
    { name: 'Wonderwall.cho', folder: 'Chords', title: 'Wonderwall', file: 'songs/Wonderwall.cho', artist: 'Oasis', settings: { transpose: 2, capo: 3 }, genres: ['Rock'] },
    { name: 'Hallelujah.pdf', folder: 'Sheet', title: 'Hallelujah', file: 'songs/Hallelujah.pdf' },
    { name: 'Wonderwall.cho', folder: 'Chords', title: 'Wonderwall', file: 'songs/Wonderwall.cho' },
  ],
})

describe('SetlistPackage', () => {
  it('reads a deflated package from the Android app', async () => {
    const pkg = await openPackage(await javaZip([
      { path: MANIFEST, body: manifest },
      { path: 'songs/Wonderwall.cho', body: '{title: Wonderwall}\n'.repeat(50) },
      { path: 'songs/Hallelujah.pdf', body: '%PDF-1.4' },
    ]))
    expect(pkg.name).toBe('Friday Gig')
    expect(pkg.songs.map((s) => s.name)).toEqual(['Wonderwall.cho', 'Hallelujah.pdf', 'Wonderwall.cho'])
    expect(pkg.songs[0].settings).toEqual({ transpose: 2, capo: 3 })
    expect(pkg.songs[0].genres).toEqual(['Rock'])
    expect(pkg.songs[0].artist).toBe('Oasis')
    expect(pkg.songs[1].artist).toBeNull()
    expect(text(await pkg.read(pkg.songs[0]))).toBe('{title: Wonderwall}\n'.repeat(50))
    expect(text(await pkg.read(pkg.songs[1]))).toBe('%PDF-1.4')
    expect(pkg.sizeOf(pkg.songs[1])).toBe(8)
  })

  it('reads a stored zip too', async () => {
    const zip = await makeZip([
      { path: MANIFEST, data: new Blob([manifest]) },
      { path: 'songs/Wonderwall.cho', data: new Blob(['la']) },
      { path: 'songs/Hallelujah.pdf', data: new Blob(['%PDF']) },
    ])
    const pkg = await openPackage(zip)
    expect(text(await pkg.read(pkg.songs[2]))).toBe('la')
  })

  it('loose songs have no setlist name', () => {
    const c = parseManifest(JSON.stringify({ format: 'binderless-setlist', version: 1, songs: [{ name: 'Song.txt', file: 'songs/Song.txt' }] }))
    expect(c.name).toBeNull()
    expect(c.songs[0].title).toBe('Song')
  })

  it("names and paths can't escape the folder", () => {
    const songs = parseManifest(String.raw`{"format":"binderless-setlist","version":1,"setlist":"X","songs":[
      {"name":"../../evil.cho","file":"songs/evil.cho"},
      {"name":"ok.cho","file":"songs/../../etc"},
      {"name":"script.sh","file":"songs/script.sh"},
      {"name":"a/b\\Good:One.pdf","file":"songs/Good.pdf"}
    ]}`).songs
    expect(songs.map((s) => s.name)).toEqual(['evil.cho', 'Good_One.pdf'])
  })

  it('other files are not packages', async () => {
    expect(() => parseManifest('{"songs":[]}')).toThrow(NotAPackageError)
    expect(() => parseManifest('not json')).toThrow(NotAPackageError)
    await expect(openPackage(new Blob(['%PDF-1.4']))).rejects.toThrow(NotAPackageError)
    await expect(openPackage(await makeZip([{ path: 'readme.txt', data: new Blob(['x']) }]))).rejects.toThrow(NotAPackageError)
  })

  it('a newer format is refused with a reason', () => {
    expect(() => parseManifest('{"format":"binderless-setlist","version":2,"songs":[]}')).toThrow(/newer version/)
  })

  it('knows a package by its contents, without an extension', async () => {
    expect(await sniffPackage(await javaZip([{ path: MANIFEST, body: manifest }]))).toBe(true)
    expect(await sniffPackage(await makeZip([{ path: 'readme.txt', data: new Blob(['x']) }]))).toBe(false)
    expect(await sniffPackage(new Blob(['%PDF-1.4']))).toBe(false)
  })

  it('knows a package by its extension', () => {
    expect(isPackageName('Gig.SETLIST')).toBe(true)
    expect(isPackageName('Gig.zip')).toBe(false)
  })
})
