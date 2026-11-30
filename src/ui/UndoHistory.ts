/**
 * Undo and redo for the editor's song text. Each step is the whole text before a change, with
 * the cursor, so undoing puts back exactly what was there. Typing is grouped into one step until
 * a pause, a new line or a bigger change (a paste, convert, chord tool); those are steps of their own.
 */
export interface UndoState {
  readonly text: string
  readonly selectionStart: number
  readonly selectionEnd: number
}

export const UNDO_LIMIT = 200
export const GROUP_MS = 1500
/** Changes up to this many characters (replaced or inserted) count as typing. */
export const TYPING_CHARS = 40

export class UndoHistory {
  private undoStack: UndoState[] = []
  private redoStack: UndoState[] = []
  private typing = false
  private lastChangeAt = 0
  private readonly limit: number
  private readonly groupMs: number

  constructor(limit = UNDO_LIMIT, groupMs = GROUP_MS) {
    this.limit = limit
    this.groupMs = groupMs
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  /** Call before the text changes. [small] is a typing-sized change; [before] gives the text as it is now. */
  beforeChange(small: boolean, now: number, before: () => UndoState): void {
    const joins = this.typing && small && now - this.lastChangeAt < this.groupMs
    if (!joins) {
      this.undoStack.push(before())
      while (this.undoStack.length > this.limit) this.undoStack.shift()
    }
    this.redoStack = []
    this.typing = small
    this.lastChangeAt = now
  }

  /** The next change starts a new step, e.g. after a new line or when the cursor moves away. */
  breakTyping(): void {
    this.typing = false
  }

  undo(current: UndoState): UndoState | null {
    const s = this.undoStack.pop()
    if (!s) return null
    this.redoStack.push(current)
    this.typing = false
    return s
  }

  redo(current: UndoState): UndoState | null {
    const s = this.redoStack.pop()
    if (!s) return null
    this.undoStack.push(current)
    this.typing = false
    return s
  }

  clear(): void {
    this.undoStack = []
    this.redoStack = []
    this.typing = false
  }
}
