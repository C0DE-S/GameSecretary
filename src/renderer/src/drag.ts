import type { PointerEvent as ReactPointerEvent } from 'react'

/** Follows the pointer from a press until release, reporting the distance moved. */
export function trackDrag(
  event: ReactPointerEvent,
  onMove: (dx: number, dy: number, event: PointerEvent) => void,
  onEnd?: (moved: boolean) => void
): void {
  const { clientX, clientY, pointerId } = event
  let moved = false
  const move = (e: PointerEvent): void => {
    if (e.pointerId !== pointerId) return
    const dx = e.clientX - clientX
    const dy = e.clientY - clientY
    if (!moved && Math.hypot(dx, dy) < 3) return
    moved = true
    onMove(dx, dy, e)
  }
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== pointerId) return
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', end)
    removeEventListener('pointercancel', end)
    onEnd?.(moved)
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
}
