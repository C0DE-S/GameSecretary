import { describe, expect, it } from 'vitest'
import { afterRing, dueAt, formatDuration, isOver, lastReset, parseDuration, shownTime, startOver } from '../src/shared/time'
import type { Timer, TodoList } from '../src/shared/types'

const timer = (patch: Partial<Timer>): Timer => ({ id: 't', name: '', duration: 60_000, startedAt: 0, elapsed: 0, repeat: false, ...patch })

describe('durations', () => {
  it.each([
    ['5', 300],
    ['0.5', 30],
    ['1:30', 90],
    ['１：３０', 90],
    ['1:00:05', 3605],
    ['90秒', 90],
    ['1時間30分', 5400],
    ['2h5m', 7500],
    ['0', 0],
    ['', 0],
    ['abc', 0],
    ['-5', 0],
    ['999999', 0]
  ])('%s is %d seconds', (input, seconds) => expect(parseDuration(input)).toBe(seconds * 1000))

  it.each([[0, '0:00'], [65_999, '1:05'], [3_605_000, '1:00:05']])('%d reads %s', (ms, text) => expect(formatDuration(ms)).toBe(text))
})

describe('timers', () => {
  it('counts down from its full length, and ends at zero', () => {
    const t = timer({ startedAt: 1000 })
    expect(shownTime(t, 1000)).toBe('1:00')
    expect(shownTime(t, 1001)).toBe('1:00')
    expect(shownTime(t, 60_999)).toBe('0:01')
    expect(shownTime(t, 99_999)).toBe('0:00')
    expect(dueAt(t)).toBe(61_000)
    expect(dueAt(timer({}))).toBe(Infinity)
    expect(isOver(afterRing(t, 61_000))).toBe(true)
  })
  it('keeps its rhythm when it repeats, even if the computer slept', () => {
    const next = afterRing(timer({ startedAt: 1000, repeat: true }), 61_000 + 125_000)
    expect(isOver(next)).toBe(false)
    expect(dueAt(next)).toBe(61_000 + 180_000)
  })
  it('counts up as a stopwatch', () => {
    const t = timer({ duration: 0, startedAt: 1000, elapsed: 5000 })
    expect(shownTime(t, 3500)).toBe('0:07')
    expect(dueAt(t)).toBe(Infinity)
  })
})

describe('lists that start over', () => {
  const at = (text: string): number => new Date(text).getTime()
  // 2026-12-28 is a Monday.
  it.each([
    ['day', 5, 0, '2026-12-28T04:59', '2026-12-27T05:00'],
    ['day', 5, 0, '2026-12-28T05:00', '2026-12-28T05:00'],
    ['week', 5, 1, '2026-12-28T04:59', '2026-12-21T05:00'],
    ['week', 5, 1, '2026-12-28T05:00', '2026-12-28T05:00'],
    ['week', 5, 4, '2026-12-28T12:00', '2026-12-24T05:00']
  ] as const)('every %s at %d (day %d), seen at %s', (every, hour, day, now, expected) =>
    expect(lastReset({ every, hour, day }, at(now))).toBe(at(expected))
  )
  it('unticks once per period', () => {
    const list: TodoList = {
      id: 'l',
      notebookId: '',
      title: '',
      items: [{ id: 'a', text: 'a', done: true }],
      updatedAt: 0,
      repeat: { every: 'day', hour: 5, day: 0 },
      resetAt: at('2026-12-27T20:00')
    }
    expect(startOver(list, at('2026-12-28T04:00'))).toBe(list)
    const next = startOver(list, at('2026-12-28T06:00'))
    expect(next.items[0].done).toBe(false)
    expect(startOver(next, at('2026-12-28T23:00'))).toBe(next)
    // Reset while the clock was a month ahead: goes on from the right date, without unticking again.
    const wrong = { ...list, resetAt: at('2027-01-28T12:00') }
    const fixed = startOver(wrong, at('2026-12-28T12:00'))
    expect(fixed.items[0].done).toBe(true)
    expect(startOver(fixed, at('2026-12-29T06:00')).items[0].done).toBe(false)
  })
})
