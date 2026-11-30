/**
 * The note value a tempo counts, as in ♩ = 120. [flags] is 0 for a quarter note or longer
 * (-2 whole, -1 half), 1 for an eighth, 2 for a sixteenth. Stored in the file as
 * `{x_tempo_note: dotted quarter}`; ChordPro's own `{tempo}` holds just the number.
 */
export interface TempoNote {
  readonly name: string
  readonly id: string
  readonly flags: number
  readonly dotted: boolean
}

function note(name: string, id: string, flags: number, dotted: boolean): TempoNote {
  return Object.freeze({ name, id, flags, dotted })
}

export const TempoNote = {
  WHOLE: note('WHOLE', 'whole', -2, false),
  DOTTED_HALF: note('DOTTED_HALF', 'dotted half', -1, true),
  HALF: note('HALF', 'half', -1, false),
  DOTTED_QUARTER: note('DOTTED_QUARTER', 'dotted quarter', 0, true),
  QUARTER: note('QUARTER', 'quarter', 0, false),
  DOTTED_EIGHTH: note('DOTTED_EIGHTH', 'dotted eighth', 1, true),
  EIGHTH: note('EIGHTH', 'eighth', 1, false),
  SIXTEENTH: note('SIXTEENTH', 'sixteenth', 2, false),
} as const

export const TEMPO_NOTES: readonly TempoNote[] = Object.values(TempoNote)

/** The directive holding the note value; `x_` marks it as this app's own. */
export const TEMPO_NOTE_DIRECTIVE = 'x_tempo_note'

/** A hollow note head: whole and half notes. */
export function isHollow(n: TempoNote): boolean {
  return n.flags < 0
}

/** Every note but the whole note has a stem. */
export function hasStem(n: TempoNote): boolean {
  return n.flags > -2
}

export function tempoNoteFromName(name: string | null | undefined): TempoNote | null {
  if (name == null) return null
  const n = name.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
  return TEMPO_NOTES.find((it) => it.id === n) ?? null
}
