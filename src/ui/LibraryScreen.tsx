import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { afterStoreOpened } from '../App'
import { Library } from '../data/Library'
import { useObservable } from '../data/Observable'
import { Prefs, usePrefs, type LibrarySortId } from '../data/Prefs'
import { match, parseQuery, type Match } from '../data/SongSearch'
import { BADGE, type SongEntry } from '../data/SongEntry'
import { canPickFolder, SongStore } from '../data/SongStore'
import { Genres, Setlists, SongSettings, useStore } from '../data/Stores'
import { href, navigate } from '../router'
import { confirm, IconButton, isIOS, isStandalone, menu, toast } from './common'
import { Icon } from './icons'
import { addToSetlist, deleteSong, renameOrMove, editGenres } from './songActions'

const SCROLL_KEY = 'binderless.libraryScroll'
const IOS_HINT_KEY = 'binderless.iosInstallHintDismissed'

/** A song's artist: its `{artist}`, or a PDF's Song details. */
export function artistOf(e: SongEntry): string | null {
  return e.artist ?? SongSettings.artist(e.docId)
}

function sortEntries(items: SongEntry[], sort: LibrarySortId): SongEntry[] {
  if (sort === 'artist') {
    return items
      .map((e, i) => ({ e, i, a: artistOf(e) }))
      .sort((x, y) => {
        const bx = x.a == null || x.a.trim() === '' ? 1 : 0
        const by = y.a == null || y.a.trim() === '' ? 1 : 0
        return bx - by || (x.a ?? '').toLowerCase().localeCompare((y.a ?? '').toLowerCase()) || x.i - y.i
      })
      .map((x) => x.e)
  }
  if (sort === 'newest') return items.map((e, i) => ({ e, i })).sort((x, y) => y.e.lastModified - x.e.lastModified || x.i - y.i).map((x) => x.e)
  return items
}

export function LibraryScreen({ pick }: { pick: string | null }) {
  useObservable(Library)
  useObservable(SongStore)
  useStore(Genres)
  // Safari has no install button of its own to offer, so the library says how, once.
  const [showIosHint, setShowIosHint] = useState(() => isIOS && !isStandalone && !localStorage.getItem(IOS_HINT_KEY))
  useStore(SongSettings)
  const prefs = usePrefs()
  const setlists = useStore(Setlists)
  const pickList = pick ? setlists.get(pick) : null
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [folder, setFolder] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const starred = prefs.starred
  const store = SongStore.state
  const entries = Library.entries
  const folders = useMemo(() => Library.folders(), [entries])
  const genres = Genres.byDocId()

  const results = useMemo(() => {
    const q = parseQuery(deferred)
    const out: { e: SongEntry; m: Match }[] = []
    for (const e of entries) {
      if (folder != null && e.folder !== folder && !e.folder.startsWith(folder + '/')) continue
      const m = match(e, q, (genres[e.docId] ?? []).join(' ').toLowerCase())
      if (m) out.push({ e, m })
    }
    // Title matches before lyric matches.
    return [...out.filter((r) => !r.m.inContent), ...out.filter((r) => r.m.inContent)]
  }, [entries, deferred, folder, genres])

  const sorted = useMemo(() => {
    const byDoc = new Map(results.map((r) => [r.e.docId, r]))
    return sortEntries(results.map((r) => r.e), prefs.librarySort).map((e) => byDoc.get(e.docId)!)
  }, [results, prefs.librarySort])
  const starredRows = sorted.filter((r) => starred.has(r.e.docId))
  const otherRows = sorted.filter((r) => !starred.has(r.e.docId))

  // Back from a song: the list where it was.
  useEffect(() => {
    if (!Library.loaded || pick) return
    const y = Number(sessionStorage.getItem(SCROLL_KEY) ?? 0)
    if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y))
  }, [pick])

  const open = (e: SongEntry) => {
    if (pickList) {
      const has = pickList.items.some((i) => i.docId === e.docId)
      Setlists.put({
        ...pickList,
        items: has ? pickList.items.filter((i) => i.docId !== e.docId) : [...pickList.items, { docId: e.docId, name: e.name }],
      })
      return
    }
    sessionStorage.setItem(SCROLL_KEY, String(window.scrollY))
    navigate('/song', { id: e.docId })
  }

  const toggleStar = (e: SongEntry) => {
    const on = !starred.has(e.docId)
    Prefs.setStarred(e.docId, on)
    if (on && window.scrollY < 200) window.scrollTo(0, 0)
    toast(on ? `Starred ${e.title}` : `Unstarred ${e.title}`, { label: 'Undo', run: () => Prefs.setStarred(e.docId, !on) })
  }

  const songMenu = async (e: SongEntry, el: Element) => {
    const v = await menu(el, [
      { label: 'Open', value: 'open' },
      ...(e.type !== 'PDF' ? [{ label: 'Edit', value: 'edit' }] : []),
      { label: 'Add to setlist…', value: 'setlist' },
      { label: 'Genres…', value: 'genres' },
      { label: 'Rename or move…', value: 'rename' },
      { label: 'Download file', value: 'download' },
      { label: 'Delete', value: 'delete', danger: true },
    ])
    if (v === 'open') open(e)
    else if (v === 'edit') navigate('/edit', { id: e.docId })
    else if (v === 'setlist') await addToSetlist(e)
    else if (v === 'genres') await editGenres(e)
    else if (v === 'rename') await renameOrMove(e)
    else if (v === 'download') {
      const f = await SongStore.file(e.docId)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(f)
      a.download = e.name
      a.click()
    } else if (v === 'delete') await deleteSong(e)
  }

  const sortMenu = async (el: Element) => {
    const v = await menu(el, [
      { label: 'Title', value: 'title', checked: prefs.librarySort === 'title' },
      { label: 'Artist', value: 'artist', checked: prefs.librarySort === 'artist' },
      { label: 'Newest', value: 'newest', checked: prefs.librarySort === 'newest' },
    ])
    if (v === 'title' || v === 'artist' || v === 'newest') Prefs.librarySort = v
  }

  const row = ({ e, m }: { e: SongEntry; m: Match }) => {
    const artist = artistOf(e)
    const info = [artist, e.folder].filter((x) => x != null && x !== '').join(' · ')
    const picked = pickList?.items.some((i) => i.docId === e.docId)
    return (
      <li key={e.docId}>
        <div className={`song-row${picked ? ' picked' : ''}`} onClick={() => open(e)} role="button">
          {pickList && <span style={{ width: 24, color: 'var(--accent)' }}>{picked ? <Icon name="check" /> : null}</span>}
          <div className="song-text">
            <div className="song-title">{e.title}</div>
            <div className="song-info">
              <span className={`type-tag ${e.type}`}>{BADGE[e.type]}</span>
              <span>{info}</span>
            </div>
            {m.snippet && <div className="snippet">“{m.snippet}”</div>}
          </div>
          {!pickList && (
            <>
              <span onClick={(ev) => ev.stopPropagation()}>
                <IconButton
                  icon={starred.has(e.docId) ? 'star' : 'starOutline'}
                  label={starred.has(e.docId) ? 'Unstar' : 'Star'}
                  className={starred.has(e.docId) ? 'star-on' : ''}
                  onClick={() => toggleStar(e)}
                />
              </span>
              <span
                onClick={(ev) => {
                  ev.stopPropagation()
                  void songMenu(e, ev.currentTarget)
                }}
              >
                <IconButton icon="more" label="More" />
              </span>
            </>
          )}
        </div>
      </li>
    )
  }

  const empty = Library.loaded && entries.length === 0 && !Library.scanning
  return (
    <div className="screen" ref={listRef}>
      <header className="screen-header">
        {pickList ? (
          <>
            <IconButton icon="back" label="Done" onClick={() => navigate('/setlist', { id: pickList.id }, true)} />
            <h1>Add to {pickList.name}</h1>
            <button type="button" className="filled-button" onClick={() => navigate('/setlist', { id: pickList.id }, true)}>
              Done ({pickList.items.length})
            </button>
          </>
        ) : (
          <>
            <h1>Songs</h1>
            <div className="header-actions">
              <IconButton icon="refresh" label="Rescan" onClick={() => void Library.scan()} disabled={Library.scanning} />
              <IconButton icon="settings" label="Settings" onClick={() => navigate('/settings')} />
            </div>
          </>
        )}
      </header>
      <div className="screen-body">
        {store.status === 'needs-permission' && (
          <div className="banner">
            <p>
              Open your music folder <b>{store.name}</b> again? The browser asks each visit.
            </p>
            <button
              type="button"
              className="filled-button"
              onClick={async () => {
                if (await SongStore.reconnect()) await afterStoreOpened()
              }}
            >
              Open folder
            </button>
            <button
              type="button"
              className="text-button"
              onClick={async () => {
                if (await confirm('Use browser storage?', 'The songs in this browser are shown instead. The folder stays as it is.')) {
                  await SongStore.switchToBrowser()
                  await afterStoreOpened()
                }
              }}
            >
              Use browser storage
            </button>
          </div>
        )}
        {store.status === 'error' && <div className="banner"><p>Can't open the song storage: {store.message}</p></div>}
        {showIosHint && (
          <div className="banner">
            <p>
              Install on this {/iPhone|iPod/.test(navigator.userAgent) ? 'iPhone' : 'iPad'}: in Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. It opens full screen, works offline, and keeps your songs safe from Safari clearing site data.
            </p>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                localStorage.setItem(IOS_HINT_KEY, '1')
                setShowIosHint(false)
              }}
            >
              Got it
            </button>
          </div>
        )}
        <div className="library-tools">
          <div className="search-pill">
            <Icon name="search" />
            <input
              type="search"
              placeholder="Search titles, lyrics or chords (G D Em C)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            />
            {query && <IconButton icon="close" label="Clear" onClick={() => setQuery('')} />}
          </div>
          {!pickList && (
            <>
              <IconButton icon="setlists" label="Setlists" onClick={() => navigate('/setlists')} />
              <IconButton icon="chord" label="Chord search" onClick={() => navigate('/chords')} />
            </>
          )}
        </div>
        {folders.length > 0 && (
          <div className="chips">
            <button type="button" className={`chip${folder == null ? ' on' : ''}`} onClick={() => setFolder(null)}>
              All
            </button>
            {folders.map((f) => (
              <button key={f} type="button" className={`chip${folder === f ? ' on' : ''}`} onClick={() => setFolder(folder === f ? null : f)}>
                {f}
              </button>
            ))}
          </div>
        )}
        <div className="library-count">
          <IconButton icon="sort" label="Sort" onClick={() => void sortMenu(document.activeElement ?? document.body)} />
          <span onClick={(e) => void sortMenu(e.currentTarget)} style={{ cursor: 'pointer' }}>
            {sorted.length} {sorted.length === 1 ? 'song' : 'songs'} · by {prefs.librarySort}
          </span>
          {Library.scanning && <span> · scanning…</span>}
        </div>
        {empty ? (
          <div className="empty">
            <h2>No songs yet</h2>
            <p>
              Import ChordPro (.cho), text (.txt) or PDF files, or paste a song from a web page.
              {canPickFolder && ' On a computer you can also choose a folder of songs, like the music folder from the tablet.'}
            </p>
            <div className="actions">
              <a className="filled-button" href={href('/import')} style={{ textDecoration: 'none' }}>
                <Icon name="add" /> Import songs
              </a>
              {canPickFolder && (
                <button
                  type="button"
                  className="tonal-button"
                  onClick={async () => {
                    if (await SongStore.pickFolder()) await afterStoreOpened()
                  }}
                >
                  <Icon name="folder" /> Choose a folder
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {starredRows.length > 0 && (
              <>
                <div className="section-title">Starred</div>
                <ul className="song-list">{starredRows.map(row)}</ul>
                {otherRows.length > 0 && <div className="section-title">All songs</div>}
              </>
            )}
            <ul className="song-list">{otherRows.map(row)}</ul>
            {sorted.length === 0 && entries.length > 0 && <p className="empty">No songs match.</p>}
          </>
        )}
      </div>
      {!pickList && (
        <a className="fab" href={href('/import')} style={{ textDecoration: 'none' }}>
          <Icon name="add" /> Import
        </a>
      )}
    </div>
  )
}
