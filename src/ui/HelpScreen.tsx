import { Header } from './common'

const TOPICS: [string, string[]][] = [
  ['Finding songs', [
    'Search finds titles, artists, genres and lyrics. Type two or more chords (G C D) to find songs with that progression.',
    'Star a song to keep it at the top.',
    'The ⋮ by a song has its genres, Rename or move, Add to setlist and Delete.',
    'The sort button left of the song count lists songs by title, artist or newest.',
    'Import pastes a song copied from a web page, or brings in files, or a whole folder at once. After adding files to a chosen folder some other way, tap Rescan.',
  ]],
  ['Where your songs are', [
    'Songs are kept in this browser until you choose otherwise. Settings → Export all songs makes a .zip copy.',
    'On a computer with Chrome or Edge you can use a folder instead (Settings → Use a folder on this computer), such as the Android tablet\'s music folder copied over. The browser asks to open it again on each visit.',
    'The files are the same as the Android app\'s: .cho, .txt and .pdf songs, binderless-backup.json and my-shapes.json.',
  ]],
  ['Turning pages', [
    'Click or tap the right side of a song to go forward, the left side to go back, and the middle to show or hide the controls. Settings → Tap zones sets how wide the sides are.',
    'In page mode and in PDFs, a swipe turns the page too.',
    'A pedal or keyboard works as well: see Pedals.',
  ]],
  ['Chord songs', [
    'Pinch, Ctrl + mouse wheel, or Text size changes the size of the text (it is the same for every song).',
    'Key moves the song to another key. Capo keeps the chords you play and shows the key they sound in.',
    'Tap a chord, or one in the strip of shapes at the top, to see how to play it. Step through other shapes and star the ones you like: they become My shapes.',
    '▶ scrolls the song. Scroll speed is kept for each song, and a song with a {duration} scrolls to its end in that time. Tap the words Scroll speed to switch it to Start delay, the countdown before scrolling starts.',
    'Tap the value on Key, Capo, Text size or Scroll speed to pick or type one.',
    'View options (the sliders icon at the top) can hide chords, show simpler chords, turn pages instead of scrolling, and show two pages side by side in landscape.',
    'Share sends the song as a .txt chord sheet, or prints it (choose Save as PDF in the print dialog for a PDF).',
  ]],
  ['PDFs', [
    'Pinch or Ctrl + wheel to zoom; double-click or double-tap to go back to the whole page. While zoomed, forward first scrolls down the page.',
    'Page options (the sliders icon): Scroll pages continuously (one long strip, with auto-scroll), Half-page turns, Two pages in landscape, Dark pages and Crop margins (for bigger music).',
    'Song details, in the ⋮ menu, gives a PDF an artist, key, capo and length for the library and running orders. The length also sets its scroll speed.',
  ]],
  ['Setlists', [
    'The setlist button at the top of the library opens your setlists. Their ⋮ menu renames, duplicates or deletes one.',
    'Share on a setlist\'s page sends the running order as text, or prints it, for the band.',
    'A .setlist file from the Android app (Share → To another tablet) comes in with the import button on the setlists page, or on the Import page. It brings the songs, their settings and the running order; songs you already have are used as they are.',
    'Play goes through a setlist. The bar at the bottom shows the previous and next songs; tap the setlist\'s name between them to jump to any song.',
    'With a pedal, press forward twice at the end of a song to go on to the next one.',
  ]],
  ['Pedals', [
    'Page and arrow keys turn pages straight away. For any other button, open Settings → Pedals, tap Set and press it.',
    'Holding a button down can start or stop the scrolling, or go to the next or previous song in a setlist.',
    'Bluetooth page turners pair with the computer or tablet as a keyboard.',
  ]],
  ['Notes and details', [
    'Song note, in a song\'s ⋮ menu, is a reminder that shows at the top when the song opens; the first page turn puts it away.',
    'Notes made on words, chords or PDF spots in the Android app stay in the backup, and their general notes show here.',
  ]],
  ['Editing a song', [
    'Edit (the pencil) opens a chord song in the editor. Put the cursor in a chord to move it with the arrows; the buttons add chords, sections, comments, bars and repeats. Convert turns chords written above the lyrics into ChordPro.',
    'Undo and Redo are at the top, next to Save (Ctrl+Z, Ctrl+Y and Ctrl+S work too).',
    'Preview shows the song as it will look.',
  ]],
  ['Your setup is backed up', [
    'Setlists, each song\'s settings and notes, stars, genres and your settings are copied to binderless-backup.json in your music folder a few seconds after each change. Your saved chord shapes are in my-shapes.json there.',
    'Choose the same folder (or import it, backup included) on another computer or browser and it all comes back. Settings → Download backup makes a copy you can keep anywhere.',
  ]],
  ['Offline and full screen', [
    'Once opened, the app works without a connection, so it is ready at a gig with no Wi-Fi. Install it (the browser\'s Install or Add to Home screen) to open it like an app.',
    'The full-screen button in a song hides the browser\'s bars, and the screen stays on while a song is open.',
  ]],
]

export function HelpScreen() {
  return (
    <div className="screen">
      <Header title="How to use" />
      <div className="screen-body">
        {TOPICS.map(([title, items]) => (
          <div key={title} className="card help-card">
            <h2>{title}</h2>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {items.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}
