import { matches, removePrefix } from '../util/kotlin'

/** A chord split into parts: `D/F#` is root `D`, suffix empty, bass `F#`. Accidentals are ASCII. */
export interface ChordName {
  readonly root: string
  readonly suffix: string
  readonly bass: string | null
}

export function chordName(root: string, suffix: string, bass: string | null): ChordName {
  return { root, suffix, bass }
}

export function isMinor(c: ChordName): boolean {
  return c.suffix.startsWith('m') && !c.suffix.startsWith('maj')
}

export function chordNameToString(c: ChordName): string {
  return c.root + c.suffix + (c.bass != null ? `/${c.bass}` : '')
}

const NOTE = /[A-G][#b]?/

/**
 * Characters and words a chord suffix may be built from. Anything else means the bracket
 * holds a word, not a chord ("Bridge" would otherwise read as B + "ridge").
 */
const SUFFIX = /(?:maj|Maj|min|dim|aug|sus|add|no|omit|alt|m|M|o|[0-9]|[#b+\-°øΔ△^(),./])*/

/** Splits [name] into root, suffix, and bass, or returns null if it isn't a chord. */
export function parse(name: string): ChordName | null {
  const s = name.trim().replaceAll('♯', '#').replaceAll('♭', 'b')
  if (s.length === 0 || s[0] < 'A' || s[0] > 'G') return null
  const rootLen = s.length > 1 && (s[1] === '#' || s[1] === 'b') ? 2 : 1
  const root = s.substring(0, rootLen)
  let rest = s.substring(rootLen)

  let bass: string | null = null
  const slash = rest.lastIndexOf('/')
  if (slash >= 0 && matches(NOTE, rest.substring(slash + 1))) {
    bass = rest.substring(slash + 1)
    rest = rest.substring(0, slash)
  }
  if (!matches(SUFFIX, rest)) return null
  return chordName(root, rest, bass)
}

/** Spellings that still differ from chords-db after [canonicalSuffix]'s symbol rewrites. */
const SUFFIX_ALIASES: Record<string, string> = {
  '': 'major', maj: 'major', m: 'minor',
  '7#5': 'aug7', '9#5': 'aug9', augmaj7: 'maj7#5', mb5: 'dim',
  '7sus': '7sus4', '2': 'sus2', add2: 'add9', madd2: 'madd9', add4: 'add11',
  '6/9': '69', '6add9': '69', 'm6/9': 'm69', '7alt': 'alt',
}

/**
 * Rewrites a chord suffix into chords-db's spelling: `M7`, `Δ7`, `maj7` → `maj7`;
 * `-`, `min`, `m` → `minor`; `°7` → `dim7`; `ø` → `m7b5`; `7+5` → `aug7`; and so on.
 * Parentheses are dropped, so `m(maj7)` and `7(b9)` work too. Unknown suffixes pass through.
 */
export function canonicalSuffix(suffix: string): string {
  let s = suffix.replaceAll('(', '').replaceAll(')', '').replaceAll(' ', '')
  // A bare triangle means a major seventh, not a major triad.
  if (s === 'Δ' || s === '△' || s === '^') return 'maj7'
  s = s.replaceAll('Δ', 'maj').replaceAll('△', 'maj').replaceAll('^', 'maj').replaceAll('Maj', 'maj')
  if (s.startsWith('ø')) s = 'm7b5' + removePrefix(s.substring(1), '7')
  s = s.replaceAll('°', 'dim')
  if (s.startsWith('o') && !s.startsWith('omit')) s = 'dim' + s.substring(1)
  // A leading + or - is a quality (aug, minor); anywhere else it alters a degree (#, b).
  if (s.startsWith('+')) s = 'aug' + s.substring(1)
  if (s.startsWith('-')) s = 'm' + s.substring(1)
  if (s.startsWith('min')) s = 'm' + s.substring(3)
  if (s.startsWith('mM')) s = 'mmaj' + s.substring(2)
  if (s.startsWith('M')) s = 'maj' + s.substring(1)
  s = s.replaceAll('+', '#').replaceAll('-', 'b')
  return Object.hasOwn(SUFFIX_ALIASES, s) ? SUFFIX_ALIASES[s] : s
}
