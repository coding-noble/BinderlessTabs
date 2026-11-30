import { lastIndexOfFrom } from '../util/kotlin'
import * as ChordGrid from './ChordGrid'

/* Editor helpers for placing chord tokens and blocks without typing brackets and braces. */

const TOKEN = /\[[^[\]\n]*]/g

/** Replace [start, end) of the text with [text], then put the cursor at [cursor]. */
export interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
  readonly cursor: number
}

const lineStart = (text: string, at: number) => lastIndexOfFrom(text, '\n', at - 1) + 1
const lineEnd = (text: string, at: number) => {
  const i = text.indexOf('\n', at)
  return i < 0 ? text.length : i
}

/** Brackets around the selection (or empty ones), with the cursor before the closing bracket. */
export function insert(text: string, selStart: number, selEnd: number): Edit {
  const start = Math.min(selStart, selEnd)
  const end = Math.max(selStart, selEnd)
  let selected = text.substring(start, end)
  if (/[\n[\]]/.test(selected)) selected = ''
  const from = selected.length === 0 ? end : start
  return { start: from, end, text: `[${selected}]`, cursor: from + 1 + selected.length }
}

/** The chord the cursor is in, just after, or just before: [first, last] of its brackets, or null. */
export function chordAt(text: string, cursor: number): [number, number] | null {
  const ls = lineStart(text, cursor)
  const le = lineEnd(text, cursor)
  const chords: [number, number][] = [...text.substring(ls, le).matchAll(TOKEN)].map((m) => [ls + m.index, ls + m.index + m[0].length - 1])
  return (
    chords.find(([f, l]) => cursor > f && cursor <= l) ?? chords.find(([, l]) => cursor === l + 1) ?? chords.find(([f]) => cursor === f) ?? null
  )
}

/**
 * Slides the chord at [cursor] one character left ([step] < 0) or right, hopping over a
 * neighbouring chord whole. Moving right off the end of the line adds a space; moving back
 * from there takes the space away again. Null when there is no chord or no room.
 */
export function move(text: string, cursor: number, step: number): Edit | null {
  const chord = chordAt(text, cursor)
  if (!chord) return null
  const [first, last] = chord
  const name = text.substring(first, last + 1)
  const offset = cursor - first
  const ls = lineStart(text, first)
  const le = lineEnd(text, last)
  if (step > 0) {
    const next = last + 1
    if (next === le) return { start: first, end: next, text: ` ${name}`, cursor: first + 1 + offset }
    const neighbour = text[next] === '[' ? chordAt(text, next + 1) : null
    const passed = neighbour && neighbour[0] === next ? text.substring(neighbour[0], neighbour[1] + 1) : text[next]
    return { start: first, end: next + passed.length, text: passed + name, cursor: first + passed.length + offset }
  }
  if (first === ls) return null
  const prev = first - 1
  const neighbour = text[prev] === ']' ? chordAt(text, prev + 1) : null
  const passed = neighbour && neighbour[1] === prev ? text.substring(neighbour[0], neighbour[1] + 1) : text[prev]
  const start = first - passed.length
  // A space the chord leaves at the very end of the line was only there to hold it.
  const trailing = passed === ' ' && last + 1 === le
  return { start, end: last + 1, text: trailing ? name : name + passed, cursor: start + offset }
}

function onOwnLine(text: string, cursor: number, content: string, cursorInContent: number): Edit {
  const from = lineStart(text, cursor)
  const to = lineEnd(text, cursor)
  return text.substring(from, to).trim().length === 0
    ? { start: from, end: to, text: content, cursor: from + cursorInContent }
    : { start: to, end: to, text: '\n' + content, cursor: to + 1 + cursorInContent }
}

/** {directive: } on the cursor's line if that's blank, else on a new line below it, with the cursor inside. */
export function insertComment(text: string, cursor: number, directive: string): Edit {
  const line = `{${directive}: }`
  return onOwnLine(text, cursor, line, line.length - 1)
}

/** A block named [label] around the lines the selection touches; with no selection, an empty one. */
export function insertBlock(text: string, selStart: number, selEnd: number, label: string): Edit {
  const type = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'part'
  const open = `{start_of_${type}: ${label.trim()}}`
  const close = `{end_of_${type}}`
  const start = Math.min(selStart, selEnd)
  let end = Math.max(selStart, selEnd)
  if (start === end) return onOwnLine(text, start, `${open}\n\n${close}`, open.length + 1)
  if (text[end - 1] === '\n') end--
  const from = lineStart(text, start)
  const to = lineEnd(text, Math.max(end, from))
  const wrapped = `${open}\n${text.substring(from, to)}\n${close}`
  return { start: from, end: to, text: wrapped, cursor: from + wrapped.length }
}

/** An empty bar of [beats] beats: added to the cursor's grid line, else on a new grid line below it. */
export function insertBar(text: string, cursor: number, beats: number): Edit {
  const holds = ' .'.repeat(Math.max(beats - 1, 0))
  const from = lineStart(text, cursor)
  const to = lineEnd(text, cursor)
  const line = text.substring(from, to)
  if (ChordGrid.isGridLine(line)) {
    const at = from + line.lastIndexOf('|') + 1
    return { start: at, end: at, text: ` ${holds} |`, cursor: at + 1 }
  }
  return onOwnLine(text, cursor, `| ${holds} |`, 2)
}

/** {repeat: label} on the cursor's line if that's blank, else on a new line below it. */
export function insertRepeat(text: string, cursor: number, label: string): Edit {
  const line = `{repeat: ${label.trim()}}`
  return onOwnLine(text, cursor, line, line.length)
}
