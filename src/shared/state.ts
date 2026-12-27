import {
  HOTKEY_ACTIONS,
  type AppState,
  type HotkeyAction,
  type Lang,
  type Note,
  type Notebook,
  type NoteElement,
  type Point,
  type Settings,
  type TodoList,
  type Widget
} from './types'

export const DEFAULT_HOTKEYS: Record<HotkeyAction, string> = {
  toggle: 'Control+Alt+G',
  captureRegion: 'Control+Alt+S',
  captureInstant: 'Control+Alt+D',
  newNote: 'Control+Alt+N',
  togglePins: 'Control+Alt+H'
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
    dim: 0.35,
    dock: 'bottom',
    display: 'cursor',
    clickablePins: false,
    followGame: true,
    openAtLogin: false,
    hotkeys: { ...DEFAULT_HOTKEYS },
    welcomed: false
  }
}

export function defaultState(lang: Lang): AppState {
  return { version: 1, notebooks: [], currentNotebookId: '', notes: [], todoLists: [], widgets: [], settings: defaultSettings(lang) }
}

type Raw = Record<string, unknown>

const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const num = (v: unknown, fallback: number, min = -1e6, max = 1e6): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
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
  for (const action of HOTKEY_ACTIONS) hotkeys[action] = str(keys[action], d.hotkeys[action])
  return {
    lang: oneOf(s.lang, ['ja', 'en'], d.lang),
    theme: /^[a-z0-9-]+$/.test(str(s.theme)) ? str(s.theme) : d.theme,
    overrides: normalizeOverrides(s.overrides),
    font: oneOf(s.font, ['sans', 'rounded', 'serif', 'mono'], d.font),
    scale: SCALES.reduce((a, b) => (Math.abs(b - num(s.scale, d.scale)) < Math.abs(a - num(s.scale, d.scale)) ? b : a)),
    panelOpacity: num(s.panelOpacity, d.panelOpacity, 0.4, 1),
    dim: num(s.dim, d.dim, 0, 0.8),
    dock: oneOf(s.dock, ['bottom', 'top'], d.dock),
    display: oneOf(s.display, ['cursor', 'primary'], d.display),
    clickablePins: bool(s.clickablePins, d.clickablePins),
    followGame: bool(s.followGame, d.followGame),
    openAtLogin: bool(s.openAtLogin, d.openAtLogin),
    hotkeys,
    welcomed: bool(s.welcomed, d.welcomed)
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
  const x = num(e.x, 0)
  const y = num(e.y, 0)
  if (e.type === 'image') {
    if (!IMAGE_FILE.test(str(e.file))) return null
    return { id, type: 'image', file: str(e.file), x, y, w: num(e.w, 300, 8), h: num(e.h, 200, 8) }
  }
  if (e.type === 'text') {
    return { id, type: 'text', text: str(e.text), x, y, w: num(e.w, 0, 0), size: num(e.size, 15, 8, 96), color: color(e.color) }
  }
  return null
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
  const notes = arr(s.notes)
    .map(obj)
    .filter((n) => str(n.id))
    .map(
      (n): Note => ({
        id: str(n.id),
        notebookId: notebook(n.notebookId),
        title: str(n.title),
        elements: arr(n.elements)
          .map(normalizeElement)
          .filter((e) => e !== null),
        updatedAt: num(n.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER)
      })
    )
  const todoLists = arr(s.todoLists)
    .map(obj)
    .filter((l) => str(l.id))
    .map(
      (l): TodoList => ({
        id: str(l.id),
        notebookId: notebook(l.notebookId),
        title: str(l.title),
        items: arr(l.items)
          .map(obj)
          .filter((i) => str(i.id))
          .map((i) => ({ id: str(i.id), text: str(i.text), done: bool(i.done, false) })),
        updatedAt: num(l.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER)
      })
    )
  const known = new Set([...notes, ...todoLists].map((d) => d.id))
  const widgets = arr(s.widgets)
    .map(obj)
    .filter((w) => str(w.id) && (w.kind === 'calc' || known.has(str(w.refId))))
    .map(
      (w): Widget => ({
        id: str(w.id),
        kind: oneOf(w.kind, ['note', 'todo', 'calc'], 'note'),
        refId: str(w.refId),
        x: num(w.x, 80),
        y: num(w.y, 80),
        w: num(w.w, 360, 200),
        h: num(w.h, 320, 140),
        pinned: bool(w.pinned, false),
        opacity: num(w.opacity, 0.85, 0.2, 1)
      })
    )
  return {
    version: 1,
    notebooks,
    currentNotebookId: notebook(s.currentNotebookId),
    notes,
    todoLists,
    widgets,
    settings: normalizeSettings(s.settings, lang)
  }
}

export function referencedImages(state: AppState): Set<string> {
  return new Set(state.notes.flatMap((n) => n.elements.flatMap((e) => (e.type === 'image' ? [e.file] : []))))
}
