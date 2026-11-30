import * as ChordNormalizer from '../chordpro/ChordNormalizer'
import * as ChordProParser from '../chordpro/ChordProParser'
import * as TextToChordPro from '../chordpro/TextToChordPro'
import * as Transposer from '../chordpro/Transposer'

export type SongType = 'PDF' | 'CHORDPRO' | 'TEXT'

/**
 * What the library searches in a text song, extracted once per file version and kept in the
 * index. [lyrics] holds each distinct lyric line once, separated by newlines; [chords] is the
 * song's chord sequence in [chordKey] form, space separated.
 */
export interface SongText {
  readonly title: string | null
  readonly artist: string | null
  readonly lyrics: string
  readonly chords: string
}

export const EMPTY_TEXT: SongText = { title: null, artist: null, lyrics: '', chords: '' }

/** Lowercased lyric lines, matched against while typing. */
export function lyricLines(t: SongText): string[] {
  return t.lyrics.length === 0 ? [] : t.lyrics.toLowerCase().split('\n')
}

export function extract(source: string, type: SongType): SongText {
  const song = ChordProParser.parse(type === 'TEXT' ? TextToChordPro.convert(source) : source)
  const seen = new Set<string>()
  const lyrics: string[] = []
  for (const l of song.lines) {
    if (l.kind !== 'LYRICS') continue
    const t = l.text.trim().replace(/\s+/g, ' ')
    if (t.length === 0 || seen.has(t)) continue
    seen.add(t)
    lyrics.push(t)
  }
  const chords = chordSequence(song.lines.flatMap((l) => l.chords.map((c) => c.name)))
  const blank = (s: string | null) => (s == null || s.trim().length === 0 ? null : s)
  return { title: blank(song.title), artist: blank(song.artist), lyrics: lyrics.join('\n'), chords }
}

/** A search box query: plain words, or a chord progression like "G D Em C". */
export interface SongQuery {
  /** Lowercased words; all must appear somewhere. */
  readonly words: readonly string[]
  /** The progression as a [chordSequence], or null if the query isn't one. */
  readonly progression: string | null
}

export function parseQuery(query: string): SongQuery {
  const tokens = query.trim().split(' ').filter((t) => t.length > 0)
  // Two or more chords make a progression; a single "A" or "C" is more likely a word.
  const keys = tokens.map((t) => chordKey(capitalizeChord(t)))
  const progression = tokens.length >= 2 && keys.every((k) => k != null) ? chordSequence(keys as string[], true) : null
  return { words: tokens.map((t) => t.toLowerCase()), progression }
}

/** Typed in lowercase, "f#m7/c#" still means F#m7/C#. The rest keeps its case (M7 ≠ m7). */
function capitalizeChord(token: string): string {
  const t = token.length === 0 ? token : token[0].toUpperCase() + token.substring(1)
  const slash = t.lastIndexOf('/')
  return slash < 0 || slash === t.length - 1 ? t : t.substring(0, slash + 1) + t[slash + 1].toUpperCase() + t.substring(slash + 2)
}

/**
 * A chord in a spelling-independent form: `C#m7`, `Dbm7` and `Dbmin7` all become `C#m7`
 * (sharps for every root, chords-db suffix names). Null if [name] isn't a chord.
 */
export function chordKey(name: string): string | null {
  const c = ChordNormalizer.parse(name)
  if (c == null) return null
  let suffix = ChordNormalizer.canonicalSuffix(c.suffix)
  if (suffix === 'major') suffix = ''
  else if (suffix === 'minor') suffix = 'm'
  return (
    Transposer.noteName(Transposer.pitchClass(c.root), false) + suffix +
    (c.bass != null ? '/' + Transposer.noteName(Transposer.pitchClass(c.bass), false) : '')
  )
}

/**
 * Chord names as a space-separated sequence of keys with repeats collapsed, so "G G D"
 * matches a search for "G D". Surrounded by spaces so a contains-check only matches whole chords.
 */
export function chordSequence(names: readonly string[], normalized = false): string {
  let sb = ' '
  let last: string | null = null
  for (const name of names) {
    const key = normalized ? name : chordKey(name)
    if (key == null || key === last) continue
    sb += key + ' '
    last = key
  }
  return last == null ? '' : sb
}

/** Why an entry matched. [snippet] is the lyric line that matched, to show under the title. */
export interface Match {
  readonly inContent: boolean
  readonly snippet: string | null
}

const TITLE_MATCH: Match = { inContent: false, snippet: null }

/** What the search needs of a library entry. */
export interface Searchable {
  /** Lowercased title, artist and folder. */
  readonly searchKey: string
  readonly text: SongText | null
}

/**
 * How [entry] matches [query], or null if it doesn't. Every entry matches an empty query.
 * [genres] is the song's genre tags, lowercased; a genre counts like the title.
 */
export function match(entry: Searchable, query: SongQuery, genres = ''): Match | null {
  const inName = (w: string) => entry.searchKey.includes(w) || genres.includes(w)
  if (query.words.length === 0 || query.words.every(inName)) return TITLE_MATCH
  const text = entry.text
  if (text == null) return null
  if (query.progression != null) return text.chords.includes(query.progression) ? { inContent: true, snippet: null } : null
  // Each word must be in the title, a genre, or some lyric line; show the line holding the most.
  let best = -1
  let bestCount = 0
  const found = query.words.map(inName)
  lyricLines(text).forEach((line, i) => {
    let count = 0
    query.words.forEach((w, k) => {
      if (line.includes(w)) {
        count++
        found[k] = true
      }
    })
    if (count > bestCount) {
      best = i
      bestCount = count
    }
  })
  if (!found.every(Boolean)) return null
  return { inContent: true, snippet: text.lyrics.split('\n')[best] ?? null }
}
