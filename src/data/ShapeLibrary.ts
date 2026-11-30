import { MyShapes } from '../chords/MyShapes'
import { Observable } from './Observable'
import { SHAPES_FILE, SongStore } from './SongStore'

const LOCAL_KEY = 'binderless.myShapes'

/**
 * The player's saved chord shapes, my-shapes.json at the top of the music folder, with a copy
 * in browser storage. Whichever copy is newer wins on load, and both are brought up to date.
 * If loading fails nothing is saved, so a good file is never overwritten.
 */
class ShapeLibraryStore extends Observable {
  shapes = new MyShapes()
  private loadedOk = false

  async load(): Promise<void> {
    this.loadedOk = false
    let local: MyShapes | null = null
    let folder: MyShapes | null = null
    try {
      const raw = localStorage.getItem(LOCAL_KEY)
      if (raw) local = MyShapes.fromJson(raw)
      if (SongStore.state.status === 'ready' && (await SongStore.exists(SHAPES_FILE))) {
        folder = MyShapes.fromJson(await SongStore.readText(SHAPES_FILE))
      }
    } catch (e) {
      console.warn(`Can't read ${SHAPES_FILE}`, e)
      return
    }
    this.shapes = [local, folder].filter((s): s is MyShapes => s != null).sort((a, b) => b.updated - a.updated)[0] ?? new MyShapes()
    this.loadedOk = true
    if (local?.updated !== this.shapes.updated || folder?.updated !== this.shapes.updated) await this.save()
    this.notify()
  }

  /** Writes both copies; call after changing [shapes]. */
  async save(): Promise<void> {
    this.notify()
    if (!this.loadedOk) return
    const json = this.shapes.toJson()
    localStorage.setItem(LOCAL_KEY, json)
    if (SongStore.state.status === 'ready' && !this.shapes.isEmpty) {
      try {
        await SongStore.write(SHAPES_FILE, json)
      } catch (e) {
        console.warn(`Can't write ${SHAPES_FILE}`, e)
      }
    }
  }
}

export const ShapeLibrary = new ShapeLibraryStore()
