import * as ChordLayout from './ChordLayout'
import type { Row } from './ChordLayout'
import type { Line, Song } from './ChordProParser'
import * as Markup from './Markup'
import type { TextMark } from './Markup'

/** How an exported row is drawn in a PDF. A plain text file has only the text. */
export type RowStyle = 'TITLE' | 'CHORDS' | 'TEXT' | 'NOTE'

export interface StyledRow {
  readonly text: string
  readonly style: RowStyle
  readonly marks: readonly TextMark[]
}

/** Wide enough that nothing wraps; the app the text is shared to wraps it if it must. */
export const NO_WRAP = 10_000

/** [key] is the key of the chords as shown; [capo] 0 means none. */
export function text(song: Song, title: string | null, key: string | null, capo: number): string {
  return rows(song, title, key, capo, NO_WRAP).map((r) => r.text).join('\n') + '\n'
}

export function rows(song: Song, title: string | null, key: string | null, capo: number, columns: number): StyledRow[] {
  const out: StyledRow[] = []
  const add = (t: string, style: RowStyle, marks: readonly TextMark[] = []) => out.push({ text: t, style, marks })
  const t = song.title ?? title
  if (t != null && t.trim().length > 0) add(t, 'TITLE')
  if (song.artist != null && song.artist.trim().length > 0) add(song.artist, 'TEXT')
  const info = [key != null ? `Key: ${key}` : null, capo > 0 ? `Capo: ${capo}` : null].filter((x) => x != null)
  if (info.length > 0) add(info.join('   '), 'NOTE')
  if (out.length > 0) add('', 'TEXT')

  for (const line of song.lines) {
    if (line.kind === 'LABEL') add(`[${line.text}]`, 'NOTE')
    else if (line.kind === 'COMMENT' || line.kind === 'NOTE' || line.kind === 'NOTATION') {
      for (const r of ChordLayout.layout(line, columns)) add(r.text, 'NOTE', marks(r, line))
    } else {
      for (const r of ChordLayout.layout(line, columns)) add(r.text, r.chords.length === 0 ? 'TEXT' : 'CHORDS', marks(r, line))
    }
  }
  while (out.length > 0 && out[out.length - 1].text.trim().length === 0) out.pop()
  return out
}

function marks(r: Row, line: Line): TextMark[] {
  return r.lyric != null ? Markup.rowMarks(r.lyric, line.marks) : []
}
