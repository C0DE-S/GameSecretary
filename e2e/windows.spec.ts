import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { clickWindows, launchApp, newDataDir, powershell, pressHotkey, pressWindowsKeys, windowState } from './helpers'

test.skip(process.platform !== 'win32', 'Needs a real Windows desktop')

const SHOTS = 'test-results/desktop'
let app: ElectronApplication
let page: Page
let game: ChildProcess
let log: string
let dir: string

const gameLog = (): string => (existsSync(log) ? readFileSync(log, 'utf8') : '')

/** Photographs the real desktop, so it shows what the compositor puts on the screen. */
function photograph(name: string): void {
  mkdirSync(SHOTS, { recursive: true })
  powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$i.Save((Join-Path (Get-Location) '${SHOTS}/${name}.png'))`)
}

test.beforeEach(async () => {
  dir = newDataDir()
  log = join(dir, 'game.log')
  game = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/fake-game.ps1', '-Log', log])
  await expect.poll(gameLog, { timeout: 20_000 }).toContain('ready')
  ;({ app, page } = await launchApp(dir))
  await page.getByRole('button', { name: 'はじめる' }).click()
})
test.afterEach(async () => {
  game.kill()
  await app.close()
})

test('a pinned note stays above the game while the game gets every key and click', async () => {
  await page.getByRole('button', { name: /^新しいメモ/ }).click()
  await page.keyboard.insertText('ボスの弱点は炎。\n左の柱の裏に宝箱がある。')
  const note = page.locator('[data-widget=note]')
  await note.getByRole('button', { name: /^ピン留め/ }).click()
  photograph('open')
  const box = (await note.boundingBox())!
  const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)

  pressHotkey('g')
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  await expect.poll(() => windowState(app)).toEqual({ visible: true, focusable: false, onTop: true })
  await page.waitForTimeout(500)
  photograph('playing')

  // Straight through the middle of the note.
  clickWindows(Math.round((box.x + box.width / 2) * scale), Math.round((box.y + box.height / 2) * scale))
  await expect.poll(gameLog).toContain('click')
  pressWindowsKeys(0x57)
  await expect.poll(gameLog).toContain('key W')
  await expect(page.locator('textarea.note-text')).toHaveValue('ボスの弱点は炎。\n左の柱の裏に宝箱がある。')
})

test('closing the overlay gives the keyboard back without a click', async () => {
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  const metrics = await app.evaluate(({ app: a }) =>
    a.getAppMetrics().map((m) => `${m.type} ${Math.round((m.memory.privateBytes ?? 0) / 1024)} MB`)
  )
  console.log('Memory while closed:', metrics.join(', '))
  pressWindowsKeys(0x57)
  await expect.poll(gameLog).toContain('key W')

  // And opening it takes the keyboard, so typing cannot reach the game.
  pressHotkey('n')
  await expect(page.locator('textarea.note-text')).toBeFocused()
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
  pressWindowsKeys(0x51)
  await expect(page.locator('textarea.note-text')).toHaveValue('q')
  expect(gameLog()).not.toContain('key Q')
})

test('a clickable pin takes clicks, and the rest still goes to the game', async () => {
  await page.getByRole('button', { name: '設定' }).click()
  await page.getByRole('tab', { name: '全般' }).click()
  await page.getByLabel(/^ピン留めしたものをクリック/).check()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  pressHotkey('g')
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  await page.getByRole('button', { name: 'ToDo' }).click()
  await page.getByPlaceholder('やることを追加').fill('剣を作る')
  await page.keyboard.press('Enter')
  await page.locator('[data-widget=todo]').getByRole('button', { name: /^ピン留め/ }).click()
  const box = page.getByRole('checkbox', { name: '剣を作る' })
  const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).focusable).toBe(false)
  await page.waitForTimeout(500)
  const at = (await box.boundingBox())!
  clickWindows(Math.round((at.x + at.width / 2) * scale), Math.round((at.y + at.height / 2) * scale))
  await expect(box).toBeChecked()
  expect(gameLog()).not.toContain('click')
  clickWindows(20, 20)
  await expect.poll(gameLog).toContain('click 20 20')
  pressWindowsKeys(0x57)
  await expect.poll(gameLog).toContain('key W')
})

test('screenshots show the game without the overlay on it', async () => {
  await page.getByRole('button', { name: /^新しいメモ/ }).click()
  await page.keyboard.insertText('写らないメモ')
  const note = page.locator('[data-widget=note]')
  await note.getByRole('button', { name: /^ピン留め/ }).click()
  const box = (await note.boundingBox())!
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).focusable).toBe(false)
  await page.waitForTimeout(500)
  pressHotkey('d')
  await expect.poll(() => readdirSync(join(dir, 'images')).length).toBe(1)
  await expect(page.locator('[data-board] img')).toHaveCount(1)
  const file = join(dir, 'images', readdirSync(join(dir, 'images'))[0])
  const color = await app.evaluate(
    ({ nativeImage, screen }, [path, x, y]) => {
      const image = nativeImage.createFromPath(path as string)
      const { width } = image.getSize()
      const scale = width / screen.getPrimaryDisplay().bounds.width
      const at = (Math.round((y as number) * scale) * width + Math.round((x as number) * scale)) * 4
      return [...image.toBitmap().subarray(at, at + 3)]
    },
    [file, box.x + box.width / 2, box.y + box.height / 2]
  )
  // SteelBlue, the color of the game window, as blue, green, red.
  expect(color).toEqual([180, 130, 70])
  // The pinned note is back afterwards.
  await page.waitForTimeout(300)
  photograph('after-screenshot')
})
