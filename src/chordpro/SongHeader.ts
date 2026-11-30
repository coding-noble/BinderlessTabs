import { TEMPO_NOTE_DIRECTIVE } from './TempoNote'
import type { ImportedSong } from './TextToChordPro'

/*
 * The title, artist, time signature and tempo directives of a ChordPro file, which the editor
 * shows in their own fields instead of in the text.
 */

const DIRECTIVE = /^\s*\{\s*(title|t|artist|time|tempo|x_tempo_note)\s*[:\s]\s*(.*?)\s*\}\s*$/i

/**
 * Takes the first title, artist and time directive out of [text], wherever they are.
 * Later ones stay in the body. Blank lines left at the top go too, as [join] puts one back.
 */
export function split(text: string): ImportedSong {
  let title: string | null = null
  let artist: string | null = null
  let time: string | null = null
  let tempo: string | null = null
  let tempoNote: string | null = null
  let started = false
  const lines = text.replaceAll('\r\n', '\n').split('\n').filter((line) => {
    const match = DIRECTIVE.exec(line)
    if (match == null) {
      const t = line.trim()
      if (t.length > 0 && !t.startsWith('{') && !t.startsWith('#')) started = true
      return true
    }
    const value = match[2]
    switch (match[1].toLowerCase()) {
      case 'artist':
        if (artist == null && value.length > 0) artist = value
        else return true
        break
      case 'time':
        if (time == null && value.length > 0 && !started) time = value
        else return true
        break
      case 'tempo':
        if (tempo == null && value.length > 0 && !started) tempo = value
        else return true
        break
      case 'x_tempo_note':
        if (tempoNote == null && value.length > 0 && !started) tempoNote = value
        else return true
        break
      default:
        if (title == null && value.length > 0) title = value
        else return true
    }
    return false
  })
  let first = 0
  while (first < lines.length && lines[first].trim().length === 0) first++
  const body = lines.slice(first).join('\n')
  return { title: title ?? '', artist: artist ?? '', body, time: time ?? '', tempo: tempo ?? '', tempoNote: tempoNote ?? '' }
}

/** The file's text: title, artist, time and tempo directives on top, a blank line, then [body]. */
export function join(title: string, artist: string, body: string, time = '', tempo = '', tempoNote = ''): string {
  const header = (
    [
      ['title', title.trim()], ['artist', artist.trim()], ['time', time.trim()], ['tempo', tempo.trim()],
      [TEMPO_NOTE_DIRECTIVE, tempo.trim().length === 0 ? '' : tempoNote.trim()],
    ] as const
  )
    .filter(([, v]) => v.length > 0)
    .map(([n, v]) => `{${n}: ${v}}\n`)
    .join('')
  if (header.length === 0 || body.length === 0) return header + body
  return header + (body.startsWith('\n') ? '' : '\n') + body
}
