import type { Repeat, Timer, TodoList } from './types'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE

/** Reads "5" (minutes), "1:30", "1:00:00", "90秒", "2h30m". Returns milliseconds, or 0 when unclear. */
export function parseDuration(input: string): number {
  const text = input.normalize('NFKC').trim().toLowerCase()
  if (/^\d+(\.\d+)?$/.test(text)) return limit(Number(text) * MINUTE)
  if (/^\d+(:\d{1,2}){1,2}$/.test(text)) {
    return limit(text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * SECOND)
  }
  const parts = /^(?:(\d+(?:\.\d+)?)\s*(?:時間|h))?\s*(?:(\d+(?:\.\d+)?)\s*(?:分|m(?:in)?))?\s*(?:(\d+)\s*(?:秒|s(?:ec)?))?$/.exec(text)
  if (!text || !parts) return 0
  const [h, m, s] = parts.slice(1).map((part) => Number(part ?? 0))
  return limit(h * HOUR + m * MINUTE + s * SECOND)
}

const limit = (ms: number): number => (ms >= SECOND && ms < 100 * HOUR ? Math.round(ms) : 0)

/** "1:05" or "1:00:05". */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / SECOND))
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
  const two = (n: number): string => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

export const elapsed = (timer: Timer, now: number): number =>
  timer.elapsed + (timer.startedAt ? Math.max(0, now - timer.startedAt) : 0)

/** The time to show: what is left of a timer, or what has passed on a stopwatch. */
export function shownTime(timer: Timer, now: number): string {
  if (!timer.duration) return formatDuration(elapsed(timer, now))
  // Rounded up, so that a timer shows its full length first and 0:00 only when it is over.
  return formatDuration(Math.ceil(Math.max(0, timer.duration - elapsed(timer, now)) / SECOND) * SECOND)
}

/** When a running timer is over, or Infinity. */
export const dueAt = (timer: Timer): number =>
  timer.duration && timer.startedAt ? timer.startedAt + timer.duration - timer.elapsed : Infinity

export const isOver = (timer: Timer): boolean => timer.duration > 0 && !timer.startedAt && timer.elapsed >= timer.duration

/** The timer after it rang: over, or already in its next round. */
export function afterRing(timer: Timer, now: number): Timer {
  if (!timer.repeat) return { ...timer, startedAt: 0, elapsed: timer.duration }
  return { ...timer, startedAt: now, elapsed: (now - dueAt(timer)) % timer.duration }
}

/** The latest moment at which a repeating list starts over. */
export function lastReset({ every, hour, day }: Repeat, now: number): number {
  const at = new Date(now)
  at.setHours(hour, 0, 0, 0)
  if (every === 'week') at.setDate(at.getDate() - ((at.getDay() - day + 7) % 7))
  if (at.getTime() > now) at.setDate(at.getDate() - (every === 'week' ? 7 : 1))
  return at.getTime()
}

/** Unticks everything when the list is due to start over. Returns the same list when it is not. */
export function startOver(list: TodoList, now: number): TodoList {
  if (!list.repeat) return list
  // The clock was ahead before. Without this, the list would wait for that wrong date.
  if (list.resetAt > now) return { ...list, resetAt: now }
  if (list.resetAt >= lastReset(list.repeat, now)) return list
  return { ...list, resetAt: now, items: list.items.map((i) => (i.done ? { ...i, done: false } : i)) }
}
