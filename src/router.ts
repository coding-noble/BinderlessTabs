import { useSyncExternalStore } from 'react'

/*
 * A tiny hash router, so any static host serves the app with no rewrite rules:
 * `#/`, `#/song?id=Chords%2FSong.cho&setlist=…&pos=2`, `#/setlists`, `#/setlist?id=…`,
 * `#/chords`, `#/edit?id=…`, `#/import`, `#/settings`, `#/help`.
 */

export interface Route {
  readonly path: string
  readonly params: URLSearchParams
}

function parse(): Route {
  const hash = location.hash.replace(/^#/, '') || '/'
  const q = hash.indexOf('?')
  return { path: q < 0 ? hash : hash.substring(0, q), params: new URLSearchParams(q < 0 ? '' : hash.substring(q + 1)) }
}

let current = parse()
/** Pages visited in this app since it opened, so Back knows whether there is one to go back to. */
let depth = 0
const listeners = new Set<() => void>()
window.addEventListener('hashchange', () => {
  current = parse()
  depth++
  for (const l of listeners) l()
})

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

export function href(path: string, params: Record<string, string | number | null | undefined> = {}): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v != null) q.set(k, String(v))
  const s = q.toString()
  return `#${path}${s ? `?${s}` : ''}`
}

export function navigate(path: string, params: Record<string, string | number | null | undefined> = {}, replace = false): void {
  const target = href(path, params)
  if (replace) {
    depth--
    location.replace(target)
  }
  else location.hash = target
}

/** Back in history, or to [fallback] when this page was opened directly. */
export function goBack(fallback = '/'): void {
  if (depth > 0) {
    depth -= 2
    history.back()
  } else navigate(fallback, {}, true)
}
