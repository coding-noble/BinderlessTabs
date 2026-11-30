import { useRef, useState } from 'react'
import * as ChordProParser from '../chordpro/ChordProParser'
import * as Transposer from '../chordpro/Transposer'
import { Library } from '../data/Library'
import { useObservable } from '../data/Observable'
import { SongStore } from '../data/SongStore'
import { Setlists, SongSettings, useStore, type Setlist } from '../data/Stores'
import { navigate } from '../router'
import { confirm, Header, IconButton, menu, pickFiles, promptText, shareOrDownload, toast } from './common'
import { Icon } from './icons'
import { artistOf } from './LibraryScreen'
import { importSetlistFile } from './SetlistImport'
import { generalNotes, openFromSetlist, resolveItem } from './viewerCommon'

export function SetlistsScreen() {
  const store = useStore(Setlists)
  const lists = store.list()

  const create = async () => {
    const name = await promptText('New setlist', '', { label: 'Name', ok: 'Create' })
    if (!name?.trim()) return
    const s = Setlists.create(name.trim())
    navigate('/setlist', { id: s.id })
  }

  const longMenu = async (s: Setlist, el: Element) => {
    const v = await menu(el, [
      { label: 'Rename…', value: 'rename' },
      { label: 'Duplicate…', value: 'duplicate' },
      { label: 'Delete', value: 'delete', danger: true },
    ])
    if (v === 'rename') {
      const n = await promptText('Rename setlist', s.name, { label: 'Name' })
      if (n?.trim()) Setlists.put({ ...s, name: n.trim() })
    } else if (v === 'duplicate') {
      const n = await promptText('Duplicate setlist', `${s.name} (copy)`, { label: 'Name' })
      if (n?.trim()) Setlists.create(n.trim(), s.items)
    } else if (v === 'delete' && (await confirm(`Delete ${s.name}?`, 'The songs stay in the library.', 'Delete', true))) {
      Setlists.delete(s.id)
    }
  }

  return (
    <div className="screen">
      <Header title="Setlists" />
      <div className="screen-body">
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <button
            type="button"
            className="tonal-button"
            onClick={async () => {
              // Any file: a .setlist often loses its extension in Drive, Downloads or email.
              const [file] = await pickFiles('', false)
              if (file) await importSetlistFile(file)
            }}
          >
            <Icon name="upload" /> Import setlist
          </button>
        </div>
        {lists.length === 0 ? (
          <div className="empty">
            <Icon name="setlists" size={64} />
            <h2>No setlists yet</h2>
            <p>A setlist is the songs of a gig, in order. Play it to step through them with Next or the pedal.</p>
            <p className="muted">A .setlist file from the Android app comes in with Import setlist.</p>
          </div>
        ) : (
          <div className="tile-list">
            {lists.map((s) => (
              <div key={s.id} className="tile" onClick={() => navigate('/setlist', { id: s.id })} role="button">
                <div className="tile-icon">
                  <Icon name="setlists" />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{s.name}</div>
                  <small className="muted">{s.items.length} {s.items.length === 1 ? 'song' : 'songs'}</small>
                </div>
                <span onClick={(e) => {
                  e.stopPropagation()
                  void longMenu(s, e.currentTarget)
                }}>
                  <IconButton icon="more" label="More" />
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="fab" onClick={() => void create()}>
        <Icon name="add" /> New setlist
      </button>
    </div>
  )
}

/** One song in a running order, as it will be played. */
interface RunningOrderSong {
  title: string
  artist: string | null
  key: string | null
  capo: number
  note: string | null
  durationSec: number | null
}

function details(s: RunningOrderSong): string {
  return [s.key && `Key ${s.key}`, s.capo > 0 && `Capo ${s.capo}`, s.durationSec != null && ChordProParser.formatDuration(s.durationSec)].filter(Boolean).join(' · ')
}

function summary(songs: RunningOrderSong[]): string {
  const count = `${songs.length} ${songs.length === 1 ? 'song' : 'songs'}`
  const total = songs.length > 0 && songs.every((s) => s.durationSec != null) ? songs.reduce((t, s) => t + s.durationSec!, 0) : null
  return total != null ? `${count} · ${ChordProParser.formatDuration(total)}` : count
}

function heading(s: RunningOrderSong): string {
  return s.title + (s.artist?.trim() ? ` — ${s.artist}` : '')
}

function runningOrderText(name: string, songs: RunningOrderSong[]): string {
  const out = [name, summary(songs)]
  const width = String(songs.length).length
  songs.forEach((s, i) => {
    out.push('')
    const number = `${i + 1}.`.padStart(width + 1)
    const indent = ' '.repeat(number.length + 1)
    out.push(`${number} ${heading(s)}`)
    const d = details(s)
    if (d) out.push(indent + d)
    if (s.note?.trim()) for (const l of s.note.split('\n')) out.push(indent + l.trim())
  })
  return out.join('\n') + '\n'
}

/** Reads each song for its key (after transpose and capo), capo and length. */
async function runningOrder(s: Setlist): Promise<RunningOrderSong[]> {
  const out: RunningOrderSong[] = []
  for (const item of s.items) {
    const e = resolveItem(item)
    const id = e?.docId ?? item.docId
    const settings = SongSettings.get(id)
    const note = generalNotes(id).join('\n') || null
    if (!e || e.type === 'PDF') {
      out.push({
        title: e?.title ?? item.name,
        artist: e ? artistOf(e) : null,
        key: typeof settings.key === 'string' && settings.key ? settings.key : null,
        capo: Number(settings.capo) || 0,
        note,
        durationSec: typeof settings.duration === 'number' ? settings.duration : null,
      })
      continue
    }
    let song = null
    try {
      song = ChordProParser.parse(await SongStore.readText(id))
    } catch {
      // Unreadable: listed by name.
    }
    const transpose = Number(settings.transpose) || 0
    const fileCapo = parseInt(song?.capo ?? '', 10) || 0
    const capo = typeof settings.capo === 'number' ? settings.capo : fileCapo
    const k = song ? Transposer.songKey(song) : null
    out.push({
      title: e.title,
      artist: artistOf(e),
      key: k ? Transposer.transposeKey(k, transpose + capo) : null,
      capo,
      note,
      durationSec: song?.durationSec ?? null,
    })
  }
  return out
}

export function SetlistScreen({ id }: { id: string }) {
  useStore(Setlists)
  useObservable(Library)
  const s = Setlists.get(id)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [print, setPrint] = useState<RunningOrderSong[] | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  if (!s) {
    return (
      <div className="screen">
        <Header title="Setlist" backTo="/setlists" />
        <div className="screen-body"><p>This setlist is gone.</p></div>
      </div>
    )
  }

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= s.items.length) return
    const items = [...s.items]
    const [it] = items.splice(from, 1)
    items.splice(to, 0, it)
    Setlists.put({ ...s, items })
  }

  // Drag by the handle: pointer events, so it works with a finger too.
  const startDrag = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault()
    const handle = e.currentTarget as HTMLElement
    handle.setPointerCapture(e.pointerId)
    setDragFrom(i)
    let at = i
    const rows = () => [...(listRef.current?.querySelectorAll<HTMLElement>('.setlist-row') ?? [])]
    const onMove = (ev: PointerEvent) => {
      const r = rows()
      let target = at
      for (let k = 0; k < r.length; k++) {
        const b = r[k].getBoundingClientRect()
        if (ev.clientY >= b.top && ev.clientY <= b.bottom) target = k
      }
      if (target !== at) {
        const items = [...(Setlists.get(id)?.items ?? [])]
        const [it] = items.splice(at, 1)
        items.splice(target, 0, it)
        Setlists.put({ ...Setlists.get(id)!, items })
        at = target
        setDragFrom(target)
      }
    }
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      setDragFrom(null)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
  }

  const share = async (el: Element) => {
    const v = await menu(el, [
      { label: 'Share as text', value: 'text' },
      { label: 'Print or save as PDF…', value: 'print' },
    ])
    if (!v) return
    const songs = await runningOrder(s)
    if (v === 'text') {
      const text = runningOrderText(s.name, songs)
      if (navigator.share) {
        try {
          await navigator.share({ title: s.name, text })
          return
        } catch (e) {
          if ((e as Error).name === 'AbortError') return
        }
      }
      try {
        await navigator.clipboard.writeText(text)
        toast('Running order copied')
      } catch {
        await shareOrDownload(`${s.name}.txt`, text, 'text/plain')
      }
    } else {
      setPrint(songs)
      setTimeout(() => {
        window.print()
        setPrint(null)
      }, 50)
    }
  }

  return (
    <div className="screen">
      <Header title={s.name} backTo="/setlists">
        <IconButton icon="edit" label="Rename" onClick={async () => {
          const n = await promptText('Rename setlist', s.name, { label: 'Name' })
          if (n?.trim()) Setlists.put({ ...s, name: n.trim() })
        }} />
        <IconButton icon="share" label="Share or print" onClick={() => void share(document.querySelector('[aria-label="Share or print"]')!)} />
        <IconButton icon="delete" label="Delete" onClick={async () => {
          if (await confirm(`Delete ${s.name}?`, 'The songs stay in the library.', 'Delete', true)) {
            Setlists.delete(s.id)
            navigate('/setlists', {}, true)
          }
        }} />
      </Header>
      <div className="screen-body">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '4px 0 12px' }}>
          <button type="button" className="filled-button" disabled={s.items.length === 0} onClick={() => openFromSetlist(s, 0, false)}>
            <Icon name="play" /> Play
          </button>
          <button type="button" className="tonal-button" onClick={() => navigate('/', { pick: s.id })}>
            <Icon name="add" /> Add songs
          </button>
        </div>
        <div className="muted">{s.items.length} {s.items.length === 1 ? 'song' : 'songs'}{s.items.length > 1 ? ' · drag ☰ to reorder, tap a song to play from it' : ''}</div>
        <div ref={listRef}>
          {s.items.map((item, i) => {
            const e = resolveItem(item)
            const artist = e ? artistOf(e) : null
            return (
              <div key={`${item.docId}|${i}`} className={`setlist-row${dragFrom === i ? ' dragging' : ''}`}>
                <span className="drag-handle" onPointerDown={startDrag(i)} title="Drag to reorder">
                  <Icon name="drag" />
                </span>
                <span className="num">{i + 1}</span>
                <div className="grow" onClick={() => openFromSetlist(s, i, false)} role="button">
                  <div>{e?.title ?? item.name}</div>
                  <small className="muted">{e ? [artist, e.folder].filter(Boolean).join(' · ') : 'Not found in the music folder'}</small>
                </div>
                <IconButton icon="up" label="Move up" onClick={() => move(i, i - 1)} disabled={i === 0} />
                <IconButton icon="down" label="Move down" onClick={() => move(i, i + 1)} disabled={i === s.items.length - 1} />
                <IconButton icon="close" label="Remove" onClick={() => {
                  const items = s.items.filter((_, k) => k !== i)
                  Setlists.put({ ...s, items })
                  toast(`Removed ${e?.title ?? item.name}`, { label: 'Undo', run: () => Setlists.put({ ...Setlists.get(id)!, items: s.items }) })
                }} />
              </div>
            )
          })}
        </div>
        {s.items.length === 0 && <p className="empty">No songs yet. Add some from the library.</p>}
      </div>
      {print && (
        <div className="print-only" style={{ padding: 24, fontFamily: 'system-ui' }}>
          <h1 style={{ fontSize: 26 }}>{s.name}</h1>
          <p>{summary(print)}</p>
          <ol style={{ fontSize: 16, lineHeight: 1.4 }}>
            {print.map((song, i) => (
              <li key={i} style={{ marginBottom: 8, breakInside: 'avoid' }}>
                <b>{heading(song)}</b>
                {details(song) && <div>{details(song)}</div>}
                {song.note && <div style={{ whiteSpace: 'pre-wrap', fontStyle: 'italic' }}>{song.note}</div>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

