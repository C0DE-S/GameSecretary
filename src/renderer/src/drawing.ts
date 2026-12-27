import { getStroke } from 'perfect-freehand'
import type { ShapeElement, StrokeElement } from '../../shared/types'

export const MARKER_OPACITY = 0.4

/** The outline of a pen stroke, to be filled with its color. */
export function strokePath(stroke: Pick<StrokeElement, 'points' | 'size' | 'tool' | 'pressure'>): string {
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

/** The line of a shape, to be traced with a pen of its size. */
export function shapePath({ shape, from, to, size }: ShapeElement): string {
  const [x1, y1] = from
  const [x2, y2] = to
  if (shape === 'rect') return `M${x1} ${y1}H${x2}V${y2}H${x1}Z`
  if (shape === 'ellipse') {
    const [rx, ry] = [Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2]
    const middle = (y1 + y2) / 2
    return `M${x1} ${middle}A${rx} ${ry} 0 1 0 ${x2} ${middle}A${rx} ${ry} 0 1 0 ${x1} ${middle}Z`
  }
  const line = `M${x1} ${y1}L${x2} ${y2}`
  if (shape === 'line') return line
  // Two short lines, swept back from the tip.
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const barb = Math.min(8 + size * 2.5, Math.hypot(x2 - x1, y2 - y1) * 0.6)
  const back = (side: number): string => `${x2 - barb * Math.cos(angle + side * 0.5)} ${y2 - barb * Math.sin(angle + side * 0.5)}`
  return `${line}M${back(1)}L${x2} ${y2}L${back(-1)}`
}
