import { create } from 'zustand'
import { defaultState } from '../../shared/state'
import { afterRing, dueAt, elapsed, formatDuration, isOver, shownTime, startOver } from '../../shared/time'
import type {
  AppState,
  Bookmark,
  Counter,
  Game,
  HotkeyAction,
  ImageRef,
  Mode,
  Note,
  Notebook,
  NoteElement,
  Settings,
  ShapeKind,
  Shot,
  Side,
  StrokeElement,
  Timer,
  TodoItem,
  TodoList,
  Trashed,
  Widget,
  WidgetKind
} from '../../shared/types'
import { hotkeyLabel } from './hotkeys'
import { translate, type Key } from './i18n'
import { chime } from './sound'

export type Tool = 'select' | 'text' | 'pen' | 'marker' | 'shape' | 'eraser'
export type Panel = 'notebooks' | 'settings' | null

export interface Toast {
  id: string
  key: Key
  values?: Record<string, string>
  error?: boolean
  /** Replaces an earlier message with the same tag. */
  tag?: string
  /** How long it stays. */
  ms?: number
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
  shape: ShapeKind
  /** Text and drawing keep separate colors. An empty text color follows the theme. */
  textColor: string
  penColor: string
  sizeIndex: number
  history: Record<string, History>
  /** The note that screenshots go to by default. */
  currentNoteId: string
  lastCounterId: string
  lastTimerId: string
  /** How long the game in front has been played, and when that was measured. */
  played: { ms: number; at: number }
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
  shape: 'arrow',
  textColor: '',
  penColor: '#ff5c5c',
  sizeIndex: 1,
  history: {},
  currentNoteId: '',
  lastCounterId: '',
  lastTimerId: '',
  played: { ms: 0, at: 0 },
  focusTextId: ''
}))

const { getState: get, setState: set } = useApp
export const newId = (): string => crypto.randomUUID()

const say = (key: Key, values?: Record<string, string>): string => translate(get().data.settings.lang, key, values)

function setData(patch: Partial<AppState>): void {
  set((s) => ({ data: { ...s.data, ...patch } }))
}

// ---- Toasts ---------------------------------------------------------------

export function toast(key: Key, options: Omit<Toast, 'id' | 'key'> = {}): void {
  const id = newId()
  const others = get().toasts.filter((t) => !t.tag || t.tag !== options.tag)
  set({ toasts: [...others.slice(-2), { id, key, ...options }] })
  setTimeout(() => dismissToast(id), options.ms ?? (options.action || options.error ? 8000 : 2500))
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
  const counters = before.counters.filter(gone)
  const bookmarks = before.bookmarks.filter(gone)
  const refs = new Set([...notes, ...todoLists, ...counters].map((d) => d.id))
  const widgets = before.widgets.filter((w) => refs.has(w.refId))
  const notebook = before.notebooks.find((b) => b.id === id)
  if (!notebook) return
  switchNotebook('')
  setData({
    notebooks: before.notebooks.filter((b) => b.id !== id),
    notes: before.notes.filter((n) => !gone(n)),
    todoLists: before.todoLists.filter((l) => !gone(l)),
    counters: before.counters.filter((c) => !gone(c)),
    bookmarks: before.bookmarks.filter((b) => !gone(b)),
    widgets: before.widgets.filter((w) => !refs.has(w.refId)),
    trash: [
      ...before.trash,
      ...notes.map((note) => trashed({ kind: 'note', note }, name)),
      ...todoLists.map((list) => trashed({ kind: 'todo', list }, name)),
      ...counters.map((counter) => trashed({ kind: 'counter', counter }, name))
    ]
  })
  toast('deleted', {
    values: { name },
    action: {
      key: 'undo',
      run: () => {
        const now = get().data
        // Those already taken out of the trash one by one stay where they are.
        const back = new Set(now.trash.map(({ document }) => documentOf(document).id).filter((ref) => refs.has(ref)))
        setData({
          notebooks: [...now.notebooks, notebook],
          notes: [...now.notes, ...notes.filter((n) => back.has(n.id))],
          todoLists: [...now.todoLists, ...todoLists.filter((l) => back.has(l.id))],
          counters: [...now.counters, ...counters.filter((c) => back.has(c.id))],
          bookmarks: [...now.bookmarks, ...bookmarks],
          widgets: [...now.widgets, ...widgets.filter((w) => back.has(w.refId))],
          trash: now.trash.filter(({ document }) => !back.has(documentOf(document).id))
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

const WIDGET_SIZE: Record<WidgetKind, [number, number]> = { note: [540, 440], todo: [320, 380], calc: [300, 460], timer: [370, 340], counter: [330, 320], web: [640, 520] }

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

/** Whether this window is in front of the others, and so the one that takes the keyboard. */
export const useInFront = (refIdOrKind: string): boolean =>
  useApp((s) => {
    const front = s.data.widgets.at(-1)
    return !!front && (front.refId || front.kind) === refIdOrKind
  })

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

/** Keeps a window visible over the game, or no longer. */
export function togglePin(widget: Widget): void {
  updateWidget(widget.id, { pinned: !widget.pinned })
  // Someone who asks for this wants to see it, even if everything was hidden earlier.
  if (!widget.pinned && !get().pinsVisible) void setPinsVisible(true)
}

/** Messages that hold no longer once this changes, or that the open overlay shows by itself. */
export const withoutPinsNews = (): Toast[] => get().toasts.filter((t) => t.tag !== 'pins')

export function setPinsVisible(pinsVisible: boolean): Promise<void> {
  set({ pinsVisible, toasts: withoutPinsNews() })
  return window.gs.setPinsVisible(pinsVisible)
}

/** The shortcut: hides everything pinned or brings it back, and says so when there is nothing to see. */
export async function togglePins(): Promise<void> {
  const { data, pinsVisible } = get()
  const any = shownWidgets(data).some((w) => w.pinned)
  await setPinsVisible(!any || !pinsVisible)
  const now = get()
  if (any && (now.pinsVisible || now.mode === 'active')) return
  const key = hotkeyLabel(data.settings.hotkeys.togglePins)
  toast(any ? (key ? 'pinsHiddenKey' : 'pinsHidden') : 'nothingPinned', { values: { key }, tag: 'pins', ms: 5000 })
  window.gs.showBriefly(5000)
}

export function closeWidget(id: string): void {
  const { widgets, notes } = get().data
  const refId = widgets.find((w) => w.id === id)?.refId
  setData({
    widgets: widgets.filter((w) => w.id !== id),
    // A note without anything on it would only pile up in the list.
    notes: notes.filter((n) => n.id !== refId || !isBlank(n))
  })
  const { settings, notes: kept, todoLists } = get().data
  if (settings.toldWhereNotesGo || !refId || ![...kept, ...todoLists].some((d) => d.id === refId)) return
  updateSettings({ toldWhereNotesGo: true })
  toast('closedNote', { ms: 8000, action: { key: 'openNotebooks', run: () => set({ panel: 'notebooks' }) } })
}

// ---- Notes ----------------------------------------------------------------

export function noteTitle(note: Note): string {
  if (note.title.trim()) return note.title.trim()
  const text = note.elements.find((e) => e.type === 'text' && e.text.trim())
  return text?.type === 'text' ? text.text.trim().split('\n')[0].slice(0, 40) : ''
}

/** What to call a note, also when it has no words of its own. */
export const noteName = (note: Note): string =>
  noteTitle(note) || say(note.elements.some((e) => e.type === 'image') ? 'pictureNote' : 'untitledNote')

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
    if (e.type === 'shape') return Math.max(bottom, e.from[1] + e.size, e.to[1] + e.size)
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
  const width = Math.min(image.width, Math.max(160, (widget?.w ?? 540) - 44))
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
  setData({ todoLists: [...get().data.todoLists, { id, notebookId, title: '', items: [], updatedAt: Date.now(), repeat: null, resetAt: 0 }] })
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

// ---- Counters --------------------------------------------------------------

/** Counters of the open notebook and of the shared one. */
export const shownCounters = ({ counters, currentNotebookId }: AppState): Counter[] =>
  counters.filter((c) => !c.notebookId || c.notebookId === currentNotebookId)

export const counterName = (counter: Counter): string => counter.name.trim() || say('counter')

export function createCounter(name: string): void {
  const counter = { id: newId(), notebookId: notebookForNew(), name, value: 0, target: 0 }
  setData({ counters: [...get().data.counters, counter] })
  set({ lastCounterId: counter.id })
}

export function updateCounter(id: string, patch: Partial<Counter>): void {
  setData({ counters: get().data.counters.map((c) => (c.id === id ? { ...c, ...patch } : c)) })
  set({ lastCounterId: id })
}

export function deleteCounter(id: string, name: string): void {
  const { counters } = get().data
  const index = counters.findIndex((c) => c.id === id)
  setData({ counters: counters.filter((c) => c.id !== id) })
  const restore = (): void => setData({ counters: get().data.counters.toSpliced(index, 0, back(counters[index])) })
  toast('deleted', { values: { name }, action: { key: 'undo', run: restore } })
}

/** The shortcut: counts up the counter used last. */
export function countUp(): void {
  const { data, lastCounterId, mode } = get()
  const shown = shownCounters(data)
  const counter = shown.find((c) => c.id === lastCounterId) ?? shown[0]
  if (!counter) {
    openWidget('counter')
    window.gs.setMode('active')
    return
  }
  const value = counter.value + 1
  updateCounter(counter.id, { value })
  if (mode === 'active' ? data.widgets.some((w) => w.kind === 'counter') : isPinned('counter')) return
  toast('counted', { values: { name: counterName(counter), value: String(value) }, tag: 'counter' })
  window.gs.showBriefly(2300)
}

const isPinned = (kind: WidgetKind): boolean => get().pinsVisible && get().data.widgets.some((w) => w.kind === kind && w.pinned)

// ---- Browser ---------------------------------------------------------------

export const shownBookmarks = ({ bookmarks, currentNotebookId }: AppState): Bookmark[] =>
  bookmarks.filter((b) => !b.notebookId || b.notebookId === currentNotebookId)

/** Takes a page while the browser is there. */
export const browser: { open: ((url: string) => void) | null } = { open: null }

/** Shows a page in the browser window. */
export function openPage(url: string): void {
  if (browser.open) browser.open(url)
  else setWebUrl(url)
  openWidget('web')
}

export const setWebUrl = (webUrl: string): void => {
  if (webUrl !== get().data.webUrl) setData({ webUrl })
}

export function toggleBookmark(url: string, title: string): void {
  const marked = shownBookmarks(get().data).filter((b) => b.url === url)
  const bookmarks = get().data.bookmarks.filter((b) => !marked.includes(b))
  if (marked.length) setData({ bookmarks })
  else {
    const bookmark = { id: newId(), notebookId: notebookForNew(), title, url }
    setData({ bookmarks: [...bookmarks, bookmark] })
  }
}

export const deleteBookmark = (id: string): void => setData({ bookmarks: get().data.bookmarks.filter((b) => b.id !== id) })

// ---- Timers ----------------------------------------------------------------

export const timerName = (timer: Timer): string =>
  timer.name.trim() || (timer.duration ? say('timerOf', { time: formatDuration(timer.duration) }) : say('stopwatch'))

export function createTimer(duration: number): void {
  const timer: Timer = { id: newId(), name: '', duration, startedAt: Date.now(), elapsed: 0, repeat: false }
  setData({ timers: [...get().data.timers, timer] })
  set({ lastTimerId: timer.id })
}

export function updateTimer(id: string, patch: Partial<Timer>): void {
  setData({ timers: get().data.timers.map((x) => (x.id === id ? { ...x, ...patch } : x)) })
  set({ lastTimerId: id })
}

/** Starts a timer, stops it, or starts it again once it is over. */
export function toggleTimer(timer: Timer): void {
  const now = Date.now()
  if (timer.startedAt) updateTimer(timer.id, { startedAt: 0, elapsed: elapsed(timer, now) })
  else updateTimer(timer.id, { startedAt: now, elapsed: isOver(timer) ? 0 : timer.elapsed })
}

export function deleteTimer(id: string, name: string): void {
  const { timers } = get().data
  const index = timers.findIndex((x) => x.id === id)
  setData({ timers: timers.filter((x) => x.id !== id) })
  const restore = (): void => setData({ timers: get().data.timers.toSpliced(index, 0, timers[index]) })
  toast('deleted', { values: { name }, action: { key: 'undo', run: restore } })
}

/** The shortcut: starts or stops the timer used last. */
export function toggleLastTimer(): void {
  const { data, lastTimerId, mode } = get()
  const timer = data.timers.find((x) => x.id === lastTimerId) ?? data.timers.at(-1)
  if (!timer) {
    openWidget('timer')
    window.gs.setMode('active')
    return
  }
  toggleTimer(timer)
  if (mode === 'active' ? data.widgets.some((w) => w.kind === 'timer') : isPinned('timer')) return
  const now = get().data.timers.find((x) => x.id === timer.id)!
  toast(now.startedAt ? 'timerStarted' : 'timerStopped', {
    values: { name: timerName(timer), time: shownTime(now, Date.now()) },
    tag: 'timer'
  })
  window.gs.showBriefly(2300)
}

/** A timer ran out. */
export function ring(id: string): void {
  const timer = get().data.timers.find((x) => x.id === id)
  if (!timer || dueAt(timer) > Date.now()) return
  setData({ timers: get().data.timers.map((x) => (x === timer ? afterRing(x, Date.now()) : x)) })
  chime(get().data.settings.volume)
  toast('timerOver', { values: { name: timerName(timer) }, tag: id, ms: 6000 })
  window.gs.showBriefly(6000)
}

let wall = Date.now()
let steady = performance.now()

/** When the computer's clock is set back, running timers move with it, so that they keep running. */
export function followClock(): void {
  const jump = Date.now() - wall - (performance.now() - steady)
  wall = Date.now()
  steady = performance.now()
  if (jump > -2000 || !get().data.timers.some((x) => x.startedAt)) return
  setData({ timers: get().data.timers.map((x) => (x.startedAt ? { ...x, startedAt: x.startedAt + jump } : x)) })
}

/** Unticks the daily and weekly lists that are due. */
export function startListsOver(): void {
  const { todoLists } = get().data
  const next = todoLists.map((l) => startOver(l, Date.now()))
  if (next.some((l, i) => l !== todoLists[i])) setData({ todoLists: next })
}

// ---- Deleting -------------------------------------------------------------

const KEEP_TRASH_MS = 30 * 24 * 60 * 60 * 1000

export const documentOf = (d: Trashed['document']): Note | TodoList | Counter =>
  d.kind === 'note' ? d.note : d.kind === 'todo' ? d.list : d.counter
const trashed = (document: Trashed['document'], notebook: string): Trashed => ({ deletedAt: Date.now(), notebook, document })

/** Nothing on it yet, or not any more. */
const isBlank = (note: Note): boolean => !note.title.trim() && note.elements.every((e) => e.type === 'text' && !e.text.trim())

export function deleteDocument(kind: 'note' | 'todo', id: string, name: string): void {
  const { notes, todoLists, widgets, notebooks, trash } = get().data
  const note = notes.find((n) => n.id === id)
  const list = todoLists.find((l) => l.id === id)
  const document = kind === 'note' ? note && ({ kind, note } as const) : list && ({ kind, list } as const)
  if (!document) return
  const open = widgets.filter((w) => w.refId === id)
  const notebook = notebooks.find((b) => b.id === documentOf(document).notebookId)?.name ?? ''
  setData({
    notes: notes.filter((n) => n !== note),
    todoLists: todoLists.filter((l) => l !== list),
    widgets: widgets.filter((w) => w.refId !== id),
    trash: note && isBlank(note) ? trash : [...trash, trashed(document, notebook)]
  })
  if (note && isBlank(note)) return
  toast('movedToTrash', {
    values: { name },
    action: {
      key: 'undo',
      run: () => {
        if (restoreDocument(id)) setData({ widgets: [...get().data.widgets, ...open] })
      }
    }
  })
}

/** The notebook of something restored may be gone by now, and then it is shared. */
const back = <T extends { notebookId: string }>(d: T): T =>
  get().data.notebooks.some((b) => b.id === d.notebookId) ? d : { ...d, notebookId: '' }

/** Takes something out of the trash. */
export function restoreDocument(id: string): boolean {
  const now = get().data
  const entry = now.trash.find(({ document }) => documentOf(document).id === id)
  if (!entry) return false
  const { document } = entry
  setData({
    notes: document.kind === 'note' ? [...now.notes, back(document.note)] : now.notes,
    todoLists: document.kind === 'todo' ? [...now.todoLists, back(document.list)] : now.todoLists,
    counters: document.kind === 'counter' ? [...now.counters, back(document.counter)] : now.counters,
    trash: now.trash.filter((x) => x !== entry)
  })
  return true
}

/** Deletes for good: one entry, or all of them. */
export function emptyTrash(id?: string): void {
  setData({ trash: id ? get().data.trash.filter(({ document }) => documentOf(document).id !== id) : [] })
}

/** Once at the start. */
export function tidyUp(): void {
  const { trash, timers } = get().data
  const now = Date.now()
  const kept = trash.filter((x) => now - x.deletedAt < KEEP_TRASH_MS)
  if (kept.length < trash.length) setData({ trash: kept })
  // The clock may have been set back in the meantime.
  if (timers.some((x) => x.startedAt > now)) setData({ timers: timers.map((x) => ({ ...x, startedAt: Math.min(x.startedAt, now) })) })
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
/** When the oldest change waiting to be saved was made. */
let waitingSince = 0
const SAVE_DELAY_MS = 400
const MAX_WAIT_MS = 3000

export async function saveNow(): Promise<void> {
  clearTimeout(timer)
  timer = undefined
  waitingSince = 0
  const ok = await window.gs.save(get().data)
  if (!ok && !failed) toast('errorSave', { error: true })
  failed = !ok
}

export function startSaving(): void {
  useApp.subscribe((s, before) => {
    if (s.data === before.data) return
    clearTimeout(timer)
    // The main process rings the timers, so it has to know about them at once.
    if (s.data.timers !== before.data.timers) return void saveNow()
    waitingSince ||= Date.now()
    // After a pause in typing, but also every few seconds without one.
    timer = setTimeout(() => void saveNow(), Math.min(SAVE_DELAY_MS, Math.max(0, waitingSince + MAX_WAIT_MS - Date.now())))
  })
}
