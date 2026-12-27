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

export type NoteElement = StrokeElement | ImageElement | TextElement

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
}

export type WidgetKind = 'note' | 'todo' | 'calc'

export interface Widget {
  id: string
  kind: WidgetKind
  /** Note or to-do list id. Empty for the calculator. */
  refId: string
  x: number
  y: number
  w: number
  h: number
  pinned: boolean
  /** Opacity while pinned over the game, 0.2 to 1. */
  opacity: number
}

export const HOTKEY_ACTIONS = ['toggle', 'captureRegion', 'captureInstant', 'newNote', 'togglePins'] as const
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

export interface Settings {
  lang: Lang
  theme: string
  overrides: ThemeOverrides
  font: 'sans' | 'rounded' | 'serif' | 'mono'
  scale: number
  panelOpacity: number
  dim: number
  dock: Side
  display: 'cursor' | 'primary'
  clickablePins: boolean
  /** Follow the game in front to its notebook. */
  followGame: boolean
  openAtLogin: boolean
  hotkeys: Record<HotkeyAction, string>
  welcomed: boolean
}

export interface AppState {
  version: 1
  notebooks: Notebook[]
  currentNotebookId: string
  notes: Note[]
  todoLists: TodoList[]
  /** Open windows, back to front. */
  widgets: Widget[]
  settings: Settings
}

export interface Shot {
  id: string
  url: string
  width: number
  height: number
}

/** A rectangle in fractions (0 to 1) of the screenshot. */
export interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

export type OverlayEvent =
  | { type: 'mode'; mode: Mode; pinsVisible: boolean; token: number }
  | { type: 'shot'; shot: Shot }
  | { type: 'image'; image: ImageRef }
  | { type: 'newNote' }
  | { type: 'game'; game: Game }
  | { type: 'error'; code: 'capture' | 'save' }
  | { type: 'flush' }

export interface Bootstrap {
  state: AppState
  failedHotkeys: HotkeyAction[]
  version: string
  recovered: boolean
}

export interface GsApi {
  bootstrap(): Promise<Bootstrap>
  save(state: AppState): Promise<boolean>
  flushed(): void
  applySettings(settings: Settings): Promise<HotkeyAction[]>
  suspendHotkeys(suspended: boolean): void
  setMode(mode: Mode): void
  modeRendered(token: number, hasPins: boolean): void
  setClickThrough(through: boolean): void
  capture(): void
  cropShot(shotId: string, rect: CropRect): Promise<ImageRef | null>
  discardShot(): void
  saveImage(data: ArrayBuffer): Promise<ImageRef | null>
  openDataFolder(): void
  quit(): void
  onEvent(listener: (event: OverlayEvent) => void): () => void
}
