import { findAll, matches, replaceAll, toIntOrNull } from '../util/kotlin'
import { chord, type Chord } from './ChordProParser'
import * as ChordNormalizer from './ChordNormalizer'

/**
 * A bar of a chord grid line. [beats] is its length. [opening] is the bar line before it as
 * written (`|`, `||`, `|:`), shown verbatim. A [repeat] bar (`%`) plays the bar before again.
 */
export interface GridBar {
  readonly beats: number
  readonly opening: string
  readonly repeat: boolean
}

export function gridBar(beats: number, opening = '|', repeat = false): GridBar {
  return { beats, opening, repeat }
}

/** The bars of a grid line, its closing bar line, and a repeat count like `x2` after it. */
export interface Grid {
  readonly bars: readonly GridBar[]
  readonly closing: string
  readonly tail: string
}

export function gridBeats(grid: Grid): number {
  return grid.bars.reduce((s, b) => s + b.beats, 0)
}

/** A parsed grid line. Chord offsets count beats from the line's start; [Chord.at] counts characters in it. */
export interface GridLine {
  readonly grid: Grid
  readonly chords: readonly Chord[]
}

/*
 * Chord grids: a line of bars like `| Am . . | G . . |` under a lyric line, or in a
 * `{start_of_grid}` section. A chord starts on its beat, each `.` (or `/`) is one more beat of
 * the chord before, `%` repeats the last bar, and `x2` at the end repeats the line. A bar with
 * fewer beats than the time signature is spread over it, so in 3/4 `| Am |` is a whole bar of
 * Am.
 */

const TOKEN = /:?\|[|.:]?|[^\s|]+/
const TAIL = /\(?[x×]\d+\)?/i
const NO_CHORD = new Set(['N.C.', 'NC', 'N.C'])
const DEFAULT_BEATS = 4

/** True when [line] is a grid line: it starts with a bar line and holds only grid tokens. */
export function isGridLine(line: string): boolean {
  return line.trimStart().startsWith('|') && parse(line, null) != null
}

/** The beats in a bar for a time signature like `3/4` or `6/8`; 4 when there is none. */
export function beatsPerBar(time: string | null): number {
  if (time == null) return DEFAULT_BEATS
  const slash = time.indexOf('/')
  const n = toIntOrNull((slash < 0 ? time : time.substring(0, slash)).trim())
  return n != null && n >= 1 && n <= 32 ? n : DEFAULT_BEATS
}

/** Parses a grid line, or returns null if it holds anything but bars, beats and chords. */
export function parse(line: string, time: string | null): GridLine | null {
  const found = findAll(TOKEN, line)
  const tokens = found.map((m) => m.value)
  if (tokens.length === 0) return null
  const perBar = time != null ? beatsPerBar(time) : null
  const bars: GridBar[] = []
  const chords: Chord[] = []
  let beat = 0
  let opening: string | null = null
  let cells: (string | null)[] = []
  /** Where each cell's chord starts in [line], or -1. */
  let positions: number[] = []
  let tail = ''

  const closeBar = (): boolean => {
    const open = opening
    if (open == null) return true
    if (cells.length === 0) return true
    // A % mixed with other cells isn't a repeat bar.
    if (cells.length > 1 && cells.includes('%')) return false
    if (cells.length === 1 && cells[0] === '%') {
      bars.push(gridBar(bars.at(-1)?.beats ?? perBar ?? 1, open, true))
    } else {
      // Fewer cells than the bar has beats: spread them evenly if they fit, else pad the end.
      const stretch = perBar != null && cells.length < perBar && perBar % cells.length === 0 ? perBar / cells.length : 1
      const length = Math.max(cells.length * stretch, perBar ?? 0)
      cells.forEach((cell, i) => {
        if (cell != null) chords.push(chord(beat + i * stretch, cell, positions[i]))
      })
      bars.push(gridBar(length, open))
    }
    beat += bars[bars.length - 1].beats
    cells = []
    positions = []
    return true
  }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (tail.length > 0) return null
    if (token.includes('|')) {
      if (opening == null && i > 0) return null
      if (!closeBar()) return null
      opening = token
    } else if (opening == null) {
      return null
    } else if (token === '.' || token === '/') {
      cells.push(null)
    } else if (token === '%') {
      cells.push('%')
    } else if (NO_CHORD.has(token)) {
      cells.push('N.C.')
    } else if (matches(TAIL, token) && i === tokens.length - 1) {
      tail = token
    } else if (ChordNormalizer.parse(token) != null) {
      cells.push(token)
    } else {
      return null
    }
    // Only a real chord can be edited in place; N.C. may be spelled NC.
    if (tail.length === 0 && !token.includes('|')) positions.push(cells[cells.length - 1] === token ? found[i].start : -1)
  }
  const closing = cells.length === 0 ? (opening ?? '') : ''
  if (!closeBar()) return null
  if (bars.length === 0) return null
  return { grid: { bars, closing, tail }, chords }
}

/** The source line with each chord token shifted by [shift], spacing and everything else kept. */
export function transposeLine(line: string, shift: (chord: string) => string): string {
  return replaceAll(/[^\s|]+/, line, (m) => (NO_CHORD.has(m) || ChordNormalizer.parse(m) == null ? m : shift(m)))
}
