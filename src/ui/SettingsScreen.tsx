import { useEffect, useState } from 'react'
import { afterStoreOpened } from '../App'
import * as Backup from '../data/Backup'
import { Library } from '../data/Library'
import { useObservable } from '../data/Observable'
import { DEFAULT_BACK, DEFAULT_FORWARD, MAX_FONT_SP, MIN_FONT_SP, Prefs, usePrefs, type AppTheme, type PedalHold } from '../data/Prefs'
import { canPickFolder, SongStore } from '../data/SongStore'
import { navigate } from '../router'
import { makeZip } from '../util/zip'
import { chooseTuning } from './ChordSearchScreen'
import { DOT_LABELS } from './ChordCard'
import { alert, confirm, dialog, download, Header, IconButton, pickFiles, Switch, toast } from './common'
import { Icon } from './icons'

const THEMES: { id: AppTheme; label: string }[] = [
  { id: 'SYSTEM', label: 'System' },
  { id: 'LIGHT', label: 'Light' },
  { id: 'DARK', label: 'Dark' },
  { id: 'SEPIA', label: 'Sepia' },
]

const SWATCHES = [0x2f6fde, 0x00897b, 0x43a047, 0xe2a600, 0xef6c00, 0xd32f2f, 0xc2185b, 0x7b1fa2, 0x5d4037, 0x546e7a]
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')

function ColorSetting({ label, which }: { label: string; which: 'accent_color' | 'chord_color' | 'root_color' }) {
  const prefs = usePrefs()
  const c = prefs.color(which)
  return (
    <div style={{ padding: '8px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <span style={{ flex: 1 }}>{label}</span>
        <input type="color" value={c != null ? hex(c) : '#888888'} onChange={(e) => Prefs.setColor(which, parseInt(e.target.value.substring(1), 16))} title="Pick any color" />
        <button type="button" className="text-button" disabled={c == null} onClick={() => Prefs.setColor(which, null)}>Default</button>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {SWATCHES.map((s) => (
          <button
            key={s}
            type="button"
            aria-label={hex(s)}
            onClick={() => Prefs.setColor(which, s)}
            style={{ width: 30, height: 30, borderRadius: '50%', border: c === s ? '3px solid var(--fg)' : '1px solid var(--border)', background: hex(s), cursor: 'pointer' }}
          />
        ))}
      </div>
    </div>
  )
}

/** A key's name for people: `Page Down`, `Right arrow`, `Space`. */
export function keyName(k: string): string {
  const names: Record<string, string> = {
    PageDown: 'Page Down', PageUp: 'Page Up', ArrowRight: 'Right arrow', ArrowLeft: 'Left arrow', ArrowUp: 'Up arrow', ArrowDown: 'Down arrow',
    ' ': 'Space', Space: 'Space', Enter: 'Enter', AudioVolumeUp: 'Volume up', AudioVolumeDown: 'Volume down',
    MediaTrackNext: 'Next track', MediaTrackPrevious: 'Previous track', MediaPlayPause: 'Play/pause',
  }
  return names[k] ?? k
}

async function teach(forward: boolean): Promise<void> {
  let caught: string | null = null
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') return
    e.preventDefault()
    e.stopPropagation()
    caught = e.key === ' ' ? 'Space' : e.key
    const el = document.getElementById('pedal-caught')
    if (el) el.textContent = keyName(caught)
  }
  window.addEventListener('keydown', onKey, true)
  const r = await dialog({
    title: `Set ${forward ? 'forward' : 'back'}`,
    body: (
      <div>
        <p>Press the pedal button (or key) that should turn {forward ? 'forward' : 'back'}.</p>
        <p style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--accent)' }} id="pedal-caught">…</p>
      </div>
    ),
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Save', value: 'ok', primary: true }],
  })
  window.removeEventListener('keydown', onKey, true)
  if (r.button === 'ok' && caught) {
    Prefs.teachPedal(caught === 'Space' ? ' ' : caught, forward)
    toast(`${keyName(caught)} turns ${forward ? 'forward' : 'back'}`)
  }
}

const HOLDS: { id: PedalHold; label: (forward: boolean) => string }[] = [
  { id: 'NOTHING', label: () => 'Nothing' },
  { id: 'AUTO_SCROLL', label: () => 'Start or stop auto-scroll' },
  { id: 'SONG', label: (f) => (f ? 'Next song in a setlist' : 'Previous song in a setlist') },
]

export function SettingsScreen() {
  const prefs = usePrefs()
  useObservable(SongStore)
  const store = SongStore.state
  const [usage, setUsage] = useState<string | null>(null)

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => {
      if (e.usage != null) setUsage(`${(e.usage / 1024 / 1024).toFixed(1)} MB used`)
    })
  }, [])

  const exportAll = async () => {
    const files = await SongStore.list()
    if (files.length === 0) {
      await alert('No songs to export')
      return
    }
    toast(`Packing ${files.length} files…`)
    const zip = await makeZip(await Promise.all(files.map(async (f) => ({ path: f.path, data: await SongStore.file(f.path), lastModified: f.lastModified }))))
    download(`Binderless songs ${new Date().toISOString().slice(0, 10)}.zip`, zip)
  }

  const restoreBackup = async () => {
    const [file] = await pickFiles('.json,application/json', false)
    if (!file) return
    if (!(await confirm('Bring in this backup?', 'Its setlists, song settings, stars and app settings replace the ones here.', 'Bring in'))) return
    try {
      await Backup.importFile(await file.text())
      toast('Backup brought in')
    } catch (e) {
      await alert("Can't read the backup", String(e))
    }
  }

  const holdSelect = (forward: boolean) => (
    <label className="field">
      <span>Hold {forward ? 'forward' : 'back'}</span>
      <select value={prefs.pedalHold(forward)} onChange={(e) => Prefs.setPedalHold(forward, e.target.value as PedalHold)}>
        {HOLDS.map((h) => (
          <option key={h.id} value={h.id}>{h.label(forward)}</option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="screen">
      <Header title="Settings">
        <IconButton icon="help" label="How to use" onClick={() => navigate('/help')} />
      </Header>
      <div className="screen-body">
        <div className="card">
          <h2>Songs</h2>
          <p style={{ marginTop: 0 }}>
            {store.status === 'ready'
              ? store.kind === 'folder'
                ? <>In the folder <b>{store.name}</b> on this computer.</>
                : <>In this browser's own storage{usage ? ` (${usage})` : ''}. Export them now and then to keep a copy.</>
              : store.status === 'needs-permission'
                ? <>In the folder <b>{store.name}</b>, which needs opening again from the library.</>
                : 'Not open.'}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canPickFolder && (
              <button type="button" className="tonal-button" onClick={async () => {
                if (await SongStore.pickFolder()) {
                  await afterStoreOpened()
                  toast(`Songs from ${SongStore.state.status === 'ready' ? SongStore.state.name : 'the folder'}`)
                }
              }}>
                <Icon name="folder" /> {store.status === 'ready' && store.kind === 'folder' ? 'Choose another folder' : 'Use a folder on this computer'}
              </button>
            )}
            {store.status === 'ready' && store.kind === 'folder' && (
              <button type="button" className="outlined-button" onClick={async () => {
                if (await confirm('Use browser storage?', 'The songs kept in this browser are shown instead. The folder stays as it is.')) {
                  await SongStore.switchToBrowser()
                  await afterStoreOpened()
                }
              }}>Use browser storage</button>
            )}
            <button type="button" className="outlined-button" onClick={() => void exportAll()} disabled={store.status !== 'ready'}>
              <Icon name="download" /> Export all songs (.zip)
            </button>
            <button type="button" className="outlined-button" onClick={() => void Library.scan()} disabled={store.status !== 'ready'}>
              <Icon name="refresh" /> Rescan
            </button>
          </div>
          {!canPickFolder && (
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              This browser can't open a folder directly. Import songs (a whole folder at once works too) and export them as a .zip to move them.
              {'brave' in navigator && ' In Brave, turn on brave://flags/#file-system-access-api and restart it to choose a folder.'}
            </p>
          )}
        </div>

        <div className="card">
          <h2>Look</h2>
          <div className="segmented" style={{ marginBottom: 8 }}>
            {THEMES.map((t) => (
              <button key={t.id} type="button" className={prefs.theme === t.id ? 'on' : ''} onClick={() => (Prefs.theme = t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <Switch checked={prefs.highContrast} onChange={(v) => (Prefs.highContrast = v)} label="High contrast" summary="Pure black and white, bold colors: for dim stages and bright sun" />
          <ColorSetting label="Accent" which="accent_color" />
          <ColorSetting label="Chords" which="chord_color" />
          <ColorSetting label="Root notes in chord diagrams" which="root_color" />
        </div>

        <div className="card">
          <h2>Reading</h2>
          <label className="field">
            <span>Text size: {prefs.defaultFontSp}</span>
            <input type="range" min={MIN_FONT_SP} max={MAX_FONT_SP} step={0.5} value={prefs.defaultFontSp} onChange={(e) => (Prefs.defaultFontSp = Number(e.target.value))} />
          </label>
          <label className="field">
            <span>Tap zones: {prefs.tapZonePercent}% of the screen on each side</span>
            <input type="range" min={15} max={45} value={prefs.tapZonePercent} onChange={(e) => (Prefs.tapZonePercent = Number(e.target.value))} />
          </label>
          <label className="field">
            <span>Page turn: {prefs.scrollPercent}% of the screen (two lines always stay in view)</span>
            <input type="range" min={30} max={100} step={5} value={prefs.scrollPercent} onChange={(e) => (Prefs.scrollPercent = Number(e.target.value))} />
          </label>
          <label className="field">
            <span>Auto-scroll start delay: {prefs.scrollDelaySec} s</span>
            <input type="range" min={0} max={30} value={prefs.scrollDelaySec} onChange={(e) => (Prefs.scrollDelaySec = Number(e.target.value))} />
          </label>
        </div>

        <div className="card">
          <h2>Pedals</h2>
          <p className="muted" style={{ marginTop: 0 }}>A page-turner pedal sends key presses. Page and arrow keys work already; Set teaches any other key.</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <div>Forward</div>
              <small className="muted">{prefs.pedalForward.map(keyName).join(', ')}</small>
            </div>
            <button type="button" className="tonal-button" onClick={() => void teach(true)}>Set</button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <div style={{ flex: 1 }}>
              <div>Back</div>
              <small className="muted">{prefs.pedalBack.map(keyName).join(', ')}</small>
            </div>
            <button type="button" className="tonal-button" onClick={() => void teach(false)}>Set</button>
          </div>
          {holdSelect(true)}
          {holdSelect(false)}
          <button type="button" className="text-button" disabled={prefs.pedalForward.join() === DEFAULT_FORWARD.join() && prefs.pedalBack.join() === DEFAULT_BACK.join() && prefs.pedalHold(true) === 'NOTHING' && prefs.pedalHold(false) === 'NOTHING'} onClick={() => Prefs.resetPedals()}>
            Reset pedals
          </button>
        </div>

        <div className="card">
          <h2>Chords</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <div>Instrument and tuning</div>
              <small className="muted">{prefs.tuning.instrument.label} · {prefs.tuning.name} · {prefs.tuning.noteNamesIn(prefs.tuningFlats(prefs.tuning))}</small>
            </div>
            <button type="button" className="tonal-button" onClick={() => void chooseTuning()}>Change</button>
          </div>
          <label className="field">
            <span>Dots on chord diagrams show</span>
            <select value={prefs.dotLabel} onChange={(e) => (Prefs.dotLabel = e.target.value as typeof prefs.dotLabel)}>
              {DOT_LABELS.map((d) => (
                <option key={d.id} value={d.id}>{d.id === 'FINGERS' ? 'Finger numbers (123)' : d.id === 'DEGREES' ? 'Degrees (R35)' : 'Note names (CEG)'}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="card">
          <h2>Backup</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Setlists, each song's settings and notes, stars, genres and these settings are kept in binderless-backup.json at the top of the music folder, the same file the Android app keeps, a few seconds after each change.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="outlined-button" onClick={() => download('binderless-backup.json', Backup.exportText(), 'application/json')}>
              <Icon name="download" /> Download backup
            </button>
            <button type="button" className="outlined-button" onClick={() => void restoreBackup()}>
              <Icon name="upload" /> Bring in a backup
            </button>
          </div>
        </div>

        <div className="card">
          <h2>Help</h2>
          <button type="button" className="tonal-button" onClick={() => navigate('/help')}>
            <Icon name="help" /> How to use
          </button>
          <button type="button" className="text-button" onClick={() => Prefs.setFlag('help_tip_shown', false)}>Show the first-song tip again</button>
        </div>
      </div>
    </div>
  )
}
