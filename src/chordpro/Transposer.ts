import { mod } from '../util/kotlin'
import * as ChordDefines from './ChordDefines'
import * as ChordGrid from './ChordGrid'
import * as ChordNormalizer from './ChordNormalizer'
import { chordName, chordNameToString, isMinor, type ChordName } from './ChordNormalizer'
import * as ChordProParser from './ChordProParser'
import type { Song } from './ChordProParser'

/* Shifts chords by semitones, spelling sharps or flats to suit the key. */

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const BASE = [9, 11, 0, 2, 4, 5, 7] // A..G

/** Major keys written with flats (F, Bb, Eb, Ab, Db). Gb and Cb are spelled F# and B. */
const FLAT_MAJOR_KEYS = new Set([5, 10, 3, 8, 1])

/** Pitch class 0..11 of a note like `C`, `F#`, or `Bb`. */
export function pitchClass(note: string): number {
  let pc = BASE[note.charCodeAt(0) - 65]
  if (note.length > 1) pc += note[1] === '#' ? 1 : -1
  return mod(pc, 12)
}

export function noteName(pitchClass: number, flats: boolean): string {
  return (flats ? FLATS : SHARPS)[mod(pitchClass, 12)]
}

/** Whether a key on [root] is written with flats. Minor keys follow their relative major. */
export function usesFlats(root: number, minor: boolean): boolean {
  return FLAT_MAJOR_KEYS.has(mod(minor ? root + 3 : root, 12))
}

/**
 * Shifts [chord] by [semitones], spelling accidentals with flats if [flats].
 * Text that isn't a chord (annotations like "Riff") comes back unchanged.
 */
export function transpose(chord: string, semitones: number, flats: boolean): string {
  if (mod(semitones, 12) === 0) return chord
  const c = ChordNormalizer.parse(chord)
  if (c == null) return chord
  return chordNameToString(
    chordName(
      noteName(pitchClass(c.root) + semitones, flats),
      c.suffix,
      c.bass != null ? noteName(pitchClass(c.bass) + semitones, flats) : null,
    ),
  )
}

/** Shifts a key like `G` or `F#m`, spelled the way that key is normally written. */
export function transposeKey(key: ChordName, semitones: number): string {
  const root = pitchClass(key.root) + semitones
  return noteName(root, usesFlats(root, isMinor(key))) + key.suffix
}

/** The song's key: its `{key:}` directive, else a guess from the first chord. */
export function songKey(song: Song): ChordName | null {
  if (song.key != null) {
    const k = ChordNormalizer.parse(song.key)
    if (k) return { ...k, bass: null }
  }
  for (const line of song.lines) {
    for (const chord of line.chords) {
      const c = ChordNormalizer.parse(chord.name)
      if (c) return chordName(c.root, isMinor(c) ? 'm' : '', null)
    }
  }
  return null
}

function flatsFor(key: ChordName | null, semitones: number): boolean {
  return key != null ? usesFlats(pitchClass(key.root) + semitones, isMinor(key)) : false
}

/**
 * Returns [song] with every chord shifted by [semitones]. Offsets are unchanged: the layout
 * re-places chords from the parsed structure, so longer names still line up.
 */
export function transposeSong(song: Song, semitones: number): Song {
  if (mod(semitones, 12) === 0) return song
  const flats = flatsFor(songKey(song), semitones)
  let newKey = song.key
  if (song.key != null) {
    const k = ChordNormalizer.parse(song.key)
    newKey = k ? transposeKey(k, semitones) : song.key
  }
  return {
    ...song,
    key: newKey,
    lines: song.lines.map((line) =>
      line.chords.length === 0 ? line : { ...line, chords: line.chords.map((c) => ({ ...c, name: transpose(c.name, semitones, flats) })) },
    ),
  }
}

/**
 * Returns ChordPro [source] with its chords, `{key:}` and `{define}`s shifted by [semitones], spelled
 * the way [transposeSong] shows them. Everything else, tabs and comments included, is
 * kept character for character, so the result can be written back over the file.
 */
export function transposeSource(source: string, semitones: number): string {
  if (mod(semitones, 12) === 0) return source
  const flats = flatsFor(songKey(ChordProParser.parse(source)), semitones)
  let inTab = false
  let inGrid = false
  // Split on \n alone so \r\n line endings survive.
  return source
    .split('\n')
    .map((raw) => {
      const trimmed = raw.trim()
      const d = ChordProParser.directive(trimmed)
      if (d != null) {
        const [name, value] = d
        if (name.startsWith('start_of_')) {
          inTab = name === 'start_of_tab'
          inGrid = name === 'start_of_grid'
        }
        if (name.startsWith('end_of_')) {
          inTab = false
          inGrid = false
        }
        // A song's own shape moves along the neck with its chord.
        if (ChordDefines.selector(name) != null) {
          const parsed = ChordDefines.parse(value)
          if (parsed) {
            const moved = ChordDefines.format(transpose(parsed[0], semitones, flats), ChordDefines.shift(parsed[1], semitones))
            return raw.substring(0, raw.indexOf('{')) + `{${name}: ${moved}}`
          }
        }
        const parsedKey = name === 'key' ? ChordNormalizer.parse(value) : null
        const newKey = parsedKey ? transposeKey(parsedKey, semitones) : null
        if (newKey == null) return raw
        const at = raw.lastIndexOf(value)
        return raw.substring(0, at) + newKey + raw.substring(at + value.length)
      }
      if (inTab || trimmed.startsWith('#')) return raw
      if (inGrid || ChordGrid.isGridLine(trimmed)) return ChordGrid.transposeLine(raw, (c) => transpose(c, semitones, flats))
      return transposeBrackets(raw, semitones, flats)
    })
    .join('\n')
}

/** Shifts each `[chord]` in a lyric line, keeping its spacing and any `*` annotation marker. */
function transposeBrackets(line: string, semitones: number, flats: boolean): string {
  if (!line.includes('[')) return line
  let out = ''
  let i = 0
  while (i < line.length) {
    const close = line[i] === '[' ? line.indexOf(']', i + 1) : -1
    if (close < 0) {
      out += line[i++]
      continue
    }
    const inner = line.substring(i + 1, close)
    const first = inner.search(/[^\s*]/)
    const start = first < 0 ? inner.length : first
    const end = Math.max(inner.trimEnd().length, start)
    out += '[' + inner.substring(0, start) + transpose(inner.substring(start, end), semitones, flats) + inner.substring(end) + ']'
    i = close + 1
  }
  return out
}
