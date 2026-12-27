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
