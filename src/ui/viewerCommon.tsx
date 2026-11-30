import { useCallback, useEffect, useRef, useState } from 'react'
import { Library } from '../data/Library'
import { Prefs, type PedalHold } from '../data/Prefs'
import { songEntry, type SongEntry } from '../data/SongEntry'
import { Setlists, SongSettings, type Setlist } from '../data/Stores'
import { navigate } from '../router'
import { dialog, isDialogOpen } from './common'
import { artistOf } from './LibraryScreen'

/** How long a pedal button must be held to count as a hold, as Android's long press. */
const HOLD_MS = 400

function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null
  return t != null && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
}

/**
 * A viewer's pedal: the keys set in Settings → Pedals turn [press] forward or back. A button
 * with nothing to do when held acts as soon as it goes down; one with a hold acts when let go,
 * or runs [hold] once it has been held. [hold] returns false when its action can't happen here,
 * and the press counts as a normal one.
 */
export function usePedals(press: (forward: boolean) => void, hold: (forward: boolean, action: PedalHold) => boolean = () => false): void {
  const ref = useRef({ press, hold })
  ref.current = { press, hold }
  useEffect(() => {
    let downKey: string | null = null
    let downForward = true
    let held = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const direction = (e: KeyboardEvent): boolean | null => {
      if (Prefs.pedalForward.includes(e.key) || Prefs.pedalForward.includes(e.code)) return true
      if (Prefs.pedalBack.includes(e.key) || Prefs.pedalBack.includes(e.code)) return false
      return null
    }
    const runHold = () => {
      if (downKey == null || held) return
      held = true
      if (!ref.current.hold(downForward, Prefs.pedalHold(downForward))) ref.current.press(downForward)
    }
    const onDown = (e: KeyboardEvent) => {
      if (typing(e) || isDialogOpen() || e.ctrlKey || e.altKey || e.metaKey) return
      const forward = direction(e)
      if (forward == null) return
      e.preventDefault()
      if (Prefs.pedalHold(forward) === 'NOTHING') {
        if (!e.repeat) ref.current.press(forward)
        return
      }
      if (e.repeat) return
      downKey = e.key
      downForward = forward
      held = false
      if (timer) clearTimeout(timer)
      timer = setTimeout(runHold, HOLD_MS)
    }
    const onUp = (e: KeyboardEvent) => {
      if (downKey == null || e.key !== downKey) return
      e.preventDefault()
      if (timer) clearTimeout(timer)
      downKey = null
      if (!held) ref.current.press(downForward)
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      if (timer) clearTimeout(timer)
    }
  }, [])
}

/** Keeps the screen on while a song is open. */
export function useWakeLock(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let gone = false
    const get = async () => {
      try {
        if (document.visibilityState === 'visible' && 'wakeLock' in navigator) {
          lock = await navigator.wakeLock.request('screen')
          if (gone) void lock.release()
        }
      } catch {
        // Not allowed here (or not supported): the screen may dim, as in any page.
      }
    }
    void get()
    const onVisible = () => void get()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release()
    }
  }, [])
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
}

/** A short message over the song, gone after [ms]. */
export function useMessage(): [string | null, (text: string | null, ms?: number) => void] {
  const [text, setText] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const show = useCallback((t: string | null, ms = 2500) => {
    if (timer.current) clearTimeout(timer.current)
    setText(t)
    if (t != null && ms > 0) timer.current = setTimeout(() => setText(null), ms)
  }, [])
  return [text, show]
}

// ---- Gig mode ----

/** How long the first edge press waits for the second. */
const ARM_MS = 4000

/** The library entry for a setlist item, matched by ID, else by a unique file name. */
export function resolveItem(item: { docId: string; name: string }): SongEntry | null {
  const byId = Library.find(item.docId)
  if (byId) return byId
  const named = Library.entries.filter((e) => e.name === item.name)
  return named.length === 1 ? named[0] : null
}

function entryAt(setlist: Setlist, i: number): SongEntry | null {
  const item = setlist.items[i]
  if (!item) return null
  return resolveItem(item) ?? songEntry(item.docId, item.name, '', 0, 0)
}

export function openFromSetlist(setlist: Setlist, pos: number, replace = true): void {
  const e = entryAt(setlist, pos)
  if (!e) return
  navigate('/song', { id: e.docId, setlist: setlist.id, pos }, replace)
}

export interface Gig {
  readonly setlist: Setlist
  readonly pos: number
  readonly next: SongEntry | null
  readonly previous: SongEntry | null
  /** Call when a page turn pushes past the end (or start); returns a message, or moves on. */
  edge(forward: boolean): string | null
  disarm(): void
  go(forward: boolean): void
}

export function useGig(setlistId: string | null, pos: number): Gig | null {
  const armed = useRef<{ forward: boolean; at: number } | null>(null)
  const setlist = setlistId ? Setlists.get(setlistId) : null
  if (!setlist || pos < 0 || pos >= setlist.items.length) return null
  const next = entryAt(setlist, pos + 1)
  const previous = entryAt(setlist, pos - 1)
  const go = (forward: boolean) => openFromSetlist(setlist, pos + (forward ? 1 : -1))
  return {
    setlist,
    pos,
    next,
    previous,
    edge(forward) {
      const target = forward ? next : previous
      if (!target) return forward ? 'End of the setlist' : 'Start of the setlist'
      const now = Date.now()
      const a = armed.current
      if (a && a.forward === forward && now - a.at < ARM_MS) {
        armed.current = null
        go(forward)
        return null
      }
      armed.current = { forward, at: now }
      return `Press again for ${forward ? 'next' : 'previous'}: ${target.title}`
    },
    disarm() {
      armed.current = null
    },
    go,
  }
}

/** Previous / Next and the setlist's name, which lists its songs to jump to. */
export function GigBar({ gig }: { gig: Gig }) {
  const [open, setOpen] = useState(false)
  const s = gig.setlist
  return (
    <>
      {open && (
        <div className="jump-list" onClick={(e) => e.stopPropagation()}>
          {s.items.map((item, i) => {
            const e = resolveItem(item)
            const artist = e ? artistOf(e) : null
            return (
              <button
                key={`${item.docId}${i}`}
                type="button"
                className={i === gig.pos ? 'playing' : ''}
                ref={(el) => {
                  if (el && i === Math.max(gig.pos - 1, 0)) el.scrollIntoView({ block: 'start' })
                }}
                onClick={() => {
                  setOpen(false)
                  if (i !== gig.pos) openFromSetlist(s, i)
                }}
              >
                <span style={{ width: 24, textAlign: 'right' }}>{i + 1}</span>
                <span>
                  <div>{e?.title ?? item.name}</div>
                  {artist && <small className="muted">{artist}</small>}
                </span>
              </button>
            )
          })}
        </div>
      )}
      <div className="gig-bar">
        <button type="button" tabIndex={-1} className="gig-side" disabled={!gig.previous} onClick={() => gig.go(false)}>
          ‹ <span>{gig.previous?.title ?? 'First song'}</span>
        </button>
        <button type="button" tabIndex={-1} className="gig-label" onClick={() => setOpen(!open)}>
          {s.name} · {gig.pos + 1} / {s.items.length} {open ? '▾' : '▴'}
        </button>
        <button type="button" tabIndex={-1} className="gig-side next" disabled={!gig.next} onClick={() => gig.go(true)}>
          <span>{gig.next?.title ?? 'Last song'}</span> ›
        </button>
      </div>
    </>
  )
}

// ---- Song notes (the general ones, shown as the song opens) ----

export const DEFAULT_NOTE_COLOR = 0xffc107

interface StoredNote {
  id: string
  text: string
  color: number
  anchor?: unknown
}

/** A song's notes as kept in its settings (`notes`, or the older single `note`). */
export function readNotes(settings: Record<string, unknown>): StoredNote[] {
  if (Array.isArray(settings.notes)) {
    return (settings.notes as StoredNote[]).filter((n) => n && typeof n.text === 'string' && n.text.trim().length > 0)
  }
  const legacy = typeof settings.note === 'string' ? settings.note.trim() : ''
  return legacy ? [{ id: crypto.randomUUID(), text: legacy, color: DEFAULT_NOTE_COLOR }] : []
}

/** The note's words without formatting tags. */
export function plainNote(text: string): string {
  return text.replace(/<\/?(?:span|b|i|u|s)\b[^>]*>/gi, '')
}

/** The song's general notes (not on a spot in the song), as plain text. */
export function generalNotes(docId: string): string[] {
  return readNotes(SongSettings.get(docId)).filter((n) => n.anchor == null).map((n) => plainNote(n.text))
}

/** Edits the song's first general note; an empty one is removed. Notes on spots stay as they are. */
export async function editSongNote(docId: string, title: string): Promise<void> {
  const settings = SongSettings.get(docId)
  const notes = readNotes(settings)
  const i = notes.findIndex((n) => n.anchor == null)
  const r = await dialog({
    title: `Note on ${title}`,
    body: 'A reminder that shows when the song opens.',
    input: { value: i >= 0 ? plainNote(notes[i].text) : '', multiline: true, placeholder: 'e.g. Capo 2, start soft' },
    buttons: [
      ...(i >= 0 ? [{ label: 'Delete', value: 'delete', danger: true }] : []),
      { label: 'Cancel', value: 'cancel' },
      { label: 'Save', value: 'ok', primary: true },
    ],
  })
  if (r.button !== 'ok' && r.button !== 'delete') return
  const text = r.button === 'delete' ? '' : r.text.trim()
  if (i >= 0) {
    if (text) notes[i] = { ...notes[i], text }
    else notes.splice(i, 1)
  } else if (text) notes.unshift({ id: crypto.randomUUID(), text, color: DEFAULT_NOTE_COLOR })
  delete settings.note
  if (notes.length > 0) settings.notes = notes
  else delete settings.notes
  SongSettings.put(docId, settings)
}

/** The first time any song opens, a tip about the tap zones. */
export async function showTipOnce(): Promise<void> {
  if (Prefs.flag('help_tip_shown')) return
  Prefs.setFlag('help_tip_shown', true)
  const r = await dialog({
    title: 'Turning pages',
    body: 'Tap the sides to turn pages, the middle for the controls. A pedal or the arrow and Page Up/Down keys turn pages too.',
    buttons: [{ label: 'How to use', value: 'help' }, { label: 'OK', value: 'ok', primary: true }],
  })
  if (r.button === 'help') navigate('/help')
}
