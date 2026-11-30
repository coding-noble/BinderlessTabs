import * as BackupData from './BackupData'
import { isBackedUp, Prefs } from './Prefs'
import { backupHooks, Genres, Setlists, SongSettings } from './Stores'
import { BACKUP_FILE, SongStore } from './SongStore'

/*
 * Keeps binderless-backup.json at the top of the music folder up to date with the setlists,
 * song settings, genres, stars and app settings, the same file the Android app keeps. When the
 * folder is opened, whichever side changed last wins: a newer backup is brought in, an older
 * one is rewritten. A backup that can't be read is never written over.
 */

const UPDATED_KEY = 'binderless.backupUpdated'
const WRITE_DELAY_MS = 3000

let checked = false
let restoring = false
let timer: ReturnType<typeof setTimeout> | null = null

const updated = () => Number(localStorage.getItem(UPDATED_KEY) ?? 0) || 0
const setUpdated = (t: number) => localStorage.setItem(UPDATED_KEY, String(t))

function snapshot(): BackupData.BackupData {
  return {
    updated: updated(),
    songs: SongSettings.everySong(),
    genres: Genres.byDocId(),
    setlists: Setlists.list(),
    starred: Prefs.starred,
    prefs: Prefs.backedUp(),
  }
}

function hasData(): boolean {
  return Object.keys(SongSettings.everySong()).length > 0 || Setlists.list().length > 0 || Prefs.starred.size > 0
}

/** Notes a change to something backed up; the backup is written a few seconds later. */
export function changed(): void {
  // Before the folder's backup is checked, changes don't count, so a new browser's defaults never beat it.
  if (restoring || !checked) return
  setUpdated(Date.now())
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void write(), WRITE_DELAY_MS)
}

/** Writes the backup now, if one is due. */
export async function flush(): Promise<void> {
  if (timer) {
    clearTimeout(timer)
    timer = null
    await write()
  }
}

async function write(): Promise<void> {
  timer = null
  if (!checked || SongStore.state.status !== 'ready') return
  try {
    await SongStore.write(BACKUP_FILE, BackupData.toJson(snapshot()))
  } catch (e) {
    console.warn(`Can't write ${BACKUP_FILE}`, e)
  }
}

/** Reads the folder's backup and brings it in, or writes it if ours is newer. Again after the folder changes. */
export async function check(): Promise<void> {
  checked = false
  if (SongStore.state.status !== 'ready') return
  let saved: BackupData.BackupData | null = null
  try {
    if (await SongStore.exists(BACKUP_FILE)) saved = BackupData.fromJson(await SongStore.readText(BACKUP_FILE))
  } catch (e) {
    console.warn(`Can't read ${BACKUP_FILE}; it won't be written this time`, e)
    return
  }
  checked = true
  const ours = updated()
  if (saved != null && saved.updated > ours) restore(saved)
  else if (saved == null && ours === 0 && hasData()) {
    setUpdated(Date.now())
    await write()
  } else if (saved == null && ours !== 0) await write()
  else if (saved != null && saved.updated < ours) await write()
}

export function restore(saved: BackupData.BackupData): void {
  restoring = true
  try {
    SongSettings.replaceAll(saved.songs)
    Genres.replaceAll(saved.genres)
    Setlists.replaceAll(saved.setlists)
    Prefs.restore(saved.prefs, saved.starred)
    setUpdated(saved.updated)
  } finally {
    restoring = false
  }
}

/** Brings in a backup file the user picked (from the tablet, say), whatever its date. */
export async function importFile(text: string): Promise<void> {
  const saved = BackupData.fromJson(text)
  restore({ ...saved, updated: Math.max(saved.updated, Date.now()) })
  checked = true
  await write()
}

export function exportText(): string {
  return BackupData.toJson(snapshot())
}

/** Hooks the stores up: called once at startup. */
export function start(): void {
  backupHooks.changed = changed
  Prefs.onChange = (key) => {
    if (isBackedUp(key)) changed()
  }
  window.addEventListener('pagehide', () => void flush())
}
