import {
  Eraser,
  Highlighter,
  ImagePlus,
  MousePointer2,
  Pen,
  Redo2,
  Type,
  Undo2,
  type LucideIcon
} from 'lucide-react'
import { getStroke } from 'perfect-freehand'
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import type { ImageElement, Note, NoteElement, Point, StrokeElement, TextElement } from '../../../shared/types'
import { trackDrag, trackPointer } from '../drag'
import { useT, type Key } from '../i18n'
import {
  PEN_SIZES,
  TEXT_SIZES,
  addImage,
  checkpoint,
  contentBottom,
  newId,
  newText,
  setElements,
  strokeExtent,
  toast,
  undoRedo,
  useApp,
  type Tool
} from '../store'
import { IconButton } from './common'

const COLORS = ['#ff5c5c', '#ffb020', '#3ecf7a', '#3fa9ff', '#f5f5f5', '#1c1c1c']
const TOOLS: { tool: Tool; icon: LucideIcon; label: Key; shortcut: string }[] = [
  { tool: 'select', icon: MousePointer2, label: 'toolSelect', shortcut: 'v' },
  { tool: 'text', icon: Type, label: 'toolText', shortcut: 't' },
  { tool: 'pen', icon: Pen, label: 'toolPen', shortcut: 'p' },
  { tool: 'marker', icon: Highlighter, label: 'toolMarker', shortcut: 'm' },
  { tool: 'eraser', icon: Eraser, label: 'toolEraser', shortcut: 'e' }
]

// ---- Geometry -------------------------------------------------------------

function strokePath(stroke: Pick<StrokeElement, 'points' | 'size' | 'tool' | 'pressure'>): string {
  const marker = stroke.tool === 'marker'
  const outline = getStroke(stroke.points, {
    size: marker ? stroke.size * 4 : stroke.size,
    thinning: marker ? 0 : 0.5,
    smoothing: 0.5,
    streamline: 0.4,
    simulatePressure: !stroke.pressure && !marker
  })
  if (!outline.length) return ''
  const n = (v: number): string => v.toFixed(1)
  const mid = outline.map(([x0, y0], i) => {
    const [x1, y1] = outline[(i + 1) % outline.length]
    return `${n(x0)} ${n(y0)} ${n((x0 + x1) / 2)} ${n((y0 + y1) / 2)}`
  })
  return `M${n(outline[0][0])} ${n(outline[0][1])}Q${mid.join(' ')}Z`
}

function distanceToSegment(px: number, py: number, a: Point, b: Point): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / length)) : 0
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy)
}

function touchesStroke(s: StrokeElement, x: number, y: number, radius: number): boolean {
  const reach = radius + (s.tool === 'marker' ? s.size * 2 : s.size / 2)
  return s.points.some((p, i) => distanceToSegment(x, y, s.points[Math.max(0, i - 1)], p) <= reach)
}

function moveElement<T extends NoteElement>(e: T, dx: number, dy: number): T {
  return e.type === 'stroke'
    ? { ...e, points: e.points.map(([x, y, p]): Point => [x + dx, y + dy, p]) }
    : { ...e, x: Math.max(0, e.x + dx), y: Math.max(0, e.y + dy) }
}

// ---- Elements -------------------------------------------------------------

const Stroke = memo(function Stroke({ stroke, selected }: { stroke: StrokeElement; selected: boolean }): ReactNode {
  return (
    <path
      d={strokePath(stroke)}
      fill={stroke.color}
      fillOpacity={stroke.tool === 'marker' ? 0.4 : 1}
      stroke={selected ? 'var(--color-primary)' : 'none'}
      strokeWidth={1.5}
      strokeDasharray="4 3"
    />
  )
})

function TextBox({
  element,
  noteId,
  selected,
  editable,
  zoom,
  onResize
}: {
  element: TextElement
  noteId: string
  selected: boolean
  editable: boolean
  zoom: number
  onResize: () => void
}): ReactNode {
  const ref = useRef<HTMLTextAreaElement>(null)
  const before = useRef<NoteElement[] | null>(null)
  const wantsFocus = useApp((s) => s.focusTextId === element.id)

  useEffect(() => {
    if (!wantsFocus) return
    ref.current?.focus()
    useApp.setState({ focusTextId: '' })
  }, [wantsFocus])

  useLayoutEffect(() => {
    const observer = new ResizeObserver(onResize)
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [onResize])

  const finish = (): void => {
    const old = before.current
    before.current = null
    const now = useApp.getState().data.notes.find((n) => n.id === noteId)?.elements
    const current = now?.find((e) => e.id === element.id)
    if (!old || !now || current?.type !== 'text') return
    const original = old.find((e) => e.id === element.id)
    const wasEmpty = original?.type === 'text' && !original.text.trim()
    if (!current.text.trim()) {
      if (!wasEmpty) checkpoint(noteId, old)
      setElements(noteId, (els) => els.filter((e) => e.id !== element.id))
    } else if (original?.type === 'text' && original.text !== current.text) {
      checkpoint(noteId, wasEmpty ? old.filter((e) => e.id !== element.id) : old)
    }
  }

  return (
    <div
      className="absolute"
      style={{
        left: element.x,
        top: element.y,
        width: element.w || `max(120px, calc(100% - ${element.x + 12}px))`,
        pointerEvents: editable || !selected ? undefined : 'none'
      }}
    >
      <textarea
        ref={ref}
        rows={1}
        data-text={element.id}
        className={`note-text w-full ${selected ? 'outline-1! outline-primary!' : ''}`}
        style={{ fontSize: element.size, color: element.color || undefined, pointerEvents: editable ? 'auto' : 'none' }}
        value={element.text}
        readOnly={!editable}
        tabIndex={editable ? 0 : -1}
        onFocus={() => (before.current = useApp.getState().data.notes.find((n) => n.id === noteId)?.elements ?? null)}
        onBlur={finish}
        onChange={(e) =>
          setElements(noteId, (els) => els.map((el) => (el.id === element.id ? { ...el, text: e.target.value } : el)))
        }
      />
      {selected && (
        <span
          className="absolute top-1/2 -right-1.5 h-5 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-sm bg-primary"
          style={{ pointerEvents: 'auto' }}
          onPointerDown={(e) => {
            e.stopPropagation()
            const width = ref.current!.offsetWidth
            checkpoint(noteId)
            trackDrag(e, (dx) =>
              setElements(noteId, (els) =>
                els.map((el) => (el.id === element.id ? { ...el, w: Math.max(60, Math.round(width + dx / zoom)) } : el))
              )
            )
          }}
        />
      )}
    </div>
  )
}

function Picture({ element, noteId, selected, zoom }: { element: ImageElement; noteId: string; selected: boolean; zoom: number }): ReactNode {
  return (
    <div
      className={`absolute ${selected ? 'outline-2 outline-primary' : ''}`}
      style={{ left: element.x, top: element.y, width: element.w, height: element.h }}
    >
      <img src={`gs-image://file/${element.file}`} alt="" draggable={false} className="size-full rounded-sm" />
      {selected && (
        <span
          className="absolute -right-1.5 -bottom-1.5 size-3.5 cursor-nwse-resize rounded-sm bg-primary"
          data-image-resize
          onPointerDown={(e) => {
            e.stopPropagation()
            const { w, h } = element
            checkpoint(noteId)
            trackDrag(e, (dx, dy) => {
              const scale = Math.max(40 / w, 1 + Math.max(dx / w, dy / h) / zoom)
              setElements(noteId, (els) =>
                els.map((el) =>
                  el.id === element.id ? { ...el, w: Math.round(w * scale), h: Math.round(h * scale) } : el
                )
              )
            })
          }}
        />
      )}
    </div>
  )
}

// ---- Board ----------------------------------------------------------------

export function NoteBoard({ note }: { note: Note }): ReactNode {
  const t = useT()
  const active = useApp((s) => s.mode === 'active')
  const tool = useApp((s) => s.tool)
  const penColor = useApp((s) => s.penColor)
  const sizeIndex = useApp((s) => s.sizeIndex)
  const scroller = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [view, setView] = useState([0, 0])
  const [bottom, setBottom] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const [draft, setDraft] = useState<StrokeElement | null>(null)

  const elements = note.elements
  const images = elements.filter((e) => e.type === 'image')
  const strokes = elements.filter((e) => e.type === 'stroke')
  const texts = elements.filter((e) => e.type === 'text')
  const selected = active && tool === 'select' ? selectedId : ''

  const measure = useCallback(() => {
    const now = useApp.getState().data.notes.find((n) => n.id === note.id)
    if (now) setBottom(contentBottom(now.elements))
  }, [note.id])
  useLayoutEffect(measure, [elements, measure])

  useLayoutEffect(() => {
    const el = scroller.current!
    const observer = new ResizeObserver(() => setView([el.clientWidth, el.clientHeight]))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // A new image is what the person wants to see next, so bring it into view.
  const imageCount = images.length
  const previousCount = useRef(imageCount)
  useEffect(() => {
    const last = images.at(-1)
    if (imageCount > previousCount.current && last) {
      scroller.current?.scrollTo({ top: Math.max(0, last.y * zoom - 12), behavior: 'smooth' })
    }
    previousCount.current = imageCount
  }, [imageCount]) // eslint-disable-line

  // React attaches wheel listeners as passive, which cannot stop the page from scrolling.
  useEffect(() => {
    const el = scroller.current!
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoom((z) => Math.min(3, Math.max(0.3, Math.round(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1) * 100) / 100)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const right = Math.max(
    0,
    ...images.map((e) => e.x + e.w + 12),
    ...texts.map((e) => (e.w ? e.x + e.w + 12 : 0)),
    ...strokes.map((e) => strokeExtent(e)[0])
  )
  const width = Math.max(view[0] / zoom, right)
  // Leave room below the content to keep writing.
  const height = active ? Math.max(view[1] / zoom, bottom + 160) : bottom + 8

  const locate = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = surface.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom]
  }

  const draw = (e: PointerEvent, kind: 'pen' | 'marker'): void => {
    const pressure = e.pointerType === 'pen'
    const point = (ev: { clientX: number; clientY: number; pressure: number }): Point => {
      const [x, y] = locate(ev)
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, pressure ? Math.round(ev.pressure * 100) / 100 : 0.5]
    }
    let stroke: StrokeElement = {
      id: newId(),
      type: 'stroke',
      tool: kind,
      color: penColor,
      size: PEN_SIZES[sizeIndex],
      pressure,
      points: [point(e)]
    }
    setDraft(stroke)
    trackPointer(
      e,
      (ev) => {
        const events = ev.getCoalescedEvents()
        stroke = { ...stroke, points: [...stroke.points, ...(events.length ? events : [ev]).map(point)] }
        setDraft(stroke)
      },
      () => {
        setDraft(null)
        checkpoint(note.id)
        setElements(note.id, (els) => [...els, stroke])
      }
    )
  }

  const erase = (e: PointerEvent): void => {
    let changed = false
    const eraseAt = (x: number, y: number): void => {
      const now = useApp.getState().data.notes.find((n) => n.id === note.id)?.elements ?? []
      const kept = now.filter((el) => el.type !== 'stroke' || !touchesStroke(el, x, y, 6 / zoom))
      if (kept.length === now.length) return
      if (!changed) checkpoint(note.id)
      changed = true
      setElements(note.id, () => kept)
    }
    eraseAt(...locate(e))
    trackDrag(e, (_dx, _dy, ev) => {
      for (const c of ev.getCoalescedEvents()) eraseAt(...locate(c))
      eraseAt(...locate(ev))
    })
  }

  const hit = (x: number, y: number): NoteElement | undefined => {
    const text = texts.findLast((e) => {
      const el = surface.current!.querySelector<HTMLElement>(`[data-text="${e.id}"]`)
      return el && x >= e.x && y >= e.y && x <= e.x + el.offsetWidth && y <= e.y + el.offsetHeight
    })
    return (
      text ??
      strokes.findLast((e) => touchesStroke(e, x, y, 4 / zoom)) ??
      images.findLast((e) => x >= e.x && y >= e.y && x <= e.x + e.w && y <= e.y + e.h)
    )
  }

  const select = (e: PointerEvent): void => {
    const target = hit(...locate(e))
    setSelectedId(target?.id ?? '')
    if (!target) return
    let started = false
    trackDrag(e, (dx, dy) => {
      if (!started) checkpoint(note.id)
      started = true
      const moved = moveElement(target, Math.round(dx / zoom), Math.round(dy / zoom))
      setElements(note.id, (els) => els.map((el) => (el.id === target.id ? moved : el)))
    })
  }

  const editText = (id: string): void => useApp.setState({ tool: 'text', focusTextId: id })

  const onPointerDown = (e: PointerEvent): void => {
    if (!active || e.button !== 0) return
    if (tool === 'text') {
      if ((e.target as Element).closest('textarea')) return
      e.preventDefault()
      // Ends the edit in progress, which also removes a text box left empty.
      ;(document.activeElement as HTMLElement | null)?.blur()
      const [x, y] = locate(e)
      const empty = !(useApp.getState().data.notes.find((n) => n.id === note.id)?.elements.length ?? 0)
      const size = TEXT_SIZES[sizeIndex]
      const text = empty ? newText(12, 10) : newText(Math.max(4, Math.round(x - 4)), Math.max(4, Math.round(y - size * 0.8)))
      useApp.setState({ focusTextId: text.id })
      setElements(note.id, (els) => [...els, text])
      return
    }
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur()
    scroller.current?.focus({ preventScroll: true })
    if (tool === 'select') select(e)
    else if (tool === 'eraser') erase(e)
    else draw(e, tool)
  }

  const addFiles = async (files: Iterable<File>, at?: { x: number; y: number }): Promise<void> => {
    for (const file of files) {
      const image = file.type.startsWith('image/') ? await window.gs.saveImage(await file.arrayBuffer()) : null
      if (image) addImage(image, note.id, at)
      else toast('errorImage', { error: true })
    }
  }

  const onPaste = (e: ClipboardEvent): void => {
    if (!active) return
    const text = e.clipboardData.getData('text/plain').trim()
    if (text) {
      // Spreadsheets offer a picture of the cells as well, but the text is what is wanted.
      if ((e.target as Element).closest('textarea, input')) return
      e.preventDefault()
      checkpoint(note.id)
      setElements(note.id, (els) => [...els, { ...newText(12, Math.round(contentBottom(els) + 10)), text }])
    } else if (e.clipboardData.files.length) {
      e.preventDefault()
      void addFiles([...e.clipboardData.files])
    }
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    const [x, y] = locate(e)
    if (active) void addFiles([...e.dataTransfer.files], { x: Math.round(x), y: Math.round(y) })
  }

  const removeSelected = (): void => {
    checkpoint(note.id)
    setElements(note.id, (els) => els.filter((el) => el.id !== selected))
    setSelectedId('')
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!active || e.nativeEvent.isComposing || (e.target as Element).closest('textarea, input')) return
    const key = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' || key === 'y') {
        e.preventDefault()
        undoRedo(note.id, key === 'y' || e.shiftKey ? 'redo' : 'undo')
      }
      return
    }
    if ((key === 'delete' || key === 'backspace') && selected) removeSelected()
    else {
      const next = TOOLS.find((x) => x.shortcut === key)
      if (next && !e.altKey) useApp.setState({ tool: next.tool })
    }
  }

  const cursor = { select: 'default', text: 'text', pen: 'crosshair', marker: 'crosshair', eraser: 'cell' }[tool]

  return (
    <div className={`flex flex-col ${active ? 'h-full' : ''}`} onPaste={onPaste} onKeyDown={onKeyDown}>
      <div
        ref={scroller}
        className={`relative min-h-0 overflow-auto [scrollbar-gutter:stable] outline-none! ${active ? 'flex-1' : ''}`}
        tabIndex={-1}
        data-board
        onPointerDown={onPointerDown}
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        onDoubleClick={(e) => {
          const target = active && tool === 'select' ? hit(...locate(e)) : undefined
          if (target?.type === 'text') editText(target.id)
        }}
      >
        <div className="overflow-hidden" style={{ width: right * zoom > view[0] ? right * zoom : '100%', height: height * zoom }}>
          <div
            ref={surface}
            className="relative origin-top-left"
            style={{ width, height, transform: `scale(${zoom})`, cursor: active ? cursor : 'default', touchAction: 'none' }}
          >
            {images.map((e) => (
              <Picture key={e.id} element={e} noteId={note.id} selected={e.id === selected} zoom={zoom} />
            ))}
            <svg className="pointer-events-none absolute inset-0 size-full overflow-visible">
              {strokes.map((e) => (
                <Stroke key={e.id} stroke={e} selected={e.id === selected} />
              ))}
              {draft && <Stroke stroke={draft} selected={false} />}
            </svg>
            {texts.map((e) => (
              <TextBox
                key={e.id}
                element={e}
                noteId={note.id}
                selected={e.id === selected}
                editable={active && tool === 'text'}
                zoom={zoom}
                onResize={measure}
              />
            ))}
            {active && elements.length === 0 && (
              <p className="pointer-events-none px-4 py-3 text-base-content/60">{t('notePlaceholder')}</p>
            )}
          </div>
        </div>
      </div>
      {active && <Toolbar noteId={note.id} zoom={zoom} onResetZoom={() => setZoom(1)} selected={selected} onFiles={addFiles} />}
    </div>
  )
}

function Toolbar({
  noteId,
  zoom,
  onResetZoom,
  selected,
  onFiles
}: {
  noteId: string
  zoom: number
  onResetZoom: () => void
  selected: string
  onFiles: (files: Iterable<File>) => Promise<void>
}): ReactNode {
  const t = useT()
  const tool = useApp((s) => s.tool)
  const textColor = useApp((s) => s.textColor)
  const penColor = useApp((s) => s.penColor)
  const sizeIndex = useApp((s) => s.sizeIndex)
  const history = useApp((s) => s.history[noteId])
  const picker = useRef<HTMLInputElement>(null)
  const drawing = tool === 'pen' || tool === 'marker'
  const shown = drawing ? penColor : textColor

  /** Applies a color or size to the selection, as well as to what is drawn next. */
  const restyle = (change: (e: NoteElement) => NoteElement): void => {
    if (!selected) return
    checkpoint(noteId)
    setElements(noteId, (els) => els.map((e) => (e.id === selected ? change(e) : e)))
  }
  const pickColor = (value: string): void => {
    useApp.setState(drawing ? { penColor: value } : { textColor: value })
    restyle((e) => (e.type === 'text' ? { ...e, color: value } : e.type === 'stroke' && value ? { ...e, color: value } : e))
  }
  const pickSize = (index: number): void => {
    useApp.setState({ sizeIndex: index })
    restyle((e) =>
      e.type === 'text' ? { ...e, size: TEXT_SIZES[index] } : e.type === 'stroke' ? { ...e, size: PEN_SIZES[index] } : e
    )
  }

  const custom = shown && !COLORS.includes(shown)

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-base-300 py-1 pr-5 pl-2" role="toolbar">
      <div className="flex">
        {TOOLS.map(({ tool: name, icon, label, shortcut }) => (
          <IconButton
            key={name}
            icon={icon}
            label={`${t(label)} (${shortcut.toUpperCase()})`}
            pressed={tool === name}
            data-tool={name}
            onClick={() => useApp.setState({ tool: name })}
          />
        ))}
      </div>
      {tool !== 'eraser' && (
        <>
          <div className="flex items-center gap-1">
            {!drawing && (
              <button
                type="button"
                className={`grid size-5 cursor-pointer place-items-center rounded-full border border-base-content/40 text-xs ${shown === '' ? 'ring-2 ring-primary' : ''}`}
                title={t('themeColor')}
                aria-label={t('themeColor')}
                aria-pressed={shown === ''}
                onClick={() => pickColor('')}
              >
                A
              </button>
            )}
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`size-5 cursor-pointer rounded-full border border-base-content/40 ${shown === c ? 'ring-2 ring-primary' : ''}`}
                style={{ background: c }}
                title={c}
                aria-label={c}
                aria-pressed={shown === c}
                onClick={() => pickColor(c)}
              />
            ))}
            <label
              className={`relative size-5 cursor-pointer overflow-hidden rounded-full border border-base-content/40 ${custom ? 'ring-2 ring-primary' : ''}`}
              style={{ background: custom ? shown : 'conic-gradient(#f55, #fd4, #4d8, #4bf, #b6f, #f55)' }}
              title={t('customColor')}
            >
              <input
                type="color"
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label={t('customColor')}
                value={shown || '#ffffff'}
                onChange={(e) => pickColor(e.target.value)}
              />
            </label>
          </div>
          <div className="flex" role="group" aria-label={t(drawing ? 'penSize' : 'textSize')}>
            {PEN_SIZES.map((size, i) => (
              <button
                key={size}
                type="button"
                className="icon-btn w-6!"
                title={`${t(drawing ? 'penSize' : 'textSize')}: ${t(`size${i + 1}` as Key)}`}
                aria-label={t(`size${i + 1}` as Key)}
                aria-pressed={sizeIndex === i}
                onClick={() => pickSize(i)}
              >
                {drawing ? (
                  <span className="rounded-full bg-current" style={{ width: size + 2, height: size + 2 }} />
                ) : (
                  <span style={{ fontSize: 11 + i * 3, lineHeight: 1 }}>{t('toolText')[0]}</span>
                )}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="ml-auto flex items-center">
        {zoom !== 1 && (
          <button type="button" className="icon-btn w-auto! px-1.5 text-sm tabular-nums" title={t('resetZoom')} onClick={onResetZoom}>
            {Math.round(zoom * 100)}%
          </button>
        )}
        <IconButton icon={ImagePlus} label={t('addImage')} onClick={() => picker.current?.click()} />
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void onFiles([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <IconButton icon={Undo2} label={`${t('undo')} (Ctrl+Z)`} disabled={!history?.undo.length} onClick={() => undoRedo(noteId, 'undo')} />
        <IconButton icon={Redo2} label={`${t('redo')} (Ctrl+Y)`} disabled={!history?.redo.length} onClick={() => undoRedo(noteId, 'redo')} />
      </div>
    </div>
  )
}
