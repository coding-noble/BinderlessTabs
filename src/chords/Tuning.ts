import { arraysEqual, toIntOrNull } from '../util/kotlin'

/** The fretted instruments chord shapes can be made for. */
export class Instrument {
  /** The enum name, as saved in custom tuning ids. */
  readonly name: string
  readonly label: string
  /** A guitar or bass chord's lowest note is its bass, so shapes keep the root (or slash bass) lowest. */
  readonly rootInBass: boolean
  readonly chordProType: string
  private constructor(name: string, label: string, rootInBass: boolean, chordProType: string) {
    this.name = name
    this.label = label
    this.rootInBass = rootInBass
    this.chordProType = chordProType
  }

  static readonly GUITAR = new Instrument('GUITAR', 'Guitar', true, 'guitar')
  static readonly BASS = new Instrument('BASS', 'Bass', true, 'bass')
  static readonly UKULELE = new Instrument('UKULELE', 'Ukulele', false, 'ukulele')
  static readonly MANDOLIN = new Instrument('MANDOLIN', 'Mandolin', false, 'mandolin')
  static readonly BANJO = new Instrument('BANJO', '5-string banjo', false, 'banjo')

  static readonly entries: readonly Instrument[] = [Instrument.GUITAR, Instrument.BASS, Instrument.UKULELE, Instrument.MANDOLIN, Instrument.BANJO]

  /** This instrument's preset tunings, the standard one first. */
  get presets(): Tuning[] {
    return PRESETS.filter((t) => t.instrument === this)
  }

  /** The string counts its presets come in, fewest first. */
  get stringCounts(): number[] {
    return [...new Set(this.presets.map((t) => t.strings.length))].sort((a, b) => a - b)
  }

  toString(): string {
    return this.name
  }
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

/**
 * How an instrument's strings are tuned. [strings] are the open strings as MIDI notes in
 * diagram order, left to right (low E first on a guitar; the high g first on a ukulele or
 * banjo). [firstFret] is where a short string starts, as the banjo's 5th string does at the
 * 5th fret; 0 for a full-length string.
 */
export class Tuning {
  /** True when some string sounds lower than one to its left, so the leftmost string isn't always the bass. */
  readonly reentrant: boolean
  readonly firstFret: readonly number[]
  readonly id: string
  readonly name: string
  readonly instrument: Instrument
  readonly strings: readonly number[]

  constructor(id: string, name: string, instrument: Instrument, strings: readonly number[], firstFret?: readonly number[]) {
    this.id = id
    this.name = name
    this.instrument = instrument
    this.strings = strings
    this.firstFret = firstFret ?? strings.map(() => 0)
    this.reentrant = strings.some((s, i) => i > 0 && s < strings[i - 1])
  }

  /**
   * Whether its strings read better in flats, judged by the key of the lowest string: Eb Ab Db
   * Gb Bb Eb (not Eb Ab C# F# Bb Eb), C F Bb Eb G C, but E B E G# B E and B F# B E G# C#.
   */
  get prefersFlats(): boolean {
    const pcs = new Set(this.strings.map((s) => s % 12))
    switch (Math.min(...this.strings) % 12) {
      case 1: case 3: case 8: case 10: return true
      case 6: return false
      default: return (pcs.has(3) || pcs.has(10)) && !pcs.has(6)
    }
  }

  /** The open strings' note names, e.g. `E A D G B E`. */
  get noteNames(): string {
    return this.noteNamesIn(this.prefersFlats)
  }

  noteNamesIn(flats: boolean): string {
    return this.strings.map((s) => noteName(s, flats, false)).join(' ')
  }

  get isCustom(): boolean {
    return this.id.startsWith('custom:')
  }

  equals(other: Tuning | null | undefined): boolean {
    return other != null && other.id === this.id
  }

  toString(): string {
    return this.id
  }
}

/** A MIDI note's name, with its octave unless not [octave]: 40 → `E2`, 63 → `Eb4` or `D#4`. */
export function noteName(midi: number, flats = false, octave = true): string {
  return (flats ? FLAT_NAMES : SHARP_NAMES)[midi % 12] + (octave ? (Math.floor(midi / 12) - 1).toString() : '')
}

export const GUITAR_STANDARD = new Tuning('guitar-standard', 'Standard', Instrument.GUITAR, [40, 45, 50, 55, 59, 64])

const BANJO_SHORT = [5, 0, 0, 0, 0]
const G = Instrument.GUITAR
const B = Instrument.BASS
const U = Instrument.UKULELE
const M = Instrument.MANDOLIN
const J = Instrument.BANJO

/** Ids of the first presets stay as they were: saved shapes and settings refer to them. */
export const PRESETS: readonly Tuning[] = [
  GUITAR_STANDARD,
  new Tuning('guitar-drop-d', 'Drop D', G, [38, 45, 50, 55, 59, 64]),
  new Tuning('guitar-double-drop-d', 'Double drop D', G, [38, 45, 50, 55, 59, 62]),
  new Tuning('guitar-dadgad', 'DADGAD', G, [38, 45, 50, 55, 57, 62]),
  new Tuning('guitar-open-d', 'Open D', G, [38, 45, 50, 54, 57, 62]),
  new Tuning('guitar-open-dm', 'Open D minor', G, [38, 45, 50, 53, 57, 62]),
  new Tuning('guitar-open-g', 'Open G', G, [38, 43, 50, 55, 59, 62]),
  new Tuning('guitar-open-e', 'Open E', G, [40, 47, 52, 56, 59, 64]),
  new Tuning('guitar-open-a', 'Open A', G, [40, 45, 52, 57, 61, 64]),
  new Tuning('guitar-open-c', 'Open C', G, [36, 43, 48, 55, 60, 64]),
  new Tuning('guitar-half-down', 'Half step down', G, [39, 44, 49, 54, 58, 63]),
  new Tuning('guitar-d-standard', 'Whole step down', G, [38, 43, 48, 53, 57, 62]),
  new Tuning('guitar-c-standard', 'C standard', G, [36, 41, 46, 51, 55, 60]),
  new Tuning('guitar-drop-c', 'Drop C', G, [36, 43, 48, 53, 57, 62]),
  new Tuning('guitar-drop-b', 'Drop B', G, [35, 42, 47, 52, 56, 61]),
  new Tuning('guitar-nashville', 'Nashville (high strung)', G, [52, 57, 62, 67, 59, 64]),
  new Tuning('guitar-baritone', 'Baritone', G, [35, 40, 45, 50, 54, 59]),
  new Tuning('guitar7-standard', 'Standard', G, [35, 40, 45, 50, 55, 59, 64]),
  new Tuning('guitar7-drop-a', 'Drop A', G, [33, 40, 45, 50, 55, 59, 64]),
  new Tuning('bass-standard', 'Standard', B, [28, 33, 38, 43]),
  new Tuning('bass-drop-d', 'Drop D', B, [26, 33, 38, 43]),
  new Tuning('bass-half-down', 'Half step down', B, [27, 32, 37, 42]),
  new Tuning('bass5-standard', 'Standard', B, [23, 28, 33, 38, 43]),
  new Tuning('bass5-high-c', 'High C', B, [28, 33, 38, 43, 48]),
  new Tuning('bass6-standard', 'Standard', B, [23, 28, 33, 38, 43, 48]),
  new Tuning('ukulele-standard', 'Standard', U, [67, 60, 64, 69]),
  new Tuning('ukulele-low-g', 'Low G', U, [55, 60, 64, 69]),
  new Tuning('ukulele-d', 'D tuning', U, [69, 62, 66, 71]),
  new Tuning('ukulele-baritone', 'Baritone', U, [50, 55, 59, 64]),
  new Tuning('mandolin-standard', 'Standard', M, [55, 62, 69, 76]),
  new Tuning('mandolin-cross', 'Cross (GDGD)', M, [55, 62, 67, 74]),
  new Tuning('mandolin-mandola', 'Mandola', M, [48, 55, 62, 69]),
  new Tuning('banjo-open-g', 'Open G', J, [67, 50, 55, 59, 62], BANJO_SHORT),
  new Tuning('banjo-double-c', 'Double C', J, [67, 48, 55, 60, 62], BANJO_SHORT),
  new Tuning('banjo-open-d', 'Open D', J, [66, 50, 54, 57, 62], BANJO_SHORT),
  new Tuning('banjo-sawmill', 'G modal (Sawmill)', J, [67, 50, 55, 60, 62], BANJO_SHORT),
  new Tuning('banjo-c', 'Standard C', J, [67, 48, 55, 59, 62], BANJO_SHORT),
]

/** The preset on [instrument] with exactly [strings], if there is one. */
export function preset(instrument: Instrument, strings: readonly number[]): Tuning | null {
  return PRESETS.find((t) => t.instrument === instrument && arraysEqual(t.strings, strings)) ?? null
}

/** A tuning the player set string by string, on [instrument] (whose short strings it keeps). */
export function custom(instrument: Instrument, strings: readonly number[]): Tuning {
  const sameSize = instrument.presets.find((t) => t.strings.length === strings.length)
  return new Tuning(`custom:${instrument.name}:${strings.join(',')}`, 'Custom', instrument, [...strings], sameSize?.firstFret ?? strings.map(() => 0))
}

/** The tuning with [id]: a preset or a custom one; null if it can't be read. */
export function byId(id: string): Tuning | null {
  const p = PRESETS.find((t) => t.id === id)
  if (p) return p
  const parts = id.split(':')
  if (parts.length !== 3 || parts[0] !== 'custom') return null
  const instrument = Instrument.entries.find((i) => i.name === parts[1])
  if (!instrument) return null
  const strings: number[] = []
  for (const s of parts[2].split(',')) {
    const n = toIntOrNull(s)
    if (n == null || n < 0 || n > 127) return null
    strings.push(n)
  }
  if (strings.length < 2) return null
  return custom(instrument, strings)
}
