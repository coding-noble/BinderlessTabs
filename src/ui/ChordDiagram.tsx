import { allTones, pitchOffset, toneLabel, toneName, type ChordSpec } from '../chords/ChordSpec'
import { DIAGRAM_FRETS, Fretboard, toVoicing } from '../chords/Fretboard'
import type { DotLabel } from '../data/Prefs'
import * as Transposer from '../chordpro/Transposer'

/**
 * A chord shape drawn as a diagram: strings up and down, frets across, dots with finger
 * numbers (or degrees, or note names), barres, X and O above the nut, and the base fret when
 * above first position. [frets] are absolute (see Fretboard). With [onTap] it is editable:
 * tap a fret to put a finger there (the same dot again lifts it), above the nut to mute or
 * open a string.
 */
export function ChordDiagram({
  frets, board, spec, label = 'FINGERS', flats = false, width = 150, small = false, base, onTap,
}: {
  frets: readonly number[]
  board: Fretboard
  spec?: ChordSpec | null
  label?: DotLabel
  flats?: boolean
  width?: number
  small?: boolean
  /** The fret the diagram starts at; the shape's natural one by default. */
  base?: number
  onTap?: (string: number, fret: number) => void
}) {
  const strings = frets.length
  const v = toVoicing(frets, base)
  const sx = 20
  const fy = small ? 22 : 24
  const left = small ? 18 : 26
  const top = small ? 18 : 24
  const gridW = sx * (strings - 1)
  const gridH = fy * DIAGRAM_FRETS
  const vbW = left + gridW + (small ? 10 : 16)
  const vbH = top + gridH + (small ? 6 : 12)
  const x = (s: number) => left + s * sx
  const y = (f: number) => top + (f - 0.5) * fy
  const r = small ? 7.5 : 8

  // What each dot says.
  const dotText = (s: number): string => {
    if (label === 'FINGERS') return v.fingers[s] > 0 ? String(v.fingers[s]) : ''
    if (!spec) return ''
    const pc = board.pitchClass(s, frets[s])
    const t = allTones(spec).find((x2) => (spec.root + pitchOffset(x2)) % 12 === pc)
    if (label === 'DEGREES') return t ? toneLabel(t) : ''
    return t ? toneName(spec, t, flats) : Transposer.noteName(pc, flats)
  }
  const isRoot = (s: number) => spec != null && frets[s] >= 0 && board.pitchClass(s, frets[s]) === spec.root

  const barre = v.barres[0]
  let barreFrom = -1
  let barreTo = -1
  if (barre != null) {
    v.fingers.forEach((f, s) => {
      if (f === 1 && v.frets[s] === barre) {
        if (barreFrom < 0) barreFrom = s
        barreTo = s
      }
    })
  }

  return (
    <svg className="chord-diagram" width={width} viewBox={`0 0 ${vbW} ${vbH}`} role="img" aria-label="Chord diagram">
      {/* Frets */}
      {Array.from({ length: DIAGRAM_FRETS + 1 }, (_, i) => (
        <line key={`f${i}`} className="line" x1={left} x2={left + gridW} y1={top + i * fy} y2={top + i * fy} strokeWidth={i === 0 && v.baseFret === 1 ? 4 : 1.2} />
      ))}
      {/* Strings */}
      {Array.from({ length: strings }, (_, s) => (
        <line key={`s${s}`} className="line" x1={x(s)} x2={x(s)} y1={top} y2={top + gridH} strokeWidth={1.2} />
      ))}
      {v.baseFret > 1 && (
        <text x={left - 6} y={y(1) + 4} textAnchor="end" fontSize={small ? 11 : 11}>
          {small ? v.baseFret : `${v.baseFret}fr`}
        </text>
      )}
      {/* Muted and open strings */}
      {v.frets.map((f, s) =>
        f < 0 ? (
          <text key={`m${s}`} x={x(s)} y={top - 6} textAnchor="middle" fontSize={small ? 11 : 13}>
            ×
          </text>
        ) : f === 0 ? (
          <circle key={`o${s}`} cx={x(s)} cy={top - 9} r={small ? 3.5 : 4.5} fill="none" className="line" stroke="currentColor" strokeWidth={1.3} />
        ) : null,
      )}
      {barre != null && barreFrom >= 0 && barreTo > barreFrom && (
        <rect className="dot" x={x(barreFrom) - r} y={y(barre) - r} width={x(barreTo) - x(barreFrom) + 2 * r} height={2 * r} rx={r} />
      )}
      {v.frets.map((f, s) =>
        f > 0 && f <= DIAGRAM_FRETS ? (
          <g key={`d${s}`}>
            <circle className={`dot${isRoot(s) ? ' root' : ''}`} cx={x(s)} cy={y(f)} r={r} />
            {!small && dotText(s) && (
              <text className="dot-label" x={x(s)} y={y(f) + 4} textAnchor="middle" fontSize={dotText(s).length > 1 ? 8.5 : 11}>
                {dotText(s)}
              </text>
            )}
          </g>
        ) : null,
      )}
      {onTap &&
        Array.from({ length: strings }, (_, s) => (
          <g key={`t${s}`}>
            <rect className="tap" x={x(s) - sx / 2} y={0} width={sx} height={top} onClick={() => onTap(s, frets[s] < 0 ? 0 : -1)} />
            {Array.from({ length: DIAGRAM_FRETS }, (_, i) => (
              <rect
                key={i}
                className="tap"
                x={x(s) - sx / 2}
                y={top + i * fy}
                width={sx}
                height={fy}
                onClick={() => {
                  const abs = i + v.baseFret
                  onTap(s, frets[s] === abs ? 0 : abs)
                }}
              />
            ))}
          </g>
        ))}
    </svg>
  )
}
