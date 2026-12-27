import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AppState } from '../src/shared/types'
import { launchApp, newDataDir, setMode } from './helpers'

// Misuse on purpose: actions cut off halfway, crashes, damaged files and random input.

let app: ElectronApplication
let page: Page
let dir: string

const dataFile = (): string => join(dir, 'data', 'data.json')
const saved = (): AppState => JSON.parse(readFileSync(dataFile(), 'utf8')) as AppState
const button = (name: string | RegExp) => page.getByRole('button', { name })
const start = async (): Promise<void> => {
  ;({ app, page } = await launchApp(dir))
  const welcome = button(/^(はじめる|Get started)$/)
  if (await welcome.isVisible()) await welcome.click()
}
const send = (event: object) =>
  app.evaluate(({ BrowserWindow }, e) => BrowserWindow.getAllWindows()[0].webContents.send('event', e), event)
const playing = (key: string, name: string) => send({ type: 'game', game: { key, name } })
const newNote = async (text: string): Promise<void> => {
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText(text)
}
const frame = () => page.locator('[data-widget]').last()

test.beforeEach(async () => {
  dir = newDataDir()
  await start()
})
test.afterEach(async () => {
  await app.close().catch(() => undefined)
})

test('closing the overlay in the middle of a drag ends the drag', async () => {
  await newNote('drag')
  const head = (await frame().locator('header').boundingBox())!
  await page.mouse.move(head.x + 5, head.y + 5)
  await page.mouse.down()
  await page.mouse.move(head.x + 60, head.y + 40, { steps: 4 })
  await setMode(page, 'passive')
  // The game gets the release, so the page never sees it.
  await setMode(page, 'active')
  const before = (await frame().boundingBox())!
  await page.evaluate(() => {
    for (const x of [300, 200, 100]) {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: x, clientY: 200, buttons: 0 }))
    }
  })
  await page.waitForTimeout(100)
  const after = (await frame().boundingBox())!
  await page.mouse.up()
  expect([after.x, after.y]).toEqual([before.x, before.y])
})

test('closing the overlay in the middle of a pen stroke ends the stroke', async () => {
  await newNote('pen')
  await page.locator('[data-tool=pen]').click()
  const b = (await page.locator('[data-board]').boundingBox())!
  await page.mouse.move(b.x + 40, b.y + 60)
  await page.mouse.down()
  await page.mouse.move(b.x + 100, b.y + 100, { steps: 4 })
  await setMode(page, 'passive')
  await setMode(page, 'active')
  await page.evaluate((o) => {
    for (const d of [20, 60, 120]) {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: o.x + d, clientY: o.y + 300, buttons: 0 }))
    }
  }, b)
  await page.mouse.up()
  const lowest = () =>
    Math.max(0, ...saved().notes[0].elements.flatMap((e) => (e.type === 'stroke' ? e.points.map((p) => p[1]) : [])))
  await expect.poll(() => saved().notes[0].elements.length).toBe(2)
  expect(lowest()).toBeLessThan(150)
})

test('the overlay is usable again after its page crashes', async () => {
  await newNote('crash')
  await expect.poll(() => existsSync(dataFile()) && readFileSync(dataFile(), 'utf8').includes('crash')).toBe(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer())
  await new Promise((r) => setTimeout(r, 3000))
  const state = await app.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    const mode = await w.webContents.executeJavaScript(`document.querySelector('[data-mode]')?.dataset.mode`)
    return { visible: w.isVisible(), focusable: w.isFocusable(), mode: mode as string }
  })
  // Either open and showing it, or closed. Not an invisible window that takes every click.
  expect([
    { visible: true, focusable: true, mode: 'active' },
    { visible: false, focusable: false, mode: 'passive' }
  ]).toContainEqual(state)
})

test('undoing "clear completed" keeps tasks added since', async () => {
  await button(/^ToDo$|^To-do$/).click()
  const field = page.getByPlaceholder(/やることを追加|Add a task/)
  for (const item of ['a', 'b']) {
    await field.fill(item)
    await field.press('Enter')
  }
  await page.getByRole('checkbox', { name: 'a' }).check()
  await button(/^(完了したものを消す|Clear completed)$/).click()
  await field.fill('new')
  await field.press('Enter')
  await button(/^(元に戻す|Undo)$/).click()
  const texts = await page.locator('[data-item] textarea').evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value))
  expect(texts.toSorted()).toEqual(['a', 'b', 'new'])
})

test('a restored note stays reachable when its notebook is gone', async () => {
  await playing('store:x', 'X')
  await newNote('orphan')
  await page.locator('[data-widget=note]').getByRole('button', { name: /^(削除|Delete)$/ }).click()
  await page.getByRole('button', { name: /^(ノート|Notebook): X$/ }).click()
  await button(/^(ノートを削除|Delete notebook)$/).click()
  await button(/^(元に戻す|Undo)$/).first().click()
  await expect(page.locator('textarea.note-text')).toHaveValue('orphan')
})

test('a screenshot does not go into a note moved out of sight', async () => {
  await playing('store:x', 'X')
  await newNote('seen in X')
  await page.getByRole('button', { name: /^(ノート|Notebook): X$/ }).click()
  await button(/^(新しいノート|New notebook)$/).click()
  await page.keyboard.insertText('Y')
  await page.locator('section').getByRole('button', { name: /^X/ }).click()
  await page.getByLabel(/^(移動先のノート|Move to notebook): seen/).selectOption({ label: 'Y' })
  await expect(page.locator('[data-widget=note]')).toHaveCount(0)
  await page.evaluate(async () => {
    const c = new OffscreenCanvas(40, 40)
    c.getContext('2d')!.fillRect(0, 0, 40, 40)
    const image = await window.gs.saveImage(await (await c.convertToBlob()).arrayBuffer())
    ;(window as unknown as { img: unknown }).img = image
  })
  await send({ type: 'image', image: await page.evaluate(() => (window as unknown as { img: object }).img) })
  await expect(page.locator('[data-board] img')).toHaveCount(1)
})

test('large whole numbers are exact', async () => {
  await button(/^(電卓|Calculator)$/).click()
  await page.keyboard.type('1234567890123+1')
  await expect(page.locator('output')).toHaveText('= 1,234,567,890,124')
})

test('typing a number after = starts a new calculation', async () => {
  await button(/^(電卓|Calculator)$/).click()
  for (const name of ['2', '+', '3', '=', '7']) await page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByLabel(/^(計算式|Expression)$/)).toHaveValue('7')
})

test('pasting cells from a spreadsheet pastes their text', async () => {
  await newNote('x')
  const prevented = await page.locator('textarea.note-text').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'HP\t120')
    data.items.add(new File([new Uint8Array(8)], 'image.png', { type: 'image/png' }))
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
    el.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(prevented).toBe(false)
})

for (const type of ['image/webp', 'image/png', 'image/jpeg']) {
  test(`accepts ${type}`, async () => {
    const ok = await page.evaluate(async (t) => {
      const c = new OffscreenCanvas(40, 40)
      c.getContext('2d')!.fillRect(0, 0, 40, 40)
      return await window.gs.saveImage(await (await c.convertToBlob({ type: t })).arrayBuffer())
    }, type)
    expect(ok).not.toBeNull()
  })
}

test('a very long, thin picture stays visible', async () => {
  await newNote('')
  await page.locator('input[type=file][accept="image/*"]').setInputFiles({
    name: 'thin.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      await page.evaluate(async () => {
        const c = new OffscreenCanvas(6000, 2)
        c.getContext('2d')!.fillRect(0, 0, 6000, 2)
        return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())]
      })
    )
  })
  expect((await page.locator('[data-board] img').boundingBox())!.height).toBeGreaterThan(0)
})

const damaged: [string, string | Buffer][] = [
  ['empty', ''],
  ['zeros', Buffer.alloc(400)],
  ['array', '[]'],
  ['empty object', '{}'],
  ['null', 'null']
]
for (const [name, content] of damaged) {
  test(`recovers the backup when the data file is damaged: ${name}`, async () => {
    const backup = join(dir, 'data', 'data.backup.json')
    await newNote('precious')
    await expect.poll(() => existsSync(join(dir, 'data', 'data.json')) && readFileSync(dataFile(), 'utf8').includes('precious')).toBe(true)
    await page.keyboard.insertText('!')
    await expect.poll(() => existsSync(backup) && readFileSync(backup, 'utf8').includes('precious')).toBe(true)
    await app.close()
    writeFileSync(dataFile(), content)
    await start()
    await expect(page.locator('textarea.note-text')).toHaveValue(/precious/)
  })
}

test('repeated ids and wild values in the data file do no harm', async () => {
  await app.close()
  mkdirSync(join(dir, 'data'), { recursive: true })
  const note = { id: 'n', title: 'x'.repeat(5000), elements: [{ id: 'e', type: 'text', text: 'one', x: 1e300, y: -5 }, { id: 'e', type: 'text', text: 'two' }] }
  const widget = { id: 'w', kind: 'note', refId: 'n', x: -1e9, y: 1e9, w: 1e9, h: -3 }
  writeFileSync(dataFile(), JSON.stringify({ notes: [note, note], widgets: [widget, widget, { id: 'q', kind: 'todo', refId: 'n' }], settings: { welcomed: true, hotkeys: { toggle: '💥', newNote: 'Control+Alt+G' } } }))
  await start()
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await expect(page.locator('nav')).toBeVisible()
  await setMode(page, 'passive')
  await setMode(page, 'active')
  expect(errors).toEqual([])
})
