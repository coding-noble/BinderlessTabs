import * as Transposer from '../chordpro/Transposer'
import { chordKey as searchKey } from '../data/SongSearch'
import { arraysEqual, removeSuffix, toIntOrNull } from '../util/kotlin'
import { HIGHEST_FRET } from './Fretboard'
import { byId, GUITAR_STANDARD, type Tuning } from './Tuning'

const VERSION = 1

/** The key chords are saved under: sharps, any spelling's suffix (`Dbmin7` → `C#m7`, `D/Gb` → `D/F#`, `C/C` → `C`). */
export function chordKey(name: string): string | null {
  const key = searchKey(name)
  if (key == null) return null
  const root = key.substring(0, key[1] === '#' ? 2 : 1)
  return removeSuffix(key, `/${root}`)
}

export function formatFrets(frets: readonly number[]): string {
  return frets.map((f) => (f < 0 ? 'x' : f.toString())).join(' ')
}

export function parseFrets(text: string): number[] | null {
  const words = text.trim().split(' ').filter((w) => w.length > 0)
  if (words.length === 0) return null
  const out: number[] = []
  for (const w of words) {
    if (w.toLowerCase() === 'x') out.push(-1)
    else {
      const n = toIntOrNull(w)
      if (n == null || n < 0 || n > HIGHEST_FRET) return null
      out.push(n)
    }
  }
  return out
}

/**
 * The player's own chord shapes: for each tuning, each chord's saved shapes in the player's
 * order. Chords are keyed by [chordKey], so every spelling of a chord shares them. Shapes are
 * absolute frets (see Fretboard). Kept as my-shapes.json.
 */
export class MyShapes {
  /** Chord key → its shapes, by tuning id. */
  private readonly tunings = new Map<string, Map<string, number[][]>>()

  /** When the shapes last changed, in milliseconds; of two copies, the newer wins. */
  updated = 0

  get isEmpty(): boolean {
    for (const m of this.tunings.values()) if (m.size > 0) return false
    return true
  }

  /** Chord [name]'s saved shapes on [tuning], in the player's order. */
  shapes(tuning: Tuning, name: string): number[][] {
    const k = chordKey(name)
    if (k == null) return []
    return (this.tunings.get(tuning.id)?.get(k) ?? []).map((f) => [...f])
  }

  contains(tuning: Tuning, name: string, frets: readonly number[]): boolean {
    const k = chordKey(name)
    if (k == null) return false
    return this.tunings.get(tuning.id)?.get(k)?.some((f) => arraysEqual(f, frets)) === true
  }

  /** Saves [frets] for chord [name], last (or with [first], first). False if it can't be saved. */
  add(tuning: Tuning, name: string, frets: readonly number[], now: number, first = false): boolean {
    const k = chordKey(name)
    if (k == null) return false
    if (frets.length !== tuning.strings.length || !frets.some((f) => f >= 0)) return false
    let chords = this.tunings.get(tuning.id)
    if (!chords) this.tunings.set(tuning.id, (chords = new Map()))
    let list = chords.get(k)
    if (!list) chords.set(k, (list = []))
    const kept = list.filter((f) => !arraysEqual(f, frets))
    if (first) kept.unshift([...frets])
    else kept.push([...frets])
    chords.set(k, kept)
    this.updated = now
    return true
  }

  remove(tuning: Tuning, name: string, frets: readonly number[], now: number): void {
    const k = chordKey(name)
    if (k == null) return
    const chords = this.tunings.get(tuning.id)
    const list = chords?.get(k)
    if (!chords || !list) return
    const kept = list.filter((f) => !arraysEqual(f, frets))
    if (kept.length === list.length) return
    if (kept.length === 0) chords.delete(k)
    else chords.set(k, kept)
    if (chords.size === 0) this.tunings.delete(tuning.id)
    this.updated = now
  }

  /** Puts chord [name]'s saved shapes in the order of [shapes], which must hold the same ones. */
  reorder(tuning: Tuning, name: string, shapes: readonly (readonly number[])[], now: number): void {
    const k = chordKey(name)
    if (k == null) return
    const chords = this.tunings.get(tuning.id)
    const list = chords?.get(k)
    if (!chords || !list) return
    if (shapes.length !== list.length || !shapes.every((s) => list.some((f) => arraysEqual(f, s)))) return
    chords.set(k, shapes.map((s) => [...s]))
    this.updated = now
  }

  /** As saved in my-shapes.json: frets written like a ChordPro define (`x 3 2 0 1 0`). */
  toJson(): string {
    const byTuning: Record<string, unknown> = {}
    for (const [id, chords] of this.tunings) {
      const tuning = byId(id)
      const o: Record<string, unknown> = {}
      if (tuning) {
        o.instrument = tuning.instrument.label
        o.strings = tuning.noteNames
      }
      const byChord: Record<string, string[]> = {}
      for (const [k, list] of chords) byChord[k] = list.map(formatFrets)
      o.chords = byChord
      byTuning[id] = o
    }
    return JSON.stringify({ version: VERSION, updated: this.updated, tunings: byTuning }, null, 1)
  }

  /** Reads my-shapes.json. Unknown tunings, unreadable chords and shapes with the wrong number of strings are left out. */
  static fromJson(text: string): MyShapes {
    const json = JSON.parse(text) as Record<string, unknown>
    const shapes = new MyShapes()
    shapes.updated = typeof json.updated === 'number' ? json.updated : 0
    const byTuning = json.tunings
    if (byTuning == null || typeof byTuning !== 'object') return shapes
    for (const [id, value] of Object.entries(byTuning as Record<string, unknown>)) {
      const tuning = byId(id)
      if (!tuning) continue
      const byChord = (value as { chords?: unknown } | null)?.chords
      if (byChord == null || typeof byChord !== 'object') continue
      for (const [name, array] of Object.entries(byChord as Record<string, unknown>)) {
        const k = chordKey(name)
        if (k == null || !Array.isArray(array)) continue
        for (const item of array) {
          const frets = parseFrets(String(item))
          if (frets == null || frets.length !== tuning.strings.length || !frets.some((f) => f >= 0)) continue
          let chords = shapes.tunings.get(id)
          if (!chords) shapes.tunings.set(id, (chords = new Map()))
          let list = chords.get(k)
          if (!list) chords.set(k, (list = []))
          if (!list.some((f) => arraysEqual(f, frets))) list.push(frets)
        }
      }
    }
    return shapes
  }
}

/** A star's key from before My shapes (`2 major/6`) as a chord name (`D/F#`). */
export function nameOfStarKey(starKey: string): string | null {
  const sp = starKey.indexOf(' ')
  const root = toIntOrNull(sp < 0 ? starKey : starKey.substring(0, sp))
  if (root == null || root < 0 || root > 11) return null
  const rest = sp < 0 ? '' : starKey.substring(sp + 1)
  const slash = rest.indexOf('/')
  const bass = slash < 0 ? null : toIntOrNull(rest.substring(slash + 1))
  const s = slash < 0 ? rest : rest.substring(0, slash)
  const suffix = s === 'major' ? '' : s === 'minor' ? 'm' : s
  return Transposer.noteName(root, false) + suffix + (bass != null ? '/' + Transposer.noteName(bass, false) : '')
}

export { GUITAR_STANDARD }
