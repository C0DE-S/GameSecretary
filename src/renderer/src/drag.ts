import type { PointerEvent as ReactPointerEvent } from 'react'

const running = new Set<() => void>()

/** Lets go of everything held, since the release goes to the game when the overlay closes in between. */
export function endDrags(): void {
  for (const end of [...running]) end()
}

/** Follows the pointer from a press until release. */
export function trackPointer({ pointerId }: ReactPointerEvent, onMove: (event: PointerEvent) => void, onEnd: () => void): void {
  const move = (e: PointerEvent): void => {
    // A movement without a button means that the release went elsewhere.
    if (e.pointerId === pointerId && e.buttons) onMove(e)
  }
  const release = (e: PointerEvent): void => {
    if (e.pointerId === pointerId) end()
  }
  const end = (): void => {
    if (!running.delete(end)) return
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', release)
    removeEventListener('pointercancel', release)
    onEnd()
  }
  running.add(end)
  addEventListener('pointermove', move)
  addEventListener('pointerup', release)
  addEventListener('pointercancel', release)
}

/** Like trackPointer, but reports the distance moved, and ignores the shaking of a click. */
export function trackDrag(
  event: ReactPointerEvent,
  onMove: (dx: number, dy: number, event: PointerEvent) => void,
  onEnd?: (moved: boolean) => void
): void {
  const { clientX, clientY } = event
  let moved = false
  trackPointer(
    event,
    (e) => {
      const dx = e.clientX - clientX
      const dy = e.clientY - clientY
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      onMove(dx, dy, e)
    },
    () => onEnd?.(moved)
  )
}
