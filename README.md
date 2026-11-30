# Binderless Tabs (web)

The web version of the Binderless Tabs Android app: a library of ChordPro (`.cho`), text (`.txt`) and PDF songs, with transposing, chord diagrams for any instrument, auto-scroll, pedal page turns and setlists. It is a static site (TypeScript, React, Vite), and every song stays on the device.

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests (ported from the Android app's)
npm run build    # static site in dist/
```

- **Where songs live:** the browser's own storage by default (Import adds songs; Settings exports them as a .zip). In desktop Chrome or Edge, Settings can use a folder on the computer instead, such as a copy of the tablet's music folder.
- **Installing:** it's a PWA that works offline. On iPhone or iPad, open the site in Safari, tap Share, then Add to Home Screen (the library shows this hint once). On Android or desktop Chrome/Edge, use the browser's Install option.
- **Same files as the Android app:** `binderless-backup.json` (setlists, song settings, stars, settings) and `my-shapes.json` sit at the top of the music folder and are read and written the same way, so a folder moves between the two.
- **Plans:** `docs/PLAN.md` (this port, phase by phase) and `docs/ANDROID_PLAN.md` (how each feature behaves on Android).

Code layout: `src/chordpro` and `src/chords` are the pure logic ported from Kotlin, with tests beside them; `src/data` holds storage, settings, setlists and backup; `src/ui` holds the screens.

## License

Copyright (c) 2026 Miles Noble. All rights reserved. See `LICENSE`.
