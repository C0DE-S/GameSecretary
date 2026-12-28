import { Pin, Trash2, X } from 'lucide-react'
import type { CSSProperties, PointerEvent, ReactNode } from 'react'
import type { Widget } from '../../../shared/types'
import { trackDrag } from '../drag'
import { useT } from '../i18n'
import {
  closeWidget,
  deleteDocument,
  focusWidget,
  noteName,
  togglePin,
  updateNote,
  updateTodoList,
  updateWidget,
  useApp
} from '../store'
import { Calculator } from './Calculator'
import { IconButton, TransparencySlider } from './common'
import { CounterPanel } from './CounterPanel'
import { NoteBoard } from './NoteBoard'
import { TimerPanel } from './TimerPanel'
import { TodoPanel } from './TodoPanel'
import { WebPanel } from './WebPanel'

/** The smallest size that shows every button and a little of the contents, with text at 100%. */
const MIN = { note: [330, 230], todo: [300, 210], calc: [250, 340], timer: [340, 190], counter: [320, 170], web: [360, 260] } as const
/** The transparency slider of a pinned window needs a line of its own. */
const PINNED_LINE = 32
const EDGE = 12
const SNAP = 10

/** Sticks to the screen edges when close to them. */
function snap(position: number, size: number, screen: number): number {
  if (Math.abs(position - EDGE) < SNAP) return EDGE
  if (Math.abs(position + size - (screen - EDGE)) < SNAP) return screen - EDGE - size
  return position
}

const GAP = 8

/** Sticks to the windows beside, above and below, and lines up with them. */
function snapToOthers([x, y]: [number, number], w: number, h: number, id: string): [number, number] {
  const near = (value: number, targets: number[]): number => targets.find((t) => Math.abs(value - t) < SNAP) ?? value
  for (const el of document.querySelectorAll<HTMLElement>('[data-widget]')) {
    if (el.dataset.id === id || el.style.visibility === 'hidden') continue
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = el
    const beside = y < top + height + 2 * GAP && y + h > top - 2 * GAP
    const above = x < left + width + 2 * GAP && x + w > left - 2 * GAP
    if (beside) {
      const next = near(x, [left + width + GAP, left - w - GAP])
      if (next !== x) return [next, near(y, [top, top + height - h])]
    }
    if (above) {
      const next = near(y, [top + height + GAP, top - h - GAP])
      if (next !== y) return [near(x, [left, left + width - w]), next]
    }
  }
  return [x, y]
}

const fade = (opacity: number, solidText: boolean): CSSProperties =>
  solidText ? ({ '--fade': `${Math.round(opacity * 100)}%` } as CSSProperties) : { opacity }

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

export function WidgetFrame({ widget, z, viewport, front, hidden = false }: {
  widget: Widget
  z: number
  viewport: [number, number]
  /** The window in use, above all others. */
  front: boolean
  /** Out of sight, but kept as it is. */
  hidden?: boolean
}): ReactNode {
  const t = useT()
  const active = useApp((s) => s.mode === 'active')
  const previewing = useApp((s) => s.previewing)
  const scale = useApp((s) => s.data.settings.scale)
  // A web page has a background of its own, so it can only fade as a whole.
  const solidText = useApp((s) => s.data.settings.solidText) && widget.kind !== 'web'
  const least = solidText ? 0 : 0.2
  const seeThrough = !active || previewing === widget.id
  const note = useApp((s) => (widget.kind === 'note' ? s.data.notes.find((n) => n.id === widget.refId) : undefined))
  const list = useApp((s) => (widget.kind === 'todo' ? s.data.todoLists.find((l) => l.id === widget.refId) : undefined))
  const [vw, vh] = viewport

  // Larger text needs more room, also in a window that was made small before.
  const [minW, minH] = [MIN[widget.kind][0], MIN[widget.kind][1] + (widget.pinned ? PINNED_LINE : 0)].map((n) => Math.round(n * scale))
  // Only the drawing is limited to the screen. The saved place stays valid for a larger one.
  const w = Math.min(Math.max(widget.w, minW), vw - 2 * EDGE)
  const h = Math.min(Math.max(widget.h, minH), vh - 2 * EDGE)
  const x = clamp(widget.x, 0, vw - w)
  const y = clamp(widget.y, 0, vh - h)

  const atBottom = y + h > vh - 2 * EDGE

  const title = note?.title ?? list?.title ?? ''
  const fallback = note
    ? noteName(note)
    : widget.kind === 'todo'
      ? t('untitledTodo')
      : t(widget.kind as 'calc' | 'timer' | 'counter' | 'web')

  const startMove = (e: PointerEvent): void => {
    if (e.button !== 0 || (e.target as Element).closest('button, input')) return
    trackDrag(e, (dx, dy) => {
      const [nextX, nextY] = snapToOthers([x + dx, y + dy], w, h, widget.id)
      updateWidget(widget.id, {
        x: clamp(snap(nextX, w, vw), 0, vw - w),
        y: clamp(snap(nextY, h, vh), 0, vh - h)
      })
    })
  }

  const startResize = (e: PointerEvent, horizontal: boolean, vertical: boolean): void => {
    if (e.button !== 0) return
    e.preventDefault()
    trackDrag(e, (dx, dy) =>
      updateWidget(widget.id, {
        x,
        y,
        w: horizontal ? clamp(w + dx, minW, vw - x) : w,
        h: vertical ? clamp(h + dy, minH, vh - y) : h
      })
    )
  }

  const rename = (value: string): void => {
    if (note) updateNote(note.id, { title: value })
    if (list) updateTodoList(list.id, { title: value })
  }

  return (
    <section
      className={`panel absolute flex flex-col overflow-hidden ${seeThrough && solidText ? 'solid-text' : ''}`}
      data-widget={widget.kind}
      data-id={widget.id}
      data-front={(active && front) || undefined}
      aria-label={title || fallback}
      // Over the game, a window takes no more room than its contents need.
      style={{ left: x, ...(active || !atBottom ? { top: y } : { bottom: vh - y - h }), width: w, height: active || widget.kind === 'web' ? h : 'auto', maxHeight: h, zIndex: z, visibility: hidden ? 'hidden' : undefined, ...(seeThrough && fade(Math.max(least, widget.opacity), solidText)) }}
      onPointerDownCapture={() => active && focusWidget(widget.id)}
      onFocusCapture={() => active && focusWidget(widget.id)}
    >
      {active ? (
        <header className="title-bar flex cursor-move items-center gap-0.5 py-1 pr-1 pl-3" onPointerDown={startMove}>
          {!widget.refId ? (
            <span className="flex-1 truncate font-semibold">{fallback}</span>
          ) : (
            <span className="min-w-0 flex-1 overflow-hidden">
              <input
                className="field-sizing-content max-w-full min-w-16 rounded bg-transparent px-1 font-semibold text-ellipsis placeholder:text-base-content/70"
                value={title}
                placeholder={fallback}
                aria-label={fallback}
                onChange={(e) => rename(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
                }}
              />
            </span>
          )}
          <button
            type="button"
            className="icon-btn w-auto! gap-1 px-2 text-sm whitespace-nowrap grid-flow-col!"
            title={t(widget.pinned ? 'unpin' : 'pin')}
            aria-pressed={widget.pinned}
            onClick={() => togglePin(widget)}
          >
            <Pin size="1.1em" fill={widget.pinned ? 'currentColor' : 'none'} />
            {t('pin')}
          </button>
          {widget.refId && (
            <IconButton
              icon={Trash2}
              label={t('delete')}
              onClick={() => deleteDocument(widget.kind as 'note' | 'todo', widget.refId, title || fallback)}
            />
          )}
          <IconButton icon={X} label={t(widget.refId ? 'closeNote' : 'close')} onClick={() => closeWidget(widget.id)} />
        </header>
      ) : (
        <header className="truncate px-3 pt-2 pb-1 font-semibold">{title || fallback}</header>
      )}
      {active && widget.pinned && (
        <label className="flex items-center gap-2 border-b border-base-300 px-3 py-1.5 text-sm">
          <span className="whitespace-nowrap">{t('pinOpacity')}</span>
          <TransparencySlider
            target={widget.id}
            label={t('pinOpacity')}
            opacity={widget.opacity}
            min={least}
            className="min-w-0 flex-1"
            onChange={(opacity) => updateWidget(widget.id, { opacity })}
          />
        </label>
      )}
      <div className={active || widget.kind === 'web' ? 'min-h-0 flex-1' : 'flex min-h-0 flex-col pb-1.5 *:min-h-0'}>
        {note && <NoteBoard note={note} />}
        {list && <TodoPanel list={list} />}
        {widget.kind === 'calc' && <Calculator />}
        {widget.kind === 'timer' && <TimerPanel />}
        {widget.kind === 'counter' && <CounterPanel />}
        {widget.kind === 'web' && <WebPanel widgetId={widget.id} hidden={hidden} />}
      </div>
      {active && (
        <>
          <div className="absolute top-8 right-0 bottom-4 w-1.5 cursor-ew-resize" onPointerDown={(e) => startResize(e, true, false)} />
          <div className="absolute right-4 bottom-0 left-0 h-1.5 cursor-ns-resize" onPointerDown={(e) => startResize(e, false, true)} />
          <div
            className="absolute right-0 bottom-0 size-4 cursor-nwse-resize"
            title={t('resize')}
            data-resize
            onPointerDown={(e) => startResize(e, true, true)}
          >
            <svg viewBox="0 0 16 16" className="opacity-40">
              <path d="M13 6 6 13M13 10l-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}
    </section>
  )
}
