import * as Transposer from '../chordpro/Transposer'
import { allTones, bassName, ChordType, copy, Extension, NATURAL, pitchOffset, specName, toneLabel, toneName, tones, type ChordSpec, type Tone } from './ChordSpec'

/** One note of a chord in a lesson: its name (`E`), degree label (`3`), and how it relates to the root. */
export interface LessonTone {
  readonly note: string
  readonly label: string
  readonly interval: string
  readonly sounding: boolean
}

/**
 * Why a chord is built the way it is. [formula] is its degrees (`1 – 3 – 5 – 9`), [builtFrom]
 * the simpler chord it adds to (`Cadd9 = C (C E G) + D`), and [about] short explanations of
 * its type, extension, alterations, left-out notes and bass.
 */
export interface ChordLesson {
  readonly name: string
  readonly formula: string
  readonly tones: readonly LessonTone[]
  readonly builtFrom: string | null
  readonly about: readonly string[]
}

export function lesson(spec: ChordSpec, flats: boolean): ChordLesson {
  const rootName = Transposer.noteName(spec.root, flats)
  const lessonTones = allTones(spec).map((t) => ({
    note: toneName(spec, t, flats),
    label: toneLabel(t),
    interval: describe(t, rootName),
    sounding: !spec.omit.has(t.degree),
  }))
  const formula = tones(spec).map((t) => (t.degree === 1 ? '1' : toneLabel(t))).join(' – ')
  return { name: specName(spec, flats), formula, tones: lessonTones, builtFrom: builtFrom(spec, flats), about: about(spec, flats) }
}

/** "major 3rd · 4 frets up", "major 9th · the 2nd an octave up · 14 frets up". */
function describe(t: Tone, rootName: string): string {
  if (t.degree === 1) return 'the root'
  const parts = [intervalName(t)]
  if (t.degree > 7) parts.push(`the ${ordinal(t.degree - 7)} an octave up`)
  parts.push(`${t.semitones} ${t.semitones === 1 ? 'fret' : 'frets'} up from ${rootName}`)
  return parts.join(' · ')
}

const PERFECT = new Set([4, 5, 11])

/** The interval from the root: "minor 3rd", "perfect 5th", "diminished 7th", "augmented 9th". */
export function intervalName(t: Tone): string {
  if (t.degree === 1) return 'root'
  const diff = t.semitones - NATURAL[t.degree]
  const quality = PERFECT.has(t.degree)
    ? ({ 0: 'perfect', [-1]: 'diminished', 1: 'augmented' } as Record<number, string>)[diff] ?? ''
    : ({ 0: 'major', [-1]: 'minor', [-2]: 'diminished', 1: 'augmented' } as Record<number, string>)[diff] ?? ''
  return `${quality} ${ordinal(t.degree)}`.trim()
}

function ordinal(n: number): string {
  return n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th')
}

const TRIAD_OF = new Map<ChordType, ChordType>([
  [ChordType.SEVEN, ChordType.MAJOR],
  [ChordType.MAJOR_SEVEN, ChordType.MAJOR],
  [ChordType.MINOR_SEVEN, ChordType.MINOR],
  [ChordType.SEVEN_SUS4, ChordType.SUS4],
  [ChordType.SIX, ChordType.MAJOR],
  [ChordType.MINOR_SIX, ChordType.MINOR],
  [ChordType.DIM_SEVEN, ChordType.DIM],
  [ChordType.HALF_DIM, ChordType.DIM],
  [ChordType.MINOR_MAJOR_SEVEN, ChordType.MINOR],
])

/** The simpler chord this one adds notes to, or null for a plain triad. */
function parent(spec: ChordSpec): ChordSpec | null {
  const plain = copy(spec, { bass: null, omit: new Set() })
  if (plain.ext !== Extension.NONE) return copy(plain, { ext: Extension.NONE, ninth: 'NONE', eleventh: 'NONE', thirteenth: 'NONE' })
  const triad = TRIAD_OF.get(plain.type)
  return triad ? copy(plain, { type: triad }) : null
}

/** "C9 = C7 (C E G Bb) + D". */
function builtFrom(spec: ChordSpec, flats: boolean): string | null {
  const p = parent(spec)
  if (p == null) return null
  const plain = copy(spec, { bass: null, omit: new Set() })
  const parentDegrees = new Set(allTones(p).map((t) => t.degree))
  const added = allTones(plain).filter((t) => !parentDegrees.has(t.degree))
  if (added.length === 0) return null
  return `${specName(plain, flats)} = ${specName(p, flats)} (${allTones(p).map((t) => toneName(p, t, flats)).join(' ')}) + ` +
    added.map((t) => toneName(plain, t, flats)).join(' ')
}

function about(spec: ChordSpec, flats: boolean): string[] {
  const r = Transposer.noteName(spec.root, flats)
  const note = (semitones: number) => Transposer.noteName((spec.root + semitones) % 12, flats)
  const out: string[] = []
  const typeText: Record<string, string> = {
    MAJOR: 'A major chord is the root, the major 3rd (4 frets up) and the perfect 5th (7 frets up). The major 3rd gives it its bright, settled sound.',
    MINOR: 'A minor chord is a major chord with the 3rd one fret lower: a minor 3rd. That one note makes it sound darker or sadder.',
    SEVEN: `A dominant 7th is a major chord plus the minor 7th (b7), two frets below the root an octave up. The b7 adds a bluesy pull that wants to resolve, most often to the chord a 5th below: ${r}7 → ${note(5)}.`,
    MAJOR_SEVEN: `A major 7th is a major chord plus the major 7th, just one fret below the root an octave up. Soft and dreamy. Don't confuse it with ${r}7, which has the b7 instead.`,
    MINOR_SEVEN: 'A minor 7th is a minor chord plus the minor 7th (b7). Mellower than a plain minor chord.',
    SUS4: `Suspended 4th: the 3rd is replaced by the perfect 4th, so the chord is neither major nor minor. It sounds unresolved and usually moves back to ${r} or ${r}m.`,
    SUS2: 'Suspended 2nd: the 3rd is replaced by the 2nd, so the chord is neither major nor minor. Open and airy.',
    SEVEN_SUS4: `A 7sus4 is a 7th chord with the 3rd replaced by the 4th. It often comes just before ${r}7.`,
    SIX: `A 6th chord is a major chord with the major 6th added. Sweet and a little old-fashioned. It has the same notes as ${note(9)}m7, with a different note in the bass.`,
    MINOR_SIX: 'A minor 6th is a minor chord with the major 6th added. Moody; a favorite in jazz and Latin music.',
    DIM: 'Diminished: two minor 3rds stacked, so the 5th is a fret lower too (b5). Tense and unstable; it usually leads to the chord a fret up.',
    DIM_SEVEN: 'A diminished 7th stacks minor 3rds all the way: every note is 3 frets from the next. So the same shape works 3 frets up or down, and any of its notes can be called the root.',
    HALF_DIM: 'Half-diminished (m7b5, or ø): a diminished chord plus the minor 7th. Less tense than dim7; the usual ii chord in minor keys.',
    AUG: 'Augmented: two major 3rds stacked, so the 5th is a fret higher (#5). Every note is 4 frets from the next, so the shape repeats every 4 frets. Dreamy and unsettled.',
    MINOR_MAJOR_SEVEN: 'A minor-major 7th is a minor chord with the major 7th. Dark and mysterious: the spy-movie chord.',
    POWER: 'A power chord is just the root and the 5th (often with the root doubled on top). With no 3rd it is neither major nor minor, which is why it sounds clean under distortion.',
  }
  out.push(typeText[spec.type.name])
  switch (spec.ext) {
    case Extension.NINE:
      out.push('The 9 puts the 9th, the 2nd an octave up, on top of the 7th chord. A 9 chord always has a 7th; with no 7th it\'s an add9 chord.')
      break
    case Extension.ELEVEN:
      out.push('An 11 chord stacks the 9th and the 11th (the 4th an octave up) on the 7th chord. Players usually leave out the 3rd, which clashes with the 11th, and often the 9th.')
      break
    case Extension.THIRTEEN:
      out.push('A 13 chord adds the 13th (the 6th an octave up) to the 9 chord. The 11th is left out, and the 9th and 5th are often dropped too.')
      break
    case Extension.ADD9:
      out.push(
        spec.type === ChordType.SIX || spec.type === ChordType.MINOR_SIX
          ? '6/9 adds the 9th (the 2nd an octave up) to the 6th chord, still with no 7th. A bright, open jazz sound.'
          : '"add9" adds just the 9th (the 2nd an octave up), with no 7th. That\'s the difference from a 9 chord, which has a 7th as well. It sounds bright and shimmering.',
      )
      break
    case Extension.ADD11:
      out.push('"add11" adds just the 11th (the 4th an octave up), with no 7th.')
      break
  }
  if (spec.type.alterableFifth) {
    if (spec.fifth === 'FLAT') out.push('b5: the 5th is lowered a fret.')
    else if (spec.fifth === 'SHARP') out.push('#5: the 5th is raised a fret.')
  }
  if (spec.ninth === 'FLAT') out.push('b9: the 9th is lowered a fret, a dark, Spanish-sounding tension on a 7th chord.')
  else if (spec.ninth === 'SHARP') out.push('#9: the 9th is raised a fret, so it rubs against the major 3rd: the bluesy "Hendrix chord" sound (E7#9).')
  if (spec.eleventh === 'SHARP') out.push('#11: the 11th is raised a fret. Unlike a plain 11th it doesn\'t clash with the 3rd.')
  if (spec.thirteenth === 'FLAT') out.push('b13: the 13th is lowered a fret.')
  for (const degree of [...spec.omit].sort((a, b) => a - b)) {
    if (degree === 5) out.push('(no5): the 5th is left out. It adds the least character, so it\'s the first note players drop.')
    else if (degree === 3) out.push('(no3): with no 3rd the chord is neither major nor minor.')
    else out.push(`(no${degree}): the ${ordinal(degree)} is left out.`)
  }
  if (spec.bass != null) {
    const name = bassName(spec, spec.bass, flats)
    const t = allTones(spec).find((x) => (spec.root + pitchOffset(x)) % 12 === spec.bass)
    if (t) {
      const inversion = t.degree === 3 ? 'first inversion' : t.degree === 5 ? 'second inversion' : t.degree === 7 ? 'third inversion' : 'an inversion'
      out.push(`/${name}: ${name}, the chord's ${ordinal(t.degree)}, is the lowest note instead of the root. That makes it the ${inversion}, a smoother step for the bass line.`)
    } else {
      out.push(`/${name}: ${name} isn't in the chord. It's a separate bass note under it, often a step in a walking bass line.`)
    }
  }
  return out
}
