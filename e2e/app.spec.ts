import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { defaultState } from '../src/shared/state'
import type { AppState } from '../src/shared/types'
import { launchApp, newDataDir, pressHotkey, setMode, windowState } from './helpers'

let app: ElectronApplication
let page: Page
let dir: string

async function launch(): Promise<void> {
  ;({ app, page } = await launchApp(dir))
}

const dataFile = (): string => join(dir, 'data', 'data.json')
/** What is on disk. Nothing is, until the first change has been saved. */
const saved = (): AppState =>
  existsSync(dataFile()) ? (JSON.parse(readFileSync(dataFile(), 'utf8')) as AppState) : defaultState('ja')
const button = (name: string | RegExp) => page.getByRole('button', { name })
const drag = async (from: [number, number], to: [number, number], steps = 12): Promise<void> => {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps })
  await page.mouse.up()
}

test.beforeEach(async () => {
  dir = newDataDir()
  await launch()
  const start = button(/^(はじめる|Get started)$/)
  await start.click()
})
test.afterEach(async () => {
  await app.close()
})

test('types Japanese through an input method', async () => {
  await button(/^(メモ|Note)$/).click()
  const text = page.locator('textarea.note-text')
  await expect(text).toBeFocused()
  const cdp = await page.context().newCDPSession(page)
  for (const step of ['ｂ', 'ぼ', 'ぼす', 'ボス']) {
    await cdp.send('Input.imeSetComposition', { text: step, selectionStart: step.length, selectionEnd: step.length })
  }
  await cdp.send('Input.insertText', { text: 'ボス' })
  await page.keyboard.press('Enter')
  await cdp.send('Input.imeSetComposition', { text: 'じゃくてん', selectionStart: 5, selectionEnd: 5 })
  await cdp.send('Input.insertText', { text: '弱点は炎' })
  await expect(text).toHaveValue('ボス\n弱点は炎')
  await expect.poll(() => JSON.stringify(saved().notes)).toContain('弱点は炎')
})

test('keeps a pinned note on screen during play, and only that', async () => {
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText('見ながら遊ぶメモ')
  await page.locator('[data-widget=note]').getByRole('button', { name: /^(ゲーム中も表示|Show in game)$/ }).click()
  await button(/^(電卓|Calculator)$/).click()

  await setMode(page, 'passive')
  await expect.poll(() => windowState(app)).toEqual({ visible: true, focusable: false, onTop: true })
  await expect(page.locator('[data-widget]')).toHaveCount(1)
  await expect(page.locator('textarea.note-text')).toHaveValue('見ながら遊ぶメモ')
  await expect(page.getByRole('toolbar')).toHaveCount(0)

  await setMode(page, 'active')
  await page.locator('[data-widget=note]').getByRole('button', { name: /^(ゲーム中も表示|Show in game)$/ }).click()
  await setMode(page, 'passive')
  // With nothing to show, the window must be gone so that it costs the game nothing.
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
})

test('says when pinned windows are hidden, and how to get them back', async () => {
  const status = page.getByRole('status')
  await button(/^メモ$/).click()
  await page.keyboard.type('hidden note')
  const pin = button('ゲーム中も表示')

  // Nothing is pinned yet, so there is nothing to hide. This must not swallow a pin made later.
  await setMode(page, 'passive')
  pressHotkey('h')
  await expect(status).toContainText('ものがありません')
  await setMode(page, 'active')
  await pin.click()
  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(true)
  await expect(page.locator('[data-widget=note]')).toBeVisible()

  pressHotkey('h')
  await expect(page.locator('[data-widget=note]')).toHaveCount(0)
  await expect(status).toContainText('もう一度 Ctrl + Alt + H を押すと戻ります')
  await expect.poll(async () => (await windowState(app)).visible).toBe(true)
  pressHotkey('h')
  await expect(page.locator('[data-widget=note]')).toBeVisible()
  await expect(status).toHaveText('')

  // The open overlay says so too, for as long as it lasts.
  pressHotkey('h')
  await expect(page.locator('[data-widget=note]')).toHaveCount(0)
  await setMode(page, 'active')
  await expect(status).toContainText('隠しています')
  await button('表示する').click()
  await expect(status).toHaveText('')
  await setMode(page, 'passive')
  await expect(page.locator('[data-widget=note]')).toBeVisible()

  // Pinning something shows it, whatever was hidden before.
  await setMode(page, 'active')
  pressHotkey('h')
  await expect(status).toContainText('隠しています')
  await button('電卓').click()
  await page.locator('[data-widget=calc]').getByRole('button', { name: 'ゲーム中も表示' }).click()
  await expect(status).toHaveText('')
  await setMode(page, 'passive')
  await expect(page.locator('[data-widget=calc]')).toBeVisible()
})

test('the window in use stands out', async () => {
  await button(/^メモ$/).click()
  await button(/^メモ$/).click()
  const [first, second] = [page.locator('[data-widget=note]').nth(0), page.locator('[data-widget=note]').nth(1)]
  await expect(page.locator('[data-front]')).toHaveCount(1)
  for (const note of [first, second, first]) {
    await note.locator('.title-bar').click({ position: { x: 4, y: 12 } })
    await expect(note).toHaveAttribute('data-front', 'true')
    await expect(page.locator('[data-front]')).toHaveCount(1)
  }
  // Also when the keyboard moves on to another window.
  await second.getByRole('textbox').first().focus()
  await expect(second).toHaveAttribute('data-front', 'true')
})

test('clips the screen into a note, draws on it, and undoes', async () => {
  await button(/^(スクショ|Capture)$/).click()
  const layer = page.locator('[data-capture]')
  await expect(layer).toBeVisible()
  await expect.poll(() => layer.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100)
  await drag([100, 100], [420, 300])
  const image = page.locator('[data-board] img')
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => [i.naturalWidth > 0, i.naturalWidth / i.naturalHeight])).toEqual([
    true,
    expect.closeTo(1.6, 1)
  ])

  // The pen is ready right after a screenshot.
  const box = (await page.locator('[data-board]').boundingBox())!
  await drag([box.x + 40, box.y + 40], [box.x + 200, box.y + 120])
  await drag([box.x + 40, box.y + 160], [box.x + 260, box.y + 160])
  const strokes = page.locator('[data-board] svg path')
  await expect(strokes).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(strokes).toHaveCount(1)
  await page.keyboard.press('Control+y')
  await expect(strokes).toHaveCount(2)

  await page.locator('[data-tool=eraser]').click()
  await drag([box.x + 120, box.y + 140], [box.x + 120, box.y + 180])
  await expect(strokes).toHaveCount(1)

  // Move the picture, then enlarge it.
  await page.locator('[data-tool=select]').click()
  await page.mouse.click(box.x + 300, box.y + 60)
  const before = (await image.boundingBox())!
  await drag([box.x + 300, box.y + 60], [box.x + 330, box.y + 90])
  const moved = (await image.boundingBox())!
  expect(moved.x - before.x).toBeCloseTo(30, 0)
  const handle = (await page.locator('[data-image-resize]').boundingBox())!
  await drag([handle.x + 5, handle.y + 5], [handle.x - 95, handle.y + 5])
  expect((await image.boundingBox())!.width).toBeLessThan(moved.width + 1)
  await page.keyboard.press('Delete')
  await expect(image).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(image).toHaveCount(1)
})

test('hotkeys open, close and take a screenshot while the overlay is closed', async () => {
  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  pressHotkey('d')
  await expect.poll(() => readdirSync(join(dir, 'data', 'images')).length).toBe(1)
  // It says so on the screen for a moment, never taking the keyboard, and is gone again.
  await expect(page.getByRole('status')).toContainText(/貼り付けました|Added to/)
  expect((await windowState(app)).focusable).toBe(false)
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)

  pressHotkey('g')
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  await expect(page.locator('[data-board] img')).toHaveCount(1)
  pressHotkey('d')
  await expect(page.locator('[data-board] img')).toHaveCount(2)
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
})

test('giving up a screenshot leads back to where it began', async () => {
  const layer = page.locator('[data-capture]')
  pressHotkey('s')
  await expect(layer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(layer).toHaveCount(0)
  await expect(page.locator('[data-mode=active]')).toBeVisible()

  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  // Twice, as the picture given up must not block the next one.
  for (let i = 0; i < 2; i++) {
    pressHotkey('s')
    await expect(layer).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-mode=passive]')).toBeAttached()
    await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  }
})

test('to-do list: add, tick, reorder, clear, undo', async () => {
  await button(/^ToDo$|^To-do$/).click()
  const field = page.getByPlaceholder(/やることを追加|Add a task/)
  for (const item of ['木を集める', '剣を作る', '洞窟へ行く']) {
    await field.fill(item)
    await field.press('Enter')
  }
  const texts = () => page.locator('[data-item] textarea').evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value))
  expect(await texts()).toEqual(['木を集める', '剣を作る', '洞窟へ行く'])
  await page.locator('[data-item]').last().hover()
  const grip = (await page.locator('[data-grip]').last().boundingBox())!
  const first = (await page.locator('[data-item]').first().boundingBox())!
  await drag([grip.x + 8, grip.y + 8], [grip.x + 8, first.y + 2])
  expect(await texts()).toEqual(['洞窟へ行く', '木を集める', '剣を作る'])
  await page.getByRole('checkbox', { name: '木を集める' }).check()
  await button(/^(完了したものを消す|Clear completed)$/).click()
  expect(await texts()).toEqual(['洞窟へ行く', '剣を作る'])
  await button(/^(元に戻す|Undo)$/).click()
  expect(await texts()).toEqual(['洞窟へ行く', '木を集める', '剣を作る'])
})

test('calculator works by keyboard and by buttons', async () => {
  await button(/^(電卓|Calculator)$/).click()
  await page.keyboard.type('200+10%')
  await page.keyboard.press('Enter')
  const field = page.getByLabel(/^(計算式|Expression)$/)
  await expect(field).toHaveValue('220')
  for (const name of ['×', '3', '=']) await page.getByRole('button', { name, exact: true }).click()
  await expect(field).toHaveValue('660')
  await page.keyboard.type('+')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/^(計算できません|Can’t calculate that)$/)).toBeVisible()
})

test('changes theme, colors and hotkeys, and remembers them', async () => {
  await button(/^(設定|Settings)$/).click()
  await button('nord').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord')
  await page.getByLabel(/^(ボタンなどの色|Buttons)$/).fill('#ff8800')
  const primary = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-primary'))
  expect(await primary()).toBe('#ff8800')

  await page.getByRole('tab', { name: /^(ショートカットキー|Shortcuts)$/ }).click()
  await button(/^(GameSecretaryを開く・閉じる|Open or close)/).click()
  await page.keyboard.press('Control+Alt+J')
  await expect(button(/Ctrl \+ Alt \+ J/)).toBeVisible()
  await expect.poll(() => app.evaluate(({ globalShortcut }) => ['Control+Alt+J', 'Control+Alt+G'].map((k) => globalShortcut.isRegistered(k)))).toEqual([true, false])

  await app.close()
  await launch()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord')
  expect(await primary()).toBe('#ff8800')
  expect(saved().settings.hotkeys.toggle).toBe('Control+Alt+J')
})

test('a deleted note can be brought back', async () => {
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText('大事なメモ')
  await page.locator('[data-widget=note]').getByRole('button', { name: /^(削除|Delete)$/ }).click()
  await expect(page.locator('[data-widget=note]')).toHaveCount(0)
  await button(/^(元に戻す|Undo)$/).click()
  await expect(page.locator('textarea.note-text')).toHaveValue('大事なメモ')
})

test('keeps unsaved typing when quitting at once', async () => {
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText('終了直前')
  await page.evaluate(() => window.gs.quit())
  await app.waitForEvent('close')
  expect(JSON.stringify(saved().notes)).toContain('終了直前')
  await launch()
})

const playing = (key: string, name: string) =>
  app.evaluate(
    ({ BrowserWindow }, game) => BrowserWindow.getAllWindows()[0].webContents.send('event', { type: 'game', game }),
    { key, name }
  )
const notebookButton = (name: string) => page.getByRole('button', { name: new RegExp(`^(ノート|Notebook): ${name}$`) })

test('each game gets its own notebook, and shared notes stay visible', async () => {
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText('全部のゲームで見るメモ')

  // Only looking at a new game leaves nothing behind.
  await playing('store:a', '勇者の冒険')
  await expect(notebookButton('勇者の冒険')).toBeVisible()
  await playing('store:b', 'レース王')
  await expect(notebookButton('レース王')).toBeVisible()
  await expect(page.locator('[data-widget]')).toHaveCount(1)
  await button(/^ToDo$|^To-do$/).click()
  await page.keyboard.type('tune')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-widget]')).toHaveCount(2)

  await playing('store:a', '勇者の冒険')
  await expect(page.locator('[data-widget=todo]')).toHaveCount(0)
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText('ボスは炎に弱い')
  await expect(page.locator('[data-widget=note]')).toHaveCount(2)

  await playing('store:b', 'レース王')
  await expect(page.locator('[data-widget=todo]')).toHaveCount(1)
  await expect(page.locator('[data-widget=note]')).toHaveCount(1)
  await expect.poll(() => saved().notebooks.map((b) => [b.name, b.games])).toEqual([
    ['レース王', ['store:b']],
    ['勇者の冒険', ['store:a']]
  ])

  // Searching looks in every notebook and opens the right one.
  await notebookButton('レース王').click()
  await page.getByPlaceholder(/^(検索|Search)$/).fill('ボス')
  await page.locator('[data-document]').getByRole('button', { name: /^ボスは炎に弱い/ }).click()
  await expect(notebookButton('勇者の冒険')).toBeVisible()

  // Move the note to the shared notebook, then delete the now empty one.
  await notebookButton('勇者の冒険').click()
  await page.getByLabel(/^(移動先のノート|Move to notebook): ボス/).selectOption('')
  await expect(page.locator('[data-document]')).toHaveCount(0)
  await button(/^(ノートを削除|Delete notebook)$/).click()
  await expect(notebookButton('(共通|Shared)')).toBeVisible()
  await expect(page.locator('[data-document]')).toHaveCount(2)
})

test('deleting a notebook asks first and can be undone', async () => {
  await notebookButton('(共通|Shared)').click()
  await button(/^(新しいノート|New notebook)$/).click()
  await page.keyboard.insertText('建築の計画')
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText('橋を直す')
  await notebookButton('建築の計画').click()
  await button(/^(ノートを削除|Delete notebook)$/).click()
  await expect(page.getByRole('alertdialog')).toContainText('建築の計画')
  await page.getByRole('alertdialog').getByRole('button', { name: /^(削除|Delete)$/ }).click()
  await expect.poll(() => saved().notes.length).toBe(0)
  await button(/^(元に戻す|Undo)$/).click()
  await expect(notebookButton('建築の計画')).toBeVisible()
  await expect(page.locator('textarea.note-text')).toHaveValue('橋を直す')
})

test('the transparency sliders show the real result while they move', async () => {
  await button(/^(メモ|Note)$/).click()
  await page.keyboard.insertText('透ける')
  const note = page.locator('[data-widget=note]')
  await note.getByRole('button', { name: /^(ゲーム中も表示|Show in game)$/ }).click()
  const slider = note.getByRole('slider')
  const box = (await slider.boundingBox())!
  const look = () =>
    page.evaluate(() => [
      // The part after the slash in "oklab(0.2 0 0 / 0.5)", which is left out for a solid color.
      / ([\d.]+)\)$/.exec(getComputedStyle(document.querySelector('[data-widget=note]')!).backgroundColor)?.[1] ?? '1',
      getComputedStyle(document.querySelector('[data-backdrop]')!).backgroundColor
    ])
  const before = await look()
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
  const during = await look()
  expect(Number(during[0])).toBeCloseTo(0.5, 1)
  expect(during[1]).toBe('rgba(0, 0, 0, 0)')
  await page.mouse.up()
  expect(await look()).toEqual(before)
  await setMode(page, 'passive')
  expect((await page.evaluate(() => getComputedStyle(document.querySelector('[data-widget=note]')!).backgroundColor))).toContain(`/ ${during[0]})`)
  // The text stays solid unless the person wants it to fade too.
  expect(await note.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  await setMode(page, 'active')
  await button(/^(設定|Settings)$/).click()
  await page.getByRole('checkbox', { name: /^(ゲーム中も文字は透かさない|Keep text solid in game)/ }).uncheck()
  await setMode(page, 'passive')
  expect(await note.evaluate((el) => getComputedStyle(el).opacity)).toBe(during[0])
})

test('the menu moves to any side by dragging, and stays there', async () => {
  const menu = page.locator('[data-dock]')
  const drag = async (x: number, y: number): Promise<void> => {
    const grip = (await menu.locator('[data-dock-grip]').boundingBox())!
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 5 })
    await page.mouse.up()
  }
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  for (const [side, x, y] of [['top', width / 2, 10], ['left', 10, height / 2], ['bottom', width / 2, height - 10], ['right', width - 10, height / 2]] as const) {
    await drag(x, y)
    await expect(menu).toHaveAttribute('data-dock', side)
    const box = (await menu.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(height)
  }
  // Panels open beside the menu, and new windows keep clear of it.
  await page.getByRole('button', { name: '設定' }).click()
  const box = (await menu.boundingBox())!
  const settings = (await page.getByRole('region', { name: '設定' }).boundingBox())!
  expect(settings.x + settings.width).toBeLessThanOrEqual(box.x)
  await expect.poll(() => saved()?.settings.dock).toBe('right')
})
