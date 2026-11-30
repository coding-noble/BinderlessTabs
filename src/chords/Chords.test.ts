import { describe, expect, it } from 'vitest'
import { ALTERS, ChordType, Extension, chordSpec, identify, parseChord, specEquals, specName, toneLabel, toneName, tones } from './ChordSpec'
import { Fretboard, GUITAR, absolute, fingerable, fingering, toVoicing } from './Fretboard'
import { GUITAR_STANDARD, Instrument, PRESETS, byId, custom } from './Tuning'

const fmt = (f: readonly number[]) => f.map((x) => (x < 0 ? 'x' : x.toString(16))).join('')
const parseFrets = (s: string) => [...s].map((c) => (c === 'x' ? -1 : parseInt(c, 16)))
const board = (id: string) => new Fretboard(byId(id)!)
const shapes = (b: Fretboard, name: string, top = 3) => b.find(parseChord(name)!).slice(0, top).map(fmt)
const expectTop = (b: Fretboard, name: string, shape: string, top = 3) => expect(shapes(b, name, top), name).toContain(shape)

describe('GuitarShapes', () => {
  const classic: [string, string][] = [
    ['C', 'x32010'], ['Cm', 'x31013'], ['C7', 'x32310'], ['Csus4', 'x33011'], ['Cdim', 'x31x12'],
    ['C#', 'x43121'], ['C#m', 'x4212x'], ['C#maj7', 'x43111'], ['C#sus4', 'x4412x'],
    ['D', 'xx0232'], ['Dm', 'xx0231'], ['D7', 'xx0212'], ['Dmaj7', 'xx0222'], ['Dsus4', 'xx0233'], ['Ddim', 'xx01x1'],
    ['Eb', 'xx1343'], ['Ebm', 'xx1342'], ['Eb7', 'xx1323'], ['Ebsus4', 'xx1344'], ['Ebdim', 'xx12x2'],
    ['E', '022100'], ['Em', '022000'], ['E7', '020100'], ['Emaj7', '021100'], ['Esus4', '022200'],
    ['F', '133211'], ['Fm', '133111'], ['F7', '131211'], ['Fsus4', '133311'],
    ['F#', '244322'], ['F#m', '244222'], ['F#7', '242322'], ['F#maj7', '243322'], ['F#sus4', '244422'], ['F#dim', '20x21x'],
    ['G', '320003'], ['Gm', '310033'], ['G7', '320001'], ['Gmaj7', '320002'], ['Gsus4', '330013'],
    ['Ab', '43111x'], ['Abm', '466444'], ['Abmaj7', '465544'],
    ['A', 'x02220'], ['Am', 'x02210'], ['A7', 'x02020'], ['Am7', 'x02010'], ['Amaj7', 'x02120'], ['Asus4', 'x02230'], ['Adim', 'x0121x'],
    ['Bb', 'x13331'], ['Bbm', 'x13321'], ['Bb7', 'x13131'], ['Bbmaj7', 'x13231'], ['Bbsus4', 'x13341'], ['Bbdim', 'x1232x'],
    ['B7', 'x21202'], ['Bdim', 'x20x01'], ['B', 'x24442'], ['Bm', 'x24432'],
  ]
  it('ranks classic shapes first', () => {
    const misses = classic
      .map(([name, shape]) => {
        const found = shapes(GUITAR, name)
        return found.includes(shape) ? null : `${name}: ${shape} not in ${found}`
      })
      .filter(Boolean)
    expect(misses).toEqual([])
  })
})

describe('Fretboard', () => {
  it('ukulele', () => {
    const uke = board('ukulele-standard')
    expectTop(uke, 'C', '0003')
    expectTop(uke, 'G', '0232')
    expectTop(uke, 'F', '2010')
    expectTop(uke, 'Am', '2000')
  })
  it('mandolin', () => {
    const m = board('mandolin-standard')
    expectTop(m, 'G', '0023')
    expectTop(m, 'C', '0230')
    expectTop(m, 'D', '2002')
  })
  it('banjo', () => {
    const b = board('banjo-open-g')
    expectTop(b, 'G', '00000')
    expectTop(b, 'C', '02012')
    for (const name of ['C', 'D', 'Em', 'A7', 'F']) expect(b.find(parseChord(name)!).every((f) => f[0] <= 0)).toBe(true)
  })
  it('drop D', () => expectTop(board('guitar-drop-d'), 'D', '000232'))
  it('bass is the lowest pitch', () => {
    const uke = board('ukulele-standard')
    expect(uke.bass(parseFrets('0232'))).toBe(2)
    const gOverB = uke.find(chordSpec(7, { bass: 11 }))
    expect(gOverB.length).toBeGreaterThan(0)
    expect(gOverB.every((f) => uke.bass(f) === 11)).toBe(true)
    const banjo = board('banjo-open-g')
    expect(banjo.pitch(0, 6)).toBe(68)
    expect(banjo.pitch(0, 0)).toBe(67)
  })
  it('slash bass outside the chord', () => {
    for (const name of ['C/D', 'B/A', 'G/A']) {
      const chord = parseChord(name)!
      const found = GUITAR.find(chord)
      expect(found.length).toBeGreaterThan(0)
      expect(found.every((f) => GUITAR.bass(f) === chord.bass)).toBe(true)
    }
    expectTop(GUITAR, 'C/D', 'xx0010', 1)
  })
  it('tunings', () => {
    expect(GUITAR_STANDARD.reentrant).toBe(false)
    expect(byId('ukulele-standard')!.reentrant).toBe(true)
    expect(byId('ukulele-low-g')!.reentrant).toBe(false)
    expect(GUITAR_STANDARD.noteNames).toBe('E A D G B E')
    expect(byId('guitar-half-down')!.noteNames).toBe('Eb Ab Db Gb Bb Eb')
    expect(byId('guitar-open-d')!.noteNames).toBe('D A D F# A D')
    expect(byId('guitar-open-e')!.noteNames).toBe('E B E G# B E')
    expect(byId('guitar-c-standard')!.noteNames).toBe('C F Bb Eb G C')
    expect(byId('guitar-drop-b')!.noteNames).toBe('B F# B E G# C#')
    for (const t of PRESETS) expect(t.noteNames.includes('#') && t.noteNames.replaceAll('B', '').includes('b')).toBe(false)
    expect(Instrument.entries[0]).toBe(Instrument.GUITAR)
    expect(Instrument.GUITAR.presets[0]).toBe(GUITAR_STANDARD)
    const c = custom(Instrument.BANJO, [67, 50, 55, 59, 64])
    const read = byId(c.id)!
    expect(read.firstFret[0]).toBe(5)
    expect(read.strings[4]).toBe(64)
    expect(byId('custom:GUITAR:x')).toBeNull()
    expect(byId('nope')).toBeNull()
  })
  it('cached results can be changed safely', () => {
    const first = GUITAR.find(chordSpec(0))
    first[0][0] = 9
    expect(GUITAR.find(chordSpec(0))[0][0]).toBe(-1)
  })
  it('fingerable agrees with fingering', () => {
    const frets = new Array(6).fill(0)
    for (let n = 0; n < 8 ** 6; n++) {
      for (let s = 0; s < 6; s++) frets[s] = (Math.floor(n / 8 ** s) % 8) - 1
      if ((fingering(frets) != null) !== fingerable(frets)) throw new Error(frets.join(','))
    }
  })
})

describe('ChordTheory', () => {
  const name = (frets: string) => {
    const f = parseFrets(frets)
    const bass = GUITAR.bass(f)
    if (bass == null) return null
    const s = identify(GUITAR.pitchClasses(f), bass)[0]
    return s ? specName(s, false) : null
  }
  it('names specs', () => {
    expect(specName(chordSpec(0), false)).toBe('C')
    expect(specName(chordSpec(6, { type: ChordType.MINOR_SEVEN }), false)).toBe('F#m7')
    expect(specName(chordSpec(10, { type: ChordType.MAJOR_SEVEN, ext: Extension.NINE }), true)).toBe('Bbmaj9')
    expect(specName(chordSpec(7, { type: ChordType.SEVEN, ninth: 'FLAT' }), false)).toBe('G7b9')
    expect(specName(chordSpec(0, { fifth: 'FLAT' }), false)).toBe('C(b5)')
    expect(specName(chordSpec(7, { omit: new Set([5]) }), false)).toBe('G(no5)')
    expect(specName(chordSpec(0, { type: ChordType.SEVEN, omit: new Set([5]) }), false)).toBe('C7')
    expect(specName(chordSpec(0, { type: ChordType.SIX, ext: Extension.ADD9 }), false)).toBe('C6/9')
    expect(specName(chordSpec(2, { bass: 6 }), false)).toBe('D/F#')
    expect(specName(chordSpec(8, { bass: 0 }), true)).toBe('Ab/C')
    expect(ALTERS.length).toBe(3)
  })
  it('spells notes from the root', () => {
    const ab = chordSpec(8)
    expect(tones(ab).map((t) => toneName(ab, t, true))).toEqual(['Ab', 'C', 'Eb'])
    const e = chordSpec(4, { type: ChordType.SEVEN })
    expect(tones(e).map((t) => toneName(e, t, false))).toEqual(['E', 'G#', 'B', 'D'])
    const cm = chordSpec(0, { type: ChordType.MINOR })
    expect(tones(cm).map((t) => toneName(cm, t, false))).toEqual(['C', 'Eb', 'G'])
    expect(tones(cm).map(toneLabel)).toEqual(['R', 'b3', '5'])
  })
  it('parses typed names', () => {
    const eq = (a: string, b: ReturnType<typeof chordSpec>) => expect(specEquals(parseChord(a)!, b), a).toBe(true)
    eq('Bbmaj7', chordSpec(10, { type: ChordType.MAJOR_SEVEN }))
    eq('A#M7', chordSpec(10, { type: ChordType.MAJOR_SEVEN }))
    eq('D/F#', chordSpec(2, { bass: 6 }))
    eq('Am7b5', chordSpec(9, { type: ChordType.HALF_DIM }))
    eq('G7#5', chordSpec(7, { type: ChordType.SEVEN, fifth: 'SHARP' }))
    eq('Csus', chordSpec(0, { type: ChordType.SUS4 }))
    eq('E-', chordSpec(4, { type: ChordType.MINOR }))
    expect(parseChord('C13')).not.toBeNull()
    expect(parseChord('Hello')).toBeNull()
  })
  it('recognizes shapes', () => {
    const cases: [string, string][] = [
      ['C', 'x32010'], ['G', '320003'], ['Am', 'x02210'], ['Am7', 'x02010'], ['C7', 'x32310'], ['D/F#', '200232'],
      ['Fmaj7', 'xx3210'], ['E5', '022xxx'], ['Bm7b5', 'x2323x'], ['G(no5)', '3xx003'], ['G/D', 'xx0003'],
      ['Dsus4', 'xx0233'], ['E7#9', 'x7678x'],
    ]
    for (const [n, f] of cases) expect(name(f), f).toBe(n)
  })
  it('ranks the bass as root', () => {
    const names = identify(new Set([9, 0, 4, 7]), 9).map((s) => specName(s, false))
    expect(names[0]).toBe('Am7')
    expect(names).toContain('C6/A')
  })
  it('fingers shapes', () => {
    expect(fingering(parseFrets('x32010'))!.fingers).toEqual([0, 3, 2, 0, 1, 0])
    const f = fingering(parseFrets('133211'))!
    expect(f.barreFret).toBe(1)
    expect(f.fingers).toEqual([1, 3, 4, 2, 1, 1])
    expect(fingering(parseFrets('123412'))).toBeNull()
  })
  it('finds common shapes', () => {
    const c = GUITAR.find(chordSpec(0)).map(fmt)
    expect(c[0]).toBe('x32010')
    expect(c).toContain('x35553')
    const g = GUITAR.find(chordSpec(7)).map(fmt).slice(0, 3)
    expect(g.includes('320003') || g.includes('320033')).toBe(true)
    expect(GUITAR.find(chordSpec(2, { bass: 6 })).every((f) => GUITAR.bass(f) === 6)).toBe(true)
  })
  it('converts to diagrams', () => {
    const v = toVoicing(parseFrets('x35553'))
    expect(v.baseFret).toBe(3)
    expect(v.frets).toEqual([-1, 1, 3, 3, 3, 1])
    expect(v.barres).toEqual([1])
    expect(absolute(v)).toEqual(parseFrets('x35553'))
  })
})
