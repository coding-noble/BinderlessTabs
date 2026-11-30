import { toIntOrNull } from '../util/kotlin'

/** In the order their attributes are written in a span tag. */
export type MarkKind = 'HIGHLIGHT' | 'COLOR' | 'BOLD' | 'ITALIC' | 'UNDERLINE' | 'STRIKE'
const KIND_ORDER: Record<MarkKind, number> = { HIGHLIGHT: 0, COLOR: 1, BOLD: 2, ITALIC: 3, UNDERLINE: 4, STRIKE: 5 }

/** The color of a mark that takes the text's color. */
export const TEXT_COLOR = -1

/**
 * Characters [start] until [end] of some text marked as [kind]: highlighted, colored, bold,
 * italic, underlined or struck through. [color] is opaque RGB, or [TEXT_COLOR] for the text's
 * own color (always so for bold and italic).
 */
export interface TextMark {
  readonly start: number
  readonly end: number
  readonly color: number
  readonly kind: MarkKind
}

export function textMark(start: number, end: number, color: number, kind: MarkKind = 'HIGHLIGHT'): TextMark {
  return { start, end, color, kind }
}

/** Text without its span tags, the marks in it, and where each character was in the tagged text. */
export interface Stripped {
  readonly text: string
  readonly marks: readonly TextMark[]
  /** For each character of [text] (and one past the end), its index in the tagged text. */
  readonly origin: readonly number[]
}

/*
 * Marks in ChordPro text, written the ChordPro 6 (Pango markup) way:
 * `<span background="#FFEB3B" weight="bold">words</span>`, and read from that and from the
 * short tags `<b>`, `<i>`, `<u>` and `<s>`. This port reads them for display; writing them
 * from the screen (highlighting) is the Android app's for now.
 */

const TAG = /<span\b([^>]*)>|<([biusBIUS])>|<\/(?:span|b|i|u|s)\s*>/gi
const ATTRIBUTE = /\b(\w+)\s*=\s*["']?([^"'\s>]+)/g
const BOLD_WEIGHTS = new Set(['bold', 'semibold', 'ultrabold', 'heavy', 'ultraheavy', 'black'])
const NORMAL_WEIGHTS = new Set(['normal', 'book', 'light', 'ultralight', 'thin', 'medium'])
const NAMES: Record<string, number> = {
  yellow: 0xffff00, orange: 0xffa500, red: 0xff0000, pink: 0xffc0cb,
  green: 0x008000, lime: 0x00ff00, lightgreen: 0x90ee90, cyan: 0x00ffff,
  blue: 0x0000ff, lightblue: 0xadd8e6, purple: 0x800080, violet: 0xee82ee,
  magenta: 0xff00ff, gray: 0x808080, grey: 0x808080,
}

export function hasTags(text: string): boolean {
  return new RegExp(TAG.source, 'i').test(text)
}

interface Tag {
  order: number
  start: number
  attrs: Map<MarkKind, number | null>
  end: number
}

/**
 * Takes the tags out of [raw]. Each tag's marks are marks of their own, so two in one
 * color that meet stay two. For bold, colors and the other kinds, an inner tag wins over
 * an outer one; highlights in different colors just overlap.
 */
export function strip(raw: string): Stripped {
  if (!raw.includes('<') || !hasTags(raw)) return { text: raw, marks: [], origin: Array.from({ length: raw.length + 1 }, (_, i) => i) }
  let text = ''
  const origin: number[] = []
  const open: Tag[] = []
  const tags: Tag[] = []
  let i = 0
  for (const match of raw.matchAll(new RegExp(TAG.source, 'gi'))) {
    while (i < match.index) {
      text += raw[i]
      origin.push(i)
      i++
    }
    if (match[0].startsWith('</')) {
      const t = open.pop()
      if (t) {
        t.end = text.length
        tags.push(t)
      }
    } else {
      const short = match[2] ?? ''
      const attrs = short ? attributes(short.toLowerCase(), '') : attributes('span', match[1] ?? '')
      open.push({ order: tags.length + open.length, start: text.length, attrs, end: -1 })
    }
    i = match.index + match[0].length
  }
  while (i < raw.length) {
    text += raw[i]
    origin.push(i)
    i++
  }
  origin.push(raw.length)
  for (const t of open) {
    t.end = text.length
    tags.push(t)
  }
  let marks: TextMark[] = []
  for (const tag of [...tags].sort((a, b) => a.order - b.order)) {
    if (tag.end <= tag.start) continue
    for (const [kind, color] of tag.attrs) {
      if (kind !== 'HIGHLIGHT') {
        marks = marks.flatMap((m) =>
          m.kind === kind && m.color !== color && m.start < tag.end && m.end > tag.start ? cutOut(m, tag.start, tag.end) : [m],
        )
      }
      if (color != null) marks = [...marks, textMark(tag.start, tag.end, color, kind)]
    }
  }
  return { text, marks: normalize(rejoin(marks), text.length), origin }
}

function cutOut(m: TextMark, start: number, end: number): TextMark[] {
  return [{ ...m, end: start }, { ...m, start: end }].filter((x) => x.end > x.start)
}

/** Marks a writer had to split (tags must nest) put back together. */
function rejoin(marks: TextMark[]): TextMark[] {
  const out = [...marks].sort((a, b) => a.start - b.start)
  let i = 0
  while (i < out.length) {
    const a = out[i]
    const p = a.end
    const j = out.findIndex((x) => x !== a && x.kind === a.kind && x.color === a.color && x.start === p)
    const split =
      j >= 0 &&
      out.some((m) => (m.kind !== a.kind || m.color !== a.color) && (m.start === p || m.end === p) && m.start < out[j].end && m.end > a.start)
    if (split) {
      out[i] = { ...a, end: out[j].end }
      out.splice(j, 1)
      if (j < i) i--
    } else i++
  }
  return out
}

/** What a tag ([name] and its [attrs]) does to each kind it mentions: a color, or null for off. */
function attributes(name: string, attrs: string): Map<MarkKind, number | null> {
  const out = new Map<MarkKind, number | null>()
  const on = TEXT_COLOR
  if (name === 'b') out.set('BOLD', on)
  else if (name === 'i') out.set('ITALIC', on)
  else if (name === 'u') out.set('UNDERLINE', on)
  else if (name === 's') out.set('STRIKE', on)
  if (name !== 'span') return out
  const values = new Map<string, string>()
  for (const m of attrs.matchAll(ATTRIBUTE)) values.set(m[1].toLowerCase(), m[2])
  const color = (key: string) => {
    const v = values.get(key)
    return v != null ? parseColor(v) : null
  }
  const bg = color('background') ?? color('bgcolor')
  if (bg != null) out.set('HIGHLIGHT', bg)
  const fg = color('foreground') ?? color('fgcolor') ?? color('color')
  if (fg != null) out.set('COLOR', fg)
  const w = (values.get('weight') ?? values.get('font_weight'))?.toLowerCase()
  if (w != null) {
    if (BOLD_WEIGHTS.has(w) || (toIntOrNull(w) ?? 0) >= 600) out.set('BOLD', on)
    else if (NORMAL_WEIGHTS.has(w) || (toIntOrNull(w) ?? 1000) < 600) out.set('BOLD', null)
  }
  const st = (values.get('style') ?? values.get('font_style'))?.toLowerCase()
  if (st === 'italic' || st === 'oblique') out.set('ITALIC', on)
  else if (st === 'normal') out.set('ITALIC', null)
  const u = values.get('underline')?.toLowerCase()
  if (u != null) out.set('UNDERLINE', u === 'none' || u === 'false' ? null : color('underline_color') ?? on)
  const s = values.get('strikethrough')?.toLowerCase()
  if (s != null) out.set('STRIKE', s === 'true' ? color('strikethrough_color') ?? on : null)
  return out
}

/**
 * Where a "-" is shown between two marks of one kind and color that meet, so "Fros" and
 * "ty" highlighted apart read as "Fros-ty" on screen.
 */
export function dashes(marks: readonly TextMark[], shows: (color: number) => boolean = () => true): Set<number> {
  const shown = marks.filter((m) => shows(m.color))
  if (shown.length < 2) return new Set()
  const same = (a: TextMark, b: TextMark) => a.kind === b.kind && a.color === b.color
  return new Set(
    shown
      .filter((b) => shown.some((a) => a !== b && same(a, b) && a.end === b.start) && !shown.some((c) => same(c, b) && c.start < b.start && c.end > b.start))
      .map((m) => m.start),
  )
}

/**
 * Marks in a laid-out row, in row columns: [lyric] says which character of the line's
 * text each column shows (-1 for padding). Padding inside a marked run is marked too.
 */
export function rowMarks(lyric: readonly number[], marks: readonly TextMark[]): TextMark[] {
  if (marks.length === 0) return []
  const out: TextMark[] = []
  for (const m of marks) {
    const first = lyric.findIndex((x) => x >= m.start && x < m.end)
    if (first < 0) continue
    const last = lyric.findLastIndex((x) => x >= m.start && x < m.end)
    out.push({ ...m, start: first, end: last + 1 })
  }
  return out.sort((a, b) => a.start - b.start)
}

/** `#RRGGBB` for an RGB color. */
export function hex(color: number): string {
  return '#' + (color & 0xffffff).toString(16).toUpperCase().padStart(6, '0')
}

/** A color written as `#RGB`, `#RRGGBB` or one of the common names, as opaque RGB; null if unknown. */
export function parseColor(value: string): number | null {
  const v = value.trim().toLowerCase()
  if (Object.hasOwn(NAMES, v)) return NAMES[v]
  if (!v.startsWith('#')) return null
  const h = v.substring(1)
  if (!/^[0-9a-f]*$/.test(h)) return null
  if (h.length === 3) return parseInt([...h].map((c) => c + c).join(''), 16)
  if (h.length === 6) return parseInt(h, 16)
  return null
}

/** Sorted and clipped to [length], without empty or repeated ones. */
function normalize(marks: TextMark[], length: number): TextMark[] {
  const clamp = (x: number) => Math.min(Math.max(x, 0), length)
  const seen = new Set<string>()
  return marks
    .map((m) => ({ ...m, start: clamp(m.start), end: clamp(m.end) }))
    .filter((m) => {
      if (m.end <= m.start) return false
      const k = `${m.start},${m.end},${m.color},${m.kind}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .sort((a, b) => a.start - b.start || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.end - a.end || a.color - b.color)
}

/** Highlights over a line's tagless text, as ranges of its shown text ([textPos] maps one to the other). */
export function textMarks(marks: readonly TextMark[], textPos: readonly number[]): TextMark[] {
  if (marks.length === 0) return []
  const out: TextMark[] = []
  for (const m of marks) {
    const i = textPos.findIndex((p) => p >= m.start && p < m.end)
    if (i < 0) continue
    let j = i + 1
    while (j < textPos.length && textPos[j] >= m.start && textPos[j] < m.end) j++
    out.push({ ...m, start: i, end: j })
  }
  return out.sort((a, b) => a.start - b.start)
}
