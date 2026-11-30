import { lazy, Suspense, useEffect, useState } from 'react'
import { Library } from '../data/Library'
import { useObservable } from '../data/Observable'
import { songEntry, typeOf, type SongEntry } from '../data/SongEntry'
import { SongStore } from '../data/SongStore'
import type { Route } from '../router'
import { Header } from './common'
import { TextViewer } from './TextViewer'

// pdf.js is big: it loads only when a PDF opens.
const PdfViewer = lazy(() => import('./PdfViewer').then((m) => ({ default: m.PdfViewer })))

/** Opens song `id` in the viewer for its type: a PDF, or a ChordPro or text song. */
export function SongScreen({ route }: { route: Route }) {
  useObservable(SongStore)
  const id = route.params.get('id') ?? ''
  const setlistId = route.params.get('setlist')
  const pos = Number(route.params.get('pos') ?? -1)
  const [loaded, setLoaded] = useState<{ entry: SongEntry; text?: string; data?: ArrayBuffer } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ready = SongStore.state.status === 'ready'

  useEffect(() => {
    if (!ready || !id) return
    let cancelled = false
    void (async () => {
      try {
        const file = await SongStore.file(id)
        const name = id.substring(id.lastIndexOf('/') + 1)
        const folder = id.includes('/') ? id.substring(0, id.lastIndexOf('/')) : ''
        const entry = Library.find(id) ?? songEntry(id, name, folder, file.size, file.lastModified)
        const type = typeOf(name)
        if (type === 'PDF') {
          const data = await file.arrayBuffer()
          if (!cancelled) setLoaded({ entry, data })
        } else {
          const text = await SongStore.readText(id)
          if (!cancelled) setLoaded({ entry, text })
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof DOMException && e.name === 'NotFoundError' ? `${id} isn't in the music folder any more.` : String(e))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, ready])

  if (error || (!ready && SongStore.state.status !== 'loading')) {
    return (
      <div className="screen">
        <Header title="Can't open the song" />
        <div className="screen-body">
          <p>{error ?? 'The music folder is not open. Go back to the library to open it.'}</p>
        </div>
      </div>
    )
  }
  if (!loaded) return <div className="viewer" />
  if (loaded.data) {
    return (
      <Suspense fallback={<div className="viewer" />}>
        <PdfViewer entry={loaded.entry} data={loaded.data} setlistId={setlistId} pos={pos} />
      </Suspense>
    )
  }
  return <TextViewer entry={loaded.entry} source={loaded.text ?? ''} setlistId={setlistId} pos={pos} />
}
