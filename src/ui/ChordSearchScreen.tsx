import { useEffect, useMemo, useState } from 'react'
import { lesson } from '../chords/ChordLessons'
import {
  allTones, chordSpec, ChordType, copy, Extension, identify, normalized, parseChord, pitchOffset, specName, toneLabel, toneName, type Alter, type ChordSpec,
} from '../chords/ChordSpec'
import { DIAGRAM_FRETS, Fretboard, naturalBase, orderedShapes } from '../chords/Fretboard'
import { Instrument, noteName, PRESETS, custom, preset, type Tuning } from '../chords/Tuning'
import * as Transposer from '../chordpro/Transposer'
import { useObservable } from '../data/Observable'
import { Prefs, usePrefs } from '../data/Prefs'
import { ShapeLibrary } from '../data/ShapeLibrary'
import { arraysEqual } from '../util/kotlin'
import { ChordDiagram } from './ChordDiagram'
import { DOT_LABELS, nextDotLabel, pedalDirection } from './ChordCard'
import { dialog, Header, IconButton } from './common'
import { Icon } from './icons'

const ALTER_LABEL: Record<Alter, string> = { NONE: '—', FLAT: '♭', SHARP: '♯' }

export function ChordSearchScreen({ initial }: { initial: string | null }) {
  const prefs = usePrefs()
  useObservable(ShapeLibrary)
  const board = prefs.fretboard
  const tuning = board.tuning
  const [flats, setFlats] = useState(() => (initial ? /^[A-G]b/.test(initial) : false))
  const [spec, setSpecRaw] = useState<ChordSpec>(() => (initial ? parseChord(initial) : null) ?? chordSpec(0))
  const [query, setQuery] = useState(initial ?? '')
  const [frets, setFrets] = useState<number[] | null>(null)
  const [showNeck, setShowNeck] = useState(false)

  const setSpec = (s: ChordSpec) => {
    setSpecRaw(normalized(s))
    setFrets(null)
  }
  const name = specName(spec, flats)
  const generated = useMemo(() => board.find(spec, 48), [board, spec])
  const mine = ShapeLibrary.shapes.shapes(tuning, name)
  const alternatives = orderedShapes(mine, generated)
  const shape = frets ?? alternatives[0] ?? null
  const strings = tuning.strings.length

  // A shape that doesn't fit this neck (after switching instrument) is dropped.
  useEffect(() => {
    if (frets && frets.length !== strings) setFrets(null)
  }, [frets, strings])

  // The pedal steps through the alternatives.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return
      const dir = pedalDirection(e)
      if (dir == null || alternatives.length === 0) return
      e.preventDefault()
      const i = shape ? alternatives.findIndex((a) => arraysEqual(a, shape)) : -1
      setFrets(alternatives[(i + (dir ? 1 : -1) + alternatives.length) % alternatives.length])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // What the shape on show plays, named from its notes.
  const played = useMemo(() => {
    if (!shape) return null
    const bass = board.bass(shape)
    if (bass == null) return null
    const names = identify(board.pitchClasses(shape), bass, 3).map((s) => specName(s, flats))
    return names
  }, [shape, board, flats])
  const matches = played != null && played[0] === name

  const saved = shape != null && ShapeLibrary.shapes.contains(tuning, name, shape)
  const toggleSave = () => {
    if (!shape) return
    if (saved) ShapeLibrary.shapes.remove(tuning, name, shape, Date.now())
    else ShapeLibrary.shapes.add(tuning, name, shape, Date.now())
    void ShapeLibrary.save()
  }

  const tap = (s: number, fret: number) => {
    const f = [...(shape ?? new Array(strings).fill(-1))]
    if (fret === -1) f[s] = -1
    else if (fret === 0) f[s] = f[s] === 0 ? -1 : 0
    else f[s] = fret
    setFrets(f)
  }
  const slide = (by: number) => {
    if (!shape) return
    const moved = shape.map((f) => (f > 0 ? f + by : f))
    if (moved.some((f) => f > 0 && (f < 1 || f > 15))) return
    setFrets(moved)
  }

  const showLesson = async () => {
    const l = lesson(spec, flats)
    await dialog({
      title: `Why ${l.name}?`,
      wide: true,
      body: (
        <div className="lesson">
          <p>
            <b>Formula:</b> {l.formula}
          </p>
          {l.builtFrom && <p>{l.builtFrom}</p>}
          <table>
            <tbody>
              {l.tones.map((t) => (
                <tr key={t.label} style={{ opacity: t.sounding ? 1 : 0.5 }}>
                  <td style={{ fontWeight: 700 }}>{t.note}</td>
                  <td>{t.label}</td>
                  <td>{t.interval}{t.sounding ? '' : ' (left out)'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {l.about.map((a, i) => (
            <p key={i}>{a}</p>
          ))}
        </div>
      ),
      buttons: [{ label: 'OK', value: 'ok', primary: true }],
    })
  }

  const rootNames = Array.from({ length: 12 }, (_, pc) => Transposer.noteName(pc, flats))
  const tones = allTones(spec)

  return (
    <div className="screen">
      <Header title="Chord Builder">
        <button type="button" className="chip" onClick={() => void chooseTuning()} title="Instrument and tuning">
          {tuning.instrument.label} · {tuning.name}
        </button>
      </Header>
      <div className="screen-body">
        <div className="library-tools">
          <div className="search-pill">
            <Icon name="search" />
            <input
              placeholder="Type a chord, e.g. F#m7 or D/F#"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                const p = parseChord(e.target.value.trim())
                if (p) {
                  setFlats(/^[A-G]b/.test(e.target.value.trim()))
                  setSpec(p)
                }
              }}
            />
            {query && <IconButton icon="close" label="Clear" onClick={() => setQuery('')} />}
          </div>
        </div>
        <div className="builder">
          <div className="card">
            <div className="builder-controls">
              <label>
                Root
                <select value={spec.root} onChange={(e) => setSpec(copy(spec, { root: Number(e.target.value) }))}>
                  {rootNames.map((n, pc) => (
                    <option key={pc} value={pc}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                Naming
                <select value={flats ? 'b' : '#'} onChange={(e) => setFlats(e.target.value === 'b')}>
                  <option value="#">♯ sharps</option>
                  <option value="b">♭ flats</option>
                </select>
              </label>
              <label>
                Type
                <select value={spec.type.name} onChange={(e) => setSpec(copy(spec, { type: ChordType.entries.find((t) => t.name === e.target.value)! }))}>
                  {ChordType.entries.map((t) => (
                    <option key={t.name} value={t.name}>{t.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Extension
                <select value={spec.ext.name} onChange={(e) => setSpec(copy(spec, { ext: Extension.entries.find((x) => x.name === e.target.value)! }))}>
                  {spec.type.extensions.map((x) => (
                    <option key={x.name} value={x.name}>{x.label || 'None'}</option>
                  ))}
                </select>
              </label>
              <label>
                Bass
                <select value={spec.bass ?? ''} onChange={(e) => setSpec(copy(spec, { bass: e.target.value === '' ? null : Number(e.target.value) }))}>
                  <option value="">Root</option>
                  {rootNames.map((n, pc) => pc !== spec.root && <option key={pc} value={pc}>/{n}</option>)}
                </select>
              </label>
              {spec.type.alterableFifth && (
                <label>
                  5th
                  <AlterSelect value={spec.fifth} options={['NONE', 'FLAT', 'SHARP']} onChange={(fifth) => setSpec(copy(spec, { fifth }))} />
                </label>
              )}
              {spec.type !== ChordType.POWER && (
                <>
                  <label>
                    9th
                    <AlterSelect value={spec.ninth} options={['NONE', 'FLAT', 'SHARP']} onChange={(ninth) => setSpec(copy(spec, { ninth }))} />
                  </label>
                  <label>
                    11th
                    <AlterSelect value={spec.eleventh} options={['NONE', 'SHARP']} onChange={(eleventh) => setSpec(copy(spec, { eleventh }))} />
                  </label>
                  <label>
                    13th
                    <AlterSelect value={spec.thirteenth} options={['NONE', 'FLAT']} onChange={(thirteenth) => setSpec(copy(spec, { thirteenth }))} />
                  </label>
                </>
              )}
            </div>
            <div style={{ marginTop: 12 }}>
              <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 4 }}>Tones (tap to leave one out)</div>
              <div className="tone-toggles">
                {tones.map((t) => (
                  <button
                    key={t.degree}
                    type="button"
                    className={`chip${spec.omit.has(t.degree) ? '' : ' on'}`}
                    disabled={t.degree === 1}
                    onClick={() => {
                      const omit = new Set(spec.omit)
                      if (omit.has(t.degree)) omit.delete(t.degree)
                      else omit.add(t.degree)
                      setSpec(copy(spec, { omit }))
                    }}
                  >
                    {toneName(spec, t, flats)} <small className="muted">{toneLabel(t)}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="chord-card">
              <div className="star-corner">
                <IconButton icon={saved ? 'star' : 'starOutline'} label={saved ? 'Remove from My shapes' : 'Save to My shapes'} className={saved ? 'star-on' : ''} onClick={toggleSave} disabled={!shape} />
              </div>
              <div style={{ position: 'absolute', top: 0, left: 0, display: 'flex', gap: 4 }}>
                <button type="button" className="chip" onClick={() => (Prefs.dotLabel = nextDotLabel(prefs.dotLabel))} title="What the dots say">
                  {DOT_LABELS.find((d) => d.id === prefs.dotLabel)?.text}
                </button>
                <button type="button" className="chip" onClick={() => void showLesson()} title="Why this chord?">?</button>
              </div>
              <h3>{name}</h3>
              <div className="muted" style={{ textAlign: 'center' }}>
                {tones.filter((t) => !spec.omit.has(t.degree)).map((t) => toneName(spec, t, flats)).join(' ')}
                {'  ·  '}
                {tones.filter((t) => !spec.omit.has(t.degree)).map((t) => (t.degree === 1 ? 'R' : toneLabel(t))).join(' ')}
              </div>
              {shape ? (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <IconButton icon="left" label="Down the neck" onClick={() => slide(-1)} />
                    <ChordDiagram frets={shape} board={board} spec={spec} label={prefs.dotLabel} flats={flats} width={220} onTap={tap} base={Math.max(1, Math.min(naturalBase(shape), 16 - DIAGRAM_FRETS))} />
                    <IconButton icon="right" label="Up the neck" onClick={() => slide(1)} />
                  </div>
                  {played && played.length > 0 ? (
                    <div className="muted" style={{ textAlign: 'center' }}>
                      {matches ? (played.length > 1 ? `Also ${played.slice(1).join(', ')}` : ' ') : `This shape plays ${played[0]}${played.length > 1 ? ` (or ${played.slice(1).join(', ')})` : ''}`}
                    </div>
                  ) : (
                    <div className="muted">Tap the frets to make a shape.</div>
                  )}
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="chip" onClick={() => setFrets(null)} disabled={frets == null}>Reset shape</button>
                    <button type="button" className={`chip${showNeck ? ' on' : ''}`} onClick={() => setShowNeck(!showNeck)}>Neck map</button>
                  </div>
                </>
              ) : (
                <p className="muted">No shape found on this instrument. Tap the diagram to make one.</p>
              )}
            </div>
            {showNeck && <NeckMap board={board} spec={spec} frets={shape} flats={flats} label={prefs.dotLabel} onTap={(s, f) => {
              const base = [...(shape ?? new Array(strings).fill(-1))]
              base[s] = base[s] === f ? -1 : f
              setFrets(base)
            }} />}
          </div>
        </div>

        {mine.length > 0 && (
          <>
            <div className="section-title">My shapes</div>
            <div className="shape-grid">
              {mine.map((f, i) => (
                <ShapeButton key={`m${i}`} frets={f} board={board} on={shape != null && arraysEqual(f, shape)} onClick={() => setFrets(f)} onMove={(by) => {
                  const list = [...mine]
                  const j = i + by
                  if (j < 0 || j >= list.length) return
                  ;[list[i], list[j]] = [list[j], list[i]]
                  ShapeLibrary.shapes.reorder(tuning, name, list, Date.now())
                  void ShapeLibrary.save()
                }} />
              ))}
            </div>
          </>
        )}
        <div className="section-title">{mine.length > 0 ? 'Other shapes' : 'Shapes'}</div>
        <div className="shape-grid">
          {generated
            .filter((g) => !mine.some((m) => arraysEqual(m, g)))
            .map((f, i) => (
              <ShapeButton key={i} frets={f} board={board} on={shape != null && arraysEqual(f, shape)} onClick={() => setFrets(f)} />
            ))}
        </div>
      </div>
    </div>
  )
}

function AlterSelect({ value, options, onChange }: { value: Alter; options: Alter[]; onChange: (a: Alter) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Alter)}>
      {options.map((o) => (
        <option key={o} value={o}>{ALTER_LABEL[o]}</option>
      ))}
    </select>
  )
}

function ShapeButton({ frets, board, on, onClick, onMove }: { frets: number[]; board: Fretboard; on: boolean; onClick: () => void; onMove?: (by: number) => void }) {
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className={on ? 'on' : ''} onClick={onClick} style={{ width: '100%' }}>
        <ChordDiagram frets={frets} board={board} width={76} small />
      </button>
      {onMove && on && (
        <div style={{ position: 'absolute', bottom: 2, left: 0, right: 0, display: 'flex', justifyContent: 'space-between' }}>
          <IconButton icon="left" label="Earlier" size={18} onClick={() => onMove(-1)} />
          <IconButton icon="right" label="Later" size={18} onClick={() => onMove(1)} />
        </div>
      )}
    </div>
  )
}

/** Frets 0–12 sideways, highest string on top as in tab: every place the chord's notes are, the shape on show filled. */
function NeckMap({ board, spec, frets, flats, label, onTap }: {
  board: Fretboard; spec: ChordSpec; frets: readonly number[] | null; flats: boolean; label: string; onTap: (s: number, f: number) => void
}) {
  const strings = board.strings
  const cols = 13
  const cw = 46
  const rh = 30
  const left = 40
  const tones = allTones(spec).filter((t) => !spec.omit.has(t.degree))
  const toneAt = (pc: number) => tones.find((t) => (spec.root + pitchOffset(t)) % 12 === pc)
  const rows = Array.from({ length: strings }, (_, i) => strings - 1 - i)
  return (
    <div className="neck">
      <svg width={left + cols * cw + 10} height={rh * strings + 24} className="chord-diagram">
        {Array.from({ length: cols }, (_, f) => (
          <g key={f}>
            <line className="line" x1={left + f * cw} x2={left + f * cw} y1={rh / 2} y2={rh * strings - rh / 2} strokeWidth={f === 1 ? 3 : 1} />
            <text x={left + f * cw + cw / 2} y={rh * strings + 16} textAnchor="middle" fontSize={11} opacity={0.6}>{f}</text>
          </g>
        ))}
        {rows.map((s, r) => (
          <g key={s}>
            <text x={4} y={r * rh + rh / 2 + 4} fontSize={11} opacity={0.7}>{noteName(board.tuning.strings[s], flats)}</text>
            <line className="line" x1={left} x2={left + cols * cw} y1={r * rh + rh / 2} y2={r * rh + rh / 2} strokeWidth={1} />
            {Array.from({ length: cols }, (_, f) => {
              if (board.tuning.firstFret[s] > 0 && f > 0 && f < board.tuning.firstFret[s]) return null
              const pc = board.pitchClass(s, f)
              const t = toneAt(pc)
              const cx = left + f * cw + cw / 2 - (f === 0 ? cw / 2 - 8 : 0)
              const cy = r * rh + rh / 2
              const playing = frets != null && frets[s] === f
              return (
                <g key={f} onClick={() => onTap(s, f)} style={{ cursor: 'pointer' }}>
                  <rect className="tap" x={left + f * cw} y={r * rh} width={cw} height={rh} />
                  {t && (
                    <>
                      <circle cx={cx} cy={cy} r={11} className={`dot${t.degree === 1 ? ' root' : ''}`} fillOpacity={playing ? 1 : 0.18} stroke={playing ? 'none' : 'currentColor'} strokeOpacity={0.4} />
                      <text x={cx} y={cy + 4} textAnchor="middle" fontSize={10} fontWeight={700} className={playing ? 'dot-label' : ''}>
                        {label === 'NOTES' ? toneName(spec, t, flats) : toneLabel(t)}
                      </text>
                    </>
                  )}
                </g>
              )
            })}
          </g>
        ))}
      </svg>
    </div>
  )
}

/** Instrument, string count and preset, or a custom tuning string by string. */
export async function chooseTuning(): Promise<void> {
  const state = { tuning: Prefs.tuning, flats: Prefs.tuningFlats(Prefs.tuning) }
  const r = await dialog({
    title: 'Instrument and tuning',
    wide: true,
    body: <TuningForm state={state} />,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Use', value: 'ok', primary: true }],
  })
  if (r.button !== 'ok') return
  const t = state.tuning
  if (t.isCustom) {
    const list = Prefs.customTunings.filter((c) => c.id !== t.id)
    Prefs.customTunings = [...list, t]
  }
  Prefs.tuning = t
  Prefs.setTuningFlats(t, state.flats)
}

function TuningForm({ state }: { state: { tuning: Tuning; flats: boolean } }) {
  const [t, setT] = useState(state.tuning)
  const [flats, setFlatsState] = useState(state.flats)
  const set = (n: Tuning) => {
    const known = preset(n.instrument, n.strings) ?? n
    state.tuning = known
    setT(known)
  }
  const setFlats = (f: boolean) => {
    state.flats = f
    setFlatsState(f)
  }
  const counts = t.instrument.stringCounts
  const presets = t.instrument.presets.filter((p) => p.strings.length === t.strings.length)
  const customs = Prefs.customTunings.filter((c) => c.instrument === t.instrument && c.strings.length === t.strings.length)
  const move = (by: number, only?: number) => {
    const strings = t.strings.map((m, i) => (only == null || only === i ? Math.min(Math.max(m + by, 0), 127) : m))
    set(custom(t.instrument, strings))
  }
  return (
    <div>
      <div className="editor-fields">
        <label className="field">
          <span>Instrument</span>
          <select value={t.instrument.name} onChange={(e) => set(Prefs.tuningFor(Instrument.entries.find((i) => i.name === e.target.value)!))}>
            {Instrument.entries.map((i) => (
              <option key={i.name} value={i.name}>{i.label}</option>
            ))}
          </select>
        </label>
        {counts.length > 1 && (
          <label className="field">
            <span>Strings</span>
            <select value={t.strings.length} onChange={(e) => set(t.instrument.presets.find((p) => p.strings.length === Number(e.target.value))!)}>
              {counts.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Tuning</span>
          <select value={t.id} onChange={(e) => set([...PRESETS, ...customs].find((p) => p.id === e.target.value) ?? t)}>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>{p.name} ({p.noteNamesIn(flats)})</option>
            ))}
            {customs.map((p) => (
              <option key={p.id} value={p.id}>Custom ({p.noteNamesIn(flats)})</option>
            ))}
            {t.isCustom && !customs.some((c) => c.id === t.id) && <option value={t.id}>Custom ({t.noteNamesIn(flats)})</option>}
          </select>
        </label>
        <label className="field">
          <span>Spelling</span>
          <select value={flats ? 'b' : '#'} onChange={(e) => setFlats(e.target.value === 'b')}>
            <option value="#">♯ sharps</option>
            <option value="b">♭ flats</option>
          </select>
        </label>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0' }}>
        <b style={{ flex: 1, fontSize: '1.1rem' }}>{t.noteNamesIn(flats)}</b>
        <IconButton icon="down" label="All down a semitone" onClick={() => move(-1)} />
        <IconButton icon="up" label="All up a semitone" onClick={() => move(1)} />
      </div>
      {[...t.strings.keys()].reverse().map((i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="muted" style={{ width: 24 }}>{t.strings.length - i}</span>
          <div style={{ flex: 1, height: 1 + (t.strings.length - i) * 0.6, background: 'var(--fg-muted)' }} />
          <IconButton icon="remove" label="Lower" onClick={() => move(-1, i)} />
          <span style={{ width: 44, textAlign: 'center', fontWeight: 600 }}>{noteName(t.strings[i], flats)}</span>
          <IconButton icon="add" label="Higher" onClick={() => move(1, i)} />
        </div>
      ))}
    </div>
  )
}
