import { useEffect, useState } from 'react'
import * as Backup from './data/Backup'
import { Library } from './data/Library'
import { Prefs } from './data/Prefs'
import { ShapeLibrary } from './data/ShapeLibrary'
import { SongStore } from './data/SongStore'
import { useObservable } from './data/Observable'
import { useRoute } from './router'
import { ChordSearchScreen } from './ui/ChordSearchScreen'
import { DialogHost } from './ui/common'
import { EditorScreen } from './ui/EditorScreen'
import { HelpScreen } from './ui/HelpScreen'
import { ImportScreen } from './ui/ImportScreen'
import { LibraryScreen } from './ui/LibraryScreen'
import { SetlistScreen, SetlistsScreen } from './ui/SetlistScreens'
import { SettingsScreen } from './ui/SettingsScreen'
import { SongScreen } from './ui/SongScreen'
import { applyTheme } from './ui/theme'

let started = false

/** Opens the music folder, then the library, the backup and My shapes, in that order. */
async function start(): Promise<void> {
  if (started) return
  started = true
  Backup.start()
  await SongStore.open()
  await afterStoreOpened()
}

/** Everything that reads the music folder; again when another folder is chosen. */
export async function afterStoreOpened(): Promise<void> {
  if (SongStore.state.status !== 'ready') return
  await Backup.check()
  await Promise.all([Library.load(), ShapeLibrary.load()])
}

export default function App() {
  const route = useRoute()
  useObservable(Prefs)
  const [, setReady] = useState(false)
  useEffect(() => {
    void start().then(() => setReady(true))
  }, [])
  useEffect(applyTheme)

  let screen
  switch (route.path) {
    case '/song':
      screen = <SongScreen key={`${route.params.get('id')}|${route.params.get('pos')}`} route={route} />
      break
    case '/setlists':
      screen = <SetlistsScreen />
      break
    case '/setlist':
      screen = <SetlistScreen id={route.params.get('id') ?? ''} />
      break
    case '/chords':
      screen = <ChordSearchScreen initial={route.params.get('chord')} />
      break
    case '/edit':
      screen = <EditorScreen key={route.params.get('id') ?? 'new'} route={route} />
      break
    case '/import':
      screen = <ImportScreen route={route} />
      break
    case '/settings':
      screen = <SettingsScreen />
      break
    case '/help':
      screen = <HelpScreen />
      break
    default:
      screen = <LibraryScreen pick={route.params.get('pick')} />
  }
  return (
    <>
      {screen}
      <DialogHost />
    </>
  )
}
