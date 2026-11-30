import { matchEntire, matches, splitOnce, trimChars } from '../util/kotlin'
import * as ChordGrid from './ChordGrid'
import * as ChordNormalizer from './ChordNormalizer'

/**
 * A pasted song: [body] is ChordPro without the title, artist, time signature and tempo,
 * which the import screen edits separately. [tempoNote] is a TempoNote id.
 */
export interface ImportedSong {
  readonly title: string
  readonly artist: string
  readonly body: string
  readonly time: string
  readonly tempo: string
  readonly tempoNote: string
}

/*
 * Converts chords-over-lyrics text (as found on most tab sites) to ChordPro. A chord line is
 * merged into the lyric line below it, each chord going in at the character position it sat
 * over. Text that is already ChordPro passes through unchanged.
 */

/** Bar lines, repeat marks and the like: allowed in a chord line without counting either way. */
const NEUTRAL = /[|/:.\-–%*]+|\(?[x×]\d+\)?|\(?\d+[x×]\)?|N\.?C\.?|\(|\)/
/** A tab staff line, e.g. `e|---3---|` or `B ---1--`. */
const TAB = /^\s*[A-Ga-g][#b]?\s*[|:]?[-0-9|hpbrx/\\~^().\s]*-{3,}[-0-9|hpbrx/\\~^().\s]*$/
/** Section labels like `[Verse 1]`, `Chorus:`, or `Intro`. */
const SECTION = /^(intro|verse|pre-?chorus|chorus|bridge|outro|solo|interlude|instrumental|refrain|coda|tag|ending)\b[\s\d]*:?\s*(\(.*\))?$/i
/** Ultimate Guitar's markup, left in some copies: `[ch]G[/ch]`, `[tab]…[/tab]`. */
const SITE_TAGS = /\[\/?(ch|tab)]/g
const BRACKET_CHORD = /\[[A-G][^\]\s]*]/
const CHORDS_BY = /^(.+?)\s+(?:chords|tabs?|ukulele(?: chords)?|bass(?: tabs?)?|lyrics(?: and chords)?)(?:\s*\(.*?\))?\s+by\s+(.+)$/i
const BY_LINE = /^by\s+(.+)$/i
const CAPO = /^capo\b[:\s-]*(?:on\s*)?(?:fret\s*)?(\d{1,2})?.*$/i
const NO_CAPO = /^no capo\b.*$/i
const KEY = /^key\s*[:-]\s*(\S+).*$/i
const TUNING = /^tuning\s*[:-]?\s*(.*)$/i
const CLUTTER = /^(difficulty|author|rating|tabbed by|transcribed by|ver(sion)?\s*\d|chords used)\b.*$/i
const TITLE_SEPARATOR = /\s+[-–—]\s+/
const TITLE_MAX = 80
const EXTRA_BLANK_LINES = /\n{3,}/g
const WHITESPACE = /\s+/
const DASHES = /[-–—]+/
const TAB_WIDTH = 8

function isDirective(line: string): boolean {
  const t = line.trim()
  return t.startsWith('{') && t.endsWith('}')
}

/** The name and value of a `{name: value}` directive line, or null. */
function directive(line: string): [string, string] | null {
  const t = line.trim()
  if (!isDirective(t)) return null
  const body = t.substring(1, t.length - 1).trim()
  const sep = body.search(/[:\s]/)
  if (sep < 0) return [body.toLowerCase(), '']
  return [body.substring(0, sep).toLowerCase(), body.substring(sep + 1).trim()]
}

/**
 * Converts a song copied from a web page. The lines above the first chord line are read
 * for the title and artist ("Wonderwall Chords by Oasis", "Title - Artist", "by Artist"),
 * capo and key; site clutter such as Difficulty or standard Tuning is dropped.
 */
export function importSong(text: string): ImportedSong {
  let title = ''
  let artist = ''
  const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').replace(SITE_TAGS, '')
    .split('\n').map((l) => l.trimEnd())
    .filter((line) => {
      const d = directive(line)
      if (d == null) return true
      const [name, value] = d
      if (name === 'title' || name === 't') title = value
      else if (name === 'artist') artist = value
      else if (name === 'subtitle' || name === 'st') {
        if (artist.length === 0) artist = value
      } else return true
      return false
    })

  let start = lines.findIndex((l) => {
    const t = l.trim()
    const meta = matches(TUNING, t) || matches(CAPO, t) || matches(KEY, t)
    return !meta && (isChordLine(l) || section(l) != null || matches(TAB, l) || BRACKET_CHORD.test(l))
  })
  if (start < 0) start = lines.length
  const meta: string[] = []
  const kept: string[] = []
  let titleLine = -1
  const separates = (l: string | undefined) => l == null || l.trim().length === 0 || section(l) != null
  for (let i = 0; i < start; i++) {
    const line = lines[i].trim()
    const next = (lines[i + 1] ?? '').trim()
    const alone = separates(next) || matches(BY_LINE, next) || (i + 1 < start && next.length <= TITLE_MAX && separates(lines[i + 2]))
    if (line.length === 0 || isDirective(line)) {
      kept.push(lines[i])
      continue
    }
    let m = matchEntire(CHORDS_BY, line)
    if (m) {
      if (title.length === 0) title = m[1].trim()
      if (artist.length === 0) artist = m[2].trim()
      continue
    }
    m = matchEntire(BY_LINE, line)
    if (m) {
      if (artist.length === 0) artist = m[1].trim()
      continue
    }
    if (matches(NO_CAPO, line)) continue
    m = matchEntire(CAPO, line)
    if (m) {
      const fret = parseInt(m[1] || '0', 10) || 0
      if (fret > 0) meta.push(`{capo: ${fret}}`)
      continue
    }
    m = matchEntire(KEY, line)
    if (m) {
      if (ChordNormalizer.parse(m[1]) != null) meta.push(`{key: ${m[1]}}`)
      else kept.push(lines[i])
      continue
    }
    m = matchEntire(TUNING, line)
    if (m) {
      const tuning = m[1].trim()
      const standard = tuning.length === 0 || tuning.toLowerCase().includes('standard') || tuning.replaceAll(' ', '').toUpperCase() === 'EADGBE'
      if (!standard) meta.push(`{comment: Tuning: ${tuning}}`)
      continue
    }
    if (matches(CLUTTER, line)) continue
    // A short first line standing on its own is the title; one right under it, the artist.
    const first = kept.every((k) => k.trim().length === 0) && title.length === 0
    if (line.length <= TITLE_MAX && alone) {
      if (first) {
        const parts = splitOnce(line, TITLE_SEPARATOR)
        title = parts[0].trim()
        if (parts.length === 2 && artist.length === 0) artist = parts[1].trim()
        titleLine = i
        continue
      }
      if (titleLine === i - 1 && artist.length === 0) {
        artist = line
        continue
      }
    }
    kept.push(lines[i])
  }

  const body = trimStartNewlines(convert([...meta, ...kept, ...lines.slice(start)].join('\n')).replace(EXTRA_BLANK_LINES, '\n\n'))
  return { title, artist, body: body.trim().length === 0 ? '' : body, time: '', tempo: '', tempoNote: '' }
}

function trimStartNewlines(s: string): string {
  let i = 0
  while (i < s.length && s[i] === '\n') i++
  return s.substring(i)
}

/** True when [text] looks like a song worth importing: two chord lines or four ChordPro chords. */
export function looksLikeSong(text: string): boolean {
  let chords = 0
  for (const line of text.split(/\r\n|\n|\r/)) {
    chords += isChordLine(line) ? 2 : (line.match(new RegExp(BRACKET_CHORD.source, 'g')) ?? []).length
    if (chords >= 4) return true
  }
  return false
}

export function convert(text: string): string {
  const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n').map((l) => expandTabs(l).trimEnd())
  const out: string[] = []
  let inTab = false
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const isTab = matches(TAB, line)
    if (isTab !== inTab) {
      out.push(isTab ? '{start_of_tab}' : '{end_of_tab}')
      inTab = isTab
    }
    if (isTab) out.push(line)
    else if (isChordLine(line)) {
      const next = lines[i + 1]
      if (ChordGrid.isGridLine(line) && (next == null || !isLyric(next))) {
        // Bars of chords on their own: a chord grid line.
        out.push(line.trim().split(WHITESPACE).join(' '))
      } else if (next != null && isLyric(next)) {
        out.push(merge(line, next))
        i++
      } else {
        out.push(merge(line, ''))
      }
    } else out.push(section(line) ?? line)
    i++
  }
  if (inTab) out.push('{end_of_tab}')
  return out.join('\n').trimEnd() + '\n'
}

/** True when most tokens of [line] are chords (bar lines and repeat marks don't count). */
export function isChordLine(line: string): boolean {
  let chords = 0
  let words = 0
  for (const token of line.trim().split(WHITESPACE)) {
    if (token.length === 0 || matches(NEUTRAL, token)) continue
    if (ChordNormalizer.parse(trimChars(token, '()')) != null) chords++
    else words++
  }
  return chords > 0 && chords > words
}

/** True for a section label like `[Verse 3]` or `Chorus:`. */
export function isSectionLabel(line: string): boolean {
  return section(line) != null
}

function isLyric(line: string): boolean {
  return line.trim().length > 0 && !isChordLine(line) && section(line) == null && !matches(TAB, line) && !isDirective(line)
}

/** A section label as a comment directive, or null if [line] isn't one. */
function section(line: string): string | null {
  const t = line.trim()
  if (t.length > 2 && t.startsWith('[') && t.endsWith(']')) {
    const inner = t.substring(1, t.length - 1).trim()
    // `[G]` alone is a ChordPro chord, not a label.
    if (inner.length > 0 && !inner.includes('[') && ChordNormalizer.parse(inner) == null) return `{comment: ${inner}}`
  }
  if (matches(SECTION, t)) return `{comment: ${(t.endsWith(':') ? t.substring(0, t.length - 1) : t).trim()}}`
  return null
}

/**
 * Puts each chord of [chordLine] into [lyric] at the column it was written over. Other
 * tokens in the chord line (bar lines, "x2") become `[*…]` annotations, except dashes.
 */
function merge(chordLine: string, lyric: string): string {
  const tokens = [...chordLine.matchAll(/\S+/g)].map((m) => [m.index, m[0]] as const)
  const lastTok = tokens[tokens.length - 1]
  const width = Math.max(lyric.length, lastTok ? lastTok[0] + 1 : 0)
  const padded = lyric.padEnd(width)
  let sb = ''
  let pos = 0
  for (const [col, token] of tokens) {
    if (matches(DASHES, token)) continue
    sb += padded.substring(pos, col)
    pos = col
    const bare = trimChars(token, '()')
    const chord = ChordNormalizer.parse(bare)
    sb += '[' + (chord != null ? bare : `*${token}`) + ']'
  }
  sb += padded.substring(pos)
  return sb.trimEnd()
}

function expandTabs(line: string): string {
  if (!line.includes('\t')) return line
  let sb = ''
  for (const c of line) {
    if (c === '\t') {
      do sb += ' '
      while (sb.length % TAB_WIDTH !== 0)
    } else sb += c
  }
  return sb
}
