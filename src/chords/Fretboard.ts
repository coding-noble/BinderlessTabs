import { f32, javaHashMapOrder } from '../util/kotlin'
import { optionalDegrees, pitchClasses as specPitchClasses, pitchOffset, specKey, tones, type ChordSpec } from './ChordSpec'
import { GUITAR_STANDARD, type Tuning } from './Tuning'

/**
 * A chord shape as ChordDiagram draws it. [frets] run in diagram order: -1 muted, 0 open,
 * else a fret counted from [baseFret] (1 = the first fret of the diagram). [barres] are fret
 * numbers on the same scale.
 */
export interface Voicing {
  readonly frets: readonly number[]
  readonly fingers: readonly number[]
  readonly baseFret: number
  readonly barres: readonly number[]
}

/** Which finger holds each string (0 = none), and the fret a first-finger barre lies across (0 = no barre). */
export interface Fingering {
  readonly fingers: number[]
  readonly barreFret: number
}

export const HIGHEST_FRET = 15
/** Frets the diagram shows. */
export const DIAGRAM_FRETS = 5
/** Fret positions searched for shapes; a shape spans at most four frets. */
const LAST_POSITION = 12
const SPAN = 4
const CACHE_SIZE = 64

/** Recent [find] results, most recently used last; shared by every tuning. */
const cache = new Map<string, number[][]>()

/**
 * An instrument's neck in [tuning]. Frets here are absolute and run in diagram order (low E to
 * high E on a guitar): -1 muted, 0 open. Finds playable fingerings for a chord.
 */
export class Fretboard {
  readonly tuning: Tuning
  constructor(tuning: Tuning) {
    this.tuning = tuning
  }

  get strings(): number {
    return this.tuning.strings.length
  }

  /** The MIDI note of [string] at [fret]. A short string's frets count from the nut, so it starts at its own. */
  pitch(string: number, fret: number): number {
    return this.tuning.strings[string] + (fret > 0 ? Math.max(0, fret - this.tuning.firstFret[string]) : 0)
  }

  pitchClass(string: number, fret: number): number {
    return this.pitch(string, fret) % 12
  }

  /** Pitch classes sounding in [frets]. */
  pitchClasses(frets: readonly number[]): Set<number> {
    const out = new Set<number>()
    frets.forEach((f, i) => {
      if (f >= 0) out.add(this.pitchClass(i, f))
    })
    return out
  }

  /** The lowest sounding pitch class, or null if every string is muted. */
  bass(frets: readonly number[]): number | null {
    let best = -1
    let lowest = Infinity
    frets.forEach((f, i) => {
      if (f < 0) return
      const p = this.pitch(i, f)
      if (p < lowest) {
        lowest = p
        best = i
      }
    })
    return best < 0 ? null : this.pitchClass(best, frets[best])
  }

  /**
   * Playable shapes holding only [chord]'s tones, with every tone not in its optional degrees,
   * and its bass (or root) lowest. Off the guitar the lowest note only has to be the bass of a
   * slash chord; for others it is just preferred. Best first: low on the neck, few muted
   * strings, compact. Results are cached.
   */
  find(chord: ChordSpec, limit = 48): number[][] {
    const key = `${this.tuning.id}#${specKey(chord)}#${limit}`
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      return hit.map((f) => [...f])
    }
    const found = this.search(chord, limit)
    cache.set(key, found)
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
    return found.map((f) => [...f])
  }

  private search(chord: ChordSpec, limit: number): number[][] {
    const count = this.strings
    const tuning = this.tuning
    const bass = chord.bass ?? chord.root
    // A slash chord's bass may be outside the chord (C/D).
    const allowed = specPitchClasses(chord)
    allowed.add(bass)
    const opt = optionalDegrees(chord)
    const required = new Set(tones(chord).filter((t) => !opt.has(t.degree)).map((t) => (chord.root + pitchOffset(t)) % 12))
    // With strings in pitch order the leftmost sounding one is the bass, which prunes the search early.
    const bassRequired = tuning.instrument.rootInBass || chord.bass != null
    const bassFirst = bassRequired && !tuning.reentrant
    const minSounding = allowed.size <= 2 ? 2 : Math.max(3, Math.min(required.size, 4, count))
    // Muting strings is a guitar habit; a ukulele or mandolin player strums them all.
    const mutePenalty = f32(tuning.instrument.rootInBass ? 0.8 : 1.6)
    const found = new Map<string, [number[], number]>()
    const frets: number[] = new Array(count).fill(0)

    const score = (): number => {
      const sounding: number[] = []
      frets.forEach((f, i) => {
        if (f >= 0) sounding.push(i)
      })
      const fretted = frets.filter((f) => f > 0)
      let interior = 0
      for (let i = sounding[0]; i <= sounding[sounding.length - 1]; i++) if (frets[i] < 0) interior++
      let s = 0
      if (fretted.length > 0) {
        const max = Math.max(...fretted)
        const min = Math.min(...fretted)
        const span = max - min
        s = f32(s + f32(f32(f32((min - 1) * f32(0.5)) + f32(span * f32(0.4))) + f32(fretted.length * f32(0.25))))
        // Reaching across four frets is a stretch; a barre a few frets up is easier.
        if (span >= 3) s = f32(s + 1)
        // Open strings mixed into a shape far up the neck sound and feel odd.
        if (max >= 4) s = f32(s + f32(frets.filter((f) => f === 0).length * f32(1.2)))
      }
      s = f32(s + f32(f32((count - sounding.length) * mutePenalty) + f32(interior * f32(1.5))))
      const have = this.pitchClasses(frets)
      let missing = 0
      for (const pc of allowed) if (!have.has(pc)) missing++
      s = f32(s + f32(missing * f32(1.2)))
      if (sounding.length < Math.min(4, count)) s = f32(s + 1)
      if (this.bass(frets) !== bass) s = f32(s + f32(0.5))
      return s
    }

    let requiredMask = 0
    for (const pc of required) requiredMask |= 1 << pc

    // Runs for every candidate on the neck, so it allocates nothing until a shape passes.
    const check = () => {
      let sounding = 0
      let first = -1
      let last = -1
      let mask = 0
      let lowest = Number.MAX_SAFE_INTEGER
      let lowestPc = -1
      for (let s = 0; s < count; s++) {
        const fret = frets[s]
        if (fret < 0) continue
        sounding++
        if (first < 0) first = s
        last = s
        const p = this.pitch(s, fret)
        mask |= 1 << p % 12
        if (p < lowest) {
          lowest = p
          lowestPc = p % 12
        }
      }
      if (sounding < minSounding) return
      // At most one muted string between sounding ones.
      if (last - first + 1 - sounding > 1) return
      if (bassRequired && lowestPc !== bass) return
      if ((mask & requiredMask) !== requiredMask) return
      if (!fingerable(frets)) return
      const key = frets.join(',')
      if (!found.has(key)) found.set(key, [[...frets], score()])
    }

    const place = (string: number, low: number, anySounding: boolean): void => {
      if (string === count) {
        check()
        return
      }
      // Muted, open, or a fret in this position's four-fret window, as long as it's a chord tone.
      // A short string (the banjo's 5th) is left open or muted.
      const top = tuning.firstFret[string] > 0 ? 0 : low + SPAN - 1
      for (let fret = -1; fret <= top; fret++) {
        if (fret >= 1 && fret < low) continue
        if (fret >= 0) {
          const pc = this.pitchClass(string, fret)
          if (!allowed.has(pc)) continue
          if (bassFirst && !anySounding && pc !== bass) continue
        }
        frets[string] = fret
        place(string + 1, low, anySounding || fret >= 0)
      }
      frets[string] = -1
    }

    for (let low = 1; low <= LAST_POSITION; low++) place(0, low, false)
    // Ties keep the order a Java HashMap would list them in, as on Android.
    return javaHashMapOrder([...found.entries()])
      .map(([, v], i) => ({ v, i }))
      .sort((a, b) => a.v[1] - b.v[1] || a.i - b.i)
      .slice(0, limit)
      .map((x) => x.v[0])
  }
}

/** Standard-tuned guitar. */
export const GUITAR = new Fretboard(GUITAR_STANDARD)

/**
 * Fingers for [frets], or null if it takes more than four. Five or more fretted notes put
 * the first finger across the lowest fret as a barre (F: `133211`); otherwise each note
 * gets its own finger, in order of fret and then string (C: `x32010` → `032010`).
 */
export function fingering(frets: readonly number[]): Fingering | null {
  const fingers: number[] = new Array(frets.length).fill(0)
  const fretted = frets.map((_, i) => i).filter((i) => frets[i] > 0)
  if (fretted.length === 0) return { fingers, barreFret: 0 }
  const low = Math.min(...fretted.map((i) => frets[i]))
  const atLow = fretted.filter((i) => frets[i] === low)
  let barre = 0
  let next = 1
  let rest = fretted
  if (fretted.length > 4 && atLow.length >= 2) {
    const first = atLow[0]
    const last = atLow[atLow.length - 1]
    // Nothing under the barre may ring open or be muted.
    let ok = true
    for (let s = first; s <= last; s++) if (frets[s] < low) ok = false
    if (ok) {
      barre = low
      for (let s = first; s <= last; s++) if (frets[s] === low) fingers[s] = 1
      next = 2
      rest = fretted.filter((i) => fingers[i] === 0)
    }
  }
  for (const s of [...rest].sort((a, b) => frets[a] - frets[b] || a - b)) {
    if (next > 4) return null
    fingers[s] = next++
  }
  return { fingers, barreFret: barre }
}

/** Whether [fingering] finds fingers for [frets], worked out without building them. */
export function fingerable(frets: readonly number[]): boolean {
  let fretted = 0
  let low = Number.MAX_SAFE_INTEGER
  for (const f of frets) {
    if (f > 0) {
      fretted++
      if (f < low) low = f
    }
  }
  if (fretted <= 4) return true
  const first = frets.indexOf(low)
  const last = frets.lastIndexOf(low)
  if (first === last) return false
  for (let s = first; s <= last; s++) if (frets[s] < low) return false
  // The barre takes the first finger; the other three cover the rest.
  return fretted - frets.filter((f) => f === low).length <= 3
}

/** The diagram position for [frets]: first position if every note is within the first four frets, else the lowest fret. */
export function naturalBase(frets: readonly number[]): number {
  const fretted = frets.filter((f) => f > 0)
  return fretted.length === 0 || Math.max(...fretted) <= 4 ? 1 : Math.min(...fretted)
}

/** [frets] as a diagram starting at fret [base]; every fretted note must lie within its five frets. */
export function toVoicing(frets: readonly number[], base = naturalBase(frets)): Voicing {
  const f = fingering(frets)
  return {
    frets: frets.map((x) => (x > 0 ? x - base + 1 : x)),
    fingers: f?.fingers ?? frets.map(() => 0),
    baseFret: base,
    barres: f != null && f.barreFret > 0 ? [f.barreFret - base + 1] : [],
  }
}

/** The absolute frets of a diagram's [voicing]. */
export function absolute(voicing: Voicing): number[] {
  return voicing.frets.map((f) => (f > 0 ? f + voicing.baseFret - 1 : f))
}

/** The shapes of [groups] in order, each shape once (FavoriteShapes.ordered). */
export function orderedShapes(...groups: (readonly (readonly number[])[])[]): number[][] {
  const seen = new Set<string>()
  const out: number[][] = []
  for (const g of groups) for (const s of g) {
    const k = s.join(',')
    if (seen.has(k)) continue
    seen.add(k)
    out.push([...s])
  }
  return out
}
