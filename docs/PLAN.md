# BinderlessTabs Web: Project Plan

A port of the Android app (see `ANDROID_PLAN.md`, the source of truth for how each feature behaves) to a static web app: **TypeScript, React, Vite**, hosted free, with every song stored locally on the device.

---

## Design decisions

- **Same features, same behaviour.** Where a feature exists in `ANDROID_PLAN.md`, the web version copies its behaviour and notes rather than redesigning it. Kotlin files are ported one-to-one where possible, keeping their names (`ChordProParser.kt` → `src/chordpro/ChordProParser.ts`).
- **Static site, no server.** Everything runs in the browser. Free hosting on GitHub Pages or Cloudflare Pages. `base: './'` in `vite.config.ts` so `dist/` works on any host.
- **Few dependencies.** React plus:
  - `pdfjs-dist` for PDFs (in place of `PdfRenderer`)
  - `vitest` for tests
  - `vite-plugin-pwa` later, for offline use and installing on the tablet
  - Nothing else unless a phase really needs it (no Redux, no UI kit, no router library).
- **Routing:** a tiny hash router (`#/song/<id>`, `#/setlist/<id>`), so any static host serves it with no rewrite rules. One component per Android Activity: `LibraryScreen`, `TextViewerScreen`, `PdfViewerScreen`, `ChordSearchScreen`, `SetlistScreen`, `EditorScreen`, `ImportScreen`, `SettingsScreen`, `HelpScreen`.
- **State:** React state and small hand-written stores (`useSyncExternalStore`) for library, prefs, setlists and song settings. Each store saves itself.
- **Storage (decide in Phase 2):** a `SongStore` interface with two backends.
  - **Folder** (File System Access API, `showDirectoryPicker`): works on desktop Chrome/Edge. The folder handle is kept in IndexedDB and permission is asked again on each visit. Closest to the Android app: songs, `binderless-backup.json` and `my-shapes.json` stay as real files.
  - **Browser storage** (Origin Private File System): works everywhere, including Android Chrome, where folder picking may not exist. Songs are added with Import (pick files or drop them) and taken out with Export (files or a zip). `navigator.storage.persist()` is requested so the browser doesn't clear it.
  - The rest of the app only sees `SongStore`, so either backend (or both) can ship.
- **Same file formats** as the Android app: `.cho`, `.txt`, `.pdf`, `binderless-backup.json`, `my-shapes.json`. A music folder can move between the tablet app and the web app.
- **Tests first for pure logic.** The Android app's unit tests in `app/src/test` are ported with the code they test, so the port is checked against the same cases.

---

## Planned file layout

```
src/
  chordpro/  ChordProParser, ChordNormalizer, Transposer, ChordLayout, ChordRenderer,
             TextToChordPro, ChordGrid, TabStaff, ChordEdits, SimpleChords, ChordsUsed, SongView
  chords/    ChordSpec, Fretboard, Tuning, ChordLessons, MyShapes, ChordDiagram (SVG), NeckView
  data/      SongStore (+ folder / browser backends), LibraryScanner, LibraryIndex, Prefs,
             SongSettings, Setlists, Backup, BackupData, SongSearch, LibrarySort, PedalMap,
             RunningOrder, PageRange, PdfDetails, UndoHistory
  pdf/       PdfDocument (pdf.js wrapper), PageCache, PdfPageView, PdfScrollView
  ui/        screens, ViewerBars, Stepper, AutoScroller, PedalKeys, Gig, ChordCard, SongNote
  router.ts, App.tsx, main.tsx
```

---

## Phase 0: Toolchain

- [x] Vite + React + TypeScript project, demo content removed.
- [x] Vitest (`npm test`), relative `base` for static hosting.
- [x] Folder layout mirroring the Kotlin packages; `ANDROID_PLAN.md` copied in.
- [ ] First commit.
- [ ] Deploy the placeholder page (GitHub Pages via a GitHub Actions workflow, or Cloudflare Pages) and open it on the tablet.

**✅ Done when:** a pushed change shows up at the public URL, on the PC and on the tablet.

---

## Phase 1: Port the pure logic (with tests)

No UI yet. Translate the Kotlin with its unit tests; all tests pass before moving on.

- [ ] **chordpro:** `ChordNormalizer`, `Transposer`, `ChordProParser`, `ChordGrid`, `TabStaff`, `ChordLayout`, `SimpleChords`, `ChordsUsed`, `SongView`, `TextToChordPro`, `ChordEdits`.
- [ ] **chords:** `ChordSpec`, `Tuning`, `Fretboard` (shape generator, including `GuitarShapesTest`'s 60 shapes), `ChordLessons`, `MyShapes` (JSON format).
- [ ] **data:** `SongSearch`, `LibrarySort`, `PedalMap`, `RunningOrder`, `BackupData`, `PageRange`, `PdfDetails`, `UndoHistory`.

> **Kotlin → TypeScript notes:** data classes become `type`s plus plain objects; sealed classes become discriminated unions; `org.json` becomes `JSON.parse` with checks; Android `Color`/`Paint` code stays out of these files.

**✅ Done when:** `npm test` runs every ported test green.

---

## Phase 2: Storage and library

- [ ] Choose the storage backend(s) (see Design decisions); build `SongStore`.
- [ ] Library index cached in IndexedDB; on start, show the cache, then rescan and re-read only changed files (size + last-modified), as on Android.
- [ ] Library screen: search box (debounced, lyrics and chord-progression search from `SongSearch`), sort, folders as filter chips, stars, type tags (CHO / TXT / PDF). Rescan button.
- [ ] Open a song by file type.

**✅ Done when:** a folder (or imported set) of songs lists, searches, and opens empty viewers.

---

## Phase 3: ChordPro text viewer

- [ ] Render from `ChordLayout` into monospace DOM (one block per line pair); chord spans are clickable.
- [ ] Transpose and capo steppers, saved per song; text size (pinch and +/−).
- [ ] Tap zones and swipes for paging; page mode and two columns in landscape.
- [ ] Auto-scroll with `requestAnimationFrame` (carrying fractional pixels), start countdown, speed per song, `{duration}`.
- [ ] Pedals: `keydown` through `PedalKeys` / `PedalMap`, including holds.
- [ ] View options (hide chords, simpler chords, continuous lyrics, chords used strip), song note.
- [ ] Full screen (Fullscreen API) and keep the screen on (Screen Wake Lock API).

**✅ Done when:** a `.cho` song reads, transposes, scrolls and turns pages from a pedal like the tablet app.

---

## Phase 4: PDF viewer

- [ ] pdf.js in a worker; render pages to canvases sized to the screen; cache current, next and next+1.
- [ ] Tap zones, swipes, pedals; save last page and zoom per file.
- [ ] Pinch zoom (scale the canvas, then re-render the visible area sharp).
- [ ] Margin crop, half-page turns, two-page landscape, dark mode (CSS `filter: invert`), continuous scroll with auto-scroll.
- [ ] Song details for PDFs.

> Much of the Android memory work (fixed bitmap pool, `onTrimMemory`) has no web equivalent. Keep the cache small instead, and check memory on the tablet.

**✅ Done when:** any PDF flips with taps or a pedal and reopens on the same page.

---

## Phase 5: Chords

- [ ] Chord diagram as an SVG component (strings, frets, dots, barres, X/O, base fret; fingers / degrees / notes).
- [ ] Chord pop-up from a tapped chord: My shapes first, More shapes, cycle with arrows or pedal.
- [ ] Chord Builder: root, type, extension, bass, alterations, omitted tones, editable diagram, alternatives grid, Why this chord, neck map.
- [ ] Instrument and tuning dialog; per-tuning My shapes.

**✅ Done when:** tapping any chord shows its shapes, and the Chord Builder works on its own.

---

## Phase 6: Setlists and gig mode

- [ ] Create, rename, duplicate, reorder (drag), delete setlists.
- [ ] Gig mode: Previous / Next, "press again for next" at a song's end, jump-to-song list, prefetch the next song.
- [ ] Share the running order as text or PDF, and print (`window.print` with a print stylesheet).

**✅ Done when:** a setlist plays through from a pedal.

---

## Phase 7: Editor and import

- [ ] Editor: plain `<textarea>` (no wrapping), preview, undo/redo (`UndoHistory`), chord and tab tools, Bar button.
- [ ] Import by paste (clipboard read on a button press), with `TextToChordPro` header detection.
- [ ] Import files: pick or drop several (`.pdf`, `.cho`, `.txt`, `.docx` if wanted), Save to folder, duplicate rule, summary.
- [ ] Import many songs from one PDF: page ranges, Find through the PDF's text (pdf.js `getTextContent`), cut into separate PDFs (needs `pdf-lib`; add it here only).
- [ ] Rename or move a song, keeping its settings.

> **Left out unless wanted:** Google Drive / Google Docs import (needs a Google Cloud project; download the file and import it instead), the Android text-selection "Import song" menu (an installed PWA's share target can stand in on Android).

**✅ Done when:** a pasted song and a dropped PDF both land in the library.

---

## Phase 8: Settings, themes, backup, help

- [ ] Settings: default text size, tap-zone widths, page-turn amount, pedals, instrument and tuning, music folder / storage.
- [ ] Themes: System / Light / Dark / Sepia, high contrast, accent and chord colours (CSS custom properties).
- [ ] Backup: `binderless-backup.json` written a few seconds after changes; the newer side wins on open. In browser storage, Export / Import backup instead.
- [ ] How to use page and the first-song tip.

---

## Phase 9: Offline and install

- [ ] `vite-plugin-pwa`: works with no connection (a gig without Wi-Fi), installable on the tablet's home screen, full screen.
- [ ] Share target, so songs can be shared into the installed app on Android.
- [ ] Test on the SM-T580 in Chrome: speed, memory while paging PDFs, pedals.

---

## Biggest risks

| Risk | Mitigation |
|---|---|
| No folder access in Android Chrome | `SongStore` with a browser-storage backend plus Import / Export; same file formats as the Android app |
| Browser clearing stored songs | `navigator.storage.persist()`, the backup file, and Export |
| PDF speed and memory on the 2 GB tablet | Small page cache, render at screen size, pdf.js worker; measure early in Phase 4 |
| First pedal press lost or turning page twice | One `keydown` handler at the window level; nothing in viewers takes focus |
| Port drifting from the Android behaviour | Port the unit tests with the code; check features against `ANDROID_PLAN.md` |
