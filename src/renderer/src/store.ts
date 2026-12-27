import { create } from 'zustand'
import { defaultState } from '../../shared/state'
import type {
  AppState,
  HotkeyAction,
  ImageRef,
  Mode,
  Note,
  NoteElement,
  Settings,
  Shot,
  StrokeElement,
  TodoItem,
  TodoList,
  Widget,
  WidgetKind
} from '../../shared/types'
import type { Key } from './i18n'

export type Tool = 'select' | 'text' | 'pen' | 'marker' | 'eraser'
export type Panel = 'library' | 'settings' | null

export interface Toast {
  id: string
  key: Key
  values?: Record<string, string>
  error?: boolean
  action?: { key: Key; run: () => void }
}

interface History {
  undo: NoteElement[][]
  redo: NoteElement[][]
}

interface AppStore {
  data: AppState
  mode: Mode
  pinsVisible: boolean
  panel: Panel
  shot: Shot | null
  toasts: Toast[]
  failedHotkeys: HotkeyAction[]
  tool: Tool
  /** Text and drawing keep separate colors. An empty text color follows the theme. */
  textColor: string
  penColor: string
  sizeIndex: number
  history: Record<string, History>
  /** The note that screenshots go to by default. */
  currentNoteId: string
  /** A text element that should take the keyboard as soon as it appears. */
  focusTextId: string
}

export const useApp = create<AppStore>(() => ({
  data: defaultState('ja'),
  mode: 'passive',
  pinsVisible: true,
  panel: null,
  shot: null,
  toasts: [],
  failedHotkeys: [],
  tool: 'text',
  textColor: '',
  penColor: '#ff5c5c',
  sizeIndex: 1,
  history: {},
  currentNoteId: '',
  focusTextId: ''
}))

const { getState: get, setState: set } = useApp
export const newId = (): string => crypto.randomUUID()

function setData(patch: Partial<AppState>): void {
  set((s) => ({ data: { ...s.data, ...patch } }))
}

// ---- Toasts ---------------------------------------------------------------

export function toast(key: Key, options: Omit<Toast, 'id' | 'key'> = {}): void {
  const id = newId()
  set((s) => ({ toasts: [...s.toasts.slice(-2), { id, key, ...options }] }))
  setTimeout(() => dismissToast(id), options.action || options.error ? 8000 : 2500)
}

export function dismissToast(id: string): void {
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

// ---- Windows --------------------------------------------------------------

const WIDGET_SIZE: Record<WidgetKind, [number, number]> = { note: [510, 440], todo: [320, 380], calc: [300, 460] }

/** Finds the place nearest the center that covers the least of the windows already open. */
function freeSpot(w: number, h: number, widgets: Widget[]): [number, number] {
  const gap = 12
  const maxX = Math.max(gap, innerWidth - w - gap)
  // Keep clear of the toolbar where the screen is tall enough.
  const maxY = Math.max(gap, innerHeight - h - 90)
  const clampTo = (n: number, max: number): number => Math.round(Math.min(max, Math.max(gap, n)))
  const centerX = clampTo((innerWidth - w) / 2, maxX)
  const centerY = clampTo((innerHeight - h) / 2 - 40, maxY)
  const xs = [centerX, gap, maxX, ...widgets.flatMap((o) => [o.x + o.w + gap, o.x - w - gap])]
  const ys = [centerY, gap, maxY, ...widgets.flatMap((o) => [o.y, o.y + o.h + gap, o.y - h - gap])]
  let best: [number, number] = [centerX, centerY]
  let bestCost = Infinity
  for (const x of xs.map((n) => clampTo(n, maxX))) {
    for (const y of ys.map((n) => clampTo(n, maxY))) {
      const covered = widgets.reduce((sum, o) => {
        const overlapX = Math.max(0, Math.min(x + w, o.x + o.w) - Math.max(x, o.x))
        const overlapY = Math.max(0, Math.min(y + h, o.y + o.h) - Math.max(y, o.y))
        return sum + overlapX * overlapY
      }, 0)
      const cost = covered * 10 + Math.hypot(x - centerX, y - centerY)
      if (cost < bestCost) {
        bestCost = cost
        best = [x, y]
      }
    }
  }
  return best
}

export function openWidget(kind: WidgetKind, refId = ''): void {
  const { widgets, settings } = get().data
  const existing = widgets.find((w) => w.kind === kind && w.refId === refId)
  if (existing) {
    focusWidget(existing.id)
    return
  }
  const [w, h] = WIDGET_SIZE[kind].map((n) => Math.round(n * settings.scale))
  const [x, y] = freeSpot(w, h, widgets)
  const widget: Widget = { id: newId(), kind, refId, x, y, w, h, pinned: false, opacity: 0.85 }
  setData({ widgets: [...widgets, widget] })
  if (kind === 'note') set({ currentNoteId: refId })
}

export function updateWidget(id: string, patch: Partial<Widget>): void {
  setData({ widgets: get().data.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)) })
}

export function focusWidget(id: string): void {
  const { widgets } = get().data
  const widget = widgets.find((w) => w.id === id)
  if (!widget) return
  if (widget.kind === 'note' && get().currentNoteId !== widget.refId) set({ currentNoteId: widget.refId })
  if (widgets.at(-1) !== widget) setData({ widgets: [...widgets.filter((w) => w !== widget), widget] })
}

export function closeWidget(id: string): void {
  setData({ widgets: get().data.widgets.filter((w) => w.id !== id) })
}

// ---- Notes ----------------------------------------------------------------

export function noteTitle(note: Note): string {
  if (note.title.trim()) return note.title.trim()
  const text = note.elements.find((e) => e.type === 'text' && e.text.trim())
  return text?.type === 'text' ? text.text.trim().split('\n')[0].slice(0, 40) : ''
}

export function createNote(options: { typing: boolean } = { typing: true }): string {
  const id = newId()
  const elements: NoteElement[] = []
  if (options.typing) {
    const text = newText(12, 10, 1)
    elements.push(text)
    set({ tool: 'text', focusTextId: text.id })
  }
  setData({ notes: [...get().data.notes, { id, title: '', elements, updatedAt: Date.now() }] })
  openWidget('note', id)
  return id
}

export const TEXT_SIZES = [13, 15, 22]
export const PEN_SIZES = [3, 5, 9]

export function newText(x: number, y: number, sizeIndex = get().sizeIndex): Extract<NoteElement, { type: 'text' }> {
  return { id: newId(), type: 'text', text: '', x, y, w: 0, size: TEXT_SIZES[sizeIndex], color: get().textColor }
}

export function updateNote(id: string, patch: Partial<Note>): void {
  setData({ notes: get().data.notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)) })
}

const elementsOf = (noteId: string): NoteElement[] => get().data.notes.find((n) => n.id === noteId)?.elements ?? []

/** Remembers the current drawing so that the next change can be undone. */
export function checkpoint(noteId: string, elements = elementsOf(noteId)): void {
  set((s) => ({
    history: { ...s.history, [noteId]: { undo: [...(s.history[noteId]?.undo ?? []).slice(-99), elements], redo: [] } }
  }))
}

export function setElements(noteId: string, change: (elements: NoteElement[]) => NoteElement[]): void {
  updateNote(noteId, { elements: change(elementsOf(noteId)) })
}

export function undoRedo(noteId: string, direction: 'undo' | 'redo'): void {
  const history = get().history[noteId]
  const target = history?.[direction].at(-1)
  if (!history || !target) return
  const other = direction === 'undo' ? 'redo' : 'undo'
  const next = {
    ...history,
    [direction]: history[direction].slice(0, -1),
    [other]: [...history[other], elementsOf(noteId)]
  }
  set((s) => ({ history: { ...s.history, [noteId]: next } }))
  setElements(noteId, () => target)
}

const extents = new WeakMap<StrokeElement, [number, number]>()

/** The right and bottom edge of a stroke. Remembered, since a page can hold tens of thousands of points. */
export function strokeExtent(stroke: StrokeElement): [number, number] {
  let extent = extents.get(stroke)
  if (!extent) {
    extent = [0, 0]
    for (const [x, y] of stroke.points) {
      extent[0] = Math.max(extent[0], x + stroke.size)
      extent[1] = Math.max(extent[1], y + stroke.size)
    }
    extents.set(stroke, extent)
  }
  return extent
}

export function contentBottom(elements: NoteElement[]): number {
  return elements.reduce((bottom, e) => {
    if (e.type === 'image') return Math.max(bottom, e.y + e.h)
    if (e.type === 'stroke') return Math.max(bottom, strokeExtent(e)[1])
    if (!e.text.trim()) return bottom
    const drawn = document.querySelector<HTMLElement>(`[data-text="${e.id}"]`)?.offsetHeight
    return Math.max(bottom, e.y + (drawn ?? e.text.split('\n').length * e.size * 1.55))
  }, 0)
}

/** Adds an image to the note, or to a new one when `noteId` is empty. */
export function addImage(image: ImageRef, noteId: string, at?: { x: number; y: number }): string {
  const id = get().data.notes.some((n) => n.id === noteId) ? noteId : createNote({ typing: false })
  openWidget('note', id)
  const widget = get().data.widgets.find((w) => w.refId === id)
  const width = Math.min(image.width, Math.max(160, (widget?.w ?? 510) - 44))
  checkpoint(id)
  setElements(id, (elements) => {
    const kept = elements.filter((e) => e.type !== 'text' || e.text.trim())
    const element: NoteElement = {
      id: newId(),
      type: 'image',
      file: image.file,
      x: at?.x ?? 12,
      y: at?.y ?? Math.round(contentBottom(kept) + 12),
      w: width,
      h: Math.round((image.height / image.width) * width)
    }
    return [...kept, element]
  })
  return id
}

// ---- To-do lists ----------------------------------------------------------

export function createTodoList(): void {
  const id = newId()
  setData({ todoLists: [...get().data.todoLists, { id, title: '', items: [], updatedAt: Date.now() }] })
  openWidget('todo', id)
}

/** The toolbar button: show the most recent list, or start the first one. */
export function openTodo(): void {
  const recent = [...get().data.todoLists].sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (recent) openWidget('todo', recent.id)
  else createTodoList()
}

export function updateTodoList(id: string, patch: Partial<TodoList>): void {
  setData({
    todoLists: get().data.todoLists.map((l) => (l.id === id ? { ...l, ...patch, updatedAt: Date.now() } : l))
  })
}

export function setItems(listId: string, change: (items: TodoItem[]) => TodoItem[]): void {
  const list = get().data.todoLists.find((l) => l.id === listId)
  if (list) updateTodoList(listId, { items: change(list.items) })
}

// ---- Deleting -------------------------------------------------------------

export function deleteDocument(kind: 'note' | 'todo', id: string, name: string): void {
  const { notes, todoLists, widgets } = get().data
  const note = notes.find((n) => n.id === id)
  const list = todoLists.find((l) => l.id === id)
  const open = widgets.filter((w) => w.refId === id)
  setData({
    notes: notes.filter((n) => n !== note),
    todoLists: todoLists.filter((l) => l !== list),
    widgets: widgets.filter((w) => w.refId !== id)
  })
  toast('deleted', {
    values: { name },
    action: {
      key: 'undo',
      run: () => {
        const now = get().data
        setData({
          notes: kind === 'note' && note ? [...now.notes, note] : now.notes,
          todoLists: kind === 'todo' && list ? [...now.todoLists, list] : now.todoLists,
          widgets: [...now.widgets, ...open]
        })
      }
    }
  })
}

// ---- Settings -------------------------------------------------------------

export function updateSettings(patch: Partial<Settings>): void {
  const settings = { ...get().data.settings, ...patch }
  setData({ settings })
  void window.gs.applySettings(settings).then((failedHotkeys) => set({ failedHotkeys }))
}

// ---- Saving ---------------------------------------------------------------

let timer: ReturnType<typeof setTimeout> | undefined
let failed = false

export async function saveNow(): Promise<void> {
  clearTimeout(timer)
  timer = undefined
  const ok = await window.gs.save(get().data)
  if (!ok && !failed) toast('errorSave', { error: true })
  failed = !ok
}

export function startSaving(): void {
  useApp.subscribe((s, before) => {
    if (s.data === before.data) return
    clearTimeout(timer)
    timer = setTimeout(() => void saveNow(), 400)
  })
}
