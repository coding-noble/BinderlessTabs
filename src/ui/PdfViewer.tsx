import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as ChordProParser from '../chordpro/ChordProParser'
import { Prefs, usePrefs } from '../data/Prefs'
import type { SongEntry } from '../data/SongEntry'
import { SongSettings, useStore } from '../data/Stores'
import { goBack, navigate } from '../router'
import { formatNumber, MAX_SPEED_DP, MIN_TYPED_SPEED_DP, useAutoScroll } from './AutoScroller'
import { dialog, IconButton, menu, promptText, shareOrDownload, Stepper, toast } from './common'
import { Icon } from './icons'
import { deleteSong, renameOrMove } from './songActions'
import {
  editSongNote, generalNotes, GigBar, showTipOnce, toggleFullscreen, useGig, useMessage, usePedals, useWakeLock,
} from './viewerCommon'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const KEY_PAGE = 'pdf_page'
const KEY_HALF = 'pdf_half'
const KEY_ZOOM = 'pdf_zoom'
const KEY_CROP = 'pdf_crop'
const KEY_SCROLL = 'pdf_scroll'
const PREF_HALF = 'pdf_half_turns'
const PREF_TWO_PAGE = 'pdf_two_page'
const PREF_DARK = 'pdf_dark'
const PREF_CONTINUOUS = 'pdf_continuous'
/** Canvases kept: the pages on show and the next couple, so turning forward is instant. */
const CACHE_SIZE = 6
/** The most pixels one canvas may hold, so zooming never runs a tablet out of memory. */
const MAX_PIXELS = 12_000_000

/** Margins cut off each side of every page, as fractions of the page. */
interface Crop {
  left: number
  top: number
  right: number
  bottom: number
}
const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 }

function cropOf(settings: Record<string, unknown>): Crop {
  const a = settings[KEY_CROP]
  if (!Array.isArray(a) || a.length !== 4) return NO_CROP
  const [left, top, right, bottom] = a.map((x) => Math.min(Math.max(Number(x) || 0, 0), 0.45))
  return { left, top, right, bottom }
}

/** Renders pages to canvases, remembering the last few. */
class PageCache {
  private cache = new Map<string, Promise<HTMLCanvasElement>>()
  private doc: PDFDocumentProxy
  constructor(doc: PDFDocumentProxy) {
    this.doc = doc
  }

  /** Page [n] (from 0), cropped, scaled to fit [w]×[h] CSS pixels (or to [w] wide if [h] is 0), times [zoom]. */
  render(n: number, w: number, h: number, crop: Crop, zoom = 1): Promise<HTMLCanvasElement> {
    const key = `${n}|${w}|${h}|${crop.left},${crop.top},${crop.right},${crop.bottom}|${zoom}`
    const hit = this.cache.get(key)
    if (hit) {
      this.cache.delete(key)
      this.cache.set(key, hit)
      return hit
    }
    const job = (async () => {
      const page = await this.doc.getPage(n + 1)
      const base = page.getViewport({ scale: 1 })
      const cw = base.width * (1 - crop.left - crop.right)
      const ch = base.height * (1 - crop.top - crop.bottom)
      const fit = h > 0 ? Math.min(w / cw, h / ch) : w / cw
      const dpr = window.devicePixelRatio || 1
      let scale = fit * zoom * dpr
      if (cw * ch * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (cw * ch))
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(cw * scale))
      canvas.height = Math.max(1, Math.floor(ch * scale))
      canvas.style.width = `${(canvas.width / dpr) * ((fit * zoom * dpr) / scale)}px`
      canvas.style.height = `${(canvas.height / dpr) * ((fit * zoom * dpr) / scale)}px`
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
        transform: [1, 0, 0, 1, -base.width * crop.left * scale, -base.height * crop.top * scale],
      }).promise
      return canvas
    })()
    this.cache.set(key, job)
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!)
    job.catch(() => this.cache.delete(key))
    return job
  }
}

/** Shows a rendered canvas, cloned so the cached one can be on screen twice (half turns). */
function CanvasView({ canvas, clip }: { canvas: HTMLCanvasElement | null; clip?: 'top' | 'bottom' }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.replaceChildren()
    if (!canvas) return
    let c = canvas
    if (clip || canvas.isConnected) {
      c = document.createElement('canvas')
      c.width = canvas.width
      c.height = canvas.height
      c.style.width = canvas.style.width
      c.style.height = canvas.style.height
      c.getContext('2d')!.drawImage(canvas, 0, 0)
    }
    el.appendChild(c)
  }, [canvas, clip])
  if (!clip) return <div ref={ref} />
  const h = canvas ? parseFloat(canvas.style.height) / 2 : 0
  return (
    <div style={{ height: h, overflow: 'hidden' }}>
      <div ref={ref} style={{ marginTop: clip === 'bottom' ? -h : 0 }} />
    </div>
  )
}

export function PdfViewer({ entry, data, setlistId, pos }: { entry: SongEntry; data: ArrayBuffer; setlistId: string | null; pos: number }) {
  const prefs = usePrefs()
  useStore(SongSettings)
  useWakeLock()
  const docId = entry.docId
  const gig = useGig(setlistId, pos)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cache = useMemo(() => (doc ? new PageCache(doc) : null), [doc])
  const settings = SongSettings.get(docId)
  const crop = cropOf(settings)
  const dark = prefs.flag(PREF_DARK)
  const continuous = prefs.flag(PREF_CONTINUOUS)
  const halfTurns = prefs.flag(PREF_HALF) && !continuous
  const [page, setPage] = useState(() => (gig ? 0 : Math.max(0, Number(settings[KEY_PAGE]) || 0)))
  const [half, setHalf] = useState(() => !gig && settings[KEY_HALF] === true)
  const [zoom, setZoom] = useState(() => (gig ? 1 : Math.min(Math.max(Number(settings[KEY_ZOOM]) || 1, 1), 5)))
  const [bars, setBars] = useState(true)
  const [noteShown, setNoteShown] = useState(true)
  const [message, showMessage] = useMessage()
  const [cropping, setCropping] = useState<Crop | null>(null)
  const [canvases, setCanvases] = useState<(HTMLCanvasElement | null)[]>([])
  const stageRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const topRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const notes = generalNotes(docId)

  useEffect(() => {
    let cancelled = false
    const task = pdfjs.getDocument({ data: data.slice(0) })
    task.promise.then(
      (d) => {
        if (!cancelled) setDoc(d)
      },
      (e) => !cancelled && setError(String(e)),
    )
    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [data])

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    void showTipOnce()
  }, [])

  const pages = doc?.numPages ?? 0
  const twoPages = prefs.flag(PREF_TWO_PAGE) && size.w > size.h && !continuous && zoom === 1
  const step = twoPages ? 2 : 1
  const lastPage = Math.max(pages - 1, 0)

  // Saves the place (and zoom) with the song.
  useEffect(() => {
    if (!doc || continuous) return
    SongSettings.update(docId, (s) => {
      s[KEY_PAGE] = page
      if (half) s[KEY_HALF] = true
      else delete s[KEY_HALF]
      delete s[KEY_SCROLL]
      if (zoom > 1.01) s[KEY_ZOOM] = zoom
      else delete s[KEY_ZOOM]
    })
  }, [doc, docId, page, half, zoom, continuous])

  // Renders the frame on show, then the next ones ahead of time.
  useEffect(() => {
    if (!cache || size.w === 0 || continuous) return
    let cancelled = false
    const w = twoPages ? size.w / 2 - 4 : size.w
    const h = halfTurns ? 0 : size.h
    const wanted = half ? [page, page + 1] : twoPages ? [page, page + 1] : [page]
    void Promise.all(wanted.map((n) => (n < pages ? cache.render(n, halfTurns ? size.w : w, h, crop, zoom) : Promise.resolve(null)))).then((cs) => {
      if (!cancelled) setCanvases(cs)
      // Forward-biased prefetch.
      for (let n = page + step; n < Math.min(pages, page + step * 3); n++) void cache.render(n, halfTurns ? size.w : w, h, crop, 1)
    })
    return () => {
      cancelled = true
    }
  }, [cache, page, half, size, twoPages, halfTurns, crop.left, crop.top, crop.right, crop.bottom, zoom, pages, step, continuous]) // eslint-disable-line react-hooks/exhaustive-deps

  const auto = useAutoScroll({
    docId,
    durationSec: typeof settings.duration === 'number' ? settings.duration : null,
    scrollBy: (px) => {
      const el = stripRef.current
      if (!el) return false
      el.scrollTop += px
      return el.scrollTop + el.clientHeight < el.scrollHeight - 1
    },
    scrollRange: () => {
      const el = stripRef.current
      return el ? el.scrollHeight - el.clientHeight : 0
    },
    toTop: () => stripRef.current?.scrollTo({ top: 0 }),
    onChange: (on) => on && setNoteShown(false),
  })

  const turn = useCallback(
    (forward: boolean) => {
      setNoteShown(false)
      if (auto.atEnd && !(forward && gig?.next)) {
        auto.restart()
        return
      }
      // While zoomed, first scroll down (or up) the page, keeping 15% for context.
      const z = zoomRef.current
      if (!continuous && z && zoom > 1.01) {
        const amount = z.clientHeight * 0.85
        if (forward ? z.scrollTop + z.clientHeight < z.scrollHeight - 2 : z.scrollTop > 2) {
          z.scrollBy({ top: forward ? amount : -amount, behavior: 'smooth' })
          return
        }
      }
      let atEdge: boolean
      if (continuous) {
        const el = stripRef.current
        atEdge = !el || (forward ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 0)
      } else if (halfTurns) {
        atEdge = forward ? page >= lastPage : page === 0 && !half
      } else {
        atEdge = forward ? page + step > lastPage : page === 0
      }
      if (gig) {
        if (atEdge) {
          const m = gig.edge(forward)
          if (m) showMessage(m, 3500)
          return
        }
        gig.disarm()
      }
      if (atEdge) return
      if (setlistId == null) setBars(false)
      if (continuous) {
        const el = stripRef.current!
        el.scrollBy({ top: (forward ? 1 : -1) * Math.max(el.clientHeight * (Prefs.scrollPercent / 100) - 40, 40), behavior: 'smooth' })
        return
      }
      if (halfTurns) {
        // Full page, then its bottom half over the next page's top half, then the next page.
        if (forward) {
          if (half) {
            setHalf(false)
            setPage(page + 1)
          } else setHalf(true)
        } else if (half) setHalf(false)
        else {
          setPage(page - 1)
          setHalf(true)
        }
        return
      }
      setPage(Math.min(Math.max(page + (forward ? step : -step), 0), lastPage))
      zoomRef.current?.scrollTo({ top: 0 })
    },
    [auto, gig, continuous, zoom, halfTurns, page, half, lastPage, step, showMessage, setlistId],
  )

  usePedals(turn, (forward, action) => {
    if (action === 'AUTO_SCROLL' && continuous) {
      auto.set(!auto.running)
      return true
    }
    if (action === 'SONG' && gig && (forward ? gig.next : gig.previous)) {
      gig.go(forward)
      return true
    }
    return false
  })

  // Continuous: the place is kept as page + fraction, like the Android app.
  useLayoutEffect(() => {
    const el = stripRef.current
    if (!continuous || !el || !doc) return
    const saved = Number(settings[KEY_SCROLL] ?? NaN)
    const at = gig ? 0 : (Number(settings[KEY_PAGE]) || 0) + (Number.isFinite(saved) ? saved : 0)
    requestAnimationFrame(() => {
      const kids = el.querySelectorAll<HTMLElement>('[data-page]')
      const p = Math.floor(at)
      const k = kids[p]
      if (k) el.scrollTop = k.offsetTop + (at - p) * k.offsetHeight
    })
  }, [continuous, doc]) // eslint-disable-line react-hooks/exhaustive-deps
  const onStripScroll = () => {
    const el = stripRef.current
    if (!el) return
    const kids = [...el.querySelectorAll<HTMLElement>('[data-page]')]
    const k = kids.findLast((x) => x.offsetTop <= el.scrollTop) ?? kids[0]
    if (!k) return
    const n = Number(k.dataset.page)
    const frac = Math.min(Math.max((el.scrollTop - k.offsetTop) / Math.max(k.offsetHeight, 1), 0), 0.999)
    SongSettings.update(docId, (s) => {
      s[KEY_PAGE] = n
      s[KEY_SCROLL] = Math.round(frac * 1000) / 1000
      delete s[KEY_HALF]
    })
  }

  // Ctrl + wheel and pinch zoom, page by page.
  useEffect(() => {
    const el = stageRef.current
    if (!el || continuous) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoom((z) => Math.min(Math.max(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 1), 5))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [continuous])
  const pinch = useRef<{ d0: number; z0: number; x: number; y: number; t: number } | null>(null)
  const swipedAt = useRef(0)
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches
    if (t.length === 2) pinch.current = { d0: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), z0: zoom, x: 0, y: 0, t: 0 }
    else if (t.length === 1) pinch.current = { d0: 0, z0: zoom, x: t[0].clientX, y: t[0].clientY, t: Date.now() }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const p = pinch.current
    const t = e.touches
    if (!p || t.length !== 2 || p.d0 === 0 || continuous) return
    const d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    setZoom(Math.min(Math.max((p.z0 * d) / p.d0, 1), 5))
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const p = pinch.current
    if (!p || e.touches.length > 0) return
    pinch.current = null
    if (p.d0 !== 0 || continuous || zoom > 1.01) return
    const c = e.changedTouches[0]
    const dx = c.clientX - p.x
    const dy = c.clientY - p.y
    if (Date.now() - p.t < 600 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
      swipedAt.current = Date.now()
      turn(dx < 0)
    }
  }

  const onStageClick = (e: React.MouseEvent) => {
    if (cropping || Date.now() - swipedAt.current < 400) return
    const rect = stageRef.current!.getBoundingClientRect()
    if (auto.atEnd && e.clientY - rect.top > rect.height * 0.75) {
      auto.restart()
      return
    }
    if ((e.target as HTMLElement).closest('.song-note-card')) {
      setNoteShown(false)
      return
    }
    const side = rect.width * (Prefs.tapZonePercent / 100)
    const x = e.clientX - rect.left
    if (x < side) turn(false)
    else if (x > rect.width - side) turn(true)
    else setBars((b) => !b)
  }

  const songDetails = async () => {
    const s = SongSettings.get(docId)
    const state = {
      artist: String(s.artist ?? ''),
      key: String(s.key ?? ''),
      capo: s.capo ? String(s.capo) : '',
      length: typeof s.duration === 'number' ? ChordProParser.formatDuration(s.duration) : '',
    }
    for (;;) {
      const r = await dialog({
        title: 'Song details',
        body: <DetailsForm state={state} />,
        buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Save', value: 'ok', primary: true }],
      })
      if (r.button !== 'ok') return
      const capo = state.capo.trim() === '' ? 0 : Number(state.capo)
      const duration = state.length.trim() === '' ? null : ChordProParser.parseDuration(state.length)
      if (!Number.isInteger(capo) || capo < 0 || capo > 12) {
        toast('The capo is a fret from 0 to 12')
        continue
      }
      if (state.length.trim() !== '' && duration == null) {
        toast('Write the length like 3:45')
        continue
      }
      SongSettings.update(docId, (x) => {
        const put = (k: string, v: unknown) => (v == null || v === '' || v === 0 ? delete x[k] : (x[k] = v))
        put('artist', state.artist.trim())
        put('key', state.key.trim().replace(/^./, (c) => c.toUpperCase()))
        put('capo', capo)
        put('duration', duration)
      })
      return
    }
  }

  const optionsMenu = async (el: Element) => {
    const v = await menu(el, [
      { label: 'Scroll pages continuously', value: PREF_CONTINUOUS, checked: continuous },
      { label: 'Half-page turns', value: PREF_HALF, checked: prefs.flag(PREF_HALF) },
      { label: 'Two pages in landscape', value: PREF_TWO_PAGE, checked: prefs.flag(PREF_TWO_PAGE) },
      { label: 'Dark pages', value: PREF_DARK, checked: dark },
      { label: 'Crop margins…', value: 'crop' },
    ])
    if (v === 'crop') {
      setZoom(1)
      setHalf(false)
      if (continuous) Prefs.setFlag(PREF_CONTINUOUS, false)
      setCropping({ ...crop })
    } else if (v) Prefs.setFlag(v, !prefs.flag(v))
  }

  const moreMenu = async (el: Element) => {
    const v = await menu(el, [
      { label: 'Song details…', value: 'details' },
      { label: 'Song note…', value: 'note' },
      { label: 'Go to page…', value: 'goto' },
      { label: 'Rename or move…', value: 'rename' },
      { label: 'Download the file', value: 'file' },
      { label: 'Delete', value: 'delete', danger: true },
    ])
    if (v === 'details') await songDetails()
    else if (v === 'note') {
      await editSongNote(docId, entry.title)
      setNoteShown(true)
    } else if (v === 'goto') {
      const p = await promptText('Go to page', String(page + 1), { type: 'number', suffix: `of ${pages}` })
      const n = Number(p)
      if (p != null && n >= 1 && n <= pages) {
        setHalf(false)
        setPage(n - 1)
      }
    } else if (v === 'rename') {
      const to = await renameOrMove(entry)
      if (to) navigate('/song', { id: to, setlist: setlistId, pos: gig ? pos : null }, true)
    } else if (v === 'file') await shareOrDownload(entry.name, new Blob([data], { type: 'application/pdf' }), 'application/pdf')
    else if (v === 'delete') await deleteSong(entry, () => goBack())
  }

  const starred = prefs.starred.has(docId)
  const artist = SongSettings.artist(docId)
  const details = [artist, settings.key ? `Key ${settings.key}` : null, settings.capo ? `Capo ${settings.capo}` : null]
    .filter(Boolean)
    .join('  ·  ')
  const noteCard = notes.length > 0 && noteShown && (
    <div className="song-note-card" style={{ position: 'absolute', left: 16, right: 16, top: bars ? (topRef.current?.offsetHeight ?? 64) + 16 : 12, zIndex: 9 }}>
      {notes.join('\n\n')}
    </div>
  )

  let stage
  if (error) stage = <div className="empty"><h2>Can't open this PDF</h2><p>{error}</p></div>
  else if (!doc) stage = <div className="empty">Opening…</div>
  else if (continuous) {
    stage = (
      <div className="pdf-strip" ref={stripRef} onScroll={onStripScroll}>
        <div style={{ height: 8 }} />
        {Array.from({ length: pages }, (_, n) => (
          <StripPage key={n} n={n} cache={cache!} width={Math.min(size.w, 1400)} crop={crop} root={stripRef} />
        ))}
        <div style={{ height: (bottomRef.current?.offsetHeight ?? 0) + 40 }} />
      </div>
    )
  } else if (half && canvases.length === 2) {
    stage = (
      <div className="pdf-stage" style={{ flexDirection: 'column' }}>
        <CanvasView canvas={canvases[0]} clip="bottom" />
        <div style={{ height: 3, width: '60%', background: 'var(--accent)', opacity: 0.5, margin: '2px 0' }} />
        <CanvasView canvas={canvases[1]} clip="top" />
      </div>
    )
  } else if (zoom > 1.01) {
    stage = (
      <div className="pdf-zoom" ref={zoomRef}>
        <div style={{ display: 'flex', justifyContent: 'center', minWidth: 'fit-content' }}>
          <CanvasView canvas={canvases[0] ?? null} />
        </div>
      </div>
    )
  } else {
    stage = (
      <div className="pdf-stage" style={{ gap: 8 }}>
        {canvases.map((c, i) => (
          <CanvasView key={i} canvas={c} />
        ))}
      </div>
    )
  }

  const pageLabel = twoPages && page + 1 <= lastPage ? `${page + 1}–${page + 2} / ${pages}` : `${page + 1}${half ? '½' : ''} / ${pages}`

  return (
    <div
      className={`viewer${bars ? '' : ' bars-hidden'}${dark ? ' pdf-dark' : ''}`}
      ref={stageRef}
      onClick={onStageClick}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onDoubleClick={() => !continuous && setZoom((z) => (z > 1.01 ? 1 : 2))}
    >
      {stage}
      {noteCard}
      {cropping && cache && <CropEditor cache={cache} page={page} size={size} crop={cropping} setCrop={setCropping} onDone={(c) => {
        setCropping(null)
        if (c) SongSettings.update(docId, (s) => {
          if (c.left + c.top + c.right + c.bottom < 0.001) delete s[KEY_CROP]
          else s[KEY_CROP] = [c.left, c.top, c.right, c.bottom].map((x) => Math.round(x * 1000) / 1000)
        })
      }} />}
      <div className="top-bar" ref={topRef} onClick={(e) => e.stopPropagation()}>
        <div className="top-bar-row">
          <IconButton icon="back" label="Back" onClick={() => goBack()} />
          <div className="title">
            <h1>{entry.title}</h1>
            {details && <p>{details}</p>}
          </div>
          <IconButton icon={starred ? 'star' : 'starOutline'} label={starred ? 'Unstar' : 'Star'} className={starred ? 'star-on' : ''} onClick={() => Prefs.setStarred(docId, !starred)} />
          <IconButton icon="chord" label="Chord search" onClick={() => navigate('/chords')} />
          <IconButton icon="tune" label="Page options" onClick={() => void optionsMenu(topRef.current!.querySelector('[aria-label="Page options"]')!)} />
          <IconButton icon="more" label="More" onClick={() => void moreMenu(topRef.current!.querySelector('[aria-label="More"]')!)} />
        </div>
      </div>
      <div className="bottom-panel" ref={bottomRef} onClick={(e) => e.stopPropagation()}>
        <div className="panel-row">
          {!continuous && (
            <>
              <IconButton icon="left" label="Previous page" onClick={() => turn(false)} />
              <button type="button" className="stepper-value" tabIndex={-1} onClick={() => void moreMenu(bottomRef.current!)}>
                {pages ? pageLabel : ''}
              </button>
              <IconButton icon="right" label="Next page" onClick={() => turn(true)} />
              {zoom > 1.01 && <button type="button" className="chip" onClick={() => setZoom(1)}>Fit page</button>}
            </>
          )}
          {continuous && (
            <Stepper
              caption={auto.fitSec != null ? `Speed for ${ChordProParser.formatDuration(auto.fitSec)}` : 'Scroll speed'}
              value={auto.fitSec != null ? Math.round(auto.speed) : formatNumber(auto.speed)}
              onMinus={() => auto.stepSpeed(-1)}
              onPlus={() => auto.stepSpeed(1)}
              onReset={auto.ownSpeed != null ? auto.resetSpeed : null}
              onValueTap={async () => {
                const v = await promptText('Scroll speed', formatNumber(auto.speed), { type: 'number' })
                if (v != null && Number(v) > 0) auto.setSpeed(Math.min(Math.max(Number(v), MIN_TYPED_SPEED_DP), MAX_SPEED_DP))
              }}
            />
          )}
          <IconButton icon="fullscreen" label="Full screen" onClick={toggleFullscreen} />
        </div>
        {gig && <GigBar gig={gig} />}
      </div>
      {continuous && (bars || auto.running) && (
        <button
          type="button"
          tabIndex={-1}
          className="play-fab"
          style={{ bottom: bars ? (bottomRef.current?.offsetHeight ?? 60) + 24 : 20 }}
          onClick={(e) => {
            e.stopPropagation()
            auto.set(!auto.running)
            if (!auto.running) setBars(false)
          }}
        >
          <Icon name={auto.running ? 'pause' : 'play'} size={30} />
        </button>
      )}
      {auto.counting != null && <div className="message">Starting in {auto.counting}…</div>}
      {message && <div className="message">{message}</div>}
      {auto.atEnd && (
        <button type="button" className="end-prompt" onClick={(e) => {
          e.stopPropagation()
          auto.restart()
        }}>
          Tap to return to the top
        </button>
      )}
    </div>
  )
}

/** One page of the continuous strip, rendered once it comes near the screen. */
function StripPage({ n, cache, width, crop, root }: { n: number; cache: PageCache; width: number; crop: Crop; root: React.RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [ratio, setRatio] = useState(1.3)
  useEffect(() => {
    const el = ref.current
    if (!el || width === 0) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void cache.render(n, width, 0, crop).then((c) => {
            setRatio(parseFloat(c.style.height) / parseFloat(c.style.width))
            setCanvas(c)
          })
        } else setCanvas(null)
      },
      { root: root.current, rootMargin: '150% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [n, cache, width, crop, root])
  return (
    <div ref={ref} data-page={n} style={{ minHeight: canvas ? undefined : width * ratio, display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
      {canvas && <CanvasView canvas={canvas} />}
    </div>
  )
}

function DetailsForm({ state }: { state: { artist: string; key: string; capo: string; length: string } }) {
  const [, setTick] = useState(0)
  const field = (k: keyof typeof state, label: string, placeholder: string) => (
    <label className="field">
      <span>{label}</span>
      <input
        value={state[k]}
        placeholder={placeholder}
        onChange={(e) => {
          state[k] = e.target.value
          setTick((t) => t + 1)
        }}
      />
    </label>
  )
  return (
    <div>
      {field('artist', 'Artist', '')}
      {field('key', 'Key (as it sounds)', 'e.g. G or F#m')}
      {field('capo', 'Capo', '0')}
      {field('length', 'Length', '3:45')}
    </div>
  )
}

/** Drag the four edges to cut the page's margins; saved as fractions of the page. */
function CropEditor({ cache, page, size, crop, setCrop, onDone }: {
  cache: PageCache
  page: number
  size: { w: number; h: number }
  crop: Crop
  setCrop: (c: Crop) => void
  onDone: (c: Crop | null) => void
}) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const margin = 40
  useEffect(() => {
    void cache.render(page, size.w - margin * 2, size.h - margin * 2 - 140, NO_CROP).then(setCanvas)
  }, [cache, page, size.w, size.h])
  const w = canvas ? parseFloat(canvas.style.width) : 0
  const h = canvas ? parseFloat(canvas.style.height) : 0
  const drag = (side: keyof Crop) => (e: React.PointerEvent) => {
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const rect = boxRef.current!.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      const fx = (ev.clientX - rect.left) / rect.width
      const fy = (ev.clientY - rect.top) / rect.height
      const c = { ...crop }
      if (side === 'left') c.left = Math.min(Math.max(fx, 0), 0.45)
      if (side === 'right') c.right = Math.min(Math.max(1 - fx, 0), 0.45)
      if (side === 'top') c.top = Math.min(Math.max(fy, 0), 0.45)
      if (side === 'bottom') c.bottom = Math.min(Math.max(1 - fy, 0), 0.45)
      crop = c
      setCrop(c)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  return (
    <div className="scrim" style={{ background: 'var(--bg)', flexDirection: 'column', display: 'flex', gap: 12 }} onClick={(e) => e.stopPropagation()}>
      <div style={{ position: 'relative', width: w, height: h, overflow: 'hidden' }} ref={boxRef}>
        <CanvasView canvas={canvas} />
        <div className="crop-box" style={{ left: `${crop.left * 100}%`, top: `${crop.top * 100}%`, right: `${crop.right * 100}%`, bottom: `${crop.bottom * 100}%` }} />
        <div className="crop-handle" style={{ left: `${crop.left * 100}%`, top: '50%' }} onPointerDown={drag('left')} />
        <div className="crop-handle" style={{ left: `${100 - crop.right * 100}%`, top: '50%' }} onPointerDown={drag('right')} />
        <div className="crop-handle" style={{ left: '50%', top: `${crop.top * 100}%` }} onPointerDown={drag('top')} />
        <div className="crop-handle" style={{ left: '50%', top: `${100 - crop.bottom * 100}%` }} onPointerDown={drag('bottom')} />
      </div>
      <p className="muted" style={{ margin: 0 }}>Drag the edges to cut off the page's margins. Every page of this file is cropped the same.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="outlined-button" onClick={() => onDone(null)}>Cancel</button>
        <button type="button" className="outlined-button" onClick={() => onDone(NO_CROP)}>No crop</button>
        <button type="button" className="filled-button" onClick={() => onDone(crop)}>Save crop</button>
      </div>
    </div>
  )
}
