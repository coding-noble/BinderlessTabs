import { mod } from '../util/kotlin'
import * as ChordNormalizer from './ChordNormalizer'
import * as Transposer from './Transposer'

/*
 * Chords cut down to their triad, for beginners or quick playing: extensions, added notes,
 * suspensions and alterations go (Cmaj7 → C, Am9 → Am, Dsus4 → D, E7#9 → E). Diminished and
 * augmented chords keep that (Bm7b5 → Bdim, C+7 → Caug), and power chords stay power chords.
 * A slash bass stays when it is a note of the triad (G7/B → G/B), else it goes (C/Bb → C).
 */

const MAJOR = new Set([0, 4, 7])
const MINOR = new Set([0, 3, 7])
const DIMINISHED = new Set([0, 3, 6])
const AUGMENTED = new Set([0, 4, 8])
const POWER = new Set([0, 7])

/** [chord] as its triad; anything that isn't a chord comes back unchanged. */
export function simplify(chord: string): string {
  const c = ChordNormalizer.parse(chord)
  if (c == null) return chord
  const s = ChordNormalizer.canonicalSuffix(c.suffix)
  let suffix: string
  let tones: Set<number>
  if (s === '5') [suffix, tones] = ['5', POWER]
  else if (s === 'm7b5' || s.startsWith('dim')) [suffix, tones] = ['dim', DIMINISHED]
  else if (s.startsWith('aug') || s.includes('#5')) [suffix, tones] = ['aug', AUGMENTED]
  else if (s === 'minor' || (s.startsWith('m') && !s.startsWith('maj'))) [suffix, tones] = ['m', MINOR]
  else [suffix, tones] = ['', MAJOR]
  const root = Transposer.pitchClass(c.root)
  const bass = c.bass != null && tones.has(mod(Transposer.pitchClass(c.bass) - root, 12)) ? c.bass : null
  return ChordNormalizer.chordNameToString(ChordNormalizer.chordName(c.root, suffix, bass))
}
