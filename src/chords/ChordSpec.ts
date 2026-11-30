import * as ChordNormalizer from '../chordpro/ChordNormalizer'
import * as Transposer from '../chordpro/Transposer'
import { f32, mod } from '../util/kotlin'

/**
 * A chord tone: its [degree] (1, 3, 5, 7, 9, 11, 13; 2 and 4 in sus chords, 6 in sixth chords)
 * and how many [semitones] it sits above the root.
 */
export interface Tone {
  readonly degree: number
  readonly semitones: number
}

export function tone(degree: number, semitones: number): Tone {
  return { degree, semitones }
}

/** Semitones of each degree in a major scale (the 7th is the major seventh). */
export const NATURAL: Readonly<Record<number, number>> = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11, 9: 14, 11: 17, 13: 21 }

export function pitchOffset(t: Tone): number {
  return t.semitones % 12
}

/** "R", "b3", "5", "bb7", "#11", … */
export function toneLabel(t: Tone): string {
  if (t.degree === 1) return 'R'
  const d = t.semitones - NATURAL[t.degree]
  const accidental = d === -2 ? 'bb' : d === -1 ? 'b' : d === 1 ? '#' : ''
  return accidental + t.degree
}

function hasTone(tones: readonly Tone[], t: Tone): boolean {
  return tones.some((x) => x.degree === t.degree && x.semitones === t.semitones)
}

/** The extensions a type can take: none, 9/11/13 on seventh chords, add9/add11 on triads. */
export class Extension {
  readonly name: string
  readonly label: string
  readonly tones: readonly Tone[]
  readonly cost: number
  private constructor(name: string, label: string, tones: readonly Tone[], cost: number) {
    this.name = name
    this.label = label
    this.tones = tones
    this.cost = cost
  }
  static readonly NONE = new Extension('NONE', '', [], 0)
  static readonly NINE = new Extension('NINE', '9', [tone(9, 14)], 1)
  static readonly ELEVEN = new Extension('ELEVEN', '11', [tone(9, 14), tone(11, 17)], 2)
  static readonly THIRTEEN = new Extension('THIRTEEN', '13', [tone(9, 14), tone(13, 21)], 2)
  static readonly ADD9 = new Extension('ADD9', 'add9', [tone(9, 14)], 1.5)
  static readonly ADD11 = new Extension('ADD11', 'add11', [tone(11, 17)], 2)
  static readonly entries = [Extension.NONE, Extension.NINE, Extension.ELEVEN, Extension.THIRTEEN, Extension.ADD9, Extension.ADD11] as const
}

const triad = (third: number, fifth: number) => [tone(1, 0), tone(3, third), tone(5, fifth)]
const seventh = (third: number, fifth: number, sev: number) => [...triad(third, fifth), tone(7, sev)]
const SEVENTH_EXTENSIONS = [Extension.NONE, Extension.NINE, Extension.ELEVEN, Extension.THIRTEEN]
const TRIAD_EXTENSIONS = [Extension.NONE, Extension.ADD9, Extension.ADD11]

/** The chord qualities of the builder's Type list. [cost] ranks names when a set of notes fits several. */
export class ChordType {
  readonly name: string
  readonly label: string
  readonly symbol: string
  readonly cost: number
  readonly tones: readonly Tone[]
  readonly extensions: readonly Extension[]
  private constructor(name: string, label: string, symbol: string, cost: number, tones: readonly Tone[], extensions: readonly Extension[]) {
    this.name = name
    this.label = label
    this.symbol = symbol
    this.cost = cost
    this.tones = tones
    this.extensions = extensions
  }

  static readonly MAJOR = new ChordType('MAJOR', 'Major', '', 0, triad(4, 7), TRIAD_EXTENSIONS)
  static readonly MINOR = new ChordType('MINOR', 'Minor', 'm', 0, triad(3, 7), TRIAD_EXTENSIONS)
  static readonly SEVEN = new ChordType('SEVEN', '7', '7', 1, seventh(4, 7, 10), SEVENTH_EXTENSIONS)
  static readonly MAJOR_SEVEN = new ChordType('MAJOR_SEVEN', 'maj7', 'maj7', 1.2, seventh(4, 7, 11), SEVENTH_EXTENSIONS)
  static readonly MINOR_SEVEN = new ChordType('MINOR_SEVEN', 'm7', 'm7', 1, seventh(3, 7, 10), SEVENTH_EXTENSIONS)
  static readonly SUS4 = new ChordType('SUS4', 'sus4', 'sus4', 1.5, [tone(1, 0), tone(4, 5), tone(5, 7)], [Extension.NONE, Extension.ADD9])
  static readonly SUS2 = new ChordType('SUS2', 'sus2', 'sus2', 1.6, [tone(1, 0), tone(2, 2), tone(5, 7)], [Extension.NONE])
  static readonly SEVEN_SUS4 = new ChordType('SEVEN_SUS4', '7sus4', '7sus4', 2, [tone(1, 0), tone(4, 5), tone(5, 7), tone(7, 10)], SEVENTH_EXTENSIONS)
  static readonly SIX = new ChordType('SIX', '6', '6', 1.8, [tone(1, 0), tone(3, 4), tone(5, 7), tone(6, 9)], [Extension.NONE, Extension.ADD9])
  static readonly MINOR_SIX = new ChordType('MINOR_SIX', 'm6', 'm6', 2, [tone(1, 0), tone(3, 3), tone(5, 7), tone(6, 9)], [Extension.NONE, Extension.ADD9])
  static readonly DIM = new ChordType('DIM', 'dim', 'dim', 2, triad(3, 6), [Extension.NONE])
  static readonly DIM_SEVEN = new ChordType('DIM_SEVEN', 'dim7', 'dim7', 2, seventh(3, 6, 9), [Extension.NONE])
  static readonly HALF_DIM = new ChordType('HALF_DIM', 'm7b5', 'm7b5', 1.8, seventh(3, 6, 10), [Extension.NONE, Extension.NINE, Extension.ELEVEN])
  static readonly AUG = new ChordType('AUG', 'aug', 'aug', 2, triad(4, 8), [Extension.NONE])
  static readonly MINOR_MAJOR_SEVEN = new ChordType('MINOR_MAJOR_SEVEN', 'm(maj7)', 'm(maj7)', 2.5, seventh(3, 7, 11), SEVENTH_EXTENSIONS)
  static readonly POWER = new ChordType('POWER', '5', '5', 0.5, [tone(1, 0), tone(5, 7)], [Extension.NONE])

  static readonly entries: readonly ChordType[] = [
    ChordType.MAJOR, ChordType.MINOR, ChordType.SEVEN, ChordType.MAJOR_SEVEN, ChordType.MINOR_SEVEN, ChordType.SUS4,
    ChordType.SUS2, ChordType.SEVEN_SUS4, ChordType.SIX, ChordType.MINOR_SIX, ChordType.DIM, ChordType.DIM_SEVEN,
    ChordType.HALF_DIM, ChordType.AUG, ChordType.MINOR_MAJOR_SEVEN, ChordType.POWER,
  ]

  get hasSeventh(): boolean {
    return this.tones.some((t) => t.degree === 7)
  }

  /** Whether the fifth can be flattened or sharpened (it isn't already altered). */
  get alterableFifth(): boolean {
    return this !== ChordType.POWER && hasTone(this.tones, tone(5, 7))
  }

  /** The symbol with [ext]: `7` + 9 → `9`, `maj7` + 9 → `maj9`, `6` + add9 → `6/9`. */
  symbolWith(ext: Extension): string {
    if (ext === Extension.NONE) return this.symbol
    if (ext === Extension.ADD9 || ext === Extension.ADD11) {
      return ext === Extension.ADD9 && (this === ChordType.SIX || this === ChordType.MINOR_SIX) ? `${this.symbol}/9` : this.symbol + ext.label
    }
    return this.symbol.replace('7', ext.label)
  }
}

export type Alter = 'NONE' | 'FLAT' | 'SHARP'
export const ALTERS: readonly Alter[] = ['NONE', 'FLAT', 'SHARP']

/**
 * A chord as the builder describes it: root and bass are pitch classes (0 = C), the rest is
 * Guitar Pro's naming: type, extension, altered 5th/9th/11th/13th, and omitted degrees.
 */
export interface ChordSpec {
  readonly root: number
  readonly type: ChordType
  readonly ext: Extension
  readonly fifth: Alter
  readonly ninth: Alter
  readonly eleventh: Alter
  readonly thirteenth: Alter
  readonly omit: ReadonlySet<number>
  readonly bass: number | null
}

export function chordSpec(root: number, more: Partial<Omit<ChordSpec, 'root'>> = {}): ChordSpec {
  return {
    root,
    type: more.type ?? ChordType.MAJOR,
    ext: more.ext ?? Extension.NONE,
    fifth: more.fifth ?? 'NONE',
    ninth: more.ninth ?? 'NONE',
    eleventh: more.eleventh ?? 'NONE',
    thirteenth: more.thirteenth ?? 'NONE',
    omit: more.omit ?? new Set(),
    bass: more.bass === undefined ? null : more.bass,
  }
}

export function copy(s: ChordSpec, changes: Partial<ChordSpec>): ChordSpec {
  return { ...s, ...changes }
}

/** A string that is equal for equal specs, for caches and `distinct`. */
export function specKey(s: ChordSpec): string {
  return `${s.root}|${s.type.name}|${s.ext.name}|${s.fifth}|${s.ninth}|${s.eleventh}|${s.thirteenth}|${[...s.omit].sort((a, b) => a - b).join(',')}|${s.bass ?? ''}`
}

export function specEquals(a: ChordSpec, b: ChordSpec): boolean {
  return specKey(a) === specKey(b)
}

/** Every tone of the chord, omitted ones included, lowest first. */
export function allTones(s: ChordSpec): Tone[] {
  const tones = [...s.type.tones, ...s.ext.tones]
  const alter = (degree: number, semitones: number) => {
    const i = tones.findIndex((t) => t.degree === degree)
    if (i >= 0) tones[i] = tone(degree, semitones)
    else tones.push(tone(degree, semitones))
  }
  if (s.fifth === 'FLAT') alter(5, 6)
  else if (s.fifth === 'SHARP') alter(5, 8)
  if (s.ninth === 'FLAT') alter(9, 13)
  else if (s.ninth === 'SHARP') alter(9, 15)
  if (s.eleventh === 'SHARP') alter(11, 18)
  if (s.thirteenth === 'FLAT') alter(13, 20)
  return tones.map((t, i) => ({ t, i })).sort((a, b) => a.t.semitones - b.t.semitones || a.i - b.i).map((x) => x.t)
}

/**
 * This chord with whatever its type can't take dropped: an extension it doesn't offer,
 * alterations of a fifth that is already altered, omissions of tones it doesn't have.
 */
export function normalized(spec: ChordSpec): ChordSpec {
  let s = spec
  if (!s.type.extensions.includes(s.ext)) s = copy(s, { ext: Extension.NONE })
  if (!s.type.alterableFifth) s = copy(s, { fifth: 'NONE' })
  if (s.type === ChordType.POWER) s = copy(s, { ninth: 'NONE', eleventh: 'NONE', thirteenth: 'NONE' })
  const degrees = allTones(s).map((t) => t.degree)
  const omit = new Set([...s.omit].filter((d) => d !== 1 && degrees.includes(d)))
  // Leave at least two notes sounding.
  return copy(s, { omit: degrees.length - omit.size >= 2 ? omit : new Set() })
}

/** The tones that sound. */
export function tones(s: ChordSpec): Tone[] {
  return allTones(s).filter((t) => !s.omit.has(t.degree))
}

/** Pitch classes of the sounding tones. */
export function pitchClasses(s: ChordSpec): Set<number> {
  return new Set(tones(s).map((t) => (s.root + pitchOffset(t)) % 12))
}

/** A chord rich enough that leaving out its 5th (or the 9th of an 11 or 13) goes without saying. */
function rich(s: ChordSpec): boolean {
  return s.type.hasSeventh || s.type === ChordType.SIX || s.type === ChordType.MINOR_SIX || s.ext !== Extension.NONE
}

/**
 * Tones a fingering may leave out: the 5th of a rich chord, the 9th of an 11 or 13 chord,
 * and the 3rd of an 11 chord, as guitarists usually do.
 */
export function optionalDegrees(s: ChordSpec): Set<number> {
  const out = new Set<number>()
  if (rich(s) && hasTone(tones(s), tone(5, 7))) out.add(5)
  if (s.ext === Extension.ELEVEN || s.ext === Extension.THIRTEEN) out.add(9)
  if (s.ext === Extension.ELEVEN) out.add(3)
  return out
}

/** The chord symbol after the root, e.g. `m7`, `7b9`, `(no5)`, without the bass. */
export function suffix(s: ChordSpec): string {
  const symbol = s.type.symbolWith(s.ext)
  const alterations = [
    s.fifth === 'FLAT' ? 'b5' : s.fifth === 'SHARP' ? '#5' : null,
    s.ninth === 'FLAT' ? 'b9' : s.ninth === 'SHARP' ? '#9' : null,
    s.eleventh === 'SHARP' ? '#11' : null,
    s.thirteenth === 'FLAT' ? 'b13' : null,
  ].filter((a): a is string => a != null)
  // `7b9` reads fine; after a triad or `sus4` the alterations go in parentheses.
  const last = symbol[symbol.length - 1]
  const direct = last !== undefined && /\d/.test(last) && !symbol.includes('sus') && !symbol.includes('add') && !symbol.includes('/')
  const altered = alterations.length === 0 ? symbol : direct ? symbol + alterations.join('') : `${symbol}(${alterations.join(',')})`
  const r = rich(s)
  const omitted = [...s.omit].sort((a, b) => a - b).filter((d) => !(r && (d === 5 || d === 9 || (d === 3 && s.ext === Extension.ELEVEN))))
  return altered + omitted.map((d) => `(no${d})`).join('')
}

/** The full name, e.g. `F#m7` or `D/F#`, spelled with flats if [flats]. */
export function specName(s: ChordSpec, flats: boolean): string {
  return Transposer.noteName(s.root, flats) + suffix(s) + (s.bass != null ? '/' + bassName(s, s.bass, flats) : '')
}

/** The note name of [t], spelled from the root: the 3rd of `Ab` is `C`, of `E` is `G#`. */
export function toneName(s: ChordSpec, t: Tone, flats: boolean): string {
  return spell(Transposer.noteName(s.root, flats), t)
}

/** A bass note spelled as the chord tone it is, if it is one. */
export function bassName(s: ChordSpec, pc: number, flats: boolean): string {
  const t = allTones(s).find((x) => (s.root + pitchOffset(x)) % 12 === pc)
  return t ? toneName(s, t, flats) : Transposer.noteName(pc, flats)
}

// ---- ChordTheory: names, parses and recognizes chords ----

const LETTERS = 'CDEFGAB'
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11]

/** Spells [t] above [rootName] with the right letter, unless that needs a double accidental. */
export function spell(rootName: string, t: Tone): string {
  const letter = (LETTERS.indexOf(rootName[0]) + t.degree - 1) % 7
  const pc = (Transposer.pitchClass(rootName) + t.semitones) % 12
  let accidental = mod(pc - LETTER_PC[letter], 12)
  if (accidental > 6) accidental -= 12
  const name = LETTERS[letter]
  switch (accidental) {
    case 0: return name
    case 1: return name + '#'
    case -1: return name + 'b'
    default: return Transposer.noteName(pc, accidental < 0)
  }
}

interface Entry {
  spec: ChordSpec
  cost: number
}

let catalog: { byMask: Map<number, Entry>; bySuffix: Map<string, ChordSpec> } | null = null

function buildCatalog() {
  if (catalog) return catalog
  const masks = new Map<number, Entry>()
  const names = new Map<string, Entry>()
  for (const type of ChordType.entries) for (const ext of type.extensions) {
    const fifths: readonly Alter[] = type.alterableFifth ? ALTERS : ['NONE']
    const ninths: readonly Alter[] = type === ChordType.POWER || ext === Extension.NINE ? ['NONE'] : ALTERS
    const elevenths: readonly Alter[] = type === ChordType.POWER || ext === Extension.ELEVEN || ext === Extension.ADD11 ? ['NONE'] : ['NONE', 'SHARP']
    const thirteenths: readonly Alter[] = type === ChordType.POWER || ext === Extension.THIRTEEN ? ['NONE'] : ['NONE', 'FLAT']
    for (const fifth of fifths) for (const ninth of ninths) for (const eleventh of elevenths) for (const thirteenth of thirteenths) {
      if (ninth === 'FLAT' && ext === Extension.ADD9) continue
      if (ninth === 'SHARP' && (ext === Extension.ADD9 || hasTone(type.tones, tone(3, 3)))) continue
      if (eleventh === 'SHARP' && fifth === 'FLAT') continue
      if (thirteenth === 'FLAT' && fifth === 'SHARP') continue
      const altered = [fifth, ninth, eleventh, thirteenth].filter((a) => a !== 'NONE').length
      if (altered > 2) continue
      const spec = chordSpec(0, { type, ext, fifth, ninth, eleventh, thirteenth })
      const cost = f32(f32(f32(type.cost) + f32(ext.cost)) + f32(altered * f32(2.5)))
      // Also every way of leaving out the optional tones, and the bare 5th of a triad.
      const opt = optionalDegrees(spec)
      const optional = [...opt]
      if (hasTone(tones(spec), tone(5, 7)) && type !== ChordType.POWER && !opt.has(5)) optional.push(5)
      for (let subset = 0; subset < 1 << optional.length; subset++) {
        const omit = new Set(optional.filter((_, i) => (subset & (1 << i)) !== 0))
        const variant = copy(spec, { omit })
        let extra = 0
        for (const d of omit) extra += opt.has(d) ? 0.5 : 3.0
        const variantCost = f32(cost + f32(extra))
        const mask = tones(variant).reduce((m, t) => m | (1 << pitchOffset(t)), 0)
        const m = masks.get(mask)
        if (m == null || m.cost > variantCost) masks.set(mask, { spec: variant, cost: variantCost })
        const key = ChordNormalizer.canonicalSuffix(suffix(variant))
        const n = names.get(key)
        if (n == null || n.cost > variantCost) names.set(key, { spec: variant, cost: variantCost })
      }
    }
  }
  const bySuffix = new Map<string, ChordSpec>()
  for (const [k, v] of names) bySuffix.set(k, v.spec)
  catalog = { byMask: masks, bySuffix }
  return catalog
}

/** Suffixes players write differently from the builder. */
const THEORY_SUFFIX_ALIASES: Record<string, string> = { sus: 'sus4', '7sus': '7sus4' }

/** Reads a typed chord name like `Bbmaj7` or `D/F#`, or null if the builder can't make it. */
export function parseChord(name: string): ChordSpec | null {
  const chord = ChordNormalizer.parse(name)
  if (chord == null) return null
  let canonical = ChordNormalizer.canonicalSuffix(chord.suffix)
  canonical = THEORY_SUFFIX_ALIASES[canonical] ?? canonical
  const spec = buildCatalog().bySuffix.get(canonical)
  if (spec == null) return null
  const root = Transposer.pitchClass(chord.root)
  const b = chord.bass != null ? Transposer.pitchClass(chord.bass) : null
  return copy(spec, { root, bass: b != null && b !== root ? b : null })
}

function maskOf(pcs: Iterable<number>, root: number): number {
  let m = 0
  for (const pc of pcs) m |= 1 << mod(pc - root, 12)
  return m
}

/**
 * Names the chord made of [pcs] with [bass] lowest, best guess first: `Am7` before `C6/A`.
 * A root on the bass is preferred, then a bass from the chord (`D/F#`), then any bass (`C/D`).
 * Names more than [within] worse than the best are left out. Empty if nothing fits.
 */
export function identify(pcs: ReadonlySet<number>, bass: number, within = Number.MAX_VALUE): ChordSpec[] {
  const { byMask } = buildCatalog()
  const found: [ChordSpec, number][] = []
  // A Java HashSet of small Ints iterates in ascending order.
  const roots = [...pcs].sort((a, b) => a - b)
  for (const root of roots) {
    const e = byMask.get(maskOf(roots, root))
    if (e) found.push([copy(e.spec, { root, bass: bass !== root ? bass : null }), f32(e.cost + (root === bass ? 0 : 1.5))])
    if (root !== bass) {
      const e2 = byMask.get(maskOf(roots.filter((pc) => pc !== bass), root))
      if (e2) found.push([copy(e2.spec, { root, bass }), f32(e2.cost + 3)])
    }
  }
  const sorted = found.map((f, i) => ({ f, i })).sort((a, b) => a.f[1] - b.f[1] || a.i - b.i).map((x) => x.f)
  const limit = (sorted[0]?.[1] ?? 0) + within
  const out: ChordSpec[] = []
  const seen = new Set<string>()
  for (const [spec, cost] of sorted) {
    if (cost > limit) continue
    const k = specKey(spec)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(spec)
  }
  return out
}
