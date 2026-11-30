import { useEffect, useRef, useState } from 'react'
import { Prefs } from '../data/Prefs'
import { SongSettings } from '../data/Stores'

/** The slowest − goes; a typed speed can go slower still. */
const MIN_SPEED_DP = 1
export const MIN_TYPED_SPEED_DP = 0.25
export const MAX_SPEED_DP = 200
const EPSILON = 0.001
/** A fitted speed can go slower than the stepper, for a long song on one screen and a bit. */
const MIN_FIT_DP = 1
export const MAX_DELAY_SEC = 30
const KEY_SCROLL_SPEED = 'scroll_speed'

export interface AutoScroll {
  running: boolean
  counting: number | null
  atEnd: boolean
  /** The speed scrolling goes at, in px (dp) per second. */
  speed: number
  /** The song's length the speed is fitted to, when it is. */
  fitSec: number | null
  ownSpeed: number | null
  delaySec: number
  set(on: boolean): void
  restart(): void
  dismissEnd(): void
  stepSpeed(direction: 1 | -1): void
  setSpeed(v: number): void
  resetSpeed(): void
  setDelay(v: number): void
}

/**
 * Auto-scroll in the viewers. Play first counts down a start delay. Each song can keep its own
 * speed (like its transpose); a song without one scrolls to fit its duration if it has one,
 * else at the shared speed. Carries fractional pixels between frames so slow speeds stay smooth.
 */
export function useAutoScroll(o: {
  docId: string | null
  /** Scrolls down by some pixels; returns whether there is more below. */
  scrollBy: (px: number) => boolean
  /** How far the song scrolls from top to end, for a speed fitted to [durationSec]. */
  scrollRange: () => number
  durationSec: number | null
  toTop: () => void
  /** Called as scrolling starts (the countdown begins) or stops. */
  onChange?: (running: boolean) => void
}): AutoScroll {
  const [running, setRunning] = useState(false)
  const [counting, setCounting] = useState<number | null>(null)
  const [atEnd, setAtEnd] = useState(false)
  const [own, setOwn] = useState<number | null>(() => {
    if (!o.docId) return null
    const v = SongSettings.get(o.docId)[KEY_SCROLL_SPEED]
    return typeof v === 'number' && v > 0 ? v : null
  })
  const [delaySec, setDelaySec] = useState(() => Math.min(Math.max(Prefs.scrollDelaySec, 0), MAX_DELAY_SEC))
  const [, setTick] = useState(0)
  const ref = useRef(o)
  ref.current = o

  const fit = (): { speed: number; sec: number } | null => {
    if (own != null || !o.durationSec) return null
    const range = o.scrollRange()
    if (range <= 0) return null
    return { speed: Math.min(Math.max(range / o.durationSec, MIN_FIT_DP), MAX_SPEED_DP), sec: o.durationSec }
  }
  const f = fit()
  const speed = own ?? f?.speed ?? Prefs.scrollSpeedDp
  const speedRef = useRef(speed)
  speedRef.current = speed

  useEffect(() => {
    if (!running) return
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let last = 0
    let carry = 0
    let stopped = false
    const step = (t: number) => {
      if (stopped) return
      if (last !== 0) {
        carry += (speedRef.current * (t - last)) / 1000
        const whole = Math.floor(carry)
        if (whole > 0) {
          carry -= whole
          if (!ref.current.scrollBy(whole)) {
            setAtEnd(true)
            setRunning(false)
            ref.current.onChange?.(false)
            return
          }
        }
      }
      last = t
      frame = requestAnimationFrame(step)
    }
    let left = delaySec
    const tick = () => {
      if (stopped) return
      if (left > 0) {
        setCounting(left)
        left--
        timer = setTimeout(tick, 1000)
        return
      }
      setCounting(null)
      // The song is laid out by now, so a speed fitted to its length is right.
      setTick((x) => x + 1)
      frame = requestAnimationFrame(step)
    }
    tick()
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      if (timer) clearTimeout(timer)
      setCounting(null)
    }
    // Only starting and stopping restart the loop; the speed is read each frame.
  }, [running, delaySec])

  const saveOwn = (v: number | null) => {
    setOwn(v)
    if (o.docId) SongSettings.update(o.docId, (s) => {
      if (v == null) delete s[KEY_SCROLL_SPEED]
      else s[KEY_SCROLL_SPEED] = v
    })
  }

  const set = (on: boolean) => {
    if (on === running) return
    if (on) setAtEnd(false)
    setRunning(on)
    o.onChange?.(on)
  }

  return {
    running,
    counting,
    atEnd,
    speed,
    fitSec: f?.sec ?? null,
    ownSpeed: own,
    delaySec,
    set,
    restart() {
      ref.current.toTop()
      setAtEnd(false)
      setRunning(false)
      setTimeout(() => {
        setRunning(true)
        ref.current.onChange?.(true)
      }, 0)
    },
    dismissEnd: () => setAtEnd(false),
    stepSpeed(direction) {
      const value = direction > 0 ? Math.floor(speed + EPSILON) + 1 : Math.ceil(speed - EPSILON) - 1
      this.setSpeed(Math.min(Math.max(value, Math.min(MIN_SPEED_DP, speed)), MAX_SPEED_DP))
    },
    setSpeed(v) {
      saveOwn(v)
      Prefs.scrollSpeedDp = v
    },
    resetSpeed: () => saveOwn(null),
    setDelay(v) {
      const d = Math.min(Math.max(Math.round(v), 0), MAX_DELAY_SEC)
      setDelaySec(d)
      Prefs.scrollDelaySec = d
    },
  }
}

/** A number as typed: `16`, `15.75`. */
export function formatNumber(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100)
}
