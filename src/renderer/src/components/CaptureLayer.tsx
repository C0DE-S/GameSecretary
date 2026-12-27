import { useEffect, useState, type PointerEvent, type ReactNode } from 'react'
import type { CropRect, Shot } from '../../../shared/types'
import { trackDrag } from '../drag'
import { useT } from '../i18n'
import { addImage, noteTitle, toast, useApp } from '../store'

export function CaptureLayer({ shot }: { shot: Shot }): ReactNode {
  const t = useT()
  const allNotes = useApp((s) => s.data.notes)
  const notebookId = useApp((s) => s.data.currentNotebookId)
  const notes = allNotes.filter((n) => !n.notebookId || n.notebookId === notebookId)
  const current = useApp((s) => s.currentNoteId)
  const [target, setTarget] = useState(notes.some((n) => n.id === current) ? current : '')
  const [area, setArea] = useState<CropRect | null>(null)

  const finish = async (rect: CropRect): Promise<void> => {
    useApp.setState({ shot: null })
    const image = await window.gs.cropShot(shot.id, rect)
    if (!image) {
      toast('errorCapture', { error: true })
      return
    }
    const id = addImage(image, target)
    // The usual next step is to write on the picture.
    useApp.setState({ tool: 'pen' })
    const note = useApp.getState().data.notes.find((n) => n.id === id)!
    toast('imageAdded', { values: { name: noteTitle(note) || t('untitledNote') } })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Enter') void finish({ x: 0, y: 0, w: 1, h: 1 })
      else {
        window.gs.discardShot()
        useApp.setState({ shot: null })
      }
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  })

  const start = (e: PointerEvent): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const x0 = e.clientX / innerWidth
    const y0 = e.clientY / innerHeight
    let rect: CropRect | null = null
    trackDrag(
      e,
      (_dx, _dy, ev) => {
        const x1 = Math.min(1, Math.max(0, ev.clientX / innerWidth))
        const y1 = Math.min(1, Math.max(0, ev.clientY / innerHeight))
        rect = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
        setArea(rect)
      },
      () => {
        if (rect && rect.w * innerWidth > 8 && rect.h * innerHeight > 8) void finish(rect)
        else setArea(null)
      }
    )
  }

  const pct = (n: number): string => `${n * 100}%`
  return (
    <div className="absolute inset-0 cursor-crosshair" style={{ zIndex: 5000 }} data-capture onPointerDown={start}>
      <img src={shot.url} alt="" draggable={false} className="absolute inset-0 size-full" />
      {area ? (
        <div
          className="absolute outline-2 outline-primary"
          style={{
            left: pct(area.x),
            top: pct(area.y),
            width: pct(area.w),
            height: pct(area.h),
            boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.45)'
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/30" />
      )}
      <div
        className="panel absolute top-4 left-1/2 flex -translate-x-1/2 cursor-default items-center gap-3 px-4 py-2"
        style={{ '--panel-opacity': '100%' } as React.CSSProperties}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span className="whitespace-nowrap">{t('shotHint')}</span>
        <label className="flex items-center gap-2 whitespace-nowrap">
          {t('shotTarget')}
          <select className="select select-sm w-48" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">{t('newNote')}</option>
            {notes.toSorted((a, b) => b.updatedAt - a.updatedAt).map((n) => (
              <option key={n.id} value={n.id}>
                {noteTitle(n) || t('untitledNote')}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  )
}
