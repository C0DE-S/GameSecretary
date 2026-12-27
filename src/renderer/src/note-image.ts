import type { Note, TextElement } from '../../shared/types'
import { MARKER_OPACITY, shapePath, strokePath } from './drawing'

const MARGIN = 16
/** Sharp enough for a screen with small pixels, within what a canvas can hold. */
const SCALE = 2
const MAX_SIDE = 12_000
const MAX_PIXELS = 60_000_000

interface Line {
  text: string
  x: number
  y: number
}

/** Where every line of a text box begins, read from the page itself so that lines break in the same places. */
function textLines(element: TextElement): { lines: Line[]; font: string; color: string; ascent: number } {
  const box = document.querySelector<HTMLElement>(`[data-text="${element.id}"]`)!
  const style = getComputedStyle(box)
  const copy = document.createElement('div')
  copy.className = 'note-text'
  copy.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;white-space:pre-wrap;width:${box.offsetWidth}px;font:${style.font}`
  copy.textContent = element.text
  document.body.append(copy)
  const { left, top } = copy.getBoundingClientRect()
  const lines: Line[] = []
  const range = document.createRange()
  const node = copy.firstChild!
  let at = 0
  for (const char of element.text) {
    range.setStart(node, at)
    range.setEnd(node, (at += char.length))
    const rect = range.getClientRects()[0]
    if (!rect || char === '\n') continue
    const y = rect.top - top + element.y
    const last = lines.at(-1)
    const x = rect.left - left + element.x
    if (last && Math.abs(last.y - y) < element.size / 2) {
      last.text += char
      // Arabic and Hebrew go from right to left.
      last.x = Math.min(last.x, x)
    } else lines.push({ text: char, x, y })
  }
  copy.remove()
  const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const context = new OffscreenCanvas(1, 1).getContext('2d')!
  context.font = font
  return { lines, font, color: element.color || style.color, ascent: context.measureText('あ').fontBoundingBoxAscent }
}

/** How far to the right the written lines go. The boxes themselves may be much wider. */
export function textRight(surface: HTMLElement): number {
  const context = new OffscreenCanvas(1, 1).getContext('2d')!
  return Math.max(
    0,
    ...[...surface.querySelectorAll<HTMLTextAreaElement>('[data-text]')].map((box) => {
      context.font = getComputedStyle(box).font
      const longest = Math.max(...box.value.split('\n').map((line) => context.measureText(line).width))
      return box.parentElement!.offsetLeft + Math.min(box.offsetWidth, longest + 8)
    })
  )
}

/** Draws a whole note, also the part that is scrolled out of view. The note has to be open. */
export async function noteImage(note: Note, width: number, height: number): Promise<{ image: Blob; scale: number }> {
  const [w, h] = [Math.ceil(width + MARGIN), Math.ceil(height + MARGIN)]
  const scale = Math.min(SCALE, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_PIXELS / (w * h)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const context = canvas.getContext('2d')!
  context.scale(scale, scale)
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-base-100') || '#1d232a'
  context.fillRect(0, 0, w, h)

  // Read first: the note may be closed while the pictures load.
  const texts = note.elements.flatMap((e) => (e.type === 'text' && e.text.trim() ? [textLines(e)] : []))

  for (const e of note.elements) {
    if (e.type !== 'image') continue
    const data = await window.gs.readImage(e.file)
    // A picture that is missing or damaged is left out.
    const picture = data && (await createImageBitmap(new Blob([data])).catch(() => null))
    if (picture) context.drawImage(picture, e.x, e.y, e.w, e.h)
  }
  context.lineCap = context.lineJoin = 'round'
  for (const e of note.elements) {
    if (e.type === 'stroke') {
      context.globalAlpha = e.tool === 'marker' ? MARKER_OPACITY : 1
      context.fillStyle = e.color
      context.fill(new Path2D(strokePath(e)))
    } else if (e.type === 'shape') {
      context.globalAlpha = 1
      context.strokeStyle = e.color
      context.lineWidth = e.size
      context.stroke(new Path2D(shapePath(e)))
    }
  }
  context.globalAlpha = 1
  for (const { lines, font, color, ascent } of texts) {
    context.font = font
    context.fillStyle = color
    for (const line of lines) context.fillText(line.text, line.x, line.y + ascent)
  }
  // toBlob waits until the page has nothing else to do, which can take many seconds.
  const png = atob(canvas.toDataURL('image/png').split(',')[1])
  return { image: new Blob([Uint8Array.from(png, (char) => char.charCodeAt(0))], { type: 'image/png' }), scale }
}
