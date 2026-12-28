import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { clickWindows, foregroundWindow, launchApp, newDataDir, powershell, pressHotkey, pressWindowsKeys, windowState } from './helpers'

test.skip(process.platform !== 'win32', 'Needs a real Windows desktop')

const SHOTS = 'test-results/desktop'
let app: ElectronApplication
let page: Page
let game: ChildProcess
let log: string
let dir: string

const gameLog = (): string => (existsSync(log) ? readFileSync(log, 'utf8') : '')

/** SteelBlue, the color of the stand-in game. */
const GAME_COLOR = '70,130,180'

/** Photographs the real desktop and returns the colors (red, green, blue) at the given points. */
function photograph(name: string, points: [number, number][] = []): string[] {
  mkdirSync(SHOTS, { recursive: true })
  const colors = points.map(([x, y]) => `$c = $i.GetPixel(${Math.round(x)}, ${Math.round(y)}); "$($c.R),$($c.G),$($c.B)"`)
  return powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$i.Save((Join-Path (Get-Location) '${SHOTS}/${name}.png'))
${colors.join('\n')}`)
    .trim()
    .split(/\r?\n/)
}

test.beforeEach(async () => {
  dir = newDataDir()
  log = join(dir, 'game.log')
  game = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/fake-game.ps1', '-Log', log])
  await expect.poll(gameLog, { timeout: 20_000 }).toContain('ready')
  // Someone is playing: the game has the keyboard before the overlay starts.
  clickWindows(5, 5)
  pressWindowsKeys(0x46)
  await expect.poll(gameLog).toContain('key F')
  writeFileSync(log, '')
  ;({ app, page } = await launchApp(dir))
  app.process().stderr?.on('data', (data: Buffer) => console.log(`app: ${data}`))
  await page.getByRole('button', { name: 'はじめる' }).click()
})
test.afterEach(async () => {
  game.kill()
  await app.close()
})

test('a pinned note stays above the game while the game gets every key and click', async () => {
  await page.getByRole('button', { name: 'メモ', exact: true }).click()
  await page.keyboard.insertText('ボスの弱点は炎。\n左の柱の裏に宝箱がある。')
  const note = page.locator('[data-widget=note]')
  await note.getByRole('button', { name: 'ゲーム中も表示' }).click()
  photograph('open')
  // Drawn by the card where there is one, but not on a layer of its own, which flickers above browsers.
  const gpu = await app.evaluate(({ app: a }) => a.getGPUFeatureStatus().gpu_compositing)
  expect(gpu.startsWith('enabled')).toBe(!!process.env.GS_ARGS)
  const info = JSON.stringify(await app.evaluate(({ app: a }) => a.getGPUInfo('complete')))
  expect(info).toContain('"directComposition":false')
  const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)

  pressHotkey('g')
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  await expect.poll(() => windowState(app)).toEqual({ visible: true, focusable: false, onTop: true })
  await page.waitForTimeout(500)
  const box = (await note.boundingBox())!
  // What the monitor really shows: the note above the game, and the bare game beside it.
  const [onNote, beside] = photograph('playing', [
    [(box.x + box.width / 2) * scale, (box.y + box.height / 2) * scale],
    [10, 10]
  ])
  expect(beside).toBe(GAME_COLOR)
  expect(onNote).not.toBe(GAME_COLOR)
  // The keyboard belongs to the game again before anything is clicked.
  pressWindowsKeys(0x41)
  await expect.poll(gameLog, { message: foregroundWindow() }).toContain('key A')

  // Straight through the middle of the note.
  clickWindows(Math.round((box.x + box.width / 2) * scale), Math.round((box.y + box.height / 2) * scale))
  await expect.poll(gameLog).toContain('click')
  pressWindowsKeys(0x57)
  await expect.poll(gameLog).toContain('key W')
  await expect(page.locator('textarea.note-text')).toHaveValue('ボスの弱点は炎。\n左の柱の裏に宝箱がある。')
})

test('a pinned note stays above a game that is always on top, and beside another overlay', async () => {
  pressHotkey('g')
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  const onTop = join(dir, 'on-top.log')
  const topGame = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/fake-game.ps1', '-Log', onTop, '-OnTop'])
  const topLog = (): string => (existsSync(onTop) ? readFileSync(onTop, 'utf8') : '')
  let overlay: ChildProcess | undefined
  try {
    await expect.poll(topLog, { timeout: 20_000 }).toContain('ready')
    // Windows does not always let a program that just started take the keyboard.
    clickWindows(5, 5)
    await expect.poll(topLog).toContain('click 5 5')
    writeFileSync(onTop, '')
    pressHotkey('n')
    await expect(page.locator('textarea.note-text')).toBeFocused()
    await page.keyboard.insertText('最前面のゲーム')
    const note = page.locator('[data-widget=note]')
    await note.getByRole('button', { name: 'ゲーム中も表示' }).click()
    pressHotkey('g')
    await expect.poll(() => windowState(app)).toEqual({ visible: true, focusable: false, onTop: true })
    await page.waitForTimeout(500)
    const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
    const box = (await note.boundingBox())!
    const onNote: [number, number] = [(box.x + box.width / 2) * scale, (box.y + box.height / 2) * scale]

    // Windows raises a window that is clicked.
    clickWindows(20, 20)
    await expect.poll(topLog).toContain('click 20 20')
    console.log('Right after the click:', photograph('always-on-top-clicked', [onNote])[0])
    await page.waitForTimeout(1500)
    expect(photograph('always-on-top', [onNote])[0]).not.toBe(GAME_COLOR)

    // Discord's overlay is a see-through window on top of everything that lets clicks through.
    const shown = join(dir, 'overlay.log')
    overlay = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/fake-overlay.ps1', '-Log', shown])
    await expect.poll(() => existsSync(shown), { timeout: 20_000 }).toBe(true)
    await page.waitForTimeout(1500)
    const [noteNow, badge, beside] = photograph('other-overlay', [onNote, [60, 60], [60, 300]])
    expect(noteNow).not.toBe(GAME_COLOR)
    expect(badge).toBe('255,140,0')
    expect(beside).toBe(GAME_COLOR)
    clickWindows(Math.round(onNote[0]), Math.round(onNote[1]))
    await expect.poll(() => topLog().split('click').length).toBe(3)
  } finally {
    topGame.kill()
    overlay?.kill()
  }
})

test('closing the overlay gives the keyboard back without a click', async () => {
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  const metrics = await app.evaluate(({ app: a }) =>
    a.getAppMetrics().map((m) => `${m.type} ${Math.round((m.memory.privateBytes ?? 0) / 1024)} MB`)
  )
  console.log('Memory while closed:', metrics.join(', '))
  pressWindowsKeys(0x57)
  await expect.poll(gameLog, { message: foregroundWindow() }).toContain('key W')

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
  await page.getByLabel(/^ゲーム中に表示しているものをマウスで操作する/).check()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  pressHotkey('g')
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  await page.getByRole('button', { name: 'ToDo' }).click()
  await page.getByPlaceholder('やることを追加').fill('剣を作る')
  await page.keyboard.press('Enter')
  await page.locator('[data-widget=todo]').getByRole('button', { name: 'ゲーム中も表示' }).click()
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
  await page.getByRole('button', { name: 'メモ', exact: true }).click()
  await page.keyboard.insertText('写らないメモ')
  const note = page.locator('[data-widget=note]')
  await note.getByRole('button', { name: 'ゲーム中も表示' }).click()
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).focusable).toBe(false)
  await page.waitForTimeout(500)
  const box = (await note.boundingBox())!
  pressHotkey('d')
  await expect.poll(() => readdirSync(join(dir, 'data', 'images')).length).toBe(1)
  await expect(page.locator('[data-board] img')).toHaveCount(1)
  const file = join(dir, 'data', 'images', readdirSync(join(dir, 'data', 'images'))[0])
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
  const [onNote] = photograph('after-screenshot', [[box.x + box.width / 2, box.y + box.height / 2]])
  expect(onNote).not.toBe(GAME_COLOR)
  // And the screen follows what the page does from then on.
  pressHotkey('g')
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  await page.waitForTimeout(500)
  expect(photograph('reopened', [[10, 10]])[0]).not.toBe(GAME_COLOR)
})

test('recognizes the game in front and opens its notebook again next time', async () => {
  const notebook = page.getByRole('button', { name: 'ノート: Fake Quest' })
  await expect(notebook).toBeVisible()
  await page.getByRole('button', { name: 'メモ', exact: true }).click()
  await page.keyboard.insertText('宝箱は左の柱の裏')
  await page.locator('[data-widget=note]').getByRole('button', { name: 'ゲーム中も表示' }).click()
  await notebook.click()
  await page.getByRole('button', { name: '共通', exact: true }).click()
  await expect(page.getByRole('button', { name: 'ノート: 共通' })).toBeVisible()
  await app.close()

  clickWindows(5, 5)
  ;({ app, page } = await launchApp(dir))
  await expect(page.getByRole('button', { name: 'ノート: Fake Quest' })).toBeVisible()
  pressHotkey('g')
  await expect(page.locator('[data-mode=passive] [data-widget=note]')).toBeVisible()
})

const areas = () =>
  app.evaluate(({ BrowserWindow, screen }) => {
    const { bounds, workArea } = screen.getPrimaryDisplay()
    return { window: BrowserWindow.getAllWindows()[0].getBounds(), bounds, workArea }
  })

test('covers the taskbar over a full-screen game', async () => {
  const { window, bounds, workArea } = await areas()
  console.log('Screen', bounds, 'without taskbar', workArea)
  expect(window).toEqual(bounds)
  const row = bounds.height - 12
  const colors = photograph('over-game', [[10, 10], [10, row], [30, row], [bounds.width - 30, row]])
  expect(new Set(colors).size, colors.join(' ')).toBe(1)
  // Also after the taskbar had a reason to come forward.
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).visible).toBe(true)
  await page.waitForTimeout(1500)
  const later = photograph('over-game-later', [[10, 10], [10, row], [30, row], [bounds.width - 30, row]])
  expect(new Set(later).size, later.join(' ')).toBe(1)
})

test('leaves the taskbar free on the desktop, and closes when it is used', async () => {
  pressHotkey('g')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  game.kill()
  await page.waitForTimeout(1500)
  pressHotkey('g')
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  const { window, bounds, workArea } = await areas()
  photograph('on-desktop')
  expect(workArea.height).toBeLessThan(bounds.height)
  expect(window).toEqual(workArea)
  await page.getByRole('button', { name: 'メモ', exact: true }).click()
  await page.locator('[data-widget=note]').getByRole('button', { name: 'ゲーム中も表示' }).click()
  clickWindows(Math.round(bounds.width * 0.6), bounds.height - 10)
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  // The pinned note stays, and still leaves the taskbar free.
  await page.waitForTimeout(1500)
  expect(await windowState(app)).toEqual({ visible: true, focusable: false, onTop: true })
  expect((await areas()).window).toEqual(workArea)
  photograph('on-desktop-closed')
})

test('the graphics card is left alone when asked to', async () => {
  test.skip(!process.env.GS_ARGS, 'Needs a graphics card, or Windows standing in for one')
  const compositing = (): Promise<string> => app.evaluate(({ app: a }) => a.getGPUFeatureStatus().gpu_compositing)
  expect(await compositing()).toMatch(/^enabled/)
  await page.getByRole('button', { name: '設定' }).click()
  await page.getByRole('tab', { name: '全般' }).click()
  await page.getByLabel(/^グラフィックアクセラレーション/).uncheck()
  await expect(page.getByRole('button', { name: '再起動' })).toBeVisible()
  await app.close()
  ;({ app, page } = await launchApp(dir))
  expect(await compositing()).toMatch(/^disabled/)
  await page.getByRole('button', { name: 'メモ', exact: true }).click()
  await page.locator('[data-widget=note]').getByRole('button', { name: 'ゲーム中も表示' }).click()
  pressHotkey('g')
  await expect.poll(() => windowState(app)).toEqual({ visible: true, focusable: false, onTop: true })
})
