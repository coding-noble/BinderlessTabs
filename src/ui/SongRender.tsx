import type { ReactNode } from 'react'
import * as ChordLayout from '../chordpro/ChordLayout'
import type { PlacedChord } from '../chordpro/ChordLayout'
import type { LineKind, Song } from '../chordpro/ChordProParser'
import * as Markup from '../chordpro/Markup'
import type { TextMark } from '../chordpro/Markup'
import type { TempoNote } from '../chordpro/TempoNote'

/** One screen row of a laid-out song. */
export interface SongRow {
  readonly text: string
  readonly kind: LineKind | 'TEMPO'
  readonly chords: readonly PlacedChord[]
  readonly chorus: boolean
  readonly marks: readonly TextMark[]
  /** Which line of the song it came from, so a page never splits a chord row from its lyric. */
  readonly line: number
  readonly blank: boolean
}

const NOTE_SYMBOLS: Record<string, string> = {
  WHOLE: '𝅝', DOTTED_HALF: '𝅗𝅥.', HALF: '𝅗𝅥', DOTTED_QUARTER: '♩.', QUARTER: '♩', DOTTED_EIGHTH: '♪.', EIGHTH: '♪', SIXTEENTH: '𝅘𝅥𝅯',
}

function tempoText(song: Song): string | null {
  const time = song.time?.trim() || null
  const tempo = song.tempo?.trim() || null
  if (time == null && tempo == null) return null
  const parts: string[] = []
  if (time) parts.push(time)
  if (tempo) parts.push(/^\d/.test(tempo) ? `${NOTE_SYMBOLS[(song.tempoNote as TempoNote | null)?.name ?? 'QUARTER']} = ${tempo}` : tempo)
  return parts.join('   ')
}

/**
 * Lays [song] out in rows of at most [columns] characters ([chorusColumns] in a chorus, which
 * has a bar down its side). Grid lines in a row share one chord width so their bars line up.
 */
export function layoutSong(song: Song, columns: number, chorusColumns: number): SongRow[] {
  const rows: SongRow[] = []
  const tempo = tempoText(song)
  if (tempo) {
    rows.push({ text: tempo, kind: 'TEMPO', chords: [], chorus: false, marks: [], line: -1, blank: false })
    const first = song.lines[0]
    if (!(first && first.kind === 'LYRICS' && first.text.trim() === '' && first.chords.length === 0)) {
      rows.push({ text: '', kind: 'LYRICS', chords: [], chorus: false, marks: [], line: -1, blank: true })
    }
  }
  const gridCells = new Map<number, number>()
  for (let run = 0; run < song.lines.length; ) {
    if (song.lines[run].grid == null) {
      run++
      continue
    }
    let end = run
    while (end < song.lines.length && song.lines[end].grid != null) end++
    const cell = ChordLayout.gridCell(song.lines.slice(run, end))
    for (let i = run; i < end; i++) gridCells.set(i, cell)
    run = end
  }
  song.lines.forEach((line, index) => {
    const width = line.chorus ? chorusColumns : columns
    // Notes and notation get a space on each side, inside their background or box.
    const padded = line.kind === 'NOTE' || line.kind === 'NOTATION'
    const cell = gridCells.get(index)
    const laid = cell != null ? ChordLayout.layoutGrid(line, width, cell) : ChordLayout.layout(line, padded ? width - 2 : width, Markup.dashes(line.marks))
    for (const r of laid) {
      const marks = r.lyric != null && line.marks.length > 0 ? Markup.rowMarks(r.lyric, line.marks) : []
      rows.push({
        text: r.text,
        kind: line.kind,
        chords: r.chords,
        chorus: line.chorus,
        marks,
        line: index,
        blank: r.text.trim().length === 0 && r.chords.length === 0,
      })
    }
  })
  return rows
}

const hex = (c: number) => '#' + (c & 0xffffff).toString(16).padStart(6, '0')

function markStyle(m: TextMark): React.CSSProperties {
  switch (m.kind) {
    case 'HIGHLIGHT':
      return { background: `color-mix(in srgb, ${hex(m.color)} 55%, transparent)`, borderRadius: 2 }
    case 'COLOR':
      return { color: hex(m.color) }
    case 'BOLD':
      return { fontWeight: 700 }
    case 'ITALIC':
      return { fontStyle: 'italic' }
    case 'UNDERLINE':
      return { textDecoration: 'underline', textDecorationColor: m.color === Markup.TEXT_COLOR ? undefined : hex(m.color) }
    case 'STRIKE':
      return { textDecoration: 'line-through', textDecorationColor: m.color === Markup.TEXT_COLOR ? undefined : hex(m.color) }
  }
}

/** A lyric row with its highlights and other marks drawn. */
function markedText(text: string, marks: readonly TextMark[]): ReactNode {
  if (marks.length === 0) return text
  const cuts = [...new Set([0, text.length, ...marks.flatMap((m) => [m.start, m.end])])].filter((c) => c >= 0 && c <= text.length).sort((a, b) => a - b)
  const out: ReactNode[] = []
  for (let k = 0; k < cuts.length - 1; k++) {
    const a = cuts[k]
    const b = cuts[k + 1]
    const over = marks.filter((m) => m.start <= a && m.end >= b)
    const piece = text.substring(a, b)
    if (over.length === 0) out.push(piece)
    else out.push(<span key={a} style={Object.assign({}, ...over.map(markStyle))}>{piece}</span>)
  }
  return out
}

/** A chord row with each chord a tappable span. */
function chordText(text: string, chords: readonly PlacedChord[]): ReactNode {
  const out: ReactNode[] = []
  let pos = 0
  for (const c of chords) {
    if (c.col > pos) out.push(text.substring(pos, c.col))
    out.push(
      <span key={c.col} className="chord" data-chord={c.name} data-at={c.at}>
        {c.name}
      </span>,
    )
    pos = c.col + c.name.length
  }
  if (pos < text.length) out.push(text.substring(pos))
  return out
}

function gridText(text: string, chords: readonly PlacedChord[]): ReactNode {
  const out: ReactNode[] = []
  let pos = 0
  let k = 0
  const plain = (s: string) => {
    for (const part of s.split(/([|:%·]+)/)) {
      if (!part) continue
      if (/^[|:]+$/.test(part)) out.push(<span key={k++} className="bar">{part}</span>)
      else if (/^[·%]+$/.test(part)) out.push(<span key={k++} className="hold">{part}</span>)
      else out.push(part)
    }
  }
  for (const c of chords) {
    plain(text.substring(pos, c.col))
    out.push(
      <span key={`c${c.col}`} className="chord chord-row" data-chord={c.name} data-at={c.at}>
        {c.name}
      </span>,
    )
    pos = c.col + c.name.length
  }
  plain(text.substring(pos))
  return out
}

/** Draws [rows] as the song text, one div per row, a chorus bar beside chorus rows. */
export function SongRows({ rows }: { rows: readonly SongRow[] }) {
  return (
    <>
      {rows.map((r, i) => {
        const cls = ['row']
        if (r.chorus) cls.push('chorus')
        let content: ReactNode = r.text || ' '
        if (r.kind === 'GRID') {
          cls.push('grid-row')
          content = gridText(r.text, r.chords)
        } else if (r.chords.length > 0) {
          cls.push('chord-row')
          content = chordText(r.text, r.chords)
        } else if (r.kind === 'LABEL') {
          cls.push('label')
        } else if (r.kind === 'TEMPO') {
          cls.push('label')
        } else if (r.kind === 'COMMENT') {
          cls.push('comment')
          content = markedText(r.text, r.marks)
        } else if (r.kind === 'NOTE' && r.text) {
          content = <span className="note-line">{markedText(r.text, r.marks)}</span>
        } else if (r.kind === 'NOTATION' && r.text) {
          content = <span className="notation">{markedText(r.text, r.marks)}</span>
        } else if (r.kind === 'TAB') {
          cls.push('tab')
        } else if (r.text) {
          content = markedText(r.text, r.marks)
        }
        return (
          <div key={i} className={cls.join(' ')}>
            {content}
          </div>
        )
      })}
    </>
  )
}

/**
 * Where each page starts, for page mode: as many rows as fit in [perPage], breaking where
 * possible at a blank row between sections, never between a chord row and its lyric, and
 * never starting a page with blank rows.
 */
export function paginate(rows: readonly SongRow[], perPage: number): number[] {
  const starts: number[] = []
  const per = Math.max(perPage, 2)
  let first = 0
  while (first < rows.length) {
    while (first < rows.length - 1 && rows[first].blank) first++
    starts.push(first)
    let last = Math.min(first + per - 1, rows.length - 1)
    if (last >= rows.length - 1) break
    // Prefer to end at a blank row in the page's last third.
    let breakAt = -1
    for (let i = last; i > first + Math.floor((per * 2) / 3); i--) {
      if (rows[i].blank) {
        breakAt = i
        break
      }
    }
    if (breakAt < 0) {
      // Don't leave a chord row at the bottom without its lyric.
      while (last > first && rows[last].chords.length > 0 && rows[last].kind !== 'GRID' && rows[last + 1]?.line === rows[last].line) last--
      breakAt = last
    }
    first = breakAt + 1
  }
  if (starts.length === 0) starts.push(0)
  return starts
}
