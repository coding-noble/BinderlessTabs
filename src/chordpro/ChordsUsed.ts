import { chordKey } from '../chords/MyShapes'
import type { Chord, Song } from './ChordProParser'

/**
 * Each chord in [song], as first written, in the order they first come. The same chord in
 * another spelling (`Db` after `C#`) counts once; annotations like `[*Riff]` and anything
 * else that isn't a chord are left out.
 */
export function chordsUsed(song: Song): Chord[] {
  const seen = new Set<string>()
  const out: Chord[] = []
  for (const line of song.lines) for (const c of line.chords) {
    const k = chordKey(c.name)
    if (k == null || seen.has(k)) continue
    seen.add(k)
    out.push(c)
  }
  return out
}
