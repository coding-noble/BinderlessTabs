import { useSyncExternalStore } from 'react'

/** A value that tells its listeners when it changes; React reads it with [use]. */
export class Observable {
  private listeners = new Set<() => void>()
  private version = 0

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  protected notify(): void {
    this.version++
    for (const l of [...this.listeners]) l()
  }

  getVersion = (): number => this.version
}

/** Re-renders when [o] changes; returns its change count. */
export function useObservable(o: Observable): number {
  return useSyncExternalStore(o.subscribe, o.getVersion)
}
