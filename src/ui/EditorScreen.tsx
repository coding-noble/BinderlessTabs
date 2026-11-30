import { useEffect, useMemo, useRef, useState } from 'react'
import * as ChordEdits from '../chordpro/ChordEdits'
import * as ChordGrid from '../chordpro/ChordGrid'
import * as ChordProParser from '../chordpro/ChordProParser'
import * as SongHeader from '../chordpro/SongHeader'
import * as TextToChordPro from '../chordpro/TextToChordPro'
import { Library } from '../data/Library'
import { Prefs, usePrefs } from '../data/Prefs'
import { baseName, extension } from '../data/SongEntry'
import { SongStore } from '../data/SongStore'
import { goBack, navigate, type Route } from '../router'
import { alert, confirm, dialog, IconButton, promptText, toast } from './common'
import { layoutSong, SongRows } from './SongRender'
import { TYPING_CHARS, UndoHistory } from './UndoHistory'

/** A song handed to the editor by Import (pasted text, already converted). */
export const DRAFT_KEY = 'binderless.editorDraft'

export interface Draft {
  title: string
  artist: string
  body: string
  time?: string
  tempo?: string
  tempoNote?: string
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').trim()
}

export function EditorScreen({ route }: { route: Route }) {
  const prefs = usePrefs()
  const id = route.params.get('id')
  const isTxt = id != null && extension(id) === 'txt'
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [time, setTime] = useState('')
  const [tempo, setTempo] = useState('')
  const [tempoNote, setTempoNote] = useState('')
  const [body, setBody] = useState('')
  const [fileName, setFileName] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [preview, setPreview] = useState(false)
  const [, setTick] = useState(0)
  const saved = useRef('')
  const history = useRef(new UndoHistory())
  const ta = useRef<HTMLTextAreaElement>(null)
  const folder = id && id.includes('/') ? id.substring(0, id.lastIndexOf('/')) : Prefs.importFolder

  const fileText = () => SongHeader.join(title, artist, body, time, tempo, tempoNote)

  useEffect(() => {
    void (async () => {
      let draft: Draft | null = null
      if (id) {
        try {
          const text = await SongStore.readText(id)
          // A .txt song is edited as a ChordPro copy beside it.
          if (isTxt) {
            const imp = TextToChordPro.importSong(text)
            draft = { ...imp, title: imp.title || baseName(id.substring(id.lastIndexOf('/') + 1)) }
          } else draft = SongHeader.split(text)
        } catch (e) {
          await alert("Can't open the song", String(e))
          goBack()
          return
        }
      } else {
        const raw = sessionStorage.getItem(DRAFT_KEY)
        if (raw) draft = JSON.parse(raw) as Draft
        sessionStorage.removeItem(DRAFT_KEY)
      }
      setTitle(draft?.title ?? '')
      setArtist(draft?.artist ?? '')
      setTime(draft?.time ?? '')
      setTempo(draft?.tempo ?? '')
      setTempoNote(draft?.tempoNote ?? '')
      setBody(draft?.body ?? '')
      setFileName(id && !isTxt ? baseName(id.substring(id.lastIndexOf('/') + 1)) : '')
      saved.current = id && !isTxt ? SongHeader.join(draft?.title ?? '', draft?.artist ?? '', draft?.body ?? '', draft?.time ?? '', draft?.tempo ?? '', draft?.tempoNote ?? '') : ''
      setLoaded(true)
    })()
  }, [id, isTxt])

  const dirty = loaded && fileText() !== saved.current && (body.trim() !== '' || title.trim() !== '')

  // Leaving with changes asks first.
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBefore)
    return () => window.removeEventListener('beforeunload', onBefore)
  }, [dirty])

  const state = () => {
    const el = ta.current!
    return { text: el.value, selectionStart: el.selectionStart, selectionEnd: el.selectionEnd }
  }

  /** Replaces part of the text as one undo step, keeping the view where it is. */
  const edit = (e: ChordEdits.Edit) => {
    history.current.beforeChange(false, Date.now(), state)
    const text = body.substring(0, e.start) + e.text + body.substring(e.end)
    setBody(text)
    requestAnimationFrame(() => {
      const el = ta.current
      if (!el) return
      el.focus()
      el.setSelectionRange(e.cursor, e.cursor)
    })
    setTick((t) => t + 1)
  }

  const onChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value
    const prev = body
    const changed = Math.abs(next.length - prev.length)
    const small = changed <= TYPING_CHARS && !next.substring(e.target.selectionStart - 1, e.target.selectionStart).includes('\n')
    history.current.beforeChange(small, Date.now(), () => ({ text: prev, selectionStart: e.target.selectionStart, selectionEnd: e.target.selectionEnd }))
    setBody(next)
    setTick((t) => t + 1)
  }

  const undoRedo = (redo: boolean) => {
    const s = redo ? history.current.redo(state()) : history.current.undo(state())
    if (!s) return
    setBody(s.text)
    requestAnimationFrame(() => ta.current?.setSelectionRange(s.selectionStart, s.selectionEnd))
    setTick((t) => t + 1)
  }

  const cursor = () => ta.current?.selectionStart ?? body.length

  const save = async (): Promise<boolean> => {
    let name = safeName(fileName || title || 'Untitled')
    if (!name) name = 'Untitled'
    const file = `${name}.cho`
    const path = folder ? `${folder}/${file}` : file
    const inPlace = id != null && !isTxt && path === id
    if (!inPlace && (await SongStore.exists(path))) {
      const r = await dialog({
        title: `${file} is already there`,
        body: `Replace it, or keep both by giving the new one another name?`,
        buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Keep both', value: 'both' }, { label: 'Replace', value: 'replace', danger: true }],
      })
      if (r.button === 'cancel' || r.button == null) return false
      if (r.button === 'both') {
        let n = 2
        while (await SongStore.exists(folder ? `${folder}/${name} (${n}).cho` : `${name} (${n}).cho`)) n++
        name = `${name} (${n})`
      }
    }
    const finalPath = folder ? `${folder}/${name}.cho` : `${name}.cho`
    const text = fileText()
    try {
      await SongStore.write(finalPath, text.endsWith('\n') ? text : text + '\n')
    } catch (e) {
      await alert("Can't save the song", String(e))
      return false
    }
    saved.current = text
    await Library.refresh(finalPath)
    toast(`Saved ${finalPath}`)
    setFileName(name)
    if (finalPath !== id) navigate('/song', { id: finalPath }, true)
    else goBack()
    return true
  }

  const leave = async () => {
    if (dirty) {
      const r = await dialog({
        title: 'Save your changes?',
        buttons: [{ label: 'Discard', value: 'discard', danger: true }, { label: 'Cancel', value: 'cancel' }, { label: 'Save', value: 'save', primary: true }],
      })
      if (r.button === 'save') {
        await save()
        return
      }
      if (r.button !== 'discard') return
    }
    goBack()
  }

  const beats = ChordGrid.beatsPerBar(time || null)
  const previewRows = useMemo(() => (preview ? layoutSong(ChordProParser.parse(fileText()), 70, 67) : []), [preview, body, title, artist, time, tempo]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="screen">
      <header className="screen-header">
        <IconButton icon="back" label="Back" onClick={() => void leave()} />
        <h1>{id && !isTxt ? 'Edit song' : 'New song'}</h1>
        <div className="header-actions">
          <IconButton icon="undo" label="Undo" onClick={() => undoRedo(false)} disabled={!history.current.canUndo} />
          <IconButton icon="redo" label="Redo" onClick={() => undoRedo(true)} disabled={!history.current.canRedo} />
          <button type="button" className="filled-button" onClick={() => void save()} disabled={!loaded}>
            Save
          </button>
        </div>
      </header>
      <div className="screen-body editor">
        {isTxt && <div className="banner"><p>This text song is saved as a ChordPro (.cho) copy beside it, with its chords placed in the lyrics.</p></div>}
        <div className="editor-fields">
          <label className="field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            <span>Artist</span>
            <input value={artist} onChange={(e) => setArtist(e.target.value)} />
          </label>
          <label className="field">
            <span>File name</span>
            <span className="field-row">
              <input value={fileName} placeholder={safeName(title) || 'Named after the title'} onChange={(e) => setFileName(e.target.value)} />
              <span className="field-suffix">.cho{folder ? ` in ${folder}` : ''}</span>
            </span>
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <label className="field" style={{ flex: 1 }}>
              <span>Time</span>
              <input value={time} placeholder="4/4" onChange={(e) => setTime(e.target.value)} />
            </label>
            <label className="field" style={{ flex: 1 }}>
              <span>Tempo</span>
              <input value={tempo} placeholder="120" onChange={(e) => setTempo(e.target.value)} />
            </label>
          </div>
        </div>
        <div className="editor-tools">
          <button type="button" className="chip" onClick={() => edit(ChordEdits.insert(body, ta.current?.selectionStart ?? 0, ta.current?.selectionEnd ?? 0))} title="Put a chord at the cursor">
            [ ] Chord
          </button>
          <IconButton icon="left" label="Move chord left" onClick={() => {
            const e = ChordEdits.move(body, cursor(), -1)
            if (e) edit(e)
          }} />
          <IconButton icon="right" label="Move chord right" onClick={() => {
            const e = ChordEdits.move(body, cursor(), 1)
            if (e) edit(e)
          }} />
          <button type="button" className="chip" onClick={async () => {
            const label = await promptText('Section', 'Verse 1', { label: 'Name, like Verse 1 or Chorus' })
            if (label?.trim()) edit(ChordEdits.insertBlock(body, ta.current?.selectionStart ?? 0, ta.current?.selectionEnd ?? 0, label.trim()))
          }}>Section</button>
          <button type="button" className="chip" onClick={() => edit(ChordEdits.insertComment(body, cursor(), 'comment'))}>Comment</button>
          <button type="button" className="chip" onClick={() => edit(ChordEdits.insertComment(body, cursor(), 'highlight'))}>Note</button>
          <button type="button" className="chip" onClick={() => edit(ChordEdits.insertBar(body, cursor(), beats))}>Bar</button>
          <button type="button" className="chip" onClick={async () => {
            const labels = ChordProParser.blockLabels(body)
            const label = await promptText('Repeat a section', labels[0] ?? 'Chorus', { label: labels.length ? `One of: ${labels.join(', ')}` : 'Section name' })
            if (label?.trim()) edit(ChordEdits.insertRepeat(body, cursor(), label.trim()))
          }}>Repeat</button>
          <button type="button" className="chip" title="Turn chords written above the lyrics into ChordPro" onClick={async () => {
            if (!(await confirm('Convert chords above lyrics?', 'Chord lines are merged into the lyric line below them. Undo puts it back.', 'Convert'))) return
            edit({ start: 0, end: body.length, text: TextToChordPro.convert(body), cursor: 0 })
          }}>Convert</button>
          <span style={{ flex: 1 }} />
          <IconButton icon="remove" label="Smaller text" onClick={() => (Prefs.editorFontSp = Math.max(10, prefs.editorFontSp - 1))} />
          <IconButton icon="add" label="Bigger text" onClick={() => (Prefs.editorFontSp = Math.min(32, prefs.editorFontSp + 1))} />
          <button type="button" className={`chip${preview ? ' on' : ''}`} onClick={() => setPreview(!preview)}>Preview</button>
        </div>
        {preview ? (
          <div className="preview-box">
            <div className="song" style={{ fontSize: prefs.defaultFontSp }}>
              <SongRows rows={previewRows} />
            </div>
          </div>
        ) : (
          <textarea
            ref={ta}
            className="song-text"
            value={body}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            style={{ fontSize: prefs.editorFontSp }}
            onChange={onChange}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault()
                undoRedo(e.shiftKey)
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault()
                undoRedo(true)
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault()
                void save()
              } else if (e.key === 'Enter' || e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') history.current.breakTyping()
            }}
            onMouseDown={() => history.current.breakTyping()}
            placeholder={'[G]Amazing [C]grace, how [G]sweet the sound\n\nType chords in [brackets] before the syllable they go on.'}
          />
        )}
      </div>
    </div>
  )
}
