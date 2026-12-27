import { create } from 'zustand'
import { defaultState } from '../../shared/state'
import type {
  AppState,
  Game,
  HotkeyAction,
  ImageRef,
  Mode,
  Note,
  Notebook,
  NoteElement,
  Settings,
  Shot,
  Side,
  StrokeElement,
  TodoItem,
  TodoList,
  Widget,
  WidgetKind
} from '../../shared/types'
import type { Key } from './i18n'

export type Tool = 'select' | 'text' | 'pen' | 'marker' | 'eraser'
export type Panel = 'notebooks' | 'settings' | null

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
  /** The game in front, as far as it is known. */
  game: Game | null
  /** A notebook for a game seen for the first time. It is saved once something is put in it. */
  draftNotebook: Notebook | null
  /** What an opacity slider is being dragged for: one window, or all of them. */
  previewing: string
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
  game: null,
  draftNotebook: null,
  previewing: '',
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

// ---- Notebooks ------------------------------------------------------------

type Notebooks = Pick<AppStore, 'data' | 'draftNotebook'>

/** The open notebook, or undefined for the shared one. */
export function currentNotebook({ data, draftNotebook }: Notebooks): Notebook | undefined {
  const id = data.currentNotebookId
  return data.notebooks.find((b) => b.id === id) ?? (draftNotebook?.id === id ? draftNotebook : undefined)
}

/** Windows of the open notebook and of the shared one. */
export function shownWidgets(data: AppState): Widget[] {
  const hidden = new Set(
    [...data.notes, ...data.todoLists]
      .filter((d) => d.notebookId && d.notebookId !== data.currentNotebookId)
      .map((d) => d.id)
  )
  return data.widgets.filter((w) => !hidden.has(w.refId))
}

/** The note that a screenshot goes to, or empty when it would end up out of sight. */
export function screenshotNote({ data, currentNoteId }: Pick<AppStore, 'data' | 'currentNoteId'>): string {
  const note = data.notes.find((n) => n.id === currentNoteId)
  return note && (!note.notebookId || note.notebookId === data.currentNotebookId) ? note.id : ''
}

export function switchNotebook(id: string): void {
  if (id === get().data.currentNotebookId) return
  setData({ currentNotebookId: id })
  const { data } = get()
  const open = shownWidgets(data).findLast(
    (w) => w.kind === 'note' && data.notes.some((n) => n.id === w.refId && n.notebookId === id)
  )
  set({ currentNoteId: open?.refId ?? '' })
}

export function createNotebook(name: string, games: string[] = []): void {
  const notebook = { id: newId(), name, games }
  setData({ notebooks: [...get().data.notebooks, notebook] })
  switchNotebook(notebook.id)
}

export function updateNotebook(id: string, patch: Partial<Notebook>): void {
  const { draftNotebook, data } = get()
  if (draftNotebook?.id === id) set({ draftNotebook: { ...draftNotebook, ...patch } })
  setData({ notebooks: data.notebooks.map((b) => (b.id === id ? { ...b, ...patch } : b)) })
}

/** Makes the game open this notebook, and no other. */
export function linkGame(id: string, key: string): void {
  if (get().draftNotebook?.games.includes(key)) set({ draftNotebook: null })
  setData({
    notebooks: get().data.notebooks.map((b) => {
      const games = b.games.filter((g) => g !== key)
      return { ...b, games: b.id === id ? [...games, key] : games }
    })
  })
}

export function deleteNotebook(id: string, name: string): void {
  const before = get().data
  const gone = (d: { notebookId: string }): boolean => d.notebookId === id
  const notes = before.notes.filter(gone)
  const todoLists = before.todoLists.filter(gone)
  const refs = new Set([...notes, ...todoLists].map((d) => d.id))
  const widgets = before.widgets.filter((w) => refs.has(w.refId))
  const notebook = before.notebooks.find((b) => b.id === id)
  if (!notebook) return
  switchNotebook('')
  setData({
    notebooks: before.notebooks.filter((b) => b.id !== id),
    notes: before.notes.filter((n) => !gone(n)),
    todoLists: before.todoLists.filter((l) => !gone(l)),
    widgets: before.widgets.filter((w) => !refs.has(w.refId))
  })
  toast('deleted', {
    values: { name },
    action: {
      key: 'undo',
      run: () => {
        const now = get().data
        setData({
          notebooks: [...now.notebooks, notebook],
          notes: [...now.notes, ...notes],
          todoLists: [...now.todoLists, ...todoLists],
          widgets: [...now.widgets, ...widgets]
        })
        switchNotebook(id)
      }
    }
  })
}

/** Opens the notebook of the game that came to the front. */
export function followGame(game: Game): void {
  const known = get().data.notebooks.find((b) => b.games.includes(game.key))
  const draft = known ? null : { id: newId(), name: game.name, games: [game.key] }
  set({ game, draftNotebook: draft })
  switchNotebook((known ?? draft)!.id)
}

/** The notebook that new things go into. Saves the draft, since it is about to be used. */
function notebookForNew(): string {
  const { data, draftNotebook } = get()
  if (draftNotebook && draftNotebook.id === data.currentNotebookId) {
    setData({ notebooks: [...data.notebooks, draftNotebook] })
    set({ draftNotebook: null })
  }
  return data.currentNotebookId
}

/** Moves a note or list and shows it in its new place. */
export function moveDocument(id: string, notebookId: string): void {
  const { notes, todoLists } = get().data
  const move = <T extends { id: string; notebookId: string }>(d: T): T => (d.id === id ? { ...d, notebookId } : d)
  setData({ notes: notes.map(move), todoLists: todoLists.map(move) })
}

// ---- Windows --------------------------------------------------------------

const WIDGET_SIZE: Record<WidgetKind, [number, number]> = { note: [510, 440], todo: [320, 380], calc: [300, 460] }

/** Finds the place nearest the center that covers the least of the windows already open. */
function freeSpot(w: number, h: number, widgets: Widget[]): [number, number] {
  const gap = 12
  // Keep clear of the menu where the screen is large enough.
  const menu = document.querySelector<HTMLElement>('[data-dock]')
  const side = menu?.dataset.dock
  const taken = (at: Side, size = 0): number => (side === at ? size + 28 : gap)
  const minX = taken('left', menu?.offsetWidth)
  const minY = taken('top', menu?.offsetHeight)
  const maxX = Math.max(gap, innerWidth - w - taken('right', menu?.offsetWidth))
  const maxY = Math.max(gap, innerHeight - h - taken('bottom', menu?.offsetHeight))
  const clampTo = (n: number, min: number, max: number): number => Math.round(Math.min(max, Math.max(min, n)))
  const clampX = (n: number): number => clampTo(n, minX, maxX)
  const clampY = (n: number): number => clampTo(n, minY, maxY)
  const centerX = clampX((innerWidth - w) / 2)
  const centerY = clampY((innerHeight - h) / 2 - 40)
  const xs = [centerX, minX, maxX, ...widgets.flatMap((o) => [o.x + o.w + gap, o.x - w - gap])]
  const ys = [centerY, minY, maxY, ...widgets.flatMap((o) => [o.y, o.y + o.h + gap, o.y - h - gap])]
  let best: [number, number] = [centerX, centerY]
  let bestCost = Infinity
  for (const x of xs.map(clampX)) {
    for (const y of ys.map(clampY)) {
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
  // An open panel would only cover the window that was asked for.
  set({ panel: null })
  const { widgets, settings } = get().data
  const existing = widgets.find((w) => w.kind === kind && w.refId === refId)
  if (existing) {
    focusWidget(existing.id)
    return
  }
  const [w, h] = WIDGET_SIZE[kind].map((n) => Math.round(n * settings.scale))
  const [x, y] = freeSpot(w, h, shownWidgets(get().data))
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
  const notebookId = notebookForNew()
  const elements: NoteElement[] = []
  if (options.typing) {
    const text = newText(12, 10, 1)
    elements.push(text)
    set({ tool: 'text', focusTextId: text.id })
  }
  setData({ notes: [...get().data.notes, { id, notebookId, title: '', elements, updatedAt: Date.now() }] })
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
      h: Math.max(1, Math.round((image.height / image.width) * width))
    }
    return [...kept, element]
  })
  return id
}

// ---- To-do lists ----------------------------------------------------------

export function createTodoList(): void {
  const id = newId()
  const notebookId = notebookForNew()
  setData({ todoLists: [...get().data.todoLists, { id, notebookId, title: '', items: [], updatedAt: Date.now() }] })
  openWidget('todo', id)
}

/** The toolbar button: show the most recent list, or start the first one. */
export function openTodo(): void {
  const { todoLists, currentNotebookId } = get().data
  const recent = todoLists
    .filter((l) => l.notebookId === currentNotebookId)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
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
        // Its notebook may be gone by now.
        const back = <T extends { notebookId: string }>(d: T): T =>
          now.notebooks.some((b) => b.id === d.notebookId) ? d : { ...d, notebookId: '' }
        setData({
          notes: kind === 'note' && note ? [...now.notes, back(note)] : now.notes,
          todoLists: kind === 'todo' && list ? [...now.todoLists, back(list)] : now.todoLists,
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
