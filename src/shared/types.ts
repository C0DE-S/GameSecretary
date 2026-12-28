export type Mode = 'active' | 'passive'
export type Lang = 'ja' | 'en'

export interface ImageRef {
  file: string
  width: number
  height: number
}

/** x, y, pressure */
export type Point = [number, number, number]

export interface StrokeElement {
  id: string
  type: 'stroke'
  tool: 'pen' | 'marker'
  color: string
  size: number
  /** True when the pointer reported real pressure (pen tablets). */
  pressure: boolean
  points: Point[]
}

export interface ImageElement {
  id: string
  type: 'image'
  file: string
  x: number
  y: number
  w: number
  h: number
}

export interface TextElement {
  id: string
  type: 'text'
  text: string
  x: number
  y: number
  /** 0 means "fill to the right edge of the note". */
  w: number
  size: number
  /** Empty string follows the theme's text color. */
  color: string
}

export const SHAPES = ['arrow', 'line', 'rect', 'ellipse'] as const
export type ShapeKind = (typeof SHAPES)[number]

/** Drawn from one point to another: the ends of a line, or opposite corners. */
export interface ShapeElement {
  id: string
  type: 'shape'
  shape: ShapeKind
  color: string
  size: number
  from: [number, number]
  to: [number, number]
}

export type NoteElement = StrokeElement | ShapeElement | ImageElement | TextElement

/** A bundle of notes and to-do lists, usually for one game. */
export interface Notebook {
  id: string
  name: string
  /** Keys of the games that switch to this notebook. See identifyGame. */
  games: string[]
}

export interface Game {
  key: string
  name: string
}

export interface Note {
  id: string
  /** Empty for the shared notebook, which is shown with every other one. */
  notebookId: string
  title: string
  elements: NoteElement[]
  updatedAt: number
}

export interface TodoItem {
  id: string
  text: string
  done: boolean
}

export interface TodoList {
  id: string
  notebookId: string
  title: string
  items: TodoItem[]
  updatedAt: number
  /** Unticks everything at a fixed time, for daily and weekly tasks. */
  repeat: Repeat | null
  /** When it last started over. */
  resetAt: number
}

export interface Repeat {
  every: 'day' | 'week'
  hour: number
  /** 0 is Sunday. Only for a weekly list. */
  day: number
}

export interface Timer {
  id: string
  name: string
  /** In milliseconds. 0 makes it a stopwatch. */
  duration: number
  /** 0 while it stands still. */
  startedAt: number
  /** What had passed before `startedAt`. */
  elapsed: number
  /** Starts again by itself. */
  repeat: boolean
}

export interface Counter {
  id: string
  notebookId: string
  name: string
  value: number
  /** 0 for none. */
  target: number
}

export const WIDGET_KINDS = ['note', 'todo', 'calc', 'timer', 'counter', 'web'] as const
export type WidgetKind = (typeof WIDGET_KINDS)[number]

export interface Widget {
  id: string
  kind: WidgetKind
  /** Note or to-do list id. Empty for the other kinds, which exist once. */
  refId: string
  x: number
  y: number
  w: number
  h: number
  pinned: boolean
  /** Opacity while pinned over the game, 0 to 1. */
  opacity: number
}

export const HOTKEY_ACTIONS = ['toggle', 'captureRegion', 'captureInstant', 'newNote', 'togglePins', 'counterUp', 'timer'] as const
export type HotkeyAction = (typeof HOTKEY_ACTIONS)[number]

export interface ThemeOverrides {
  base: string
  content: string
  primary: string
  /** Corner radius in px, or null to follow the theme. */
  radius: number | null
}

export const SIDES = ['bottom', 'top', 'left', 'right'] as const
export type Side = (typeof SIDES)[number]

/** What the menu can show between the notebook and the close button. */
export const MENU_ITEMS = ['note', 'todo', 'calc', 'timer', 'counter', 'web', 'capture', 'clock'] as const
export type MenuItem = (typeof MENU_ITEMS)[number]

export const FONT_STYLES = ['sans', 'rounded', 'serif', 'mono'] as const
export type FontStyle = (typeof FONT_STYLES)[number]

export interface Settings {
  lang: Lang
  theme: string
  overrides: ThemeOverrides
  /** One of FONT_STYLES, or the name of a font on this computer. */
  font: string
  scale: number
  panelOpacity: number
  dim: number
  /** Over the game, lets the background show through but keeps the text as it is. */
  solidText: boolean
  dock: Side
  hiddenItems: MenuItem[]
  display: 'cursor' | 'primary'
  clickablePins: boolean
  /** Follow the game in front to its notebook. */
  followGame: boolean
  openAtLogin: boolean
  /** Whether the graphics card draws the overlay, which can flicker above browsers. Read when the app starts. */
  gpu: boolean
  /** Loudness of the timer, 0 to 1. */
  volume: number
  hotkeys: Record<HotkeyAction, string>
  welcomed: boolean
  /** Whether closing a note has explained once where to find it again. */
  toldWhereNotesGo: boolean
}

/** Keeps the cookies of web pages apart from the overlay. */
export const WEB_PARTITION = 'persist:web'

export interface Bookmark {
  id: string
  notebookId: string
  title: string
  url: string
}

/** A deleted note, list or counter, kept for a while. */
export interface Trashed {
  deletedAt: number
  /** The notebook it was in, by name, since that may be gone as well. */
  notebook: string
  document: { kind: 'note'; note: Note } | { kind: 'todo'; list: TodoList } | { kind: 'counter'; counter: Counter }
}

export interface AppState {
  version: 1
  notebooks: Notebook[]
  currentNotebookId: string
  notes: Note[]
  todoLists: TodoList[]
  timers: Timer[]
  counters: Counter[]
  bookmarks: Bookmark[]
  /** The page in the browser, or empty for its start page. */
  webUrl: string
  trash: Trashed[]
  /** Open windows, back to front. */
  widgets: Widget[]
  settings: Settings
}

export interface Shot {
  id: string
  url: string
  width: number
  height: number
  /** Taken while the overlay was closed, so that is where giving up leads back to. */
  fromClosed: boolean
}

/** A rectangle in fractions (0 to 1) of the screenshot. */
export interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

export type OverlayEvent =
  | { type: 'mode'; mode: Mode; pinsVisible: boolean; token: number; playedMs: number }
  | { type: 'shot'; shot: Shot }
  | { type: 'image'; image: ImageRef }
  | { type: 'newNote' }
  | { type: 'togglePins' }
  | { type: 'counterUp' }
  | { type: 'timer' }
  | { type: 'ring'; id: string }
  | { type: 'game'; game: Game }
  | { type: 'error'; code: 'capture' | 'save' }
  | { type: 'webEscape' }
  | { type: 'webDownload' }
  | { type: 'flush' }

export interface Bootstrap {
  state: AppState
  failedHotkeys: HotkeyAction[]
  version: string
  recovered: boolean
  /** True right after the data was replaced by a backup. */
  restored: boolean
}

export interface GsApi {
  bootstrap(): Promise<Bootstrap>
  save(state: AppState): Promise<boolean>
  flushed(): void
  applySettings(settings: Settings): Promise<HotkeyAction[]>
  suspendHotkeys(suspended: boolean): void
  setMode(mode: Mode): void
  /** Shows or hides everything pinned. Done once the closed overlay looks that way. */
  setPinsVisible(visible: boolean): Promise<void>
  /** Shows a message over the game for a moment. */
  showBriefly(ms: number): void
  modeRendered(token: number, hasPins: boolean): void
  setClickThrough(through: boolean): void
  capture(): void
  cropShot(shotId: string, rect: CropRect): Promise<ImageRef | null>
  discardShot(): void
  saveImage(data: ArrayBuffer): Promise<ImageRef | null>
  readImage(file: string): Promise<ArrayBuffer | null>
  openDataFolder(): void
  /** Stops or continues the web pages, for the time they are out of sight. */
  restPages(rest: boolean): void
  /** To be awaited before leaving a web page. */
  endStuckPages(): Promise<void>
  openExternal(url: string): void
  /** Forgets cookies and other traces of web pages. */
  clearWebData(): Promise<void>
  /** Null when the user cancels. */
  exportData(): Promise<boolean | null>
  importData(): Promise<boolean | null>
  /** Names of the automatic backups, newest first. */
  listBackups(): Promise<string[]>
  restoreBackup(name: string): Promise<boolean>
  quit(): void
  restart(): void
  onEvent(listener: (event: OverlayEvent) => void): () => void
}
