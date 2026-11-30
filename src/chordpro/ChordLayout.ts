import type { Line } from './ChordProParser'

/** A chord placed at column [col] of a chord row. [at] is where it is in the source, see Chord.at. */
export interface PlacedChord {
  readonly col: number
  readonly name: string
  readonly at: number
}

/**
 * One output row of monospace text. Chord rows carry their chords; lyric rows have none.
 * A lyric row's [lyric] gives, for each character, which character of the line's text it shows
 * (-1 for padding put in to make room for chords); null for rows that aren't the line's text.
 */
export interface Row {
  readonly text: string
  readonly chords: readonly PlacedChord[]
  readonly lyric: readonly number[] | null
}

export function row(text: string, chords: readonly PlacedChord[] = [], lyric: readonly number[] | null = null): Row {
  return { text, chords, lyric }
}

/** Marks a beat a chord holds through, in a grid row. */
export const HOLD = '·'

/*
 * Turns a parsed line into chord and lyric rows that fit `columns` characters.
 */

/**
 * [dashes] are characters of the line's text to show a "-" before, as padding that isn't
 * part of the words (see Markup.dashes). [room] is how many columns a chord takes.
 */
export function layout(line: Line, columns: number, dashes: ReadonlySet<number> = new Set(), room: (name: string) => number = (n) => n.length): Row[] {
  const cols = Math.max(columns, 1)
  if (line.grid != null) return layoutGrid(line, cols, gridCell([line]))
  // Which character of the line's text each lyric character is; padding is -1.
  const lyric: string[] = []
  const index: number[] = []
  for (let i = 0; i < line.text.length; i++) {
    if (dashes.has(i) && i > 0) {
      lyric.push('-')
      index.push(-1)
    }
    lyric.push(line.text[i])
    index.push(i)
  }
  if (line.chords.length === 0) {
    if (line.text.length === 0) return [row('')]
    return line.kind === 'TAB' ? hardWrap(line.text, cols) : wrap(lyric.join(''), index, [], [], cols)
  }
  // A chord over a character after a dash moves along with it.
  const columnOf = (offset: number) => {
    let n = 0
    for (const d of dashes) if (d >= 1 && d <= offset) n++
    return offset + n
  }

  // Place chords left to right. When one would overlap the previous chord, push it right
  // and pad the lyric by the same amount so the chord still sits over its syllable.
  // Padding inside a word uses dashes so it still reads as one word ("Beau-ti-ful").
  const placed: PlacedChord[] = []
  let shift = 0
  let nextFree = 0
  for (const chord of line.chords) {
    let col = columnOf(chord.offset) + shift
    if (col < nextFree) {
      const pad = nextFree - col
      if (col < lyric.length) {
        const midWord = col > 0 && lyric[col - 1] !== ' ' && lyric[col] !== ' '
        lyric.splice(col, 0, ...new Array<string>(pad).fill(midWord ? '-' : ' '))
        index.splice(col, 0, ...new Array<number>(pad).fill(-1))
        shift += pad
      }
      col = nextFree
    }
    placed.push({ col, name: chord.name, at: chord.at })
    nextFree = col + Math.max(chord.name.length, room(chord.name)) + 1
  }

  const last = placed[placed.length - 1]
  const width = Math.max(lyric.length, last.col + last.name.length)
  const chordRow: string[] = new Array(width).fill(' ')
  for (const p of placed) for (let k = 0; k < p.name.length; k++) chordRow[p.col + k] = p.name[k]
  return wrap(lyric.join(''), index, chordRow, placed, cols)
}

/** Wraps a chord row and lyric row together, breaking only at lyric spaces that no chord spans. */
function wrap(lyric: string, index: readonly number[], chordRow: readonly string[], chords: readonly PlacedChord[], cols: number): Row[] {
  const width = Math.max(lyric.length, chordRow.length)
  const lyricAt = (i: number) => (i < lyric.length ? lyric[i] : ' ')
  const chordAt = (i: number) => (i < chordRow.length ? chordRow[i] : ' ')
  const splitsChord = (b: number) => chords.some((c) => b >= c.col + 1 && b < c.col + c.name.length)

  const rows: Row[] = []
  let start = 0
  while (start < width) {
    let end: number
    if (width - start <= cols) {
      end = width
    } else {
      end = -1
      for (let b = start + cols; b >= start + 1; b--) {
        if (lyricAt(b) === ' ' && !splitsChord(b)) {
          end = b
          break
        }
      }
      if (end < 0) {
        // One long word: hard break, but keep a chord name in one piece if possible.
        end = start + cols
        const e = end
        const c = chords.find((x) => x.col >= start + 1 && x.col < e && e < x.col + x.name.length)
        if (c) end = c.col
      }
    }

    const segChords = chords.filter((c) => c.col >= start && c.col < end).map((c) => ({ ...c, col: c.col - start }))
    if (segChords.length > 0) {
      rows.push(row(chordRow.slice(start, Math.min(end, chordRow.length)).join('').trimEnd(), segChords))
    }
    const text = start < lyric.length ? lyric.substring(start, Math.min(end, lyric.length)).trimEnd() : ''
    if (text.length > 0 || segChords.length === 0) {
      rows.push(row(text, [], index.slice(Math.min(start, index.length), Math.min(start + text.length, index.length))))
    }

    // The next row starts at the next word, unless a chord sits above the spaces.
    start = end
    while (start < width && lyricAt(start) === ' ' && chordAt(start) === ' ') start++
  }
  return rows
}

/** Width of a chord in grid [lines] shown together: the longest chord name there. */
export function gridCell(lines: readonly Line[]): number {
  let max = 0
  for (const l of lines) for (const c of l.chords) max = Math.max(max, c.name.length)
  return Math.max(max, 1)
}

/**
 * Lays out a grid line compactly: each chord padded to [cell] characters, so chords line up
 * from bar to bar, and each held beat a single [HOLD], all a space apart. Wraps between
 * bars; each row starts and ends with a bar line.
 */
export function layoutGrid(line: Line, columns: number, cell: number): Row[] {
  const grid = line.grid
  if (grid == null) return layout(line, columns)
  const byBeat = new Map<number, (typeof line.chords)[number]>()
  for (const c of line.chords) byBeat.set(c.offset, c)
  const rows: Row[] = []
  let text = ''
  let placed: PlacedChord[] = []
  const endRow = (closing: string) => {
    text += closing
    rows.push(row(text.trimEnd(), placed))
    text = ''
    placed = []
  }

  let beat = 0
  for (const bar of grid.bars) {
    let body = ''
    const chords: PlacedChord[] = []
    if (bar.repeat) {
      // As wide as a bar of one chord and its held beats.
      const inner = cell + 2 * bar.beats
      const chars = new Array(inner).fill(' ')
      chars[Math.floor(inner / 2)] = '%'
      body = chars.join('')
    } else {
      for (let b = beat; b < beat + bar.beats; b++) {
        body += ' '
        const chord = byBeat.get(b)
        if (chord) chords.push({ col: body.length, name: chord.name, at: chord.at })
        body += chord ? chord.name.padEnd(cell) : HOLD
      }
      body += ' '
    }
    if (text.length > 0 && text.length + bar.opening.length + body.length + 1 > columns) endRow('|')
    text += bar.opening
    for (const c of chords) placed.push({ ...c, col: text.length + c.col })
    text += body
    beat += bar.beats
  }
  endRow(grid.closing + (grid.tail.length > 0 ? ` ${grid.tail}` : ''))
  return rows
}

function hardWrap(text: string, cols: number): Row[] {
  const out: Row[] = []
  for (let i = 0; i < text.length; i += cols) out.push(row(text.substring(i, i + cols).trimEnd()))
  return out
}
