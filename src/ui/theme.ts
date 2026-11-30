import { Prefs } from '../data/Prefs'

const hex = (c: number) => '#' + (c & 0xffffff).toString(16).padStart(6, '0')

/** Black or white, whichever reads better on [c]. */
function onColor(c: number): string {
  const r = (c >> 16) & 255
  const g = (c >> 8) & 255
  const b = c & 255
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000000' : '#ffffff'
}

const dark = matchMedia('(prefers-color-scheme: dark)')

/** Puts the chosen theme, contrast and colors on the page. */
export function applyTheme(): void {
  const root = document.documentElement
  const t = Prefs.theme
  root.dataset.theme = t === 'DARK' || (t === 'SYSTEM' && dark.matches) ? 'dark' : t === 'SEPIA' ? 'sepia' : 'light'
  root.dataset.contrast = Prefs.highContrast ? 'high' : 'normal'
  const accent = Prefs.color('accent_color')
  const chord = Prefs.color('chord_color')
  const rootColor = Prefs.color('root_color')
  root.style.setProperty('--accent', accent != null ? hex(accent) : '')
  root.style.setProperty('--on-accent', accent != null ? onColor(accent) : '')
  if (accent == null) {
    root.style.removeProperty('--accent')
    root.style.removeProperty('--on-accent')
  }
  if (chord != null) root.style.setProperty('--chord', hex(chord))
  else root.style.removeProperty('--chord')
  if (rootColor != null) root.style.setProperty('--root', hex(rootColor))
  else root.style.removeProperty('--root')
  const meta = document.querySelector('meta[name="theme-color"]')
  meta?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#ffffff')
}

dark.addEventListener('change', applyTheme)
