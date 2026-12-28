import {
  HOTKEY_ACTIONS,
  MENU_ITEMS,
  SHAPES,
  SIDES,
  WIDGET_KINDS,
  type AppState,
  type Bookmark,
  type Counter,
  type HotkeyAction,
  type Lang,
  type Note,
  type Notebook,
  type NoteElement,
  type Point,
  type Repeat,
  type Settings,
  type Timer,
  type TodoList,
  type Trashed,
  type Widget
} from './types'
import { isWebUrl } from './web'

export const DEFAULT_HOTKEYS: Record<HotkeyAction, string> = {
  toggle: 'Control+Alt+G',
  captureRegion: 'Control+Alt+S',
  captureInstant: 'Control+Alt+D',
  newNote: 'Control+Alt+N',
  togglePins: 'Control+Alt+H',
  counterUp: 'Control+Alt+C',
  timer: 'Control+Alt+T'
}

/** The interface sizes on offer. */
export const SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5]

export const IMAGE_FILE = /^[0-9a-f-]{36}\.png$/

export function defaultSettings(lang: Lang): Settings {
  return {
    lang,
    theme: 'secretary-dark',
    overrides: { base: '', content: '', primary: '', radius: null },
    font: 'sans',
    scale: 1,
    panelOpacity: 0.95,
    solidText: true,
    dim: 0.35,
    dock: 'bottom',
    hiddenItems: [],
    display: 'cursor',
    clickablePins: false,
    followGame: true,
    openAtLogin: false,
    gpu: false,
    volume: 0.5,
    hotkeys: { ...DEFAULT_HOTKEYS },
    welcomed: false,
    toldWhereNotesGo: false
  }
}

export function defaultState(lang: Lang): AppState {
  return {
    version: 1,
    notebooks: [],
    currentNotebookId: '',
    notes: [],
    todoLists: [],
    timers: [],
    counters: [],
    bookmarks: [],
    webUrl: '',
    trash: [],
    widgets: [],
    settings: defaultSettings(lang)
  }
}

type Raw = Record<string, unknown>

const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const num = (v: unknown, fallback: number, min = -1e6, max = 1e6): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
const time = (v: unknown): number => num(v, 0, 0, Number.MAX_SAFE_INTEGER)
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback

export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const color = (v: unknown): string => (isHexColor(v) ? v : '')

export function normalizeOverrides(value: unknown): Settings['overrides'] {
  const o = obj(value)
  return {
    base: color(o.base),
    content: color(o.content),
    primary: color(o.primary),
    radius: typeof o.radius === 'number' ? num(o.radius, 8, 0, 32) : null
  }
}

export function normalizeSettings(value: unknown, lang: Lang): Settings {
  const s = obj(value)
  const d = defaultSettings(lang)
  const keys = obj(s.hotkeys)
  const hotkeys = { ...d.hotkeys }
  const chosen = new Set(HOTKEY_ACTIONS.map((action) => keys[action]))
  for (const action of HOTKEY_ACTIONS) {
    // The default of an action that is new in this version gives way to what the user chose before.
    hotkeys[action] = str(keys[action], chosen.has(d.hotkeys[action]) ? '' : d.hotkeys[action])
  }
  return {
    lang: oneOf(s.lang, ['ja', 'en'], d.lang),
    theme: /^[a-z0-9-]+$/.test(str(s.theme)) ? str(s.theme) : d.theme,
    overrides: normalizeOverrides(s.overrides),
    font: str(s.font).slice(0, 100) || d.font,
    scale: SCALES.reduce((a, b) => (Math.abs(b - num(s.scale, d.scale)) < Math.abs(a - num(s.scale, d.scale)) ? b : a)),
    solidText: bool(s.solidText, d.solidText),
    panelOpacity: num(s.panelOpacity, d.panelOpacity, 0.4, 1),
    dim: num(s.dim, d.dim, 0, 0.8),
    dock: oneOf(s.dock, SIDES, d.dock),
    hiddenItems: MENU_ITEMS.filter((item) => arr(s.hiddenItems).includes(item)),
    display: oneOf(s.display, ['cursor', 'primary'], d.display),
    clickablePins: bool(s.clickablePins, d.clickablePins),
    followGame: bool(s.followGame, d.followGame),
    openAtLogin: bool(s.openAtLogin, d.openAtLogin),
    gpu: bool(s.gpu, d.gpu),
    volume: num(s.volume, d.volume, 0, 1),
    hotkeys,
    welcomed: bool(s.welcomed, d.welcomed),
    toldWhereNotesGo: bool(s.toldWhereNotesGo, d.toldWhereNotesGo)
  }
}

function normalizeElement(value: unknown): NoteElement | null {
  const e = obj(value)
  const id = str(e.id)
  if (!id) return null
  if (e.type === 'stroke') {
    const points = arr(e.points)
      .filter((p): p is number[] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map((p): Point => [p[0], p[1], num(p[2], 0.5, 0, 1)])
    if (!points.length) return null
    return {
      id,
      type: 'stroke',
      tool: oneOf(e.tool, ['pen', 'marker'], 'pen'),
      color: color(e.color) || '#ff5c5c',
      size: num(e.size, 4, 1, 80),
      pressure: bool(e.pressure, false),
      points
    }
  }
  if (e.type === 'shape') {
    const corner = (v: unknown): [number, number] => [num(arr(v)[0], 0), num(arr(v)[1], 0)]
    const style = { color: color(e.color) || '#ff5c5c', size: num(e.size, 4, 1, 80) }
    return { id, type: 'shape', shape: oneOf(e.shape, SHAPES, 'arrow'), ...style, from: corner(e.from), to: corner(e.to) }
  }
  const x = num(e.x, 0)
  const y = num(e.y, 0)
  if (e.type === 'image') {
    if (!IMAGE_FILE.test(str(e.file))) return null
    return { id, type: 'image', file: str(e.file), x, y, w: num(e.w, 300, 1), h: num(e.h, 200, 1) }
  }
  if (e.type === 'text') {
    return { id, type: 'text', text: str(e.text), x, y, w: num(e.w, 0, 0), size: num(e.size, 15, 8, 96), color: color(e.color) }
  }
  return null
}

function normalizeRepeat(value: unknown): Repeat | null {
  const r = obj(value)
  if (r.every !== 'day' && r.every !== 'week') return null
  return { every: r.every, hour: Math.round(num(r.hour, 5, 0, 23)), day: Math.round(num(r.day, 1, 0, 6)) }
}

/** Accepts anything read from disk and returns a state the app can safely use. */
export function normalizeState(value: unknown, lang: Lang): AppState {
  const s = obj(value)
  const notebooks = arr(s.notebooks)
    .map(obj)
    .filter((b) => str(b.id))
    .map(
      (b): Notebook => ({
        id: str(b.id),
        name: str(b.name),
        games: arr(b.games).filter((g) => typeof g === 'string')
      })
    )
  // Anything in a notebook that no longer exists moves to the shared one, so it stays reachable.
  const notebook = (id: unknown): string => (notebooks.some((b) => b.id === id) ? str(id) : '')
  const toNote = (value: unknown): Note | null => {
    const n = obj(value)
    if (!str(n.id)) return null
    const elements = arr(n.elements)
      .map(normalizeElement)
      .filter((e) => e !== null)
    return { id: str(n.id), notebookId: notebook(n.notebookId), title: str(n.title), elements, updatedAt: time(n.updatedAt) }
  }
  const toList = (value: unknown): TodoList | null => {
    const l = obj(value)
    if (!str(l.id)) return null
    return {
      id: str(l.id),
      notebookId: notebook(l.notebookId),
      title: str(l.title),
      items: arr(l.items)
        .map(obj)
        .filter((i) => str(i.id))
        .map((i) => ({ id: str(i.id), text: str(i.text), done: bool(i.done, false) })),
      updatedAt: time(l.updatedAt),
      repeat: normalizeRepeat(l.repeat),
      resetAt: time(l.resetAt)
    }
  }
  const toCounter = (value: unknown): Counter | null => {
    const c = obj(value)
    if (!str(c.id)) return null
    return {
      id: str(c.id),
      notebookId: notebook(c.notebookId),
      name: str(c.name),
      value: Math.round(num(c.value, 0, -1e9, 1e9)),
      target: Math.round(num(c.target, 0, 0, 1e9))
    }
  }
  const notes = arr(s.notes)
    .map(toNote)
    .filter((n) => n !== null)
  const todoLists = arr(s.todoLists)
    .map(toList)
    .filter((l) => l !== null)
  const trash = arr(s.trash)
    .map(obj)
    .map((x): Trashed | null => {
      const d = obj(x.document)
      const note = d.kind === 'note' ? toNote(d.note) : null
      const list = d.kind === 'todo' ? toList(d.list) : null
      const counter = d.kind === 'counter' ? toCounter(d.counter) : null
      const document = note ? ({ kind: 'note', note } as const)
        : list ? ({ kind: 'todo', list } as const)
        : counter && ({ kind: 'counter', counter } as const)
      return document && { deletedAt: time(x.deletedAt), notebook: str(x.notebook), document }
    })
    .filter((x) => x !== null)
  const timers = arr(s.timers)
    .map(obj)
    .filter((x) => str(x.id))
    .map(
      (x): Timer => ({
        id: str(x.id),
        name: str(x.name),
        duration: num(x.duration, 0, 0, 360_000_000),
        startedAt: time(x.startedAt),
        elapsed: time(x.elapsed),
        repeat: bool(x.repeat, false)
      })
    )
  const counters = arr(s.counters)
    .map(toCounter)
    .filter((c) => c !== null)
  const bookmarks = arr(s.bookmarks)
    .map(obj)
    .filter((b) => str(b.id) && isWebUrl(b.url))
    .map((b): Bookmark => ({ id: str(b.id), notebookId: notebook(b.notebookId), title: str(b.title), url: str(b.url) }))
  const known = new Set([...notes, ...todoLists].map((d) => d.id))
  const widgets = arr(s.widgets)
    .map(obj)
    .filter((w) => str(w.id) && (['calc', 'timer', 'counter', 'web'].includes(str(w.kind)) || known.has(str(w.refId))))
    .map(
      (w): Widget => ({
        id: str(w.id),
        kind: oneOf(w.kind, WIDGET_KINDS, 'note'),
        refId: str(w.refId),
        x: num(w.x, 80),
        y: num(w.y, 80),
        w: num(w.w, 360, 200),
        h: num(w.h, 320, 140),
        pinned: bool(w.pinned, false),
        opacity: num(w.opacity, 0.85, 0, 1)
      })
    )
  return {
    version: 1,
    notebooks,
    currentNotebookId: notebook(s.currentNotebookId),
    notes,
    todoLists,
    timers,
    counters,
    bookmarks,
    webUrl: isWebUrl(s.webUrl) ? s.webUrl : '',
    trash,
    widgets,
    settings: normalizeSettings(s.settings, lang)
  }
}

export function referencedImages(state: AppState): Set<string> {
  const deleted = state.trash.flatMap(({ document }) => (document.kind === 'note' ? [document.note] : []))
  return new Set([...state.notes, ...deleted].flatMap((n) => n.elements.flatMap((e) => (e.type === 'image' ? [e.file] : []))))
}
