import { useEffect, useMemo, useState } from 'react'
import { bassName, parseChord, type ChordSpec } from '../chords/ChordSpec'
import { Fretboard, orderedShapes } from '../chords/Fretboard'
import { usePrefs, Prefs, type DotLabel } from '../data/Prefs'
import { ShapeLibrary } from '../data/ShapeLibrary'
import { useObservable } from '../data/Observable'
import { arraysEqual } from '../util/kotlin'
import { navigate } from '../router'
import { ChordDiagram } from './ChordDiagram'
import { IconButton } from './common'

/** Generated shapes offered in a pop-up; the best come first, so a dozen is plenty. */
const GENERATED_LIMIT = 12

export interface Shapes {
  /** The shapes shown first: the song's own, then My shapes (or generated ones if there are none). */
  readonly shown: number[][]
  readonly spec: ChordSpec | null
  /** Generated shapes behind More shapes, when My shapes are shown. */
  readonly more: number[][] | null
}

/** The shapes for chord [name] on [board]: the song's [defined] one first, then My shapes, else generated. */
export function findShapes(name: string, board: Fretboard, defined: readonly number[] | null = null): Shapes {
  const mine = ShapeLibrary.shapes.shapes(board.tuning, name)
  const spec = parseChord(name)
  const def = defined ? [defined] : []
  if (!spec) return { shown: orderedShapes(def, mine), spec: null, more: null }
  const generated = board.find(spec, GENERATED_LIMIT)
  return mine.length === 0 ? { shown: orderedShapes(def, generated), spec, more: null } : { shown: orderedShapes(def, mine), spec, more: generated }
}

export const DOT_LABELS: { id: DotLabel; text: string }[] = [
  { id: 'FINGERS', text: '123' },
  { id: 'DEGREES', text: 'R35' },
  { id: 'NOTES', text: 'CEG' },
]

export function nextDotLabel(d: DotLabel): DotLabel {
  const i = DOT_LABELS.findIndex((x) => x.id === d)
  return DOT_LABELS[(i + 1) % DOT_LABELS.length].id
}

/** Whether a key event is one of the pedal's: true forward, false back, null otherwise. */
export function pedalDirection(e: KeyboardEvent): boolean | null {
  if (Prefs.pedalForward.includes(e.key) || Prefs.pedalForward.includes(e.code)) return true
  if (Prefs.pedalBack.includes(e.key) || Prefs.pedalBack.includes(e.code)) return false
  return null
}

/**
 * A chord's shapes in a pop-up over the song: arrows (or the pedal) step through them, the star
 * saves the shape on show to My shapes, More shapes adds generated ones.
 */
export function ChordPopup({ name, defined, onClose }: { name: string; defined?: readonly number[] | null; onClose: () => void }) {
  const prefs = usePrefs()
  useObservable(ShapeLibrary)
  const board = prefs.fretboard
  const flats = useMemo(() => /^[A-G]b/.test(name), [name])
  const base = useMemo(() => findShapes(name, board, defined ?? null), [name, board, defined])
  const [showMore, setShowMore] = useState(false)
  const shapes = showMore && base.more ? orderedShapes(base.shown, base.more) : base.shown
  const [index, setIndex] = useState(0)
  const shape = shapes[Math.min(index, shapes.length - 1)]
  const saved = shape != null && ShapeLibrary.shapes.contains(board.tuning, name, shape)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = pedalDirection(e)
      if (e.key === 'Escape') onClose()
      else if (dir != null) setIndex((i) => (i + (dir ? 1 : -1) + shapes.length) % Math.max(shapes.length, 1))
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [shapes.length, onClose])

  const toggleSave = () => {
    if (!shape) return
    if (saved) ShapeLibrary.shapes.remove(board.tuning, name, shape, Date.now())
    else ShapeLibrary.shapes.add(board.tuning, name, shape, Date.now())
    void ShapeLibrary.save()
  }

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" style={{ width: 'min(340px, 100%)' }}>
        <div className="chord-card">
          <h3>{name}</h3>
          {base.spec && base.spec.bass != null && <div className="muted">bass: {bassName(base.spec, base.spec.bass, flats)}</div>}
          {shape ? (
            <>
              <ChordDiagram frets={shape} board={board} spec={base.spec} label={prefs.dotLabel} flats={flats} width={190} />
              <div className="shape-nav">
                <IconButton icon="left" label="Previous shape" onClick={() => setIndex((index - 1 + shapes.length) % shapes.length)} disabled={shapes.length < 2} />
                <span className="muted">
                  {Math.min(index, shapes.length - 1) + 1} / {shapes.length}
                </span>
                <IconButton icon="right" label="Next shape" onClick={() => setIndex((index + 1) % shapes.length)} disabled={shapes.length < 2} />
              </div>
            </>
          ) : (
            <p className="muted">No diagram found.</p>
          )}
          <div className="star-corner">
            <IconButton icon={saved ? 'star' : 'starOutline'} label={saved ? 'Remove from My shapes' : 'Save to My shapes'} className={saved ? 'star-on' : ''} onClick={toggleSave} disabled={!shape} />
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="chip" onClick={() => (Prefs.dotLabel = nextDotLabel(prefs.dotLabel))} title="What the dots say">
              Dots: {DOT_LABELS.find((d) => d.id === prefs.dotLabel)?.text}
            </button>
            {base.more && !showMore && (
              <button type="button" className="chip" onClick={() => setShowMore(true)}>
                More shapes
              </button>
            )}
            <button
              type="button"
              className="chip"
              onClick={() => {
                onClose()
                navigate('/chords', { chord: name })
              }}
            >
              Chord Builder
            </button>
          </div>
          <div className="muted" style={{ fontSize: '0.8rem' }}>
            {board.tuning.instrument.label} · {board.tuning.name}
          </div>
        </div>
      </div>
    </div>
  )
}

export function sameShape(a: readonly number[] | null | undefined, b: readonly number[] | null | undefined): boolean {
  return a != null && b != null && arraysEqual(a, b)
}
