import type { Line, Song } from './ChordProParser'
import * as SimpleChords from './SimpleChords'

/** What the text viewer leaves out of a song. All off shows the song as written. */
export interface ViewOptions {
  readonly hideChords: boolean
  readonly hideComments: boolean
  readonly hideLabels: boolean
  /** Joins the lines of each section into one flowing paragraph. */
  readonly continuous: boolean
  /** Chords cut down to their triads, see SimpleChords. */
  readonly simpleChords: boolean
}

export const DEFAULT_VIEW_OPTIONS: ViewOptions = { hideChords: false, hideComments: false, hideLabels: false, continuous: false, simpleChords: false }

const commentKinds = new Set(['COMMENT', 'NOTE', 'NOTATION'])

/**
 * Applies [options] to a parsed song. Works on the parsed lines, so the chord layout still
 * places every kept chord correctly.
 */
export function apply(song: Song, options: ViewOptions): Song {
  if (!options.hideChords && !options.hideComments && !options.hideLabels && !options.continuous && !options.simpleChords) return song
  let lines: Line[] = []
  for (const line of song.lines) {
    if (commentKinds.has(line.kind) && options.hideComments) continue
    if (line.kind === 'LABEL' && options.hideLabels) continue
    // Tabs are for players too.
    if ((line.kind === 'TAB' || line.kind === 'GRID') && options.hideChords) continue
    if (options.hideChords && line.chords.length > 0) {
      // A chord-only line (an intro, a turnaround) goes away entirely.
      if (line.text.trim().length > 0) lines.push({ ...line, chords: [] })
      continue
    }
    if (options.simpleChords && line.chords.length > 0) {
      lines.push({ ...line, chords: line.chords.map((c) => ({ ...c, name: SimpleChords.simplify(c.name) })) })
      continue
    }
    lines.push(line)
  }
  if (options.continuous) lines = join(lines)
  return { ...song, lines: tidyBlanks(lines) }
}

const isBlank = (l: Line) => l.kind === 'LYRICS' && l.text.trim().length === 0 && l.chords.length === 0

/** A lyric line that can flow into the next: it has words, not just chords. */
const joinable = (l: Line) => l.kind === 'LYRICS' && l.text.trim().length > 0

/** Joins runs of lyric lines with a space; blank lines, labels and comments still break them. */
function join(lines: Line[]): Line[] {
  const out: Line[] = []
  for (const line of lines) {
    const last = out[out.length - 1]
    if (last && joinable(last) && joinable(line) && last.chorus === line.chorus) out[out.length - 1] = joinPair(last, line)
    else out.push(line)
  }
  return out
}

function joinPair(a: Line, b: Line): Line {
  // A chord after the last word sits on the space, so pad the text out to it.
  const trimmed = a.text.trimEnd()
  const end = Math.max(trimmed.length, a.chords.reduce((m, c) => Math.max(m, c.offset), 0))
  const head = trimmed.padEnd(end) + ' '
  const lead = b.text.length - b.text.trimStart().length
  const moved = b.chords.map((c) => ({ ...c, offset: head.length + Math.max(c.offset - lead, 0) }))
  const shift = head.length - lead
  const marks = [
    ...a.marks.filter((m) => m.start < end),
    ...b.marks.map((m) => ({ ...m, start: Math.max(m.start + shift, head.length), end: m.end + shift })).filter((m) => m.end > m.start),
  ]
  return { kind: 'LYRICS', text: head + b.text.trimStart(), chords: [...a.chords, ...moved], chorus: a.chorus, grid: null, marks }
}

/** Hiding lines can leave blank lines in a row, or at the start and end; keeps one between sections. */
function tidyBlanks(lines: Line[]): Line[] {
  const out: Line[] = []
  for (const line of lines) {
    if (isBlank(line) && (out.length === 0 || isBlank(out[out.length - 1]))) continue
    out.push(line)
  }
  while (out.length > 0 && isBlank(out[out.length - 1])) out.pop()
  return out
}
