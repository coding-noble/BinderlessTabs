import { naturalBase } from '../chords/Fretboard'
import { Instrument } from '../chords/Tuning'
import { isLetter, removePrefix, toIntOrNull } from '../util/kotlin'
import * as ChordProParser from './ChordProParser'

/*
 * A song's own chord shapes, as ChordPro `{define: Am base-fret 1 frets x 0 2 2 1 0}` lines.
 * A plain `{define}` is for guitar (ChordPro's default instrument); other instruments use
 * ChordPro's selectors, like `{define-ukulele: C base-fret 1 frets 0 0 0 3}`. Shapes here are
 * absolute frets in diagram order, -1 muted (see Fretboard); in the file they count from the
 * base fret, as ChordPro has it.
 */

/** Reads a define's value, like `Am base-fret 1 frets x 0 2 2 1 0`, with any number of strings. */
export function parse(value: string): [string, number[]] | null {
  const words = value.trim().split(/\s+/)
  const name = words[0]
  if (!name) return null
  const baseAt = words.findIndex((w) => w.toLowerCase() === 'base-fret')
  let base = 1
  if (baseAt >= 0) {
    const n = toIntOrNull(words[baseAt + 1])
    if (n == null) return null
    base = Math.max(1, n)
  }
  const fretsAt = words.findIndex((w) => w.toLowerCase() === 'frets')
  if (fretsAt < 0) return null
  // The frets run until the next keyword, such as `fingers`.
  const frets: number[] = []
  for (const word of words.slice(fretsAt + 1)) {
    if (isLetter(word[0]) && word.length !== 1) break
    const w = word.toLowerCase()
    if (w === 'x' || w === 'n' || word === '-1') frets.push(-1)
    else {
      const n = toIntOrNull(word)
      if (n == null || n < 0) return null
      frets.push(n)
    }
  }
  if (frets.length < 2) return null
  return [name, frets.map((f) => (f > 0 ? f + base - 1 : f))]
}

/**
 * The instrument a define directive is for: `""` for a plain `define`, `"ukulele"` for
 * `define-ukulele`; null if [directive] isn't a define.
 */
export function selector(directive: string): string | null {
  if (directive === 'define') return ''
  if (directive.startsWith('define-')) return removePrefix(directive, 'define-')
  return null
}

/** The directive [instrument]'s shapes are written with: a plain `define` for guitar. */
export function directive(instrument: Instrument): string {
  return instrument === Instrument.GUITAR ? 'define' : `define-${instrument.chordProType}`
}

/** The define's value for chord [name] played as [frets]. */
export function format(name: string, frets: readonly number[]): string {
  const base = naturalBase(frets)
  const relative = frets.map((f) => (f < 0 ? 'x' : f === 0 ? '0' : (f - base + 1).toString())).join(' ')
  return `${name} base-fret ${base} frets ${relative}`
}

/**
 * [source] with chord [name] defined as [frets] on [instrument]: its existing define is
 * replaced in place, else one goes in below the directives at the top. Null [frets] removes
 * the define. Other instruments' defines are left alone.
 */
export function set(source: string, name: string, frets: readonly number[] | null, instrument: Instrument = Instrument.GUITAR): string {
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const lines = source.split(newline)
  const line = frets != null ? `{${directive(instrument)}: ${format(name, frets)}}` : null
  const ours = (l: string) => definedName(l, instrument) === name
  const existing = lines.findIndex(ours)
  if (existing >= 0) {
    if (line == null) lines.splice(existing, 1)
    else lines[existing] = line
    // A song can define a chord twice; only the last one would count.
    for (let i = lines.length - 1; i >= 0; i--) if (i !== existing && ours(lines[i])) lines.splice(i, 1)
    return lines.join(newline)
  }
  if (line == null) return source
  // After the title, artist, key and the like, so the song's own lines still come first in the editor.
  let at = 0
  while (at < lines.length && isHeader(lines[at])) at++
  lines.splice(at, 0, line)
  return lines.join(newline)
}

const NOT_HEADERS = new Set(['comment', 'c', 'comment_italic', 'ci', 'highlight', 'comment_box', 'cb', 'chorus', 'repeat'])

/** A directive that isn't part of the song's text (a section start or a comment is). */
function isHeader(line: string): boolean {
  const name = ChordProParser.directive(line.trim())?.[0]
  if (name == null) return false
  return !name.startsWith('start_of_') && !NOT_HEADERS.has(name)
}

/** The chord a define line for [instrument] is for (`define-guitar` counts as guitar), or null if [line] isn't one. */
function definedName(line: string, instrument: Instrument): string | null {
  const d = ChordProParser.directive(line.trim())
  if (d == null) return null
  const sel = selector(d[0])
  if (sel == null) return null
  const forInstrument = sel === instrument.chordProType || (sel.length === 0 && instrument === Instrument.GUITAR)
  if (!forInstrument) return null
  const value = d[1].trim()
  const space = value.indexOf(' ')
  return (space < 0 ? value : value.substring(0, space)) || null
}

/**
 * [frets] moved [semitones] along the neck, for the same shape in another key. Open strings
 * move too, so a shape that would go below the nut goes up an octave instead, and one
 * that can come down an octave does.
 */
export function shift(frets: readonly number[], semitones: number): number[] {
  const sounding = frets.filter((f) => f >= 0)
  if (sounding.length === 0) return [...frets]
  const lowest = Math.min(...sounding)
  let by = semitones
  while (lowest + by < 0) by += 12
  while (lowest + by >= 12) by -= 12
  return frets.map((f) => (f < 0 ? -1 : f + by))
}
