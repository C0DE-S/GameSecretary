import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AppState } from '../src/shared/types'
import { launchApp, newDataDir, pressHotkey, setMode, windowState } from './helpers'

let app: ElectronApplication
let page: Page
let dir: string

const file = (): string => join(dir, 'data', 'data.json')
const saved = (): AppState | undefined => (existsSync(file()) ? (JSON.parse(readFileSync(file(), 'utf8')) as AppState) : undefined)
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
const pin = (kind: string) => page.locator(`[data-widget=${kind}]`).getByRole('button', { name: 'ゲーム中も表示' }).click()
const playing = (key: string, name: string) =>
  app.evaluate(({ BrowserWindow }, game) => BrowserWindow.getAllWindows()[0].webContents.send('event', { type: 'game', game }), { key, name })

test.beforeEach(async () => {
  dir = newDataDir()
  ;({ app, page } = await launchApp(dir))
  await button('はじめる').click()
})
test.afterEach(async () => {
  await app.close().catch(() => undefined)
})

test('a timer that runs out tells so over the game, and then gets out of the way', async () => {
  await button('タイマー').click()
  await page.getByPlaceholder('例 1:30').fill('0:03')
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: '名前' }).fill('ボス復活')
  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  await expect(page.getByText('ボス復活が終わりました')).toBeVisible()
  await expect.poll(() => windowState(app)).toEqual({ visible: true, focusable: false, onTop: true })
  await expect.poll(async () => (await windowState(app)).visible, { timeout: 10_000 }).toBe(false)
  await setMode(page, 'active')
  await expect(page.locator('[data-timer] time')).toHaveText('0:00')
  await expect.poll(() => saved()?.timers[0]).toMatchObject({ startedAt: 0, elapsed: 3000 })
})

test('a repeating timer starts its next round by itself', async () => {
  await button('タイマー').click()
  await page.getByPlaceholder('例 1:30').fill('2秒')
  await page.keyboard.press('Enter')
  await button('くり返す').click()
  await expect(page.getByText('0:02のタイマーが終わりました')).toBeVisible()
  await expect.poll(() => saved()?.timers[0].startedAt).toBeGreaterThan(0)
  await expect(page.getByText('0:02のタイマーが終わりました')).toHaveCount(1)
})

test('the shortcuts count and time while the overlay is closed', async () => {
  await button('カウンター').click()
  await page.getByPlaceholder('数えるものの名前').fill('デス')
  await page.keyboard.press('Enter')
  await button('タイマー').click()
  await button('5分').click()
  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  pressHotkey('c')
  pressHotkey('c')
  await expect(page.getByText('デス：2')).toBeVisible()
  pressHotkey('t')
  await expect(page.getByText(/^5:00のタイマーを一時停止/)).toBeVisible()
  await expect.poll(() => saved()?.counters[0].value).toBe(2)
  await expect.poll(() => saved()?.timers[0].startedAt).toBe(0)
  expect((await windowState(app)).focusable).toBe(false)
})

test('counters belong to a notebook, and have a goal', async () => {
  await playing('store:x', '勇者の冒険')
  await button('カウンター').click()
  await page.getByPlaceholder('数えるものの名前').fill('木材')
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: '目標' }).fill('2')
  await page.keyboard.press('Enter')
  await button('1増やす').click()
  await expect(page.getByLabel('目標を達成')).toHaveCount(0)
  await button('1増やす').click()
  await expect(page.getByLabel('目標を達成')).toBeVisible()
  await pin('counter')
  await setMode(page, 'passive')
  await expect(page.locator('[data-counter]')).toHaveText(/木材2 \/ 2/)
  // Another game does not show it.
  await playing('store:y', '別のゲーム')
  await expect(page.locator('[data-counter]')).toHaveCount(0)
})

test('a daily list is unticked at its time, and once only', async () => {
  await button('ToDo').click()
  await page.getByPlaceholder('やることを追加').fill('デイリークエスト')
  await page.keyboard.press('Enter')
  await button('くり返し').click()
  await page.getByRole('combobox', { name: 'くり返し' }).selectOption('day')
  await page.getByRole('checkbox', { name: 'デイリークエスト' }).check()
  await expect.poll(() => saved()?.todoLists[0]).toMatchObject({ repeat: { every: 'day', hour: 5 }, items: [{ done: true }] })
  await app.close()

  // The next day.
  const state = saved()!
  state.todoLists[0].resetAt -= 25 * 60 * 60 * 1000
  writeFileSync(file(), JSON.stringify(state))
  ;({ app, page } = await launchApp(dir))
  const box = page.getByRole('checkbox', { name: 'デイリークエスト' })
  await expect(box).not.toBeChecked()
  await box.check()
  await setMode(page, 'passive')
  await setMode(page, 'active')
  await expect(box).toBeChecked()
})

test('the trash gives a note back later, also after its notebook is deleted', async () => {
  await playing('store:x', '勇者の冒険')
  await button('メモ').click()
  await page.keyboard.insertText('大事なメモ')
  await button('ノート: 勇者の冒険').click()
  await button('ノートを削除').click()
  await page.getByRole('alertdialog').getByRole('button', { name: '削除' }).click()
  await expect.poll(() => saved()?.trash.length).toBe(1)
  await app.close()

  ;({ app, page } = await launchApp(dir))
  await button('ノート: 共通').click()
  await page.getByRole('button', { name: /^ごみ箱/ }).click()
  await button('元に戻す: 大事なメモ').click()
  await page.getByRole('button', { name: /^共通/ }).click()
  await page.getByRole('button', { name: /^大事なメモ/ }).click()
  await expect(page.locator('textarea.note-text')).toHaveValue('大事なメモ')
  await expect.poll(() => saved()?.trash.length).toBe(0)
})

test('a note left empty does not pile up', async () => {
  await button('メモ').click()
  await page.locator('[data-widget=note]').getByRole('button', { name: '閉じる（内容は残ります）' }).click()
  await expect.poll(() => saved()?.notes).toEqual([])
  expect(saved()?.trash).toEqual([])
})

test('the menu shows only what is chosen', async () => {
  await button('設定').click()
  await page.getByRole('checkbox', { name: '電卓' }).uncheck()
  await expect(page.locator('[data-dock]').getByRole('button', { name: '電卓' })).toHaveCount(0)
  await expect.poll(() => saved()?.settings.hiddenItems).toEqual(['calc'])
  await page.getByRole('checkbox', { name: '電卓' }).check()
  await expect(page.locator('[data-dock]').getByRole('button', { name: '電卓' })).toBeVisible()
})

test('over the game, a window takes no more room than its contents', async () => {
  await button('ToDo').click()
  await page.getByPlaceholder('やることを追加').fill('剣を作る')
  await page.keyboard.press('Enter')
  await pin('todo')
  const list = page.locator('[data-widget=todo]')
  const open = (await list.boundingBox())!
  await setMode(page, 'passive')
  expect((await list.boundingBox())!.height).toBeLessThan(open.height / 2)
  await setMode(page, 'active')
  expect((await list.boundingBox())!.height).toBe(open.height)
})

test('shapes are drawn, reshaped, moved, erased and undone', async () => {
  await button('メモ').click()
  await page.keyboard.insertText('図')
  await page.locator('[data-tool=shape]').click()
  await button('四角').click()
  const board = (await page.locator('[data-board]').boundingBox())!
  const drag = async (x1: number, y1: number, x2: number, y2: number): Promise<void> => {
    await page.mouse.move(board.x + x1, board.y + y1)
    await page.mouse.down()
    await page.mouse.move(board.x + x2, board.y + y2, { steps: 6 })
    await page.mouse.up()
  }
  const shape = () => saved()?.notes[0]?.elements.find((e) => e.type === 'shape')
  await drag(60, 80, 200, 160)
  await expect.poll(shape).toMatchObject({ shape: 'rect', from: [60, 80], to: [200, 160] })
  // Shift makes the sides equal.
  await page.keyboard.down('Shift')
  await drag(250, 80, 300, 100)
  await page.keyboard.up('Shift')
  await expect.poll(() => saved()?.notes[0]?.elements.at(-1)).toMatchObject({ from: [250, 80], to: [300, 130] })
  await page.locator('[data-tool=select]').click()
  await page.mouse.click(board.x + 130, board.y + 80)
  await drag(200, 160, 220, 200)
  await expect.poll(shape).toMatchObject({ from: [60, 80], to: [220, 200] })
  await drag(140, 80, 150, 90)
  await expect.poll(shape).toMatchObject({ from: [70, 90], to: [230, 210] })
  await page.locator('[data-tool=eraser]').click()
  await page.mouse.click(board.x + 150, board.y + 90)
  await expect(page.locator('[data-shape]')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-shape]')).toHaveCount(2)
  // It stops at the edge, where it can still be taken hold of.
  await page.locator('[data-tool=select]').click()
  await drag(150, 90, -300, -300)
  await expect.poll(shape).toMatchObject({ from: [0, 0], to: [160, 120] })
  // Going back to where the drag began leaves nothing behind.
  await page.locator('[data-tool=shape]').click()
  await page.mouse.move(board.x + 250, board.y + 200)
  await page.mouse.down()
  await page.mouse.move(board.x + 300, board.y + 230)
  await page.mouse.move(board.x + 250, board.y + 200)
  await page.mouse.up()
  await expect(page.locator('[data-shape]')).toHaveCount(2)
})

test('panels stay within a small screen at the largest size', async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1024, height: 640 }))
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(640)
  await button('設定').click()
  await page.getByRole('combobox', { name: '表示サイズ' }).selectOption('1.5')
  for (const side of ['bottom', 'top', 'left', 'right']) {
    if ((await page.getByRole('region', { name: '設定' }).count()) === 0) await button('設定').click()
    await page.getByRole('combobox', { name: 'メニューの位置' }).selectOption(side)
    for (const name of ['設定', 'ノート']) {
      const panel = page.getByRole('region', { name, exact: true })
      if ((await panel.count()) === 0) await page.locator('[data-dock]').getByRole('button', { name: new RegExp(`^${name}`) }).click()
      const box = (await panel.boundingBox())!
      expect(box.x, `${name} ${side}`).toBeGreaterThanOrEqual(0)
      expect(box.y, `${name} ${side}`).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, `${name} ${side}`).toBeLessThanOrEqual(1024)
      expect(box.y + box.height, `${name} ${side}`).toBeLessThanOrEqual(640)
      await panel.getByRole('button', { name: '閉じる' }).click()
    }
  }
})

test('everything can be saved to one file and loaded again', async () => {
  const path = join(dir, 'export.zip')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath })
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [filePath] })
  }, path)
  await button('メモ').click()
  await page.keyboard.insertText('最初の内容')
  await button('設定').click()
  await page.getByRole('tab', { name: '全般' }).click()
  await button('ファイルに保存').click()
  await expect(page.getByText('ファイルに保存しました')).toBeVisible()

  await page.keyboard.press('Escape')
  await page.locator('textarea.note-text').fill('後で変えた内容')
  await expect.poll(() => JSON.stringify(saved()?.notes)).toContain('後で変えた')
  const load = async (): Promise<void> => {
    await button('設定').click()
    await page.getByRole('tab', { name: '全般' }).click()
    await button('ファイルから読み込む').click()
    await button('ファイルを選ぶ').click()
  }
  await load()
  await expect(page.getByText('内容を入れ替えました')).toBeVisible()
  await expect(page.locator('textarea.note-text')).toHaveValue('最初の内容')
  await expect(page.locator('[data-mode=active]')).toBeVisible()

  // What was there before is kept as a backup.
  await button('設定').click()
  await page.getByRole('tab', { name: '全般' }).click()
  const backups = page.getByRole('combobox', { name: '自動バックアップから戻す' })
  await backups.selectOption({ index: 1 })
  await button('戻す').click()
  await expect(page.locator('textarea.note-text')).toHaveValue('後で変えた内容')

  // A wrong file changes nothing.
  writeFileSync(path, 'これは違うファイル')
  await load()
  await expect(page.getByText('読み込めませんでした。今の内容は変わっていません。')).toBeVisible()
  await expect(page.locator('textarea.note-text')).toHaveValue('後で変えた内容')
})

test('a note can be copied as a picture', async () => {
  await button('メモ').click()
  await page.keyboard.insertText('ボスは氷が弱点\n' + 'とても長い一行で、折り返しの位置も画面と同じになるはずです。'.repeat(4))
  await page.locator('[data-tool=shape]').click()
  const board = (await page.locator('[data-board]').boundingBox())!
  await page.mouse.move(board.x + 60, board.y + 200)
  await page.mouse.down()
  await page.mouse.move(board.x + 200, board.y + 260, { steps: 4 })
  await page.mouse.up()
  await button('メモを画像としてコピー').click()
  await expect(page.getByText(/^画像としてコピーしました/)).toBeVisible()
  const [width, height] = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const image = await createImageBitmap(await item.getType('image/png'))
    return [image.width, image.height]
  })
  expect(width).toBeGreaterThan(800)
  expect(height).toBeGreaterThan(520)
  // What was copied can go into another note.
  await button('メモ').click()
  await page.keyboard.press('Control+v')
  await expect(page.locator('[data-board] img')).toHaveCount(1)
})

test('windows stick to each other', async () => {
  await button('電卓').click()
  const box = async (kind: string) => (await page.locator(`[data-widget=${kind}]`).boundingBox())!
  // On a small screen there is room beside it only at the left edge.
  const start = await box('calc')
  await page.mouse.move(start.x + 30, start.y + 12)
  await page.mouse.down()
  await page.mouse.move(0, start.y + 12, { steps: 8 })
  await page.mouse.up()
  await button('タイマー').click()
  const [calc, timer] = [await box('calc'), await box('timer')]
  await page.mouse.move(timer.x + 30, timer.y + 12)
  await page.mouse.down()
  await page.mouse.move(calc.x + calc.width + 13 + 30, calc.y + 5 + 12, { steps: 8 })
  await page.mouse.up()
  expect(await box('timer')).toMatchObject({ x: calc.x + calc.width + 8, y: calc.y })
})

test('the first closed note says where to find it again', async () => {
  await button('メモ').click()
  await page.keyboard.insertText('どこへ行く')
  const close = () => page.locator('[data-widget=note]').getByRole('button', { name: /^閉じる/ }).click()
  await close()
  await button('ノートを開く').click()
  await page.locator('[data-document]').getByRole('button', { name: /どこへ行く/ }).first().click()
  await expect(page.locator('textarea.note-text')).toHaveValue('どこへ行く')
  await close()
  await expect(page.locator('[data-widget=note]')).toHaveCount(0)
  await expect(button('ノートを開く')).toHaveCount(0)
})

test('any font on the computer can be chosen', async () => {
  await button('設定').click()
  const font = page.getByRole('combobox', { name: 'フォント' })
  await expect.poll(() => font.locator('optgroup option').count()).toBeGreaterThan(1)
  const name = (await font.locator('optgroup option').first().getAttribute('value'))!
  await font.selectOption(name)
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain(name)
  await expect.poll(() => saved()?.settings.font).toBe(name)
})
