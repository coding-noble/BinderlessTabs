import { Observable, useObservable } from './Observable'
import { DEFAULT_VIEW_OPTIONS, type ViewOptions } from '../chordpro/SongView'
import { byId, GUITAR_STANDARD, Instrument, type Tuning } from '../chords/Tuning'
import { Fretboard } from '../chords/Fretboard'

/** A setting's value; its type is kept so the backup reads like the Android app's. */
export type PrefType = 'booleans' | 'ints' | 'longs' | 'floats' | 'strings'
export interface PrefValue {
  readonly type: PrefType
  readonly value: boolean | number | string
}

const STORAGE_KEY = 'binderless.prefs'

export type AppTheme = 'SYSTEM' | 'LIGHT' | 'DARK' | 'SEPIA'
export type DotLabel = 'FINGERS' | 'DEGREES' | 'NOTES'
export type LibrarySortId = 'title' | 'artist' | 'newest'
export type PedalHold = 'NOTHING' | 'AUTO_SCROLL' | 'SONG'

export const DEFAULT_FONT_SP = 18
export const DEFAULT_SCROLL_SPEED_DP = 20
export const DEFAULT_SCROLL_DELAY_SEC = 5
export const MIN_FONT_SP = 10
export const MAX_FONT_SP = 48
export const DEFAULT_TAP_ZONE_PERCENT = 33
export const DEFAULT_SCROLL_PERCENT = 100

/** Settings that stay on this device: not in the backup. */
const NOT_BACKED_UP = new Set(['tree_uri', 'night_mode', 'recents', 'starred', 'recent_colors', 'picker_sliders'])

export function isBackedUp(key: string): boolean {
  return !NOT_BACKED_UP.has(key) && !key.startsWith('fav_shape:') && !key.startsWith('device_')
}

/**
 * App settings, under the Android app's keys, in localStorage. Changes are seen by every
 * screen ([use]) and by the backup.
 */
class PrefsStore extends Observable {
  private values: Map<string, PrefValue>
  /** Called with the key after each change (see Backup). */
  onChange: ((key: string) => void) | null = null

  constructor() {
    super()
    this.values = new Map()
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) for (const [k, v] of Object.entries(JSON.parse(raw) as Record<string, PrefValue>)) this.values.set(k, v)
    } catch {
      // Unreadable settings: start from the defaults.
    }
  }

  private save(key: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(this.values)))
    this.notify()
    this.onChange?.(key)
  }

  has(key: string): boolean {
    return this.values.has(key)
  }

  bool(key: string, def: boolean): boolean {
    const v = this.values.get(key)?.value
    return typeof v === 'boolean' ? v : def
  }

  num(key: string, def: number): number {
    const v = this.values.get(key)?.value
    return typeof v === 'number' ? v : def
  }

  str(key: string, def: string): string
  str(key: string, def: null): string | null
  str(key: string, def: string | null): string | null {
    const v = this.values.get(key)?.value
    return typeof v === 'string' ? v : def
  }

  set(key: string, type: PrefType, value: boolean | number | string): void {
    this.values.set(key, { type, value })
    this.save(key)
  }

  setBool = (key: string, v: boolean) => this.set(key, 'booleans', v)
  setInt = (key: string, v: number) => this.set(key, 'ints', Math.round(v))
  setFloat = (key: string, v: number) => this.set(key, 'floats', v)
  setStr = (key: string, v: string) => this.set(key, 'strings', v)

  remove(...keys: string[]): void {
    let any = false
    for (const k of keys) any = this.values.delete(k) || any
    if (any) this.save(keys[0])
  }

  /** The settings that go in the backup, by key. */
  backedUp(): Map<string, PrefValue> {
    return new Map([...this.values].filter(([k]) => isBackedUp(k)))
  }

  /** Replaces the backed-up settings and the stars with a backup's. */
  restore(values: ReadonlyMap<string, PrefValue>, starred: ReadonlySet<string>): void {
    for (const k of [...this.values.keys()]) if (isBackedUp(k)) this.values.delete(k)
    for (const [k, v] of values) if (isBackedUp(k)) this.values.set(k, v)
    this.values.set('starred', { type: 'strings', value: JSON.stringify([...starred]) })
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(this.values)))
    this.notify()
  }

  // ---- Typed settings ----

  get theme(): AppTheme {
    const t = this.str('theme', null)
    return t === 'LIGHT' || t === 'DARK' || t === 'SEPIA' ? t : 'SYSTEM'
  }
  set theme(t: AppTheme) {
    this.values.delete('night_mode')
    this.setStr('theme', t)
  }

  get highContrast() {
    return this.bool('high_contrast', false)
  }
  set highContrast(v: boolean) {
    this.setBool('high_contrast', v)
  }

  /** Opaque RGB colors, or null for the theme's own. */
  color(key: 'accent_color' | 'chord_color' | 'root_color'): number | null {
    return this.has(key) ? this.num(key, 0) & 0xffffff : null
  }
  setColor(key: 'accent_color' | 'chord_color' | 'root_color', color: number | null) {
    // Android keeps colors as ARGB ints.
    if (color == null) this.remove(key)
    else this.setInt(key, (color | 0xff000000) | 0)
  }

  get viewOptions(): ViewOptions {
    return {
      hideChords: this.bool('view_hide_chords', DEFAULT_VIEW_OPTIONS.hideChords),
      hideComments: this.bool('view_hide_comments', false),
      hideLabels: this.bool('view_hide_labels', false),
      continuous: this.bool('view_continuous', false),
      simpleChords: this.bool('view_simple_chords', false),
    }
  }
  setViewOption(key: keyof ViewOptions, on: boolean) {
    const names: Record<keyof ViewOptions, string> = {
      hideChords: 'view_hide_chords', hideComments: 'view_hide_comments', hideLabels: 'view_hide_labels',
      continuous: 'view_continuous', simpleChords: 'view_simple_chords',
    }
    this.setBool(names[key], on)
  }

  get librarySort(): LibrarySortId {
    const s = this.str('library_sort', null)
    return s === 'artist' || s === 'newest' ? s : 'title'
  }
  set librarySort(s: LibrarySortId) {
    this.setStr('library_sort', s)
  }

  get pagedView() {
    return this.bool('view_paged', false)
  }
  set pagedView(v: boolean) {
    this.setBool('view_paged', v)
  }

  get twoColumns() {
    return this.bool('view_two_columns', true)
  }
  set twoColumns(v: boolean) {
    this.setBool('view_two_columns', v)
  }

  get chordsUsed() {
    return this.bool('view_chords_used', true)
  }
  set chordsUsed(v: boolean) {
    this.setBool('view_chords_used', v)
  }

  get defaultFontSp() {
    return this.num('default_font_sp', DEFAULT_FONT_SP)
  }
  set defaultFontSp(v: number) {
    this.setFloat('default_font_sp', v)
  }

  get scrollSpeedDp() {
    return this.has('scroll_speed') ? this.num('scroll_speed', DEFAULT_SCROLL_SPEED_DP) : this.num('scroll_speed_dp', DEFAULT_SCROLL_SPEED_DP)
  }
  set scrollSpeedDp(v: number) {
    this.setFloat('scroll_speed', v)
  }

  get scrollDelaySec() {
    return this.num('scroll_delay_sec', DEFAULT_SCROLL_DELAY_SEC)
  }
  set scrollDelaySec(v: number) {
    this.setInt('scroll_delay_sec', v)
  }

  get editorFontSp() {
    return this.num('editor_font_sp', 16)
  }
  set editorFontSp(v: number) {
    this.setFloat('editor_font_sp', v)
  }

  get tapZonePercent() {
    return this.num('tap_zone_percent', DEFAULT_TAP_ZONE_PERCENT)
  }
  set tapZonePercent(v: number) {
    this.setInt('tap_zone_percent', v)
  }

  get scrollPercent() {
    return this.num('scroll_percent', DEFAULT_SCROLL_PERCENT)
  }
  set scrollPercent(v: number) {
    this.setInt('scroll_percent', v)
  }

  get immersive() {
    return this.bool('immersive', true)
  }
  set immersive(v: boolean) {
    this.setBool('immersive', v)
  }

  get importFolder() {
    return this.str('import_folder', '')
  }
  set importFolder(v: string) {
    this.setStr('import_folder', v)
  }

  /** The tuning chord shapes are made for; standard guitar until another is chosen. */
  get tuning(): Tuning {
    const id = this.str('tuning', null)
    return (id != null ? byId(id) : null) ?? GUITAR_STANDARD
  }
  set tuning(t: Tuning) {
    this.values.set(`tuning:${t.instrument.name}`, { type: 'strings', value: t.id })
    this.setStr('tuning', t.id)
  }

  /** The tuning last chosen for [instrument], else its standard one. */
  tuningFor(instrument: Instrument): Tuning {
    const id = this.str(`tuning:${instrument.name}`, null)
    const t = id != null ? byId(id) : null
    return t && t.instrument === instrument ? t : instrument.presets[0]
  }

  tuningFlats(t: Tuning): boolean {
    const s = this.str(`spelling:${t.id}`, null)
    return s != null ? s === 'flats' : t.prefersFlats
  }
  setTuningFlats(t: Tuning, flats: boolean) {
    this.setStr(`spelling:${t.id}`, flats ? 'flats' : 'sharps')
  }

  get fretboard(): Fretboard {
    return new Fretboard(this.tuning)
  }

  get dotLabel(): DotLabel {
    const d = this.str('dot_label', null)
    return d === 'DEGREES' || d === 'NOTES' ? d : 'FINGERS'
  }
  set dotLabel(d: DotLabel) {
    this.setStr('dot_label', d)
  }

  get customTunings(): Tuning[] {
    try {
      const ids = JSON.parse(this.str('custom_tunings', '[]')) as string[]
      return ids.map((id) => byId(id)).filter((t): t is Tuning => t != null)
    } catch {
      return []
    }
  }
  set customTunings(ts: Tuning[]) {
    this.setStr('custom_tunings', JSON.stringify(ts.map((t) => t.id)))
  }

  /** Document IDs (paths) of the starred songs, which the library pins to the top. */
  get starred(): Set<string> {
    try {
      return new Set(JSON.parse(this.str('starred', '[]')) as string[])
    } catch {
      return new Set()
    }
  }
  setStarred(docId: string, on: boolean) {
    const ids = this.starred
    if (on) ids.add(docId)
    else ids.delete(docId)
    this.values.delete('recents')
    this.setStr('starred', JSON.stringify([...ids]))
  }

  // Pedals. The web reads keys by their names (`PageDown`), so they're kept apart from the
  // Android app's key codes; the holds mean the same on both.
  get pedalForward(): string[] {
    return parseKeys(this.str('web_pedal_forward', null)) ?? DEFAULT_FORWARD
  }
  get pedalBack(): string[] {
    return parseKeys(this.str('web_pedal_back', null)) ?? DEFAULT_BACK
  }
  pedalHold(forward: boolean): PedalHold {
    const h = this.str(forward ? 'pedal_hold_forward' : 'pedal_hold_back', null)
    return h === 'AUTO_SCROLL' || h === 'SONG' ? h : 'NOTHING'
  }
  setPedalHold(forward: boolean, h: PedalHold) {
    this.setStr(forward ? 'pedal_hold_forward' : 'pedal_hold_back', h)
  }
  /** Makes [key] turn [forward] (or back), taking it from the other direction if it was there. */
  teachPedal(key: string, forward: boolean) {
    const f = this.pedalForward.filter((k) => k !== key)
    const b = this.pedalBack.filter((k) => k !== key)
    if (forward) f.push(key)
    else b.push(key)
    this.values.set('web_pedal_forward', { type: 'strings', value: f.join(',') })
    this.setStr('web_pedal_back', b.join(','))
  }
  resetPedals() {
    this.remove('web_pedal_forward', 'web_pedal_back', 'pedal_hold_forward', 'pedal_hold_back')
  }

  flag(name: string): boolean {
    return this.bool(name, false)
  }
  setFlag(name: string, on: boolean) {
    this.setBool(name, on)
  }
}

export const DEFAULT_FORWARD = ['PageDown', 'ArrowRight', 'ArrowDown']
export const DEFAULT_BACK = ['PageUp', 'ArrowLeft', 'ArrowUp']

function parseKeys(text: string | null): string[] | null {
  if (text == null) return null
  const keys = text.split(',').map((k) => k.trim()).filter((k) => k.length > 0)
  return keys.length > 0 ? keys : null
}

export const Prefs = new PrefsStore()

export function usePrefs(): typeof Prefs {
  useObservable(Prefs)
  return Prefs
}
