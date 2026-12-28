import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, _electron, type ElectronApplication, type Page } from '@playwright/test'
import type { AppState } from '../src/shared/types'
import { launchApp, newDataDir, pressHotkey, setMode, windowState } from './helpers'

let app: ElectronApplication
let page: Page
let dir: string
const file = (): string => join(dir, 'data', 'data.json')
const saved = (): AppState => JSON.parse(readFileSync(file(), 'utf8')) as AppState
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
/** Starts with this on disk. */
async function startWith(data: object): Promise<void> {
  dir = newDataDir()
  mkdirSync(join(dir, 'data'), { recursive: true })
  const settings = { welcomed: true, ...(data as { settings?: object }).settings }
  writeFileSync(file(), JSON.stringify({ version: 1, notes: [], ...data, settings }))
  ;({ app, page } = await launchApp(dir))
}
const timer = (patch: object) => ({ id: 't', name: 'T', duration: 60_000, startedAt: 0, elapsed: 0, repeat: false, ...patch })
const list = (patch: object) => ({ id: 'l', notebookId: '', title: 'L', items: [{ id: 'i', text: 'x', done: true }], updatedAt: 1, repeat: null, resetAt: 0, ...patch })
const widget = (kind: string, refId = '', patch = {}) => ({ id: 'w' + kind + refId, kind, refId, x: 50, y: 50, w: 400, h: 340, pinned: false, opacity: 0.9, ...patch })
test.afterEach(async () => { await app.close().catch(() => undefined) })

test('messages still appear after one came while a pinned window was visible', async () => {
  await startWith({ counters: [{ id: 'c', notebookId: '', name: 'デス', value: 0, target: 0 }], notes: [{ id: 'n', title: 'N', elements: [] }], widgets: [widget('note', 'n', { pinned: true })] })
  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(true)
  pressHotkey('c')
  await expect(page.getByText('デス：1')).toBeVisible()
  await page.waitForTimeout(3000)
  await setMode(page, 'active')
  await page.locator('[data-widget=note]').getByRole('button', { name: 'ゲーム中も表示' }).click()
  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  pressHotkey('c')
  await expect.poll(async () => (await windowState(app)).visible).toBe(true)
})

test('a timer that ran out while the app was closed is announced on a hidden start', async () => {
  await startWith({})
  await app.close()
  writeFileSync(file(), JSON.stringify({ version: 1, notes: [], timers: [timer({ startedAt: Date.now() - 120_000 })], settings: { welcomed: true } }))
  app = await _electron.launch({ args: ['.', '--no-sandbox', '--lang=ja', '--hidden'], env: { ...(process.env as Record<string, string>), GS_DATA_DIR: dir } })
  page = await app.firstWindow()
  await expect(page.getByText('Tが終わりました')).toBeVisible({ timeout: 3000 })
  await page.waitForTimeout(700)
  await expect(page.getByText('Tが終わりました')).toBeVisible({ timeout: 100 })
  expect((await windowState(app)).visible).toBe(true)
})

test('a timer rings while the user keeps typing', async () => {
  await startWith({ notes: [{ id: 'n', title: 'N', elements: [{ id: 'e', type: 'text', text: 'x', x: 10, y: 10, w: 0, size: 15, color: '' }] }], widgets: [widget('note', 'n')] })
  await button('タイマー').click()
  await page.getByPlaceholder('例 1:30').fill('2秒')
  await page.keyboard.press('Enter')
  await page.locator('textarea.note-text').click()
  const until = Date.now() + 5000
  let rang = 0
  while (Date.now() < until) { await page.keyboard.insertText('a'); await page.waitForTimeout(80); if (!rang && await page.getByText('0:02のタイマーが終わりました').count()) rang = Date.now() - (until - 5000) }

  expect(rang).toBeGreaterThan(0)
  expect(rang).toBeLessThan(3500)
})

test('typing without a pause is saved now and then', async () => {
  await startWith({ notes: [{ id: 'n', title: 'N', elements: [{ id: 'e', type: 'text', text: 'x', x: 10, y: 10, w: 0, size: 15, color: '' }] }], widgets: [widget('note', 'n')] })
  await page.locator('textarea.note-text').click()
  let seen = false
  for (let i = 0; i < 90 && !seen; i++) { await page.keyboard.insertText('q'); await page.waitForTimeout(90); seen = readFileSync(file(), 'utf8').includes('qqqqq') }
  expect(seen).toBe(true)
})

test('a daily list recovers from a clock that was far ahead', async () => {
  await startWith({ todoLists: [list({ repeat: { every: 'day', hour: 5, day: 1 }, resetAt: Date.now() + 400 * 86400_000 })], widgets: [widget('todo', 'l')] })
  await page.waitForTimeout(500)
  await expect.poll(() => saved().todoLists[0].resetAt <= Date.now(), { timeout: 15_000 }).toBe(true)
})

test('a timer is not longer than its duration when the clock goes back', async () => {
  await startWith({ timers: [timer({ startedAt: Date.now() + 3600_000 })], widgets: [widget('timer')] })
  await page.waitForTimeout(2500)
  await expect(page.locator('[data-timer] time')).not.toHaveText('1:00')
})

test('own shortcuts from an earlier version win over new defaults', async () => {
  await startWith({ settings: { hotkeys: { toggle: 'Control+Alt+T', captureRegion: 'Control+Alt+S', captureInstant: 'Control+Alt+C', newNote: 'Control+Alt+N', togglePins: 'Control+Alt+H' } } })
  await page.waitForTimeout(400)
  expect(await page.getByRole('status').first().innerText()).toBe('')
})

test('a counter brought back after its notebook is gone can be reached', async () => {
  await startWith({ notebooks: [{ id: 'b', name: 'B', games: [] }], currentNotebookId: 'b', counters: [{ id: 'c', notebookId: 'b', name: 'デス', value: 3, target: 0 }], widgets: [widget('counter')] })
  await page.locator('[data-counter]').hover()
  await page.locator('[data-counter]').getByRole('button', { name: '削除' }).click()
  await page.getByRole('button', { name: 'ノート: B' }).click()
  await button('ノートを削除').click()
  await button('元に戻す').first().click()
  await page.keyboard.press('Escape')
  const back = page.locator('[data-counter]')
  if (!(await page.getByRole('button', { name: 'ノート: B' }).count())) await expect(back).toHaveCount(1)
})

test('beta.3 data keeps everything', async () => {
  await startWith({ notebooks: [{ id: 'b', name: 'B', games: ['store:b'] }], currentNotebookId: 'b', notes: [{ id: 'n', notebookId: 'b', title: 'N', elements: [], updatedAt: 5 }], todoLists: [{ id: 'l', notebookId: '', title: 'L', items: [{ id: 'i', text: 'x', done: true }], updatedAt: 6 }], widgets: [widget('note', 'n'), widget('todo', 'l'), widget('calc')] })
  await expect(page.locator('[data-widget]')).toHaveCount(3)
  await expect(page.getByRole('checkbox', { name: 'x' })).toBeChecked()
  await setMode(page, 'passive')
  await expect.poll(() => saved().trash !== undefined).toBe(true)
  expect(saved().todoLists[0]).toMatchObject({ repeat: null, items: [{ done: true }] })
})

test('closing right after starting a timer keeps it', async () => {
  await startWith({})
  await button('タイマー').click()
  await button('5分').click()
  await page.evaluate(() => window.gs.quit())
  await app.waitForEvent('close')
  expect(saved().timers[0].startedAt).toBeGreaterThan(0)
  ;({ app, page } = await launchApp(dir))
  await expect(page.locator('[data-timer] time')).toHaveText(/^4:5\d$/)
})

test('many timers and counters with long names stay usable', async () => {
  const many = Array.from({ length: 60 }, (_, i) => i)
  await startWith({ timers: many.map((i) => timer({ id: 't' + i, name: 'とても長い名前'.repeat(20) + i, startedAt: Date.now(), duration: 1000, repeat: true })), counters: many.map((i) => ({ id: 'c' + i, notebookId: '', name: 'W'.repeat(300), value: 999999999, target: 1000000000 })), widgets: [widget('timer', '', { pinned: true }), widget('counter', '', { x: 500, pinned: true, w: 330 })] })
  await page.waitForTimeout(3500)

  expect(await page.locator('[data-counter]').first().evaluate((e) => { const b = e.querySelector('button[aria-label="1増やす"]')!.getBoundingClientRect(); const s = e.closest('section')!.getBoundingClientRect(); return b.right <= s.right && b.width > 10 })).toBe(true)
})

for (const [scale, pinned] of [[1, false], [1, true], [1.5, true]] as const) {
  test(`no button is cut off in windows as small as they get, at ${scale * 100}%${pinned ? ' and pinned' : ''}`, async () => {
    const kinds = ['note', 'todo', 'calc', 'timer', 'counter', 'web']
    await startWith({
      settings: { scale },
      notes: [{ id: 'n', title: 'とても長い名前のメモをここに書いておく', elements: [] }],
      todoLists: [list({ repeat: { every: 'day', hour: 5, day: 1 } })],
      timers: [timer({}), timer({ id: 'u', duration: 0 })],
      counters: [{ id: 'c', notebookId: '', name: 'デス', value: 12345, target: 20000 }],
      // Smaller than allowed, as if they had been saved with smaller text.
      widgets: kinds.map((kind) => widget(kind, kind === 'note' ? 'n' : kind === 'todo' ? 'l' : '', { x: 300, w: 1, h: 1, pinned }))
    })
    await expect(page.locator('[data-widget]')).toHaveCount(kinds.length)
    for (const kind of kinds) {
      const frame = page.locator(`[data-widget=${kind}]`)
      await frame.locator('.title-bar').dispatchEvent('pointerdown', { button: 0, pointerId: 1 })
      await expect(frame).toHaveAttribute('data-front', 'true')
      const corner = (await frame.locator('[data-resize]').boundingBox())!
      await page.mouse.move(corner.x + 5, corner.y + 5)
      await page.mouse.down()
      await page.mouse.move(310, 60, { steps: 5 })
      await page.mouse.up()
      const cut = await frame.evaluate((el) => {
        const outer = el.getBoundingClientRect()
        const scrolls = (e: Element): boolean => {
          for (let p = e.parentElement; p && p !== el; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return true
          return false
        }
        return [...el.querySelectorAll('button, input:not([type=color], [type=file]), select')]
          .filter((e) => !scrolls(e))
          .filter((e) => {
            const r = e.getBoundingClientRect()
            return r.left < outer.left || r.right > outer.right + 0.5 || r.top < outer.top || r.bottom > outer.bottom + 0.5 || r.width < 12 || r.height < 12
          })
          .map((e) => e.getAttribute('aria-label') || e.textContent)
      })
      expect(cut, kind).toEqual([])
    }
  })
}
