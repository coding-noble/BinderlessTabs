# BinderlessTabs: Full Project Plan

## Setup so far

- Android Studio, **Empty Views Activity**, Kotlin, **minSdk 31**
- Package: `io.usumgaldingirmu.binderlesstabs`
- Test device: Samsung **SM-T580**, Android 12, ~2 GB RAM, 1920×1200 screen

---

## Design decisions

- **Three formats, one library**
  - `.pdf`: type 2 music (sheet music / tabs as images)
  - `.cho`: ChordPro, type 1 music
  - `.txt`: imported chords-over-lyrics, convertible to `.cho`
- **Plain Android Views.** No Compose, no third-party libraries. The template already includes AppCompat, Material, and RecyclerView. `PdfRenderer` and `org.json` are built into Android.
- **One Activity per screen:** `LibraryActivity`, `TextViewerActivity`, `PdfViewerActivity`, `ChordSearchActivity`, `SettingsActivity`. This is simpler than fragments or navigation graphs.
- **Storage:** all music lives in one folder on the SD card. The app gets access through the **Storage Access Framework** (folder picker). Pick the folder once and the permission persists.
  - The simpler alternative is "All files access" with plain `File` paths. That's allowed for a sideloaded personal app, but SAF is the more robust choice.
- **Data and persistence:** JSON files in the app's private storage for the library index, setlists, and per-song settings.
  - **Always write atomically:** write to a temp file, then rename it over the original. If the app is killed mid-write, the old file survives instead of a corrupted one.
- **Threading:** one shared `Executor` for background work (scanning, loading), with results posted back via `Handler(Looper.getMainLooper())`. No coroutines dependency needed. The PDF viewer gets its own single-thread executor (see Phase 2).
- **Performance target:** old hardware (Cortex-A53 CPU, 2 GB RAM shared with Android 12). Avoid redoing work: cache results, never recreate Activities on rotation, and reuse bitmaps.

---

## Planned file layout

```
app/src/main/
  assets/chords/guitar.json        (from chords-db)
  java/.../
    data/      LibraryScanner, LibraryIndex, SongEntry, Prefs, Setlist
    chordpro/  ChordProParser, ChordRenderer, Transposer, ChordNormalizer, TextToChordPro
    chords/    ChordDb, ChordDiagramView
    pdf/       PdfPageView, PageRenderer
    ui/        LibraryActivity, TextViewerActivity, PdfViewerActivity, ChordSearchActivity, SettingsActivity
  res/layout/  one XML per screen + list row
```

---

## Phase 0: Verify the toolchain (~15 min)

- [x] Wait for Gradle sync to finish.
- [x] Run on the tablet and confirm "Hello World" appears.
- [x] `git init` the project and make a first commit (Android Studio: **VCS → Enable Version Control Integration**, or run `git init` in the terminal).
- [x] Add a `release` build type with `isMinifyEnabled = true`, signed with the debug key. **Always judge performance on the release build.** Debug builds run noticeably slower on ART, and on this CPU that makes everything feel worse than it is.
- [x] Note for later: `FLAG_KEEP_SCREEN_ON` and immersive mode. Nothing else is needed yet.

**✅ Done when:** you can change the Hello World text, hit Run, and see it change on the tablet.

---

## Phase 1: Library foundation

### Folder access
- [x] First launch shows a **"Choose music folder"** button that fires `ACTION_OPEN_DOCUMENT_TREE`.
- [x] Call `takePersistableUriPermission` and save the tree URI in preferences.
- [x] If the permission is ever lost, prompt again.

### Scanner
- [x] List children recursively with `DocumentsContract` and a `ContentResolver` query. (`DocumentFile` is much slower for big folders.)
- [x] For each `.pdf`, `.cho`, `.txt`, record: URI, display name, relative folder, size, last-modified time.
- [x] Query only the columns you need (document ID, display name, MIME type, size, last modified).
- [x] Cache the result to `index.json` (atomic write).
- [x] On startup, load the cache instantly, then rescan in the background and update only changed files (compare size + last-modified).
- [x] Add a **"Rescan"** button for when you add files over USB.

### Library screen
- [x] `RecyclerView` list. Each row shows a type icon, title (from filename for now), and folder.
- [x] Filename search box with live filtering:
  - Debounce typing ~150 ms before filtering.
  - Filter against lowercase strings computed once, not per keystroke.
- [x] `setHasFixedSize(true)`, stable IDs, and `DiffUtil` for list updates.
- [x] Sort by title, plus a **"Recent"** section from the saved recents list.
- [x] Folders act as categories, shown as a filter chip row or collapsible group.
- [x] Tapping a row routes by extension to the right viewer.

> **⚠️ Gotchas**
> - SAF URIs aren't file paths. Open everything through `contentResolver.openFileDescriptor`.
> - Do all scanning off the main thread.

**✅ Done when:** the folder with your PDFs shows in a searchable list and tapping an item launches an empty viewer.

---

## Phase 2: PDF viewer (replaces your binder for type 2)

### Rendering
- [x] Open the file with `ParcelFileDescriptor`, then `PdfRenderer`.
- [x] Only one page can be open at a time, so close each page before opening the next.
- [x] Render to an `ARGB_8888` bitmap sized to the **screen**, not the PDF's native size.
- [x] Fill the bitmap white first, because it starts transparent.
- [x] **Fixed bitmap pool:** allocate 3 screen-sized bitmaps once (~9 MB each) and reuse them. Never recycle and reallocate per page, which causes GC pauses. (`PdfRenderer` requires `ARGB_8888`, so `RGB_565` isn't an option.)
- [x] **Forward-biased cache:** keep current, next, and next+1 rendered. Going back can take a moment, but going forward must be instant.
- [x] **One render thread:** all `PdfRenderer` access goes through a single-thread executor (it isn't thread-safe). Cancel stale queued renders when the user flips quickly.
- [x] **Render the crop, not the page:** when a margin crop is saved, render only the cropped area scaled to fill the screen via the `transform` matrix in `page.render(...)`. You get sharper notes with the same memory.
- [x] Close the renderer and descriptor in `onDestroy`.
- [x] Handle `onTrimMemory`: drop every cached page except the current one. (Since Android 8, bitmap pixels live in native memory, so the risk is the system killing the app, not a Java heap limit. Don't bother with `largeHeap`.)
- [x] Declare `android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|keyboard|navigation"` so rotation or connecting a Bluetooth pedal doesn't destroy the Activity and re-render. Re-layout in `onConfigurationChanged`.

### Interaction
- [x] Tap zones: left third goes back, right third goes forward, middle toggles the UI.
- [x] Swipe to turn pages.
- [x] Handle pedal keys in `onKeyDown`: `KEYCODE_PAGE_DOWN` / `KEYCODE_PAGE_UP`, `KEYCODE_DPAD_LEFT` / `KEYCODE_DPAD_RIGHT`.
- [x] Pinch zoom and pan, with double-tap to fit width. **Never render the whole page at zoom size** (2× = ~37 MB and can exceed the GPU's max texture size):
  - During the pinch, scale the existing bitmap with a `Matrix` (soft but instant).
  - When the pinch ends, render only the visible region at full sharpness into one extra screen-sized bitmap, using `page.render(bitmap, clip, transform, mode)`.
- [x] Save the last page and zoom per file, and restore them on reopen.

### Quality of life
- [x] Per-file margin cropping (drag four handles, save as fractions). Helps a lot with scans, and feeds the crop-aware rendering above.
- [x] Half-page turn mode: bottom half of the current page sits above the top half of the next. Compose from the cached bitmaps, with no extra render.
- [x] Two-page landscape mode.
- [x] Invert/dark mode via a color matrix filter when drawing.

> **Notes from the build:** frames (a page, or a two-page spread) are cached by value, so a change of size, crop or mode simply makes new frames. A 4th pool bitmap holds the sharp zoomed render. While zoomed, the pedal/tap first scrolls down the page (overlapping 15%), then turns it — handy for tall pages. Half-page, two-page and dark are app-wide toggles; page, zoom and crop are per file. The toolbar hides itself on the first page turn.

**✅ Done when:** you can open any PDF, flip through it with taps or a pedal, close the app, and come back to the same page.

---

## Phase 3: ChordPro text viewer (type 1)

### Parser
- [x] Directives:
  - `{title:}`, `{artist:}`, `{key:}`, `{capo:}`
  - `{comment:}` / `{c:}`
  - `{start_of_chorus}` / `{end_of_chorus}` (and `{soc}` / `{eoc}`)
- [x] Lines: split on `[chord]` tokens and track the lyric character offset where each chord lands.
- [x] Output a structure like `Line(lyric: String, chords: List<(offset, chord)>)` plus section type.

### Renderer
- [x] Monospace font. Compute `columns = floor(viewWidth / charWidth)`.
- [x] For each line, build the chord row by padding to each chord's offset. If two chords would collide, push the second right by one space, and pad the lyric by the same amount (dashes mid-word) so the chord stays over its syllable.
- [x] Wrap at word boundaries when a lyric is wider than `columns`, and re-align chords for each wrapped segment.
- [x] Re-run layout when font size changes or the device rotates.
- [x] Chorus sections get a left bar or slight color tint.
- [x] Display in a single scrollable `TextView` using a `SpannableStringBuilder`. (Songs are a few KB, so this is fast even on this tablet.)
- [x] Since you wrap lines yourself, set `breakStrategy = BREAK_STRATEGY_SIMPLE` and `hyphenationFrequency = HYPHENATION_FREQUENCY_NONE`. The default high-quality line breaking is slow and useless here.
- [x] Same `configChanges` as the PDF viewer, so rotation re-lays out instead of recreating the Activity.

### Controls
- [x] Font size: pinch or +/- buttons, saved per song. During a pinch, scale the view visually and only re-run layout when the pinch ends, not every frame.
- [x] Tap zones for page-down / page-up (one screen minus a couple of lines).
- [x] Optional auto-scroll with adjustable speed. Drive it with `postOnAnimation` / `Choreographer` and carry fractional pixels between frames. A `Handler` with fixed delays stutters at slow speeds.
- [x] Handle pedal keys the same way as the PDF viewer.
- [x] Visible header with title, artist, key, and capo.

> **⚠️ Gotcha:** tappable chord spans and tap-zone paging both want touches. Use a `GestureDetector` and check whether the tap landed on a chord span first.

> **⚠️ Gotcha (applies to Phase 2 too):** the first pedal press after a touch is swallowed if any view can take focus, because Android consumes it to leave touch mode. Make every view in a viewer non-focusable (`ScrollView` sets itself focusable in code, so the XML attribute isn't enough) and catch pedal keys in `dispatchKeyEvent`.

**✅ Done when:** a hand-written `.cho` file renders cleanly as chords above lyrics and scrolls smoothly.

---

## Phase 4: Transpose and capo

- [x] `ChordNormalizer` splits a chord into root, quality/suffix, and optional bass note (e.g. `D/F#` → root `D`, suffix empty, bass `F#`).
- [x] `Transposer` shifts root and bass by N semitones.
- [x] Choose sharps or flats based on the key (or original spelling) to avoid oddities like `D#` in an F-major song.
- [x] Controls: **+1** / **-1** buttons, **"Reset to original"**, and a display like `Key: G → A (+2)`.
- [x] Capo display: a capo keeps the chords as written (they're the shapes you play) and shows the key they sound in (key plus capo semitones).
- [x] Remember the transposition per song.
- [x] Re-run the renderer after any change, since chord widths change and alignment must be recomputed.

**✅ Done when:** transposing a song up and down looks right, including slash chords, and Reset restores the original.

---

## Phase 5: Chord diagrams and chord search

### Database
- [x] Copy the guitar data file from [chords-db](https://github.com/tombatossals/chords-db) into `assets/`.
- [x] **Check its license and exact JSON schema** when you open it. Expected: per root and suffix, a list of positions with frets per string, finger numbers, a base fret, and barre info.
- [x] Strip it down on your PC before copying: remove fields you don't use (e.g. MIDI arrays) to shrink the file and parse time.
- [x] Parse once into a map keyed by root + suffix, on a background thread **when the text viewer opens**, so the first chord tap is instant.
- [x] Release it in `onTrimMemory`. It can be reloaded on demand.

### Lookup
- [x] Normalize the tapped chord:
  - Enharmonic roots (`C#` / `Db`)
  - Suffix aliases (`maj7` / `M7` / `Δ`, `m` / `min` / `-`, `7sus4`, etc.)
- [x] Slash chords: use the base chord's diagram with a note like "bass: F#". If the DB has the exact slash chord, use it.
- [x] If nothing matches, show **"no diagram found"** rather than crashing.

### Diagram view
- [x] Custom `View` that draws six strings, five frets, finger dots with numbers, barres as rounded bars, X and O markers above the nut, and a base-fret label when above first position.
- [x] Popup on tap, with swipe or arrows to cycle voicings.
- [x] *Optional:* mark a favorite voicing per chord so it shows first.

### Chord Search screen
- [x] Text field plus root/suffix pickers that show the diagram immediately. This covers chords in PDFs, where nothing is tappable.

> **Notes from the build:** chords-db is MIT licensed (copy of the license in `assets/chords/`). Its schema matched: frets are relative to `baseFret` (-1 muted, 0 open), barres are relative fret numbers, and roots are spelled `C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B`. Stripping MIDI and the `capo` flag and writing frets/fingers as strings (`"x32010"`) shrank it from 378 KB to 92 KB. Slash chords are stored as suffixes (`/E`, `m/B`) under their root. The DB is released on any trim level from `RUNNING_LOW` up (including backgrounding) and preloaded again in `onResume`. Pedal keys cycle voicings while the popup is open; it has no dialog buttons so it never steals focus. The favorite (★) is stored per chord in prefs. Chord Search is reachable from the library and the PDF viewer toolbar.

**✅ Done when:** tapping any chord in a song shows its fingering, and the Chord Search screen works standalone.

---

## Phase 6: Search, setlists, and importing

### Content search
- [x] During the background scan, index the lowercase text of every `.cho` and `.txt` file in memory (title, artist, lyrics, chords).
- [x] Persist the extracted search text in `index.json`, and only re-read files whose size or last-modified changed. Otherwise every launch reads hundreds of files through SAF.
- [x] Search by lyric line or by chord progression.
- [x] PDFs are filename-only, since they're images.

### Parsed metadata
- [x] Use `{title:}` and `{artist:}` from ChordPro files in the library list instead of filenames.

### Setlists
- [x] A setlist is a JSON file with a name and an ordered list of entries.
- [x] Create, rename, reorder (drag in a `RecyclerView`), and delete.
- [x] **Gig mode:** "Next song" / "Previous song" buttons or a pedal combo that moves through the list and opens the right viewer for each file.
- [x] Gig mode prefetch: on the last page of a song, pre-render the first page of the next setlist PDF (or pre-parse the next `.cho`).

### Import and editor
- [x] Paste chords-over-lyrics text into the app.
- [x] Converter detects chord lines (most tokens match the chord pattern) and merges each with the lyric line below it at matching character positions, producing ChordPro.
- [x] Basic editor (`EditText` + preview button) for fixing mistakes on the tablet.
- [x] Save the result as a `.cho` file in the music folder.

> **Notes from the build:** search text lives in `index.json` (version 2) as each song's distinct lyric lines plus its chord sequence in a spelling-independent form (`Dbmin7` → `C#m7`, repeats collapsed). The scan lists files first and shows them, then reads only new or changed text files. Two or more chords in the search box (`g d em c`, any case) search progressions, in order and whole chords only; anything else searches title, artist, folder and lyrics, with lyric hits listed after title hits and showing the matched line. Setlists are `setlists/<id>.json` in app storage; each item keeps its file name too, so a moved file is found again if the name is unique. Songs are added from the library in a pick mode (✓ marks songs already in the list). In gig mode each song opens at the top; pedal forward on the last page shows "Press again for next: …" and a second press within 4 s moves on (same backwards), so a stray press never skips a song. The gig bar in each viewer's toolbar has Previous/Next buttons. On the last two frames of a PDF, the next PDF's first page is rendered into a spare screen-sized bitmap that the next viewer adopts into its pool; a next text song is parsed ahead. The editor never wraps lines (chords stay over their syllables); "Edit" in the text viewer edits a `.cho` in place, and for a `.txt` offers a converted `.cho` copy beside it. Imports go to `Imported/`. Saving under a different name makes a new file.

**✅ Done when:** you can build a setlist, step through it, and import a song by pasting text.

---

## Phase 7: Polish and settings

- [x] Day/night themes plus a high-contrast mode for dim stages.
- [x] Settings screen: default font size, tap-zone widths, scroll amount, theme, music folder.
- [x] Immersive mode (hide status and navigation bars) while viewing, and keep the screen on.
- [x] Handle rotation, low-memory events, and files that fail to open (show a message, don't crash).
- [x] Back button: viewers return to the library at the same scroll position.

> **Notes from the build:** Theme is Follow system / Day / Night via `AppCompatDelegate`, applied at startup by an `App` class. High contrast is a theme overlay (pure white/black, dark-blue or yellow chords) put on every screen by an activity-lifecycle callback before it inflates; screens made before the switch recreate themselves when they resume. Song colors are theme attributes (`songChordColor` etc.) so the overlay can replace them. Settings replaces the library's Folder button. Default font size applies to songs without their own size; tap zones (15–45% each side) apply to both viewers; the text page turn is a percentage of the screen but always keeps two lines of overlap. Full screen is on by default (swipe from an edge shows the bars briefly). Song files over 2 MB are refused with a message, non-UTF-8 text falls back to Windows-1252, and a BOM is stripped. The text viewer keeps its scroll position if Android recreates it, and the library waits for its songs before restoring its scroll position.

---

## Phase 8: Modern look (UI refresh)

Done one screen group at a time, checked with `adb exec-out screencap` screenshots on the tablet.

- [x] **8a: Foundation and song viewers.** Material 1.14, Material You colours from the wallpaper (high contrast still overrides them), vector icons. Both viewers get a floating top bar (back, title, info, actions) and a floating bottom panel that fade over the song instead of pushing it down. The text viewer has Key / Capo / Text size / Scroll speed steppers, and a play button that stays visible while auto-scrolling. The gig bar moves into the bottom panel.
- [x] **8b: Library.** "Songs" header with Rescan and Settings icons, pill search bar with a clear button, Setlists and Chord Search as icon buttons, an Import button floating in the corner (it shrinks while scrolling), roomier rows, and the file type as a small coloured tag (CHO / TXT / PDF) at the start of the info line under the title, so the title leads. **Recent is gone; songs can be starred instead**, from the list or a viewer's top bar, and starred songs are pinned in a Starred section at the top (also first when searching or filtering by folder). Starring shows a message with Undo.
- [x] **8c: Setlists, chord search, editor, settings.** Every screen gets the same header (back arrow, large title, icon actions). Setlists: icon tiles, a floating New setlist button, an empty-state picture, and an outlined name field in the New/Rename dialog. A setlist: rename/delete icons, big Play and Add songs buttons, song count, drag-handle icons, numbered circles and × to remove; the hint shows and Play works only once there are songs. Chord Search: pill search box, labelled Root and Chord type rows, the diagram in a rounded card; the chord card (also the pop-up in songs) has icon arrows and a gold star. Editor: Save in the header, an outlined file-name field with a hint, icon buttons, the text in a rounded card. Settings: each section in a rounded card, a full-width theme switch, sliders without tick dots.

> **Notes from 8a:** The bars are shared code (`ViewerBars`, `Stepper` in `ui/ViewerBars.kt`). The song text is padded so it starts below the top bar and can scroll clear of the bottom panel; the padding stays when the bars hide, so nothing jumps. Every viewer button keeps `focusable=false` (`ViewerIconButton` / `ViewerTonalButton` styles) so pedal presses are never swallowed.
>
> **Notes from 8b:** Stars are a set of document IDs in prefs (`Prefs.starred`); the old `recents` pref is removed the first time a star changes. When a star moves a song and the list was at the top, it scrolls back to the top so the Starred section stays in view. The Undo message uses the long duration: the short one closed before a tap on Undo could land, and the tap starred the song underneath instead.

---

## Phase 9: Quality of life

- [x] **9a: Smoother import.** Import pastes a song already on the clipboard and converts it straight away, opening on the preview, so importing is usually Import → Save. Title, artist, capo and key are read from web-page headers ("Wonderwall Chords by Oasis", "Title - Artist", "Capo: 2nd fret") into Title/Artist fields (which also name the file); clutter like Difficulty or standard Tuning is dropped. Paste always converts. Songs can also be shared into the app, or picked with "Import song" in a browser's text selection menu.
- [x] **9b: Chord builder in Chord Search,** modelled on Guitar Pro 8's chord dialog: Root (with ♭/♯ spelling), Type, Extension and Bass menus; ♭5/♯5, ♭9/♯9, ♯11, ♭13 alterations; a toggle per chord tone to leave notes out. The big diagram is editable: tap a fret to place a finger (tap the dot again to lift it), tap above the nut to mute or open a string, and use the arrows to slide the shape along the neck. The chord is named from its notes (with other names, e.g. "Also C6/A"), and its notes and degrees are listed. Alternatives are a grid of shapes: chords-db's first, then generated ones.

> **Notes from 9a:** `TextToChordPro.import` only reads the lines above the first chord line for the header, so a lyric line right above chords is never taken as the title. Share/selection text arrives through a tiny exported `ShareImportActivity` that hands only the text to the (not exported) editor. The clipboard can only be read once the window has focus, so the auto-paste runs in `onWindowFocusChanged`.
>
> **Notes from 9b:** Theory is pure Kotlin (`ChordSpec.kt`, `Fretboard.kt`, unit tested). A catalog of every chord the builder can make, with costs, serves both recognition (pitch-class bitmask → cheapest name; the bass as root is preferred) and parsing typed names (canonical suffix → chord). Generated shapes search each 4-fret position for fingerings with only chord tones, the bass lowest, at most one muted string inside, and at most four fingers (a first-finger barre when five or more notes are fretted). Root notes are drawn green (`root_note`, lighter at night). Any shape can be starred (the ★ in the card's corner), generated or edited ones too: the shape itself is stored under a spelling-independent chord key (`FavoriteShapes`), old index-based stars are converted when first read, and song pop-ups show the starred shape first. Pop-ups for chords chords-db lacks (or slash chords it lacks) now offer generated shapes instead of "No diagram found". Landscape puts controls, diagram and alternatives side by side.

- [x] **9c: Export.** The text viewer's Share button exports the song as shown (transposed, with the view options applied): as a .txt chord sheet with chords lined up above the lyrics, or as a PDF in a monospace font (a .txt carries no font, so the PDF is the one that stays aligned in any app). Either can be shared or saved anywhere.
- [x] **9d: View options in the text viewer** (ChordPro only, app-wide): hide chords (and tabs, for singers), hide comments, hide section labels, and continuous lyrics (each section's lines joined into one flowing paragraph that still keeps its chords).
- [x] **9e: Themes and accent.** Theme is System / Light / Dark / Sepia. Accent color: the wallpaper's (default), or any color from preset swatches, red/green/blue sliders or a hex code. Section labels and the chorus bar in songs use the accent. Chord color (songs, editor, diagram dots) and root note color (chord diagrams) are picked the same way; high contrast keeps its own.

> **Notes from 9c–9e:** Section labels are their own line kind (`LineKind.LABEL`): `{start_of_x: Label}`, `{chorus}`/`{repeat}` headers, and comments naming a section ("Verse 2", "Chorus x2"), which is how imported songs store them. The view options are a pure transform on the parsed song (`SongView`), run after transposing; export reuses `ChordLayout` (no wrapping for .txt, page width for PDF). The accent is a Material content scheme from the seed, written into Material's "personalized" color resources and switched on for the accent roles only (`ThemeOverlay.BinderlessTabs.Accent`) with plain grey surfaces and text (`.Neutral`), since the full scheme tinted everything, per screen in `Screen.themer`. Material's own `DynamicColors` refuses Android 12 Samsungs without One UI 4.1+ (the tablet), which is also why wallpaper colors never showed before, so `Screen` does those steps itself. Sepia is a theme overlay on the light theme. High contrast changes only surfaces and text (its own Sepia version: bright paper, near-black ink) and the default chord color; chosen accent, chord and root colors stay, made louder by `HighContrast.boost` (HCT: keep the hue, take the exact tone for 7:1 against the high-contrast background via `Contrast.lighter/darker`, max chroma the gamut allows; greys stay grey), and the accent scheme is made at Material's contrast level 1.0. Its strong button colors (`HighContrastAccent`) apply only when no accent is chosen. On light backgrounds 7:1 means deep rather than bright (amber turns olive); 4.5:1 for Light/Sepia is the fallback if that looks muddy.

> **Notes on chord grids:** A line starting with `|` that holds only chords, `.` or `/` (one more beat of the last chord), `%` (repeat the bar) and bar lines (`|`, `||`, `|:`, `:|`), with an optional `x2` at the end, is a grid line (`LineKind.GRID`, `ChordGrid.kt`). It can sit under any lyric line inside a verse; in a `{start_of_grid}` section the leading `|` is optional. The time signature (`{time: 3/4}`, its own field in the editor) fills short bars: in 3/4 `| Am |` is three beats, `| Am G |` in 4/4 is two each. Chord offsets on a grid line count beats. The viewer pads each chord to the longest one in that run of grid lines (so chords line up bar to bar) and gives each held beat a single `·`; it draws bar lines as rules (`BarLineSpan`) that join across rows, mutes the `·` holds and wraps between bars. The editor's Bar button adds an empty bar as long as the time signature, below the cursor's line or at the end of a grid line. The importer turns chord-only lines starting with `|` into grid lines and drops `-` tokens instead of making `[*-]` annotations.

---

## Phase 10: Better importing

Instead of syncing a Google Drive folder (which needs a Google Cloud project and a restricted Drive permission), importing gets faster at the two big jobs: many songs out of one big songbook, and many files at once.

- [x] **10a: Many songs from one document, and Find.** Choose pages, name the song, **Add song**, repeat; the page after each song comes up next, and Pages keeps the keyboard so the next range can be typed straight away. The name is suggested from the first page's opening line (skipping chord lines and "Page 12" headers). Pages already on the list carry an "In: Song" badge. **Import (N)** opens a review sheet: each song's first page, name and pages, tap one to change it (Update song / Cancel), × to drop it; where they go (**Save to**, default the top of the music folder, remembered; any library folder or a new one); and for a Google Doc, Song (.cho) or PDF. Word and text documents are saved as .cho songs. Songs already in the folder are flagged, and Import asks: Skip them / Replace / Keep both. A summary follows; songs that failed stay on the list. Leaving with songs on the list asks first. **Find** (🔍 in the header) searches the document's text, ignoring case and spacing, with ▲/▼ through the matching pages and the matching line shown; on text pages the match is highlighted. Tap the page number to go to a page.
- [x] **10b: Many files at once.** Done as 12f. Pick several files in the picker; save them whole (PDFs as PDFs, documents converted to songs) with the same Save to, duplicate and summary steps.

> **Notes from 10a:** A PDF's text is read once in the background (`DocImport.readPages`, one `PDFTextStripper` pass that hands over each page in `endPage`) on its own low-priority thread, so page previews aren't held up; Find searches whatever has been read so far and says how far it got. Scanned PDFs have no text, and Find says so. Saving loads the source once for all cuts (`PdfCutter`), and for a Google Doc fetches the plain-text export once for all songs (`songTexts`). `ImportSaver` writes a batch with the duplicate rule and is meant for 10b too. A song's title is its name; "Title - Artist" fills both. Imports go to the top of the music folder unless another is chosen; `Imported` is no longer offered unless it already holds songs.

## Phase 11: Chords for any instrument

One system for every instrument: a tuning plus a chord's notes give its shapes, so the guitar chord chart goes. A personal library of saved shapes, and the app explains how chords are built.

- [x] **11a: Tunings.** `Tuning` presets: guitar (Standard, Drop D, DADGAD, Open G, Open D, half step down), ukulele (gCEA, low G, baritone), mandolin (GDAE), 5-string banjo (open G, double C), and custom tunings. `Fretboard` is a class around a tuning.
- [x] **11b: Generated shapes only.** chords-db is gone; every shape comes from the generator.
- [x] **11c: Choose instrument and tuning** in Settings (Chords card) or from the button in the Chord Builder's header; song pop-ups and the builder follow it. Custom tunings are set string by string with − and +.
- [x] **11d: My shapes.** Several saved shapes per chord, in your order, kept in `my-shapes.json` in the music folder. A song's chord pop-up shows only your saved shapes, with **More shapes** for the rest.
- [x] **11e: Why this chord.** The Chord Builder explains a chord's formula (Cadd9 = 1 3 5 9 = C E G D), and diagram dots can show fingers, degrees or note names.
- [x] **11f: Neck map.** Every chord tone across the neck; tap to build a shape.

> **Notes from 11a–11b:** The bass is the lowest pitch, not the leftmost string (a ukulele's g string is high). Only guitar insists on the root lowest; elsewhere just slash chords do, so uke G `0232` and mandolin C `0230` are found. The banjo's short 5th string stays open or muted. Muting costs more off the guitar, and four-fret stretches and open strings in shapes reaching the 4th fret cost more everywhere, which makes B `x24442` and Abm `466444` come first. `GuitarShapesTest` holds 60 of chords-db's first shapes that the generator must rank in its top three (the rest were inversions, such as Cmaj7 `332000`, or odd voicings). A slash chord's bass may now be outside the chord (C/D → `xx0010`); chords-db had been covering for that. Every chord name in the songs on the tablet is readable. Results are cached (64 chords).

> **Notes from 11c:** Song shapes use ChordPro's instrument selectors: a plain `{define}` is guitar's, others write `{define-ukulele}`, `{define-mandolin}`, `{define-banjo}`, so editing a chord on the ukulele never overwrites the guitar shape. A plain define with the right number of strings still counts on any instrument (songs written for a ukulele often use it). Defines now take any number of strings, up to the next keyword (`fingers`). Stars are kept per tuning (`<tuning id>|<chord key>`; standard guitar keeps its old keys). Each instrument remembers its last tuning. A custom tuning matching a preset becomes that preset. The diagram won't fret the banjo's 5th string below the 5th fret.

> **Notes from 11d:** The star now saves the shape on show to My shapes (tap again to remove). `my-shapes.json` sits at the top of the music folder: per tuning id, chords keyed like `C#m7` or `D/F#` (every spelling shares one; `C/C` is `C`), frets written `x 3 2 0 1 0`. A copy in app storage covers having no folder or a failed write; whichever has the newer `updated` wins on load, and both are brought up to date. If loading fails nothing is saved, so a good file is never overwritten. Old stars (prefs `fav_shape:*`) become each chord's first saved shape, and are cleared only after the new file is written. Choosing another music folder reloads it. In the Chord Builder, saved shapes sit under a My shapes heading (long-press and drag to reorder) above Other shapes. `org.json` is a test-only dependency so the JSON code is unit tested.

> **Notes from 11e:** `ChordLessons` builds the lesson from the chord's own data: the formula (`1 – b3 – 5 – b7`), each note with its interval and distance in frets (`D · major 9th · the 2nd an octave up · 14 frets up from C`), what it's built from (`C9 = C7 (C E G Bb) + D`), and short explanations of the type, extension, alterations, left-out notes and bass (inversions). It opens as a dialog from **Why this chord?** under the builder's diagram rather than a panel, since the portrait card shares its row with the controls; change the chord and tap it again. **Dots:** cycles finger numbers, degrees (R, 3, b7) and note names, in the builder and song pop-ups, remembered app-wide. Degrees and notes are spelled from the chord (`Bb`, not `A#`, in a flat chord); barred strings get a label each.

> **Notes from 11f and the device pass:** `NeckView` shows frets 0–12 sideways (highest string on top, as in tab): every place the chord's notes are is ringed with its degree (or note name, following Dots), roots in the root color, the shape on show filled. Tapping works like the diagram; the big diagram follows a shape that leaves it. In portrait the builder card now scrolls and the top row has more height; Dots (`123`/`R35`/`CEG`) and **?** (Why this chord) sit in the card's top corners so the tones line stays in view. Found on the SM-T580: switching instrument in the builder crashed drawing the old 6-string shape on the new 4-string neck (the diagram now draws a mismatched shape plainly, and the switch redraws at once); Half step down read `Eb Ab C# F# Bb Eb` (tunings with Eb or Ab are now spelled in flats); `my-shapes.json` wrote `D\/F#` (now `D/F#`). The 7 stars on the tablet moved into My shapes intact.

> **UI clean-up after 11f:** The tuning dialog follows Guitar Pro's: Library (instrument, string count, preset), the strings written out with ▼ ▲ to move them all, a row per string (1 = highest) with − / + and a line as thick as the string, and ♭/♯ spelling (kept per tuning). Settings has one "Instrument and tuning" row, opening the same dialog as the builder's header button. More presets: guitar (double drop D, open D minor, E, A, C, whole step down, C standard, drop C, drop B, Nashville, baritone, 7-string standard and drop A), a Bass instrument (4-, 5- and 6-string), ukulele D tuning, mandolin cross tuning and mandola, banjo open D, sawmill and standard C. Tunings are spelled by the key of the lowest string (E B E G# B E, C F Bb Eb G C). The neck names strings with octaves (E2 … E4). The builder's controls are a two-column grid with captions above, the ♭/♯ chord spelling beside "Naming". The My shapes heading lost its instructions.

---

## Phase 12: Gig-ready

Done so far, outside the phases: a PDF opened from a setlist keeps its bars showing; PDFs can scroll as one strip of pages (**Scroll pages continuously** in the ⋮ menu) with auto-scroll, pedal paging and setlist edge presses; auto-scroll counts down a start delay first (5 s by default; hold the scroll speed − or + to change it); at the end of an auto-scroll, "Tap to return to the top" shows, and a tap at the bottom or a side, or a pedal press, goes back to the top and plays again (in a setlist, forward still leads to the next song).

> **Notes:** Auto-scroll is shared code (`AutoScroller` in `ui/AutoScroller.kt`) used by both viewers. The PDF strip is `PdfScrollView`: pages fitted to the width, frames sized to each page's real height (a huge placeholder height made the cache allocate a giant bitmap), four cache slots (pages on screen and the next). Pinch-zoom works only page by page. Landscape scrolling (bigger page bitmaps) is untested on the SM-T580.

- [x] **12a: Back up setlists and song settings.** `binderless-backup.json` at the top of the music folder holds the setlists, each song's settings, genres and star, and the app's settings (not the folder choice). It is rewritten a few seconds after any change. When the folder is opened (app start, or a new folder chosen), the newer side wins: a newer backup is brought in (a new tablet or a reinstall), an older one is rewritten. A backup that can't be read is never overwritten. Songs are saved by their path in the folder, not their document ID, so the backup still matches on another SD card or tablet.

  > **Notes:** `Backup` (data/Backup.kt) and the file format `BackupData` (unit tested). The app still works from its own copies (`SongSettings`, `Setlists`, `Genres`, `Prefs`); they call `Backup.changed`, and settings are watched with a SharedPreferences listener. Changes made before the folder's backup is checked don't count, so a fresh install's defaults never beat the backup. My shapes stay in their own `my-shapes.json`.
- [x] **12b: Auto-scroll speed per song.** Changing the scroll speed in a song saves it with that song (like transpose) and also makes it the speed for songs that don't have one of their own. The ↺ button by **Scroll speed** forgets the song's own speed. A ChordPro song with `{duration: 3:45}` (or `225`, in seconds) and no speed of its own scrolls to reach the end in that time, after the start delay; the stepper then reads **Speed for 3:45**. Works in the PDF scroll view too (no duration there).

  > **Notes:** `SongSpeed` in `ui/AutoScroller.kt`; the song's speed is `scroll_speed` in its settings. The fitted speed is worked out from the laid-out height when scrolling starts, so it follows text size and rotation. Not done: working out the length from tempo and bar count.
- [x] **12c: Notes on a song.** **Song note** in a viewer's ⋮ menu writes a short reminder for the song (PDFs too). When the song opens, from the library or in a setlist, the note shows in a card under the top bar (at the top of the screen while the bars are hidden). Tapping the card, playing or turning a page puts it away until the song is opened again. Delete in the dialog removes the note.

  > **Notes:** `SongNote` in `ui/SongNote.kt` and `view_song_note.xml`; the note is `note` in the song's settings, so it goes in the backup. Not shown in the setlist's song list yet (12h's running order will use it).
- ~~**12d: Count-in and metronome.**~~ Dropped: not wanted (2026-10-22). Songs carry tempo and time signature: during the auto-scroll countdown, count in at that tempo (a visual flash, optionally a click); a metronome that keeps going while playing.
- ~~**12e: Stage lock.**~~ Dropped: not wanted (2026-10-22). A mode where only pedals and side taps work, so a brush against the screen can't open the bars, change the key or zoom mid-song.
- [x] **12f: Many files at once** (Phase 10b). **Import → From Google Drive or a file** lets you pick several files (long-press one, then tap the others). One file opens to choose its pages, as before; several open **Import files**, which lists each with what it becomes: PDFs and ChordPro files are saved as they are, Word, Google and text documents become songs (Google Docs can be PDFs instead, with **Google Docs as**). × leaves a file out. Then **Save to**, the duplicate question (Skip them / Replace / Keep both) and the summary, as for one document; files that fail stay on the list. ChordPro files can now be picked at all (they come as "BIN" files), and a single one is saved as it is.

  > **Notes:** `ImportFilesActivity`, with `DocImport.describe` / `fetchWhole` / `documentText`. The folder, duplicate and summary dialogs are shared with `ImportFileActivity` in `ImportDialogs`. `ImportItem.prepare` downloads each file just before it is written, one at a time into the cache, so a skipped file is never fetched and a failed download can't cut short a file being replaced.
- ~~**12g: PDF markup.**~~ Dropped: not wanted (2026-10-22). Draw on a PDF page with a finger or stylus (circle a bar, write "repeat ×2"), saved with the song's settings, not in the file.
- [x] **12h: Share or print a setlist.** The share button on a setlist's screen offers **Share as text** (for a message to the band), **Share as PDF** or **Print…**. The running order lists each song's number, title and artist, the key it sounds in (after transpose and capo), capo, length (from `{duration}`) and note, under the setlist's name, the song count, and the total time when every song has a length. The PDF is A4 with text as big as fits one page; a long setlist goes on to more pages without splitting a song.

  > **Notes:** `RunningOrder` (data, unit tested) and `SetlistExporter` (ui). Keys and lengths come from reading each song file on the io thread; PDFs have no key.

Phase 12 is done: 12a, 12b, 12c, 12f and 12h; 12d, 12e and 12g dropped.

---

## Phase 13: Reading and playing

Making a song quicker to read and play from: every shape at a glance, chords as numbers or simpler, a capo that gives easy shapes, landscape room, and pedals that just work. Set breaks, a tuner and practice audio were considered and left out (2026-10-22).

- [x] **13a: Chords used.** A strip of small diagrams for every chord in a ChordPro song, in the order they first appear, after transpose (the song's `{define}` first, then My shapes, then the generator's first shape, on the chosen instrument). **Show chords used at the top** in View options shows or hides it, remembered app-wide; it sits under the top bar and scrolls sideways, and goes away with the bars, like the song note. Tapping a diagram opens the chord's pop-up, as tapping the chord in the song does. Hidden when chords are hidden.

  > **Notes:** `ChordsUsed` (chordpro, unit tested) lists the chords; `ChordStrip` (ui) fills `item_chord_used` diagrams through `ChordCard.findShapes`, so the strip and the pop-up agree. The strip is inside the top bar (now vertical: the old row, then the strip), so the song's top padding clears it and it hides with the bars. It refills on transpose and view options, and on return from the Chord Builder or a pop-up only if the tuning or My shapes changed. Prefs `view_chords_used`, on by default. Small diagrams write the base fret as just the number (`4`, not `4fr`), at least 11dp. Found while testing: the play button made itself focusable despite the XML, so after closing a chord pop-up the first pedal press was lost; it is now made unfocusable in code.
- ~~**13b: Chords as numbers.**~~ Dropped: not wanted (2026-10-22). A view option to show chords as Nashville numbers (`1 4 5m 6m7`, `5/7`) or Roman numerals (`I IV V vi7`, `V/vii`), counted from the key on screen (the transposed `{key}`, else the first chord). Chords outside the key get ♭/♯ (`♭7`). Transposing changes nothing but the key shown; tapping a number still shows the chord's shapes. Off when the song has no key or chords.
- [x] **13c: Simpler chords.** A view option that drops extensions and alterations to the plain triad (Cmaj7 → C, Am9 → Am, Dsus4 → D, G7/B → G/B, E7♯9 → E), keeping the bass note unless it is outside the chord. Diagrams and the chords strip follow. Pure Kotlin, unit tested, from `ChordSpec`.

  > **Notes:** `SimpleChords` (chordpro, unit tested): the suffix's canonical form decides major, minor, dim (`m7b5` too), aug (any `#5`) or power chord; everything else goes. A slash bass stays only if it is in the triad. It is a `ViewOptions` flag applied in `SongView`, so the strip, pop-ups and export follow. With it on, a pop-up can't edit the chord (the file holds the full chord, so an edit would rename it), and the song's `{define}` is looked up under the simplified name. View options is now built from a list of options (`ViewOption`) rather than fixed positions; Simpler chords sits under Hide chords.
- ~~**13d: Capo suggestion.**~~ Dropped: not wanted (2026-10-22). By the Capo stepper (or its long-press), **Easiest capo** lists capo frets 0–7 for the key on screen, each with the shapes you would play and a score from the shape generator's costs (open shapes win), best first; picking one sets the capo and moves the chords to keep the sounding key. Guitar-like instruments only (not bass).
- ~~**13e: Jump to a section.**~~ Dropped: built, then rolled back as not useful enough (2026-10-22). A **Sections** button in the bottom panel (ChordPro with labels) lists the song's sections in order (Verse 1, Chorus, Bridge…); tapping one scrolls (or turns pages) to it and hides the bars. Repeated sections are listed each time they come.
- [x] **13f: Two columns in landscape.** **Two columns in landscape (turns pages)** in View options, on by default. In landscape a ChordPro song shows as two pages side by side, like an open book, and page turns (taps, swipes, pedals, setlist edges) move by the pair; the page number counts pairs. Pages break as in page mode: between sections where possible, never between a chord row and its lyric, tab staffs whole. There is no auto-scroll in two columns (as in page mode). Turning the tablet switches between two columns and the usual view, keeping the place. Chord taps work in both columns.

  > **Notes:** `paged` is now worked out: the user's page mode (`pagedPref`) or `twoColumns` (the option, in landscape, ChordPro only). Both columns are TextViews in `songColumns` inside the ScrollView; `paginate` is unchanged and `showPage` fills the right column with the next page; `pageIndex` stays even so pairs don't shift. `switchPaging` applies any change to either (View options, rotation in `onConfigurationChanged`) and keeps the reading position. Pinching scales both columns.
- [x] **13g: Pedal setup.** Settings → **Pedals**: **Set** by Forward or Back, then press the pedal button (any key: Space, Enter, volume, media keys…); keys are shown by name. Taught keys are added, so page and arrow keys keep working unless one is taught the other way. **Hold forward** / **Hold back**: Nothing, Start or stop auto-scroll, or Next / Previous song in a setlist. **Reset pedals** goes back to page and arrow keys. The text and PDF viewers, the chord pop-up and the Chord Builder all use the same keys.

  > **Notes:** `PedalMap` (data, unit tested) holds the keys and holds, saved as strings (`pedal_forward` = `93,22,20`) so they go in the backup. `PedalKeys` (ui) handles a viewer's key events: a button with no hold acts on key down, as before; with a hold, a short press acts on key up and a hold acts after Android's long-press time (0.4 s), or at once when the key repeats with the long-press flag. A hold that can't happen (no setlist, page mode for auto-scroll) counts as a normal press. In the PDF viewer auto-scroll needs the scroll view. The teach dialog blocks focus in its window: otherwise the first key after a touch only moved focus to its button (the usual leave-touch-mode gotcha).
- ~~**13h: Key per setlist.**~~ Dropped: not wanted (2026-10-22). In a setlist, a song can have its own transpose and capo for that setlist (another singer), set from the song's row or from the viewer while playing the setlist ("For this setlist only" in the Key stepper's reset/long-press). The running order (12h) uses it. Saved with the setlist, so it goes in the backup.
- [x] **13i: Jump to any song in a setlist.** In a viewer playing a setlist, the setlist's name between Previous and Next ("Sample · 2 / 3 ^") is a button: it opens a list of the setlist's songs above the bottom panel, numbered, with artists, the one playing picked out and scrolled into view. Tap a song to open it. Works in the text and PDF viewers.

  > **Notes:** `Gig.showSongs`, a `ListPopupWindow` anchored to the gig bar (it opens upwards as there is no room below) with `item_setlist_jump` rows. `ViewerTextButton` keeps the bar's middle button from taking focus, so pedal presses still reach the viewer.

---

## Phase 14: Friendlier

Small things that make the app safer and easier day to day, agreed 2026-10-24 after a round of tablet checks.

- [x] **14a: Pages use the whole screen.** In page mode and two columns, a page starts near the top of the screen instead of below the top bar (and chords strip), as the bottom already goes down to the page number. The bars cover the page only while they show, so a song opens in page mode (or turns into two columns) with the bars put away; tap the middle for them. Found on the tablet: in landscape each column held one six-line verse with a third of the screen empty; now it holds two.
- [x] **14b: Undo in the editor.** Undo and Redo buttons in the editor's header (grey when there is nothing to undo or redo). Typing is grouped (a pause of 1.5 s, a new line or moving the cursor starts a new step), and paste, convert and the chord and tab tools are steps of their own (holding a chord arrow is one step). Undo goes back as far as the song as it was opened, up to 200 steps; it covers the song's text, not the title and other fields.

  > **Notes:** `UndoHistory` (pure Kotlin, unit tested) holds whole-text snapshots with the cursor. `EditorActivity.recordHistory` feeds it from a text watcher; a change of more than 40 characters is never typing. Undo replaces only the part of the text that differs, so the view doesn't jump, and the tab staff watcher ignores it.
- [x] **14c: Song details for PDFs.** **Song details** in a PDF's ⋮ menu: artist, key (as it sounds), capo and length (`3:45`). Save checks the capo (0 to 12) and length and stays open to fix them. The library shows and searches the artist (so do the setlist screen and the gig bar's song list), the running order prints the key, capo and length, and the PDF scroll view fits its speed to the length (**Speed for 5:55**), like `{duration}`. Kept in the song's settings, so they go in the backup.

  > **Notes:** `PdfDetails` (pure, unit tested) reads and writes `artist`, `key`, `capo` and `duration` in the song's settings; `SongSettings.artistOf` and `artists` give a song's artist from its `{artist}` or its details. `PdfScrollView.scrollRange` feeds the fitted speed. The running order now reads a song's settings by its current ID when the setlist found it by name.
- [x] **14d: Sort the library.** A sort button left of the song count: Title, Artist (songs without one last; PDFs by their Song details) or Newest (the file's date, so new imports come first). Remembered (and backed up); starred songs stay on top, each section in the chosen order. Also there while picking songs for a setlist.

  > **Notes:** `LibrarySort` (pure, unit tested) reorders the scanner's title order; `Prefs.librarySort`.
- [x] **14e: Rename or move a song.** **Rename or move…** in a song's long-press menu (between Genres and Delete): the file name (the extension stays, shown after the field) and a folder (any library folder, or **New folder…**). If the name is taken there, Save says so and stays open. The song keeps its star, genres, settings (transpose, note, Song details, PDF crop…) and its places in setlists, and the backup follows.

  > **Notes:** `SongFiles.renameOrMove` (SAF rename, then move; copy and delete where a provider can't move). The document ID changes with the path, so `SongMoves.moved` re-keys stars, genres, `SongSettings.rekey` and `Setlists.rekey`, and `Library.replace` shows it at once.
- [x] **14f: Duplicate a setlist.** **Duplicate** in a setlist's long-press menu (in the Setlists panel) asks for a name, starting from "Name (copy)", and makes a setlist with the same songs in the same order.
- [x] **14g: How to use.** A **How to use** page from the ? in Settings' header: a card each for finding songs, turning pages, chord songs, PDFs, setlists, pedals, notes and details, editing, and the backup, including easy-to-miss things (hold − or + on Scroll speed for the countdown, press forward twice at a song's end in a setlist, a held pedal button). The first time any song opens, a tip ("Tap the sides to turn pages, the middle for the controls") offers **How to use**; it shows once.

  > **Notes:** `HelpActivity` builds the cards from the `help_topics` / `help_bodies` string arrays, so the text is easy to change. `HelpActivity.showTipOnce` (flag `help_tip_shown`), called from both viewers.

---

## To test on a real tablet

Things the emulator can't check: the SM-T580's speed, its SD card, real pedals and stage use. Each feature adds its items here when it lands; tick them off on the tablet (release build), and remove them once confirmed.

Checked on the SM-T580 by adb on 2026-10-24 and removed: backup file written and updated a few seconds after a change; speed per song kept, ↺ forgets it; `{duration: 2:00}` reaches the end at about 2:00 after the countdown; the chords strip; Simpler chords on a jazz song; two columns in landscape (pedal turns both, back to portrait keeps the place, setlist goes on to the next song); a 24-song running order fits one A4 page; the setlist song list in a 24-song setlist, jumping to a PDF; PDF scroll view in landscape stays flat at about 280 MB while paging; a four-line song note, put away by the first pedal press.

**12a: Backup**
- [ ] **Settings → Apps → Binderless → Clear storage**, open the app, choose the same folder: setlists, transposes, PDF crops, stars, genres and settings all come back. (Not run by adb, as it wipes your setup; a copy of the backup from before the checks is in `build/tablet-safety-2026-10-24/` on the PC.)
- [ ] Opening songs and turning PDF pages feels no slower (the backup write goes to the SD card a few seconds after each change).

**12b: Speed per song**
- [ ] Slow fitted speeds (a long song that's barely longer than a screen) still scroll smoothly.

**12c: Song notes**
- [ ] A note on a PDF in a setlist shows as it opens, and the pedal's first page turn puts it away.
- [ ] The note card reads well in Light and Sepia, and in landscape.

**12h: Running order**
- [ ] Share a setlist as text to your phone; keys and capos match what the viewer shows.

**12f: Many files at once**
- [ ] From Google Drive, pick several files at once: a PDF, a Google Doc and a Word file. Each lands as expected, and Google Docs as PDF works too.
- [ ] A big PDF from Drive (a whole songbook) imports with the progress counting, and a slow connection doesn't freeze the screen.
- [ ] A `.cho` file from Drive can be picked on its own and is saved unchanged.

**13a: Chords used**
- [ ] A song with many chords (10+) scrolls the strip sideways smoothly.
- [ ] After tapping a diagram and closing the pop-up, the pedal's first press turns the page.
- [ ] On ukulele (Settings → Instrument and tuning), the strip shows ukulele shapes.

**13g: Pedals**
- [ ] Teach your real pedal's buttons (if it sends something other than page or arrow keys), and check both directions in a text song and a PDF.
- [ ] Set Hold forward to auto-scroll and Hold back to previous song; in a setlist, short presses still turn the page quickly enough (they act when let go), and both holds work.

**14: Friendlier**
- [ ] 14a: In landscape, a long song's two columns fill the screen; tap the middle for the bars, and the first pedal press after opening turns to the next spread.
- [ ] 14b: In the editor, type with the real keyboard (word suggestions on), then Undo: it takes back a word or so at a time, not a letter.
- [ ] 14c: Give a PDF Song details; its scroll view fits the length, and the running order shows them.
- [ ] 14e: Rename a song you use in a setlist and move it to another folder; it keeps its transpose, star and place in the setlist, and the backup on the SD card has the new path.
- [ ] 14g: The first song you open shows the tip once; **How to use** opens from it and from the ? in Settings.

## Moving your binder over

- [ ] Pick a folder structure on the SD card, e.g. `Music/Chords/` and `Music/Sheet/`, or by artist.
- [ ] Name files consistently, e.g. `Song Title - Artist.pdf`. Even before Phase 6, this makes search work well.
- [ ] Export Guitar Pro tabs to PDF from your computer, with page proportions close to the tablet (landscape often works best on a 10" screen).
- [ ] Copy files over USB (File transfer mode) or with `adb push`.
- [ ] Compress slow scanned PDFs on your PC before copying.

---

## Testing checklist (on the real tablet)

- [ ] Open a large scanned PDF: page turns feel instant after the first.
- [ ] Open a 4-page tab PDF and flip back and forth 20 times, watching for memory crashes.
- [ ] Rotate the screen in both viewers.
- [ ] Pair a Bluetooth pedal, or test pedal keys with a keyboard.
- [ ] Transpose a song through all 12 semitones and back.
- [ ] Add a few hundred files and confirm library startup stays fast.
- [ ] Kill the app mid-song and confirm it restores your position.
- [ ] Turn on **Developer Options → "Don't keep activities"** and confirm every screen restores its state.
- [ ] Watch the memory graph in Android Studio's **Profiler** while paging through PDFs. It should stay flat, not sawtooth or climb.
- [ ] Do all of the above on the **release** build.

---

## Biggest risks

| Risk | Mitigation |
|---|---|
| SAF performance and quirks | Cached index + `DocumentsContract` query approach |
| Chord alignment after wrap or transpose | Always render from the parsed structure; never edit rendered text |
| Memory on a 2 GB device | Fixed pool of screen-sized bitmaps, region-only zoom rendering, `onTrimMemory` handling |
| Slow CPU (page render / startup lag) | Forward-biased prefetch, cached search index, no Activity recreation on rotation, release builds |
| Chord-name variety in real songs | Expect a few rounds of normalizer tuning against your own library |
