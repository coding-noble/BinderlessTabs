import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { chordsUsed } from '../chordpro/ChordsUsed'
import * as ChordProParser from '../chordpro/ChordProParser'
import type { Song } from '../chordpro/ChordProParser'
import * as SongExport from '../chordpro/SongExport'
import * as SongView from '../chordpro/SongView'
import type { ViewOptions } from '../chordpro/SongView'
import * as Transposer from '../chordpro/Transposer'
import { MAX_FONT_SP, MIN_FONT_SP, Prefs, usePrefs } from '../data/Prefs'
import { ShapeLibrary } from '../data/ShapeLibrary'
import { useObservable } from '../data/Observable'
import type { SongEntry } from '../data/SongEntry'
import { baseName } from '../data/SongEntry'
import { Genres, SongSettings, useStore } from '../data/Stores'
import { goBack, navigate } from '../router'
import { formatNumber, MAX_DELAY_SEC, MAX_SPEED_DP, MIN_TYPED_SPEED_DP, useAutoScroll } from './AutoScroller'
import { ChordDiagram } from './ChordDiagram'
import { ChordPopup, findShapes } from './ChordCard'
import { IconButton, menu, promptText, shareOrDownload, Stepper, toast } from './common'
import { Icon } from './icons'
import { deleteSong, renameOrMove } from './songActions'
import { layoutSong, paginate, SongRows, type SongRow } from './SongRender'
import {
  editSongNote, generalNotes, GigBar, showTipOnce, toggleFullscreen, useGig, useMessage, usePedals, useWakeLock,
} from './viewerCommon'

const KEY_TRANSPOSE = 'transpose'
const KEY_CAPO = 'capo'
const MAX_CAPO = 12
const FONT_STEP = 1
/** At the end of an auto-scroll, a tap in this bottom part of the screen goes back to the top. */
const END_TAP_ZONE = 0.25
const SIDE_PADDING = 16
const CHORUS_MARGIN = 13
const LINE_HEIGHT = 1.32

let measureEl: HTMLSpanElement | null = null

/** The width of one character of the song font at [px]. */
function charWidth(px: number): number {
  if (!measureEl) {
    measureEl = document.createElement('span')
    measureEl.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-family:var(--song-font);left:-9999px;top:0'
    measureEl.textContent = 'M'.repeat(100)
    document.body.appendChild(measureEl)
  }
  measureEl.style.fontSize = `${px}px`
  return measureEl.getBoundingClientRect().width / 100
}

function useSize(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    ro.observe(el)
    setSize({ width: el.clientWidth, height: el.clientHeight })
    return () => ro.disconnect()
  }, [ref])
  return size
}

export function TextViewer({ entry, source, setlistId, pos }: { entry: SongEntry; source: string; setlistId: string | null; pos: number }) {
  const prefs = usePrefs()
  useStore(SongSettings)
  useStore(Genres)
  useObservable(ShapeLibrary)
  useWakeLock()
  const docId = entry.docId
  const plain = entry.type === 'TEXT'
  const song: Song = useMemo(() => (plain ? ChordProParser.parsePlain(source) : ChordProParser.parse(source)), [source, plain])
  const settings = SongSettings.get(docId)
  const transpose = typeof settings[KEY_TRANSPOSE] === 'number' ? (settings[KEY_TRANSPOSE] as number) : 0
  const fileCapo = Math.min(Math.max(parseInt(song.capo?.trim() ?? '', 10) || 0, 0), MAX_CAPO)
  const capo = typeof settings[KEY_CAPO] === 'number' ? (settings[KEY_CAPO] as number) : fileCapo
  const viewOptions: ViewOptions = plain ? SongView.DEFAULT_VIEW_OPTIONS : prefs.viewOptions
  const fontSize = prefs.defaultFontSp
  const gig = useGig(setlistId, pos)

  const shown = useMemo(() => SongView.apply(Transposer.transposeSong(song, transpose), viewOptions), [song, transpose, viewOptions])
  const key = useMemo(() => Transposer.songKey(song), [song])
  const hasChords = !viewOptions.hideChords && song.lines.some((l) => l.chords.length > 0)

  const stageRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const topRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stage = useSize(stageRef)
  const topSize = useSize(topRef)
  const bottomSize = useSize(bottomRef)

  const landscape = stage.width > stage.height && stage.width > 700
  const twoColumns = !plain && prefs.twoColumns && landscape
  const paged = prefs.pagedView || twoColumns
  const [bars, setBars] = useState(!paged)
  const [noteShown, setNoteShown] = useState(true)
  const [popup, setPopup] = useState<{ name: string } | null>(null)
  const [message, showMessage] = useMessage()
  const [showDelay, setShowDelay] = useState(false)
  const [pinch, setPinch] = useState(1)
  const [pageStart, setPageStart] = useState(0)
  const [printing, setPrinting] = useState<SongRow[] | null>(null)
  const notes = generalNotes(docId)

  // Columns of text that fit, for the font size and the screen.
  const cw = charWidth(fontSize)
  const columnWidth = twoColumns ? (stage.width - 32) / 2 - SIDE_PADDING * 2 : stage.width - SIDE_PADDING * 2
  const columns = Math.max(10, Math.floor((columnWidth - 1) / cw))
  const chorusColumns = Math.max(8, Math.floor((columnWidth - 1 - CHORUS_MARGIN) / cw))
  const rows = useMemo(() => (stage.width > 0 ? layoutSong(shown, columns, chorusColumns) : []), [shown, columns, chorusColumns, stage.width])
  const lineHeight = fontSize * LINE_HEIGHT
  const pageTop = 12
  const pageBottom = 28
  const perPage = Math.max(4, Math.floor((stage.height - pageTop - pageBottom) / lineHeight))
  const pageStarts = useMemo(() => (paged ? paginate(rows, perPage) : [0]), [paged, rows, perPage])
  const step = twoColumns ? 2 : 1
  // The page holding the row that was at the top, after any re-layout.
  let pageIndex = 0
  for (let i = 0; i < pageStarts.length; i++) if (pageStarts[i] <= pageStart) pageIndex = i
  if (twoColumns) pageIndex -= pageIndex % 2

  // Keep the reading place when the layout changes.
  const fraction = useRef(0)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || paged) return
    const saved = sessionStorage.getItem(`binderless.scroll:${docId}`)
    if (saved != null && fraction.current === 0 && !gig) fraction.current = Number(saved)
    el.scrollTop = fraction.current * el.scrollHeight
  }, [rows, paged, docId, gig])
  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    fraction.current = el.scrollHeight > 0 ? el.scrollTop / el.scrollHeight : 0
    sessionStorage.setItem(`binderless.scroll:${docId}`, String(fraction.current))
  }

  useEffect(() => {
    void showTipOnce()
  }, [])

  // Pages use the whole screen: a song that opens (or turns) into page mode puts the bars away.
  useEffect(() => {
    if (paged) setBars(false)
  }, [paged])

  const auto = useAutoScroll({
    docId,
    durationSec: song.durationSec,
    scrollBy: (px) => {
      const el = scrollRef.current
      if (!el) return false
      el.scrollTop += px
      return el.scrollTop + el.clientHeight < el.scrollHeight - 1
    },
    scrollRange: () => {
      const el = scrollRef.current
      return el ? el.scrollHeight - el.clientHeight : 0
    },
    toTop: () => scrollRef.current?.scrollTo({ top: 0 }),
    onChange: (on) => {
      if (on) {
        setNoteShown(false)
      }
    },
  })

  /** Turns a page: scrolls a screenful (keeping two lines), or in page mode shows the next page. */
  const page = useCallback(
    (forward: boolean) => {
      setNoteShown(false)
      if (auto.atEnd && !(forward && gig?.next)) {
        auto.restart()
        return
      }
      const el = scrollRef.current
      const atEdge = paged
        ? pageIndex + (forward ? step : -step) < 0 || pageIndex + (forward ? step : -step) >= pageStarts.length
        : !el || (forward ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 0)
      if (gig) {
        if (atEdge) {
          const m = gig.edge(forward)
          if (m) showMessage(m, 3500)
          return
        }
        gig.disarm()
      }
      if (paged) {
        if (atEdge) return
        setPageStart(pageStarts[pageIndex + (forward ? step : -step)])
        setBars(false)
        return
      }
      if (!el) return
      const visible = el.clientHeight
      const amount = Math.max(Math.round(Math.min(visible * (Prefs.scrollPercent / 100), visible - 2 * lineHeight)), lineHeight)
      el.scrollBy({ top: forward ? amount : -amount, behavior: 'smooth' })
    },
    [auto, gig, paged, pageIndex, pageStarts, step, showMessage, lineHeight],
  )

  usePedals(page, (forward, action) => {
    if (action === 'AUTO_SCROLL' && !paged) {
      auto.set(!auto.running)
      return true
    }
    if (action === 'SONG' && gig && (forward ? gig.next : gig.previous)) {
      gig.go(forward)
      return true
    }
    return false
  })

  // Ctrl + wheel (and the trackpad's pinch) changes the text size.
  const setFont = (px: number) => {
    Prefs.defaultFontSp = Math.min(Math.max(Math.round(px * 2) / 2, MIN_FONT_SP), MAX_FONT_SP)
  }
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setFont(Prefs.defaultFontSp * (e.deltaY < 0 ? 1.08 : 1 / 1.08))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Touch: two fingers pinch the text size; in page mode a swipe turns the page.
  const touch = useRef<{ d0: number; scale: number; x: number; y: number; t: number; multi: boolean; swiped: boolean } | null>(null)
  const dist = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      touch.current = { d0: dist(e.touches), scale: 1, x: 0, y: 0, t: Date.now(), multi: true, swiped: false }
    } else if (e.touches.length === 1) {
      touch.current = { d0: 0, scale: 1, x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), multi: false, swiped: false }
    }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const t = touch.current
    if (!t) return
    if (e.touches.length === 2 && t.multi) {
      t.scale = Math.min(Math.max(dist(e.touches) / t.d0, MIN_FONT_SP / fontSize), MAX_FONT_SP / fontSize)
      setPinch(t.scale)
    }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const t = touch.current
    if (!t) return
    if (t.multi) {
      if (e.touches.length === 0) {
        touch.current = null
        setPinch(1)
        if (Math.abs(t.scale - 1) > 0.02) setFont(fontSize * t.scale)
      }
      return
    }
    const c = e.changedTouches[0]
    const dx = c.clientX - t.x
    const dy = c.clientY - t.y
    touch.current = null
    if (paged && Date.now() - t.t < 600 && Math.max(Math.abs(dx), Math.abs(dy)) > 60) {
      t.swiped = true
      swipedAt.current = Date.now()
      page(Math.abs(dx) > Math.abs(dy) ? dx < 0 : dy < 0)
    }
  }
  const swipedAt = useRef(0)

  const onStageClick = (e: React.MouseEvent) => {
    if (Date.now() - swipedAt.current < 400) return
    const target = e.target as HTMLElement
    const rect = stageRef.current!.getBoundingClientRect()
    if (auto.atEnd && e.clientY - rect.top > rect.height * (1 - END_TAP_ZONE)) {
      auto.restart()
      return
    }
    const chord = target.closest('.chord') as HTMLElement | null
    if (chord?.dataset.chord) {
      setPopup({ name: chord.dataset.chord })
      return
    }
    if (target.closest('.song-note-card')) {
      setNoteShown(false)
      return
    }
    const side = rect.width * (Prefs.tapZonePercent / 100)
    const x = e.clientX - rect.left
    if (x < side) page(false)
    else if (x > rect.width - side) page(true)
    else setBars((b) => !b)
  }

  const saveKey = (t: number, c: number) => {
    SongSettings.update(docId, (s) => {
      const tt = ((t % 12) + 12) % 12 > 6 ? (t % 12) - 12 : t % 12
      if (tt === 0) delete s[KEY_TRANSPOSE]
      else s[KEY_TRANSPOSE] = tt
      const cc = Math.min(Math.max(c, 0), MAX_CAPO)
      if (cc === fileCapo) delete s[KEY_CAPO]
      else s[KEY_CAPO] = cc
    })
  }

  const pickKey = async (el: Element) => {
    const signed = (t: number) => (t > 0 ? `+${t}` : t < 0 ? `−${-t}` : '0')
    const now = ((transpose % 12) + 12) % 12
    const cur = now > 6 ? now - 12 : now
    const v = await menu(el, Array.from({ length: 12 }, (_, i) => i - 5).map((t) => ({
      label: `${key ? Transposer.transposeKey(key, t) : signed(t)}   ${t === 0 ? '(original)' : signed(t)}`,
      value: String(t),
      checked: t === cur,
    })))
    if (v != null) saveKey(Number(v), capo)
  }

  const pickCapo = async (el: Element) => {
    const v = await menu(el, Array.from({ length: MAX_CAPO + 1 }, (_, f) => ({
      label: `${f === 0 ? 'No capo' : `Fret ${f}`}${key ? ` · sounds in ${Transposer.transposeKey(key, transpose + f)}` : ''}${f === fileCapo && f !== 0 ? ' · in the song' : ''}`,
      value: String(f),
      checked: f === capo,
    })))
    if (v != null) saveKey(transpose, Number(v))
  }

  const viewMenu = async (el: Element) => {
    const o = prefs.viewOptions
    const items = [
      { label: 'Hide chords', value: 'hideChords', checked: o.hideChords },
      { label: 'Simpler chords', value: 'simpleChords', checked: o.simpleChords },
      { label: 'Hide comments', value: 'hideComments', checked: o.hideComments },
      { label: 'Hide section labels', value: 'hideLabels', checked: o.hideLabels },
      { label: 'Continuous lyrics', value: 'continuous', checked: o.continuous },
      { label: 'Show chords used at the top', value: 'chordsUsed', checked: prefs.chordsUsed },
      { label: 'Page mode (turn pages)', value: 'paged', checked: prefs.pagedView },
      { label: 'Two columns in landscape', value: 'twoColumns', checked: prefs.twoColumns },
    ]
    const v = await menu(el, plain ? items.slice(5) : items)
    if (v == null) return
    if (v === 'chordsUsed') Prefs.chordsUsed = !prefs.chordsUsed
    else if (v === 'paged') {
      Prefs.pagedView = !prefs.pagedView
      setPageStart(0)
      if (!prefs.pagedView) setBars(false)
    } else if (v === 'twoColumns') Prefs.twoColumns = !prefs.twoColumns
    else Prefs.setViewOption(v as keyof ViewOptions, !o[v as keyof ViewOptions])
  }

  const shareMenu = async (el: Element) => {
    const v = await menu(el, [
      { label: 'Share as text (.txt)', value: 'txt' },
      { label: 'Print or save as PDF…', value: 'print' },
      { label: 'Download the file', value: 'file' },
    ])
    const shownKey = key ? Transposer.transposeKey(key, transpose) : null
    if (v === 'txt') await shareOrDownload(`${baseName(entry.name)}.txt`, SongExport.text(shown, entry.title, shownKey, capo), 'text/plain')
    else if (v === 'file') await shareOrDownload(entry.name, source, 'text/plain')
    else if (v === 'print') {
      setPrinting(layoutSong(shown, 80, 77))
      setTimeout(() => {
        window.print()
        setPrinting(null)
      }, 50)
    }
  }

  const moreMenu = async (el: Element) => {
    const v = await menu(el, [
      { label: 'Song note…', value: 'note' },
      { label: 'Rename or move…', value: 'rename' },
      { label: 'Full screen', value: 'fullscreen', checked: !!document.fullscreenElement },
      { label: 'Delete', value: 'delete', danger: true },
    ])
    if (v === 'note') {
      await editSongNote(docId, entry.title)
      setNoteShown(true)
    } else if (v === 'rename') {
      const to = await renameOrMove(entry)
      if (to) navigate('/song', { id: to, setlist: setlistId, pos: gig ? pos : null }, true)
    } else if (v === 'fullscreen') toggleFullscreen()
    else if (v === 'delete') await deleteSong(entry, () => goBack())
  }

  const starred = prefs.starred.has(docId)
  const genres = Genres.of(docId)
  const meta = [shown.artist ?? song.artist, ...genres].filter((x) => x && x.trim()).join('  ·  ')
  const strip = hasChords && prefs.chordsUsed ? chordsUsed(shown) : []
  const board = prefs.fretboard
  const shownKey = key ? Transposer.transposeKey(key, transpose) : null
  const amount = transpose > 0 ? `+${transpose}` : String(transpose)

  // In scroll mode the song starts below the top bar and can scroll clear of the bottom panel.
  const padTop = paged ? pageTop : topSize.height + 16
  const padBottom = paged ? pageBottom : bottomSize.height + 96

  const noteCard = notes.length > 0 && noteShown && (
    <div className="song-note-card" style={{ margin: `0 ${SIDE_PADDING}px 10px` }}>
      {notes.join('\n\n')}
    </div>
  )

  const pageRows = (i: number) => (i < pageStarts.length ? rows.slice(pageStarts[i], pageStarts[i + 1] ?? rows.length) : [])

  return (
    <div
      className={`viewer${bars ? '' : ' bars-hidden'}`}
      ref={stageRef}
      onClick={onStageClick}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <div
        ref={scrollRef}
        className={`viewer-scroll${paged ? ' paged' : ''}`}
        onScroll={onScroll}
        style={{ fontSize, paddingTop: padTop, paddingBottom: padBottom }}
      >
        <div ref={contentRef} style={{ transform: pinch !== 1 ? `scale(${pinch})` : undefined, transformOrigin: 'top center' }}>
          {!paged && noteCard}
          {paged ? (
            <>
              {pageIndex === 0 && noteCard}
              <div className={twoColumns ? 'song-columns' : ''} style={{ padding: twoColumns ? `0 ${SIDE_PADDING}px` : undefined }}>
                <div className="song" style={twoColumns ? { padding: 0 } : undefined}>
                  <SongRows rows={pageRows(pageIndex)} />
                </div>
                {twoColumns && (
                  <div className="song" style={{ padding: 0 }}>
                    <SongRows rows={pageRows(pageIndex + 1)} />
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="song">
              <SongRows rows={rows} />
            </div>
          )}
        </div>
      </div>
      {paged && (
        <div className="page-number">
          {twoColumns
            ? `${Math.floor(pageIndex / 2) + 1} / ${Math.ceil(pageStarts.length / 2)}`
            : `${pageIndex + 1} / ${pageStarts.length}`}
        </div>
      )}

      <div className="top-bar" ref={topRef} onClick={(e) => e.stopPropagation()}>
        <div className="top-bar-row">
          <IconButton icon="back" label="Back" onClick={() => goBack()} />
          <div className="title">
            <h1>{shown.title ?? entry.title}</h1>
            {meta && <p>{meta}</p>}
          </div>
          <IconButton icon={starred ? 'star' : 'starOutline'} label={starred ? 'Unstar' : 'Star'} className={starred ? 'star-on' : ''} onClick={() => {
            Prefs.setStarred(docId, !starred)
            toast(starred ? 'Unstarred' : 'Starred', { label: 'Undo', run: () => Prefs.setStarred(docId, starred) })
          }} />
          <IconButton icon="edit" label="Edit" onClick={() => navigate('/edit', { id: docId })} />
          <IconButton icon="tune" label="View options" onClick={() => void viewMenu(topRef.current!.querySelector('[aria-label="View options"]')!)} />
          <IconButton icon="share" label="Share" onClick={() => void shareMenu(topRef.current!.querySelector('[aria-label="Share"]')!)} />
          <IconButton icon="more" label="More" onClick={() => void moreMenu(topRef.current!.querySelector('[aria-label="More"]')!)} />
        </div>
        {strip.length > 0 && (
          <div className="chords-strip">
            {strip.map((c) => {
              const shape = findShapes(c.name, board, ChordProParser.songDefine(shown, c.name, board.tuning.instrument, board.strings)).shown[0]
              return (
                <button key={c.name} type="button" tabIndex={-1} onClick={() => setPopup({ name: c.name })} title={c.name}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--chord)' }}>{c.name}</div>
                  {shape ? <ChordDiagram frets={shape} board={board} width={54} small /> : <div style={{ width: 54, height: 60 }} />}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="bottom-panel" ref={bottomRef} onClick={(e) => e.stopPropagation()}>
        <div className="panel-row">
          {hasChords && (
            <Stepper
              caption={key == null ? 'Transpose' : transpose === 0 ? 'Key' : `Key (${amount})`}
              value={key == null ? amount : shownKey}
              onMinus={() => saveKey(transpose - 1, capo)}
              onPlus={() => saveKey(transpose + 1, capo)}
              onReset={transpose !== 0 || capo !== fileCapo ? () => saveKey(0, fileCapo) : null}
              onValueTap={() => void pickKey(bottomRef.current!.querySelector('.stepper-value')!)}
            />
          )}
          {hasChords && (
            <Stepper
              caption={key ? `Capo · sounds in ${Transposer.transposeKey(key, transpose + capo)}` : 'Capo'}
              value={capo === 0 ? 'None' : capo}
              onMinus={() => saveKey(transpose, capo - 1)}
              onPlus={() => saveKey(transpose, capo + 1)}
              minusDisabled={capo <= 0}
              plusDisabled={capo >= MAX_CAPO}
              onValueTap={() => void pickCapo(bottomRef.current!.querySelectorAll('.stepper-value')[1]!)}
            />
          )}
          <Stepper
            caption="Text size"
            value={formatNumber(fontSize)}
            onMinus={() => setFont(fontSize - FONT_STEP)}
            onPlus={() => setFont(fontSize + FONT_STEP)}
            minusDisabled={fontSize <= MIN_FONT_SP}
            plusDisabled={fontSize >= MAX_FONT_SP}
            onValueTap={async () => {
              const v = await promptText('Text size', formatNumber(fontSize), { type: 'number' })
              if (v != null && Number(v) > 0) setFont(Number(v))
            }}
          />
          {!paged &&
            (showDelay ? (
              <Stepper
                caption="Start delay"
                value={`${auto.delaySec} s`}
                onMinus={() => auto.setDelay(auto.delaySec - 1)}
                onPlus={() => auto.setDelay(auto.delaySec + 1)}
                onCaptionTap={() => setShowDelay(false)}
                onValueTap={async () => {
                  const v = await promptText('Start delay (seconds)', String(auto.delaySec), { type: 'number' })
                  if (v != null) auto.setDelay(Math.min(Number(v) || 0, MAX_DELAY_SEC))
                }}
              />
            ) : (
              <Stepper
                caption={auto.fitSec != null ? `Speed for ${ChordProParser.formatDuration(auto.fitSec)}` : 'Scroll speed'}
                value={auto.fitSec != null ? Math.round(auto.speed) : formatNumber(auto.speed)}
                onMinus={() => auto.stepSpeed(-1)}
                onPlus={() => auto.stepSpeed(1)}
                onReset={auto.ownSpeed != null ? auto.resetSpeed : null}
                onCaptionTap={() => setShowDelay(true)}
                onValueTap={async () => {
                  const v = await promptText('Scroll speed', formatNumber(auto.speed), { type: 'number' })
                  if (v != null && Number(v) > 0) auto.setSpeed(Math.min(Math.max(Number(v), MIN_TYPED_SPEED_DP), MAX_SPEED_DP))
                }}
              />
            ))}
          <IconButton icon="fullscreen" label="Full screen" onClick={toggleFullscreen} />
        </div>
        {gig && <GigBar gig={gig} />}
      </div>

      {!paged && (bars || auto.running) && (
        <button
          type="button"
          tabIndex={-1}
          className="play-fab"
          style={{ bottom: bars ? bottomSize.height + 24 : 20 }}
          title={auto.running ? 'Stop scrolling' : 'Start scrolling'}
          onMouseDown={(e) => e.preventDefault()}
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
      {popup && (
        <ChordPopup
          name={popup.name}
          defined={ChordProParser.songDefine(shown, popup.name, board.tuning.instrument, board.strings)}
          onClose={() => setPopup(null)}
        />
      )}
      {printing && (
        <div className="print-only">
          <div className="song" style={{ fontSize: 11, color: '#000' }}>
            <h2 style={{ fontFamily: 'system-ui', whiteSpace: 'normal' }}>{shown.title ?? entry.title}</h2>
            {shown.artist && <div style={{ fontFamily: 'system-ui' }}>{shown.artist}</div>}
            {(shownKey || capo > 0) && (
              <div style={{ fontFamily: 'system-ui', marginBottom: 12 }}>
                {[shownKey && `Key: ${shownKey}`, capo > 0 && `Capo: ${capo}`].filter(Boolean).join('   ')}
              </div>
            )}
            <SongRows rows={printing} />
          </div>
        </div>
      )}
    </div>
  )
}

export { MAX_DELAY_SEC }
