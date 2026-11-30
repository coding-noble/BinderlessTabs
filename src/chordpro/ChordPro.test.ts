import { describe, expect, it } from 'vitest'
import { parseChord, specName } from '../chords/ChordSpec'
import * as ChordGrid from './ChordGrid'
import * as ChordLayout from './ChordLayout'
import * as ChordNormalizer from './ChordNormalizer'
import * as ChordProParser from './ChordProParser'
import type { Chord, Song } from './ChordProParser'
import * as SimpleChords from './SimpleChords'
import * as SongExport from './SongExport'
import * as SongHeader from './SongHeader'
import * as SongView from './SongView'
import { DEFAULT_VIEW_OPTIONS, type ViewOptions } from './SongView'
import * as TextToChordPro from './TextToChordPro'
import * as Transposer from './Transposer'

const unplaced = (cs: readonly { at: number }[]) => cs.map((c) => ({ ...c, at: -1 }))
const ch = (offset: number, name: string): Chord => ({ offset, name, at: -1 })
const unplacedSong = (s: Song) => ({ ...s, lines: s.lines.map((l) => ({ ...l, chords: unplaced(l.chords) })) })
const opts = (o: Partial<ViewOptions>): ViewOptions => ({ ...DEFAULT_VIEW_OPTIONS, ...o })
const trimIndent = (s: string) => {
  const lines = s.replace(/^\n/, '').replace(/\n\s*$/, '').split('\n')
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
  return lines.map((l) => l.substring(indent)).join('\n')
}

describe('ChordLayout', () => {
  const rows = (source: string, columns = 80) => {
    const lines = ChordProParser.parse(source).lines
    expect(lines.length).toBe(1)
    return ChordLayout.layout(lines[0], columns).map((r) => r.text)
  }
  it('parses directives and sections', () => {
    const song = ChordProParser.parse(trimIndent(`
      {title: Amazing Grace}
      {artist:Traditional}
      {key: G}
      {capo: 2}
      {c: Verse 1}
      [G]Amazing [C]grace
      {soc}
      Chorus line
      {eoc}
      # a comment
      After
    `))
    expect(song.title).toBe('Amazing Grace')
    expect(song.artist).toBe('Traditional')
    expect(song.key).toBe('G')
    expect(song.capo).toBe('2')
    expect(song.lines.map((l) => l.text)).toEqual(['Verse 1', 'Amazing grace', 'Chorus line', 'After'])
    expect(song.lines[0].kind).toBe('LABEL')
    expect(unplaced(song.lines[1].chords)).toEqual([ch(0, 'G'), ch(8, 'C')])
    expect(song.lines.map((l) => l.chorus)).toEqual([false, false, true, false])
  })
  it('chords sit above their syllables', () => expect(rows('[G]Amazing [C]grace')).toEqual(['G       C', 'Amazing grace']))
  it('colliding chords push right and pad lyric', () => {
    expect(rows('[Am]be[G]au')).toEqual(['Am G', 'be-au'])
    expect(rows('[Am]one [G]two')).toEqual(['Am  G', 'one two'])
  })
  it('chord-only line', () => {
    expect(rows('[G]  [D]  [Em]')).toEqual(['G D Em'])
    expect(rows('[G][D]')).toEqual(['G D'])
  })
  it('unclosed bracket is kept as text', () => expect(rows('a [b')).toEqual(['a [b']))
  it('wraps at words and realigns chords', () =>
    expect(rows('[G]one two [C]three four [D]five', 12)).toEqual(['G', 'one two', 'C', 'three four', 'D', 'five']))
  it('wrap never splits a chord', () => {
    const line = ChordProParser.parse('aaaa b[Cmaj7]c dddd').lines[0]
    for (const r of ChordLayout.layout(line, 8)) for (const c of r.chords) expect(r.text.substring(c.col).startsWith(c.name)).toBe(true)
  })
  it('every row fits the columns', () => {
    const line = ChordProParser.parse('[A]Supercalifragilisticexpialidocious [B]and [C#m7]more words here').lines[0]
    for (const r of ChordLayout.layout(line, 10)) expect(r.text.length).toBeLessThanOrEqual(10)
  })
  it('a chord with a diagram above it makes room for it', () => {
    const line = ChordProParser.parse('[C]Oh, [F]Frosty the snow').lines[0]
    expect(ChordLayout.layout(line, 80)[0].text).toBe('C   F')
    const r = ChordLayout.layout(line, 80, new Set(), (n) => (n === 'C' ? 6 : n.length))
    const f = r[0].chords.find((c) => c.name === 'F')!
    expect(f.col).toBe(7)
    expect(r[1].text.indexOf('Frosty')).toBe(f.col)
    expect(r[1].text.replaceAll('-', '').replace(/ +/g, ' ')).toBe('Oh, Frosty the snow')
  })
})

describe('Transposer', () => {
  it('splits chords', () => {
    const check = (t: string, root: string, q: string, bass: string | null) => expect(ChordNormalizer.parse(t)).toEqual({ root, suffix: q, bass })
    check('D/F#', 'D', '', 'F#')
    check('Bbm7b5', 'Bb', 'm7b5', null)
    check('C6/9', 'C', '6/9', null)
    check('F♯', 'F#', '', null)
    check('E7(#9)', 'E', '7(#9)', null)
    check('Cmaj7/G', 'C', 'maj7', 'G')
  })
  it('words are not chords', () => {
    for (const w of ['Bridge', 'Riff', 'N.C.', 'Dance']) expect(ChordNormalizer.parse(w)).toBeNull()
    expect(Transposer.transpose('Bridge', 2, false)).toBe('Bridge')
  })
  it('transposes root and bass', () => {
    expect(Transposer.transpose('D/F#', 2, false)).toBe('E/G#')
    expect(Transposer.transpose('Gm7', 2, false)).toBe('Am7')
    expect(Transposer.transpose('Amaj7', 1, true)).toBe('Bbmaj7')
    expect(Transposer.transpose('Amaj7', 1, false)).toBe('A#maj7')
    expect(Transposer.transpose('C', -1, false)).toBe('B')
    expect(Transposer.transpose('Dsus4', 12, false)).toBe('Dsus4')
  })
  it('spells by key', () => {
    const g = ChordProParser.parse('{key: G}\n[G]a [D/F#]b [Eb]c')
    expect(Transposer.transposeSong(g, 3).lines[0].chords.map((c) => c.name)).toEqual(['Bb', 'F/A', 'Gb'])
    expect(Transposer.transposeKey(Transposer.songKey(g)!, 3)).toBe('Bb')
    const e = ChordProParser.parse('[E]a [C#m]b [B7]c')
    expect(Transposer.transposeSong(e, 2).lines[0].chords.map((c) => c.name)).toEqual(['F#', 'D#m', 'C#7'])
    expect(Transposer.transposeKey(ChordNormalizer.parse('Am')!, 1)).toBe('Bbm')
    expect(Transposer.transposeKey(ChordNormalizer.parse('F')!, 1)).toBe('F#')
  })
  it('full circle restores spelling', () => {
    const song = ChordProParser.parse('{key: F}\n[F]a [Bb]b [C7/E]c [Dm]d')
    let s = song
    for (let i = 0; i < 12; i++) s = Transposer.transposeSong(s, 1)
    expect(s.lines[0].chords).toEqual(song.lines[0].chords)
  })
  it('transposes source keeping the rest', () => {
    const source = '{title: Song}\r\n{key: G}\r\n# [G] stays\r\n{c: Intro [G]}\r\n[G]Hello [ D/F# ]there [*Riff] [*Em]\r\n' +
      '{start_of_tab}\r\ne|--[G]--|\r\n{end_of_tab}\r\n[Eb]end'
    const expected = '{title: Song}\r\n{key: Bb}\r\n# [G] stays\r\n{c: Intro [G]}\r\n[Bb]Hello [ F/A ]there [*Riff] [*Gm]\r\n' +
      '{start_of_tab}\r\ne|--[G]--|\r\n{end_of_tab}\r\n[Gb]end'
    expect(Transposer.transposeSource(source, 3)).toBe(expected)
    expect(Transposer.transposeSource(source, 12)).toBe(source)
  })
  it('transposed source shows like transposed song', () => {
    const source = '[E]a [C#m]b [B7]c\n{key: E}'
    const written = ChordProParser.parse(Transposer.transposeSource(source, 2))
    expect(unplacedSong(written)).toEqual(unplacedSong(Transposer.transposeSong(ChordProParser.parse(source), 2)))
  })
})

describe('ChordNormalizer', () => {
  it('suffix aliases', () => {
    const cases: [string, string][] = [
      ['major', ''], ['major', 'M'], ['minor', 'm'], ['minor', 'min'], ['minor', '-'], ['maj7', 'maj7'], ['maj7', 'M7'],
      ['maj7', 'Δ'], ['maj7', 'Δ7'], ['maj7', 'Maj7'], ['m7', '-7'], ['m7', 'min7'], ['mmaj7', 'mM7'], ['mmaj7', 'm(maj7)'],
      ['mmaj7', '-Δ7'], ['dim7', '°7'], ['dim7', 'o7'], ['m7b5', 'ø'], ['m7b5', 'ø7'], ['m7b5', 'm7-5'], ['aug', '+'],
      ['aug7', '+7'], ['aug7', '7#5'], ['aug7', '7+5'], ['7b9', '7(b9)'], ['7sus4', '7sus'], ['69', '6/9'], ['madd9', 'm(add9)'],
    ]
    for (const [want, s] of cases) expect(ChordNormalizer.canonicalSuffix(s), s).toBe(want)
  })
  it('song spellings parse', () => {
    const names: Record<string, string> = {
      Dbm7: 'Dbm7', 'C#-7': 'C#m7', 'D#ø': 'D#m7b5', 'A#6/9': 'A#6/9', 'Db(mM7)': 'Dbm(maj7)',
      'D/Gb': 'D/F#', 'Cm/A#': 'Cm/A#', 'Cmaj7/G': 'Cmaj7/G', 'D7sus4/C': 'D7sus4/C', 'C/C': 'C',
    }
    for (const [typed, name] of Object.entries(names)) {
      const spec = parseChord(typed)
      expect(spec ? specName(spec, typed.startsWith('Db')) : null, typed).toBe(name)
    }
  })
})

describe('SimpleChords', () => {
  const cases: [string, string][] = [
    ['C', 'Cmaj7'], ['C', 'C9'], ['C', 'C6/9'], ['C', 'Cadd9'], ['G', 'G13'], ['E', 'E7#9'], ['E', 'E7b9'],
    ['Am', 'Am9'], ['Am', 'Am7'], ['Am', 'Amin7'], ['Am', 'Am(maj7)'], ['Am', 'A-7'], ['Em', 'Em'],
    ['D', 'Dsus4'], ['D', 'Dsus2'], ['A', 'A7sus4'], ['D', 'Dsus'],
    ['Bdim', 'Bm7b5'], ['Bdim', 'Bø'], ['Bdim', 'Bdim7'], ['Bdim', 'B°7'], ['Caug', 'C+'], ['Caug', 'C7#5'], ['E5', 'E5'],
    ['G/B', 'G7/B'], ['D/F#', 'Dsus4/F#'], ['Am/E', 'Am7/E'], ['C', 'C/Bb'], ['D', 'D/C'], ['Am', 'Am/G'],
    ['Bb', 'Bbmaj7'], ['C#m', 'C#m7'], ['N.C.', 'N.C.'], ['*Riff', '*Riff'], ['C', 'C'],
  ]
  it('simplifies', () => {
    for (const [want, chord] of cases) expect(SimpleChords.simplify(chord), chord).toBe(want)
  })
})

describe('TextToChordPro', () => {
  it('detects chord lines', () => {
    expect(TextToChordPro.isChordLine('G        D/F#     Em    C')).toBe(true)
    expect(TextToChordPro.isChordLine('| Am  | F  | C  | G  | x2')).toBe(true)
    expect(TextToChordPro.isChordLine('Intro: G D Em')).toBe(true)
    expect(TextToChordPro.isChordLine('Amazing grace how sweet the sound')).toBe(false)
    expect(TextToChordPro.isChordLine('A man walks down the street')).toBe(false)
    expect(TextToChordPro.isChordLine('')).toBe(false)
  })
  it('merges chords into lyrics at their columns', () =>
    expect(TextToChordPro.convert('G          C        G\nAmazing grace, how sweet the sound')).toBe('[G]Amazing gra[C]ce, how s[G]weet the sound\n'))
  it('chords past the lyric end pad the line', () => expect(TextToChordPro.convert('G     D\nHi')).toBe('[G]Hi    [D]\n'))
  it('chord line without lyric stands alone', () => expect(TextToChordPro.convert('G   D\n\nWords here')).toBe('[G]    [D]\n\nWords here\n'))
  it('non-chord tokens become annotations', () => {
    expect(TextToChordPro.convert('G  D  x2')).toBe('[G]   [D]   [*x2]\n')
    expect(TextToChordPro.convert('| G D x2')).toBe('| G D x2\n')
  })
  it('sections become comments', () => expect(TextToChordPro.convert('[Verse 1]\nChorus:\n[G]')).toBe('{comment: Verse 1}\n{comment: Chorus}\n[G]\n'))
  it('tab blocks are wrapped', () =>
    expect(TextToChordPro.convert('e|---0---|\nB|---1---|\nSing')).toBe('{start_of_tab}\ne|---0---|\nB|---1---|\n{end_of_tab}\nSing\n'))
  it('ChordPro passes through', () => {
    const text = '{title: Song}\n[G]Hello [C]world\n'
    expect(TextToChordPro.convert(text)).toBe(text)
  })
  it('import reads a web page header', () => {
    const song = TextToChordPro.importSong('Wonderwall Chords by Oasis\nDifficulty: intermediate\nTuning: E A D G B E\nCapo: 2nd fret\nKey: Em\n\n[Intro]\nEm7  G')
    expect(song.title).toBe('Wonderwall')
    expect(song.artist).toBe('Oasis')
    expect(song.body).toBe('{capo: 2}\n{key: Em}\n\n{comment: Intro}\n[Em7]     [G]\n')
  })
  it('import takes title and artist lines', () => {
    const song = TextToChordPro.importSong('Hallelujah\nLeonard Cohen\n\nC  Am\nI heard')
    expect(song.title).toBe('Hallelujah')
    expect(song.artist).toBe('Leonard Cohen')
    expect(song.body).toBe('[C]I h[Am]eard\n')
    const dashed = TextToChordPro.importSong('Stand by Me - Ben E. King\n\nG\nWhen')
    expect(dashed.title).toBe('Stand by Me')
    expect(dashed.artist).toBe('Ben E. King')
  })
  it('import keeps a lyric right above chords', () => {
    const song = TextToChordPro.importSong('Oh yeah\nG    D\nSing it')
    expect(song.title).toBe('')
    expect(song.body).toBe('Oh yeah\n[G]Sing [D]it\n')
  })
  it('import moves directives into fields', () => {
    const song = TextToChordPro.importSong('{title: Song}\n{artist: Band}\n[G]Hello [C]world\n')
    expect(song.title).toBe('Song')
    expect(song.artist).toBe('Band')
    expect(song.body).toBe('[G]Hello [C]world\n')
  })
  it('import strips site tags', () => expect(TextToChordPro.importSong('[ch]G[/ch]   [ch]D[/ch]\nHi  there').body).toBe('[G]Hi  [D]there\n'))
  it('recognizes songs', () => {
    expect(TextToChordPro.looksLikeSong('G  D\nla la\nEm  C\nla')).toBe(true)
    expect(TextToChordPro.looksLikeSong('[G]la [D]la [C]la [G]la')).toBe(true)
    expect(TextToChordPro.looksLikeSong('https://example.com/song')).toBe(false)
  })
  it('parsed result keeps chord offsets', () => {
    const song = ChordProParser.parse(TextToChordPro.convert('    Am   F\nI was here'))
    expect(unplaced(song.lines[0].chords)).toEqual([ch(4, 'Am'), ch(9, 'F')])
    expect(song.lines[0].text).toBe('I was here')
  })
})

describe('SongView', () => {
  const source = trimIndent(`
    {start_of_verse: Verse 1}
    [G]Amazing [C]grace
    how [D]sweet the sound
    {end_of_verse}

    {c: Play softly}
    [G] [D]

    {c: Chorus}
    That saved a [G]wretch
  `)
  const texts = (o: ViewOptions) => SongView.apply(ChordProParser.parse(source), o).lines.map((l) => l.text)
  it('section comments are labels, other comments are not', () => {
    const kinds = new Map(ChordProParser.parse(source).lines.map((l) => [l.text, l.kind]))
    expect(kinds.get('Verse 1')).toBe('LABEL')
    expect(kinds.get('Chorus')).toBe('LABEL')
    expect(kinds.get('Play softly')).toBe('COMMENT')
  })
  it('notes and notation are their own kinds and hide with comments', () => {
    const song = ChordProParser.parse('{highlight: Capo up!}\n{cb: Verse x2}\n{c: soft}\nla')
    expect(song.lines.map((l) => l.kind)).toEqual(['NOTE', 'NOTATION', 'COMMENT', 'LYRICS'])
    expect(SongView.apply(song, opts({ hideComments: true })).lines.map((l) => l.text)).toEqual(['la'])
  })
  it('simpler chords keep their place in the file', () => {
    const chords = SongView.apply(ChordProParser.parse('[Cmaj7]la [G7/B]la [Am9]la'), opts({ simpleChords: true })).lines[0].chords
    expect(chords.map((c) => c.name)).toEqual(['C', 'G/B', 'Am'])
    expect(chords.map((c) => c.at)).toEqual([1, 11, 20])
  })
  it('no options leaves the song alone', () => {
    const song = ChordProParser.parse(source)
    expect(SongView.apply(song, DEFAULT_VIEW_OPTIONS)).toBe(song)
  })
  it('hiding chords drops chord-only lines and extra blanks', () => {
    const song = SongView.apply(ChordProParser.parse(source), opts({ hideChords: true }))
    expect(song.lines.map((l) => l.text)).toEqual(['Verse 1', 'Amazing grace', 'how sweet the sound', '', 'Play softly', '', 'Chorus', 'That saved a wretch'])
    expect(song.lines.every((l) => l.chords.length === 0)).toBe(true)
  })
  it('comments and labels hide separately', () => {
    expect(texts(opts({ hideComments: true }))).toEqual(['Verse 1', 'Amazing grace', 'how sweet the sound', '', ' ', '', 'Chorus', 'That saved a wretch'])
    expect(texts(opts({ hideLabels: true }))).toEqual(['Amazing grace', 'how sweet the sound', '', 'Play softly', ' ', '', 'That saved a wretch'])
  })
  it('continuous joins lines and moves their chords', () => {
    const song = SongView.apply(ChordProParser.parse(source), opts({ hideLabels: true, hideComments: true, continuous: true }))
    expect(song.lines[0].text).toBe('Amazing grace how sweet the sound')
    expect(unplaced(song.lines[0].chords)).toEqual([ch(0, 'G'), ch(8, 'C'), ch(18, 'D')])
    expect(song.lines.map((l) => l.text)).toEqual(['Amazing grace how sweet the sound', '', ' ', '', 'That saved a wretch'])
  })
  it('a chord after the last word still sits between the joined lines', () => {
    const song = SongView.apply(ChordProParser.parse('one[G]\n  two'), opts({ continuous: true }))
    expect(song.lines[0].text).toBe('one two')
    expect(unplaced(song.lines[0].chords)).toEqual([ch(3, 'G')])
  })
  it('export puts chords above lyrics', () => {
    const song = ChordProParser.parse('{title: Grace}\n{artist: Trad}\n{c: Verse 1}\n[G]Amazing [C]grace\n{c: hold}\n')
    expect(SongExport.text(song, null, 'G', 2)).toBe('Grace\nTrad\nKey: G   Capo: 2\n\n[Verse 1]\nG       C\nAmazing grace\nhold\n')
  })
  it('export uses the file name when the song has no title', () =>
    expect(SongExport.text(ChordProParser.parsePlain('G\nwords'), 'My Song', null, 0)).toBe('My Song\n\nG\nwords\n'))
})

describe('ChordGrid', () => {
  it('beats and holds', () => {
    const line = ChordGrid.parse('| Asus2 . . | Em11/A . . | Asus2 . . |', '3/4')!
    expect(line.grid.bars.map((b) => b.beats)).toEqual([3, 3, 3])
    expect(unplaced(line.chords)).toEqual([ch(0, 'Asus2'), ch(3, 'Em11/A'), ch(6, 'Asus2')])
    expect(line.grid.closing).toBe('|')
  })
  it('short bars spread over the time signature', () => {
    const line = ChordGrid.parse('| Am | G C | D E F |', '4/4')!
    expect(line.grid.bars.map((b) => b.beats)).toEqual([4, 4, 4])
    expect(unplaced(line.chords)).toEqual([ch(0, 'Am'), ch(4, 'G'), ch(6, 'C'), ch(8, 'D'), ch(9, 'E'), ch(10, 'F')])
    expect(ChordGrid.parse('| Am | G C | D E F |', null)!.grid.bars.map((b) => b.beats)).toEqual([1, 2, 3])
  })
  it('repeat bars and tail', () => {
    const line = ChordGrid.parse('|| G . . | % | C . . :| x2', '3/4')!
    expect(line.grid.bars).toEqual([ChordGrid.gridBar(3, '||'), ChordGrid.gridBar(3, '|', true), ChordGrid.gridBar(3, '|')])
    expect(line.grid.closing).toBe(':|')
    expect(line.grid.tail).toBe('x2')
  })
  it('extended chords fit in a grid', () =>
    expect(ChordGrid.isGridLine('| Am6(11) . . | Em9(no5) . . | Cmaj7 . . | Em11/A . . | Asus2 . . |')).toBe(true))
  it('words are not a grid', () => {
    expect(ChordGrid.isGridLine('| hello there |')).toBe(false)
    expect(ChordGrid.isGridLine('Am . . |')).toBe(false)
    expect(ChordGrid.isGridLine('|')).toBe(false)
    expect(ChordGrid.parse('| G % |', null)).toBeNull()
    expect(ChordGrid.isGridLine('|  . . |')).toBe(true)
  })
  it('parser makes grid lines under lyrics', () => {
    const song = ChordProParser.parse('{time: 3/4}\n{start_of_verse: Verse 1}\n[Am]mine.\n| Asus2 | Em11/A |\n{end_of_verse}')
    expect(song.time).toBe('3/4')
    const grid = song.lines.find((l) => l.kind === 'GRID')!
    expect(unplaced(grid.chords)).toEqual([ch(0, 'Asus2'), ch(3, 'Em11/A')])
    expect(ChordProParser.parse('{start_of_verse: V}\n[Am]a\n| G |\n{end_of_verse}\n{repeat: V}').lines.filter((l) => l.kind === 'GRID').length).toBe(2)
  })
  it('grid section rows need no leading bar', () => {
    const song = ChordProParser.parse('{start_of_grid: Intro}\nAm . . | G . . |\n{end_of_grid}')
    expect(song.lines.find((l) => l.kind === 'GRID')!.chords.map((c) => c.name)).toEqual(['Am', 'G'])
  })
  it('layout lines up chords and keeps holds short', () => {
    const line = ChordProParser.parse('{time: 3/4}\n| Asus2 | Em11/A . . |').lines[0]
    const r = ChordLayout.layout(line, 80)
    expect(r.length).toBe(1)
    expect(r[0].text).toBe('| Asus2  · · | Em11/A · · |')
    expect(unplaced(r[0].chords)).toEqual([{ col: 2, name: 'Asus2', at: -1 }, { col: 15, name: 'Em11/A', at: -1 }])
  })
  it('layout wraps between bars', () => {
    const r = ChordLayout.layout(ChordProParser.parse('| G . | C . | D . |').lines[0], 14)
    expect(r.map((x) => x.text)).toEqual(['| G · | C · |', '| D · |'])
    expect(unplaced(r[1].chords)).toEqual([{ col: 2, name: 'D', at: -1 }])
  })
  it('transposes grid lines', () => {
    const source = '{time: 3/4}\n[Am]mine.\n| Asus2 . . | Em11/A . . |  x2\n{start_of_grid}\nG . | C . |\n{end_of_grid}'
    const shifted = Transposer.transposeSource(source, 2)
    expect(shifted).toBe('{time: 3/4}\n[Bm]mine.\n| Bsus2 . . | F#m11/B . . |  x2\n{start_of_grid}\nA . | D . |\n{end_of_grid}')
    expect(unplacedSong(ChordProParser.parse(shifted))).toEqual(unplacedSong(Transposer.transposeSong(ChordProParser.parse(source), 2)))
  })
  it('importer makes grid lines and drops dashes', () => {
    expect(TextToChordPro.convert('|  G   D  |  Em   C  |')).toBe('| G D | Em C |\n')
    expect(TextToChordPro.convert('Am          Asus2  -   Em\nthyme.')).toBe('[Am]thyme.      [Asus2]           [Em]\n')
  })
  it('header keeps the time signature', () => {
    const song = SongHeader.split('{title: Hey}\n{time: 3/4}\n\n[G]Hey\n{time: 4/4}\n[C]Ho')
    expect(song.time).toBe('3/4')
    expect(song.body).toBe('[G]Hey\n{time: 4/4}\n[C]Ho')
    expect(SongHeader.join('Hey', '', '[G]Hey', '3/4')).toBe('{title: Hey}\n{time: 3/4}\n\n[G]Hey')
  })
})

import * as ChordEdits from './ChordEdits'
import { UndoHistory } from '../ui/UndoHistory'

describe('ChordEdits', () => {
  const apply = (t: string, e: ChordEdits.Edit) => t.substring(0, e.start) + e.text + t.substring(e.end)
  it('bar button adds a bar', () => {
    const text = '[Am]mine.'
    const edit = ChordEdits.insertBar(text, 3, 3)
    expect(apply(text, edit)).toBe('[Am]mine.\n|  . . |')
    expect(edit.cursor).toBe(text.length + 3)
    const grid = '| Am . . | x2'
    const more = ChordEdits.insertBar(grid, 0, 3)
    const result = apply(grid, more)
    expect(result).toBe('| Am . . |  . . | x2')
    expect(result.substring(0, more.cursor) + 'G').toBe('| Am . . | G')
  })
  it('moves chords and hops over neighbours', () => {
    const t = 'Hel[G]lo [C]x'
    const right = ChordEdits.move(t, 5, 1)!
    expect(apply(t, right)).toBe('Hell[G]o [C]x')
    const left = ChordEdits.move(t, 5, -1)!
    expect(apply(t, left)).toBe('He[G]llo [C]x')
    const end = 'ab[G]'
    expect(apply(end, ChordEdits.move(end, 4, 1)!)).toBe('ab [G]')
    expect(ChordEdits.move('[G]x', 1, -1)).toBeNull()
  })
  it('wraps a selection in a block', () => {
    const t = 'a\nb\nc'
    expect(apply(t, ChordEdits.insertBlock(t, 2, 3, 'Verse 1'))).toBe('a\n{start_of_verse_1: Verse 1}\nb\n{end_of_verse_1}\nc')
  })
})

describe('UndoHistory', () => {
  const st = (text: string) => ({ text, selectionStart: text.length, selectionEnd: text.length })
  it('groups typing and undoes in steps', () => {
    const h = new UndoHistory()
    h.beforeChange(true, 0, () => st(''))
    h.beforeChange(true, 100, () => st('a'))
    h.beforeChange(true, 5000, () => st('ab'))
    expect(h.undo(st('abc'))?.text).toBe('ab')
    expect(h.undo(st('ab'))?.text).toBe('')
    expect(h.canUndo).toBe(false)
    expect(h.redo(st(''))?.text).toBe('ab')
  })
})

import * as Markup from './Markup'
describe('Markup', () => {
  it('strips span tags and keeps highlights over the shown text', () => {
    const line = ChordProParser.parse('<span background="#FFEB3B">[C]Through many</span> [G]dangers').lines[0]
    expect(line.text).toBe('Through many dangers')
    expect(line.marks).toEqual([{ start: 0, end: 12, color: 0xffeb3b, kind: 'HIGHLIGHT' }])
    expect(unplaced(line.chords)).toEqual([ch(0, 'C'), ch(13, 'G')])
    // Twice in a row, as the parser calls it once per line.
    expect(Markup.strip('<b>a</b>').text).toBe('a')
    expect(Markup.strip('<b>a</b>').marks.map((m) => m.kind)).toEqual(['BOLD'])
  })
})
