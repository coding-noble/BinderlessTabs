import type { Instrument } from '../chords/Tuning'
import { distinctBy, lines as splitLines, matches, pad2, toIntOrNull, capitalize, removePrefix } from '../util/kotlin'
import * as ChordDefines from './ChordDefines'
import * as ChordGrid from './ChordGrid'
import type { Grid } from './ChordGrid'
import * as Markup from './Markup'
import type { TextMark } from './Markup'
import { TEMPO_NOTE_DIRECTIVE, tempoNoteFromName, type TempoNote } from './TempoNote'

/**
 * A chord that sits above lyric character [offset]. [at] is where its name starts in the
 * source text, so it can be edited in place; -1 when it has no single place there.
 */
export interface Chord {
  readonly offset: number
  readonly name: string
  readonly at: number
}

export function chord(offset: number, name: string, at = -1): Chord {
  return { offset, name, at }
}

/**
 * LABEL is a section name like "Verse 1" or "Chorus"; COMMENT is any other comment.
 * NOTE ({highlight}) is a reminder that must not be missed; NOTATION ({comment_box}) is a
 * musical direction like "x2" or "N.C.". GRID is a line of bars, see ChordGrid.
 */
export type LineKind = 'LYRICS' | 'COMMENT' | 'NOTE' | 'NOTATION' | 'LABEL' | 'TAB' | 'GRID'

/**
 * One source line. [text] is the lyric with chords removed; blank lines are LYRICS with empty
 * text. A GRID line has its bars in [grid], and its chord offsets count beats, not characters.
 */
export interface Line {
  readonly kind: LineKind
  readonly text: string
  readonly chords: readonly Chord[]
  readonly chorus: boolean
  readonly grid: Grid | null
  /** Highlights and other formatting in [text], see Markup. */
  readonly marks: readonly TextMark[]
}

export function line(kind: LineKind, text: string, chords: readonly Chord[], chorus: boolean, grid: Grid | null = null, marks: readonly TextMark[] = []): Line {
  return { kind, text, chords, chorus, grid, marks }
}

/**
 * Shapes from `{define}` directives: absolute frets (see ChordDefines) by chord name, by
 * instrument selector (`""` for a plain define, `"ukulele"` for `define-ukulele`).
 */
export type Defines = ReadonlyMap<string, ReadonlyMap<string, readonly number[]>>

export interface Song {
  readonly title: string | null
  readonly artist: string | null
  readonly key: string | null
  readonly capo: string | null
  readonly lines: readonly Line[]
  /** The time signature the song starts in, like `3/4`. */
  readonly time: string | null
  /** Beats per minute as written, usually a number like `120`. */
  readonly tempo: string | null
  /** The note value that gets the beat, see TempoNote; a quarter note when null. */
  readonly tempoNote: TempoNote | null
  readonly defines: Defines
  /** How long the song plays, in seconds, from `{duration}`; auto-scroll can fit it. */
  readonly durationSec: number | null
}

export function song(
  title: string | null,
  artist: string | null,
  key: string | null,
  capo: string | null,
  lines: readonly Line[],
  more: Partial<Pick<Song, 'time' | 'tempo' | 'tempoNote' | 'defines' | 'durationSec'>> = {},
): Song {
  return {
    title, artist, key, capo, lines,
    time: more.time ?? null,
    tempo: more.tempo ?? null,
    tempoNote: more.tempoNote ?? null,
    defines: more.defines ?? new Map(),
    durationSec: more.durationSec ?? null,
  }
}

/**
 * The song's shape for [chordName] on [instrument] with [strings] strings: its own define, else a
 * plain one with that many strings (a plain define is guitar's, but songs for other
 * instruments often use it too).
 */
export function songDefine(s: Song, chordName: string, instrument: Instrument, strings: number): readonly number[] | null {
  const own = s.defines.get(instrument.chordProType)?.get(chordName)
  if (own && own.length === strings) return own
  const plain = s.defines.get('')?.get(chordName)
  if (plain && plain.length === strings) return plain
  return null
}

/** Short forms of the common section directives. */
const sectionAbbreviations: Record<string, string> = {
  soc: 'start_of_chorus', eoc: 'end_of_chorus',
  sov: 'start_of_verse', eov: 'end_of_verse',
  sob: 'start_of_bridge', eob: 'end_of_bridge',
  sot: 'start_of_tab', eot: 'end_of_tab',
  sog: 'start_of_grid', eog: 'end_of_grid',
}

/** A section between {start_of_x} and {end_of_x}, which {repeat} can show again. */
interface Block {
  type: string
  label: string
  sourceLine: number
  lines: Line[]
}

function blockMatches(b: Block, key: string): boolean {
  const k = key.toLowerCase()
  return k === b.label.toLowerCase() || k === b.type.toLowerCase()
}

/** A {repeat: label} or {chorus}, filled in once every block is known. */
interface Recall {
  index: number
  key: string
  label: string
  sourceLine: number
}

export function parse(source: string): Song {
  let title: string | null = null
  let artist: string | null = null
  let subtitle: string | null = null
  let key: string | null = null
  let capo: string | null = null
  let time: string | null = null
  let firstTime: string | null = null
  let tempo: string | null = null
  let tempoNote: TempoNote | null = null
  let durationSec: number | null = null
  const defines = new Map<string, Map<string, number[]>>()
  let block: Block | null = null
  const blocks: Block[] = []
  const recalls: Recall[] = []
  const lines: Line[] = []
  const add = (l: Line) => {
    lines.push(l)
    block?.lines.push(l)
  }

  const ranges = lineRanges(source)
  for (let number = 0; number < ranges.length; number++) {
    const [lineStart, lineEnd] = ranges[number]
    const raw = source.substring(lineStart, lineEnd)
    const text = raw.trimEnd()
    const trimmed = text.trim()
    const chorus = block?.type === 'chorus'

    const d = directive(trimmed)
    if (d != null) {
      const [name, value] = d
      const selector = ChordDefines.selector(name)
      if (name === 'title' || name === 't') title = value
      else if (name === 'subtitle' || name === 'st') subtitle = value
      else if (name === 'artist') artist = value
      else if (name === 'key') key = value
      else if (name === 'capo') capo = value
      // Grid lines after it use its beats; it can change mid-song.
      else if (name === 'time') {
        time = value || null
        if (firstTime == null) firstTime = time
      } else if (name === 'tempo') tempo = value || null
      else if (name === TEMPO_NOTE_DIRECTIVE) tempoNote = tempoNoteFromName(value)
      else if (name === 'duration') durationSec = parseDuration(value)
      else if (selector != null) {
        const parsed = ChordDefines.parse(value)
        if (parsed) {
          let bySelector = defines.get(selector)
          if (!bySelector) defines.set(selector, (bySelector = new Map()))
          bySelector.set(parsed[0], parsed[1])
        }
      } else if (commentDirectives.has(name)) add(textLine(commentKind(Markup.strip(value).text), value, chorus))
      else if (name === 'highlight') add(textLine('NOTE', value, chorus))
      else if (name === 'comment_box' || name === 'cb') add(textLine('NOTATION', value, chorus))
      else if (name.startsWith('start_of_')) {
        const type = removePrefix(name, 'start_of_')
        // Blocks don't nest: a new one ends the last.
        block = { type, label: value, sourceLine: number, lines: [] }
        blocks.push(block)
        if (value.length > 0) lines.push(line('LABEL', value, [], type === 'chorus'))
      } else if (name.startsWith('end_of_')) block = null
      else if (name === 'chorus') recalls.push({ index: lines.length, key: 'chorus', label: value || 'Chorus', sourceLine: number })
      else if (name === 'repeat' && value.length > 0) recalls.push({ index: lines.length, key: value, label: value, sourceLine: number })
      // Anything else has no visible effect.
      continue
    }
    if (text.startsWith('#')) continue

    if (block?.type === 'tab') {
      add(line('TAB', text, [], chorus))
      continue
    }
    // In a grid section, a row of bars needn't start with a bar line.
    const startsWithBar = trimmed.startsWith('|')
    const grid =
      startsWithBar || (block?.type === 'grid' && trimmed.length > 0)
        ? ChordGrid.parse(startsWithBar ? trimmed : `| ${trimmed}`, time)
        : null
    // Grid chord positions count from the trimmed line, after any "| " put in front.
    const gridStart = lineStart + (text.length - text.trimStart().length) - (startsWithBar ? 0 : 2)
    if (grid) {
      const chords = grid.chords.map((c) => (c.at < 0 ? c : { ...c, at: gridStart + c.at }))
      add(line('GRID', grid.grid.tail, chords, chorus, grid.grid))
    } else {
      add(parseLyricLine(text, chorus, lineStart))
    }
  }

  // A recall shows the latest matching block above it, or else the first one below.
  for (const recall of [...recalls].reverse()) {
    const matching = blocks.filter((b) => blockMatches(b, recall.key))
    const found = matching.findLast((b) => b.sourceLine < recall.sourceLine) ?? matching[0] ?? null
    const isChorus = found?.type === 'chorus'
    const shown = [line('LABEL', recall.label, [], isChorus), ...(found?.lines ?? [])]
    lines.splice(recall.index, 0, ...shown)
  }
  return song(title, artist ?? subtitle, key, capo, lines, { time: firstTime, tempo, tempoNote, defines, durationSec })
}

/** A `{duration}` in seconds: `225`, `3:45` or `1:02:30`; null if it can't be read or is zero. */
export function parseDuration(text: string): number | null {
  const parts = text.trim().split(':')
  if (parts.length > 3) return null
  let seconds = 0
  for (let i = 0; i < parts.length; i++) {
    const n = toIntOrNull(parts[i].trim())
    if (n == null || n < 0) return null
    if (i > 0 && n >= 60) return null
    seconds = seconds * 60 + n
  }
  return seconds > 0 ? seconds : null
}

/** [seconds] as written in a `{duration}`: `3:45`, or `1:02:30`. */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  const s = seconds % 60
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`
}

/** Each line's [start, end) in [source], without its line break (\n, \r\n or a lone \r). */
function lineRanges(source: string): [number, number][] {
  const ranges: [number, number][] = []
  let start = 0
  let i = 0
  while (i < source.length) {
    const c = source[i]
    if (c === '\n' || c === '\r') {
      ranges.push([start, i])
      if (c === '\r' && i + 1 < source.length && source[i + 1] === '\n') i++
      start = i + 1
    }
    i++
  }
  ranges.push([start, source.length])
  return ranges
}

/** The song's blocks by label (or type, when unlabelled), each once, in order. */
export function blockLabels(source: string): string[] {
  const labels = splitLines(source)
    .map((l) => directive(l.trim()))
    .filter((d): d is [string, string] => d != null && d[0].startsWith('start_of_'))
    .map(([name, value]) => value || capitalize(removePrefix(name, 'start_of_')))
  return distinctBy(labels, (l) => l.toLowerCase())
}

/** A {name: value} line's lowercase name (short forms spelled out) and value, or null. */
export function directive(trimmed: string): [string, string] | null {
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  const body = trimmed.substring(1, trimmed.length - 1).trim()
  const sep = body.search(/[:\s]/)
  const name = (sep < 0 ? body : body.substring(0, sep)).toLowerCase()
  const value = (sep < 0 ? '' : body.substring(sep + 1)).trim()
  return [sectionAbbreviations[name] ?? name, value]
}

/** Section names, e.g. "Verse 2", "Chorus x2", "Pre-Chorus (soft)". */
const sectionName =
  /^(intro|verse|pre-?chorus|chorus|bridge|outro|solo|interlude|instrumental|refrain|coda|tag|ending|break|riff|hook)\b.{0,24}$/i

/** Imported songs write section headers as comments, so a comment naming a section is a label. */
function commentKind(text: string): LineKind {
  return matches(sectionName, text.trim()) ? 'LABEL' : 'COMMENT'
}

const commentDirectives = new Set(['comment', 'c', 'comment_italic', 'ci'])

/** Plain text (chords already sitting above lyrics): every line is kept verbatim. */
export function parsePlain(source: string): Song {
  return song(null, null, null, null, splitLines(source).map((l) => line('LYRICS', l.trimEnd(), [], false)))
}

/** A comment-like directive's [value], its highlights read. */
function textLine(kind: LineKind, value: string, chorus: boolean): Line {
  const stripped = Markup.strip(value)
  return line(kind, stripped.text, [], chorus, null, stripped.marks)
}

function parseLyricLine(raw: string, chorus: boolean, lineStart: number): Line {
  const stripped = Markup.strip(raw)
  const text = stripped.text
  if (!text.includes('[')) return line('LYRICS', text, [], chorus, null, stripped.marks)
  let lyric = ''
  // For each lyric character, where it is in the line without tags.
  const textPos: number[] = []
  const chords: Chord[] = []
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const close = c === '[' ? text.indexOf(']', i + 1) : -1
    if (close < 0) {
      textPos.push(i)
      lyric += c
      i++
      continue
    }
    // [*text] is an annotation; show it in the chord row without the marker.
    const inner = text.substring(i + 1, close)
    const name = removePrefix(inner.trim(), '*')
    const at = i + 1 + inner.search(/[^\s*]/)
    if (name.length > 0) chords.push(chord(lyric.length, name, lineStart + stripped.origin[at]))
    i = close + 1
  }
  return line('LYRICS', lyric, chords, chorus, null, Markup.textMarks(stripped.marks, textPos))
}
