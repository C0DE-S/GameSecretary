import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AppState } from '../src/shared/types'
import { clickWindows, foregroundWindow, launchApp, newDataDir, powershell, pressHotkey, pressWindowsKeys, windowState } from './helpers'

// Impatient and clumsy use with real keys and a real mouse, over a stand-in game.
test.skip(process.platform !== 'win32', 'Needs a real Windows desktop')

let app: ElectronApplication
let page: Page
let game: ChildProcess
let log: string
let dir: string
const gameLog = (): string => (existsSync(log) ? readFileSync(log, 'utf8') : '')
const saved = (): AppState => JSON.parse(readFileSync(join(dir, 'data', 'data.json'), 'utf8')) as AppState

const INPUT = `Add-Type -Name V -Namespace W -MemberDefinition '
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);'
function Down($k) { [W.V]::keybd_event($k, 0, 0, [UIntPtr]::Zero) }
function Up($k) { [W.V]::keybd_event($k, 0, 2, [UIntPtr]::Zero) }
function Mouse($f) { [W.V]::mouse_event($f, 0, 0, 0, [UIntPtr]::Zero) }
function At($x, $y) { [W.V]::SetCursorPos($x, $y) | Out-Null; [W.V]::mouse_event(1, 1, 0, 0, [UIntPtr]::Zero) }
function Rest($ms) { Start-Sleep -Milliseconds $ms }
`
const input = (script: string): string => powershell(INPUT + script)
/** Holds Ctrl+Alt+key down, repeating like a real keyboard. */
const hold = (key: string, times: number, every = 35): string => {
  const code = key.toUpperCase().charCodeAt(0)
  return `Down 0x11; Down 0x12; 1..${times} | % { Down ${code}; Rest ${every} }; Up ${code}; Up 0x12; Up 0x11`
}
const tap = (key: string): string => hold(key, 1, 5)
const scale = () => app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)

/** The overlay is closed, and the game is really in charge again. */
async function gameHasKeyboard(): Promise<void> {
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  await expect.poll(async () => (await windowState(app)).focusable).toBe(false)
  await page.waitForTimeout(400)
  writeFileSync(log, '')
  pressWindowsKeys(0x57)
  await expect.poll(gameLog, { message: foregroundWindow() }).toContain('key W')
}
async function close(): Promise<void> {
  await page.waitForTimeout(700)
  if (await page.locator('[data-mode=active]').count()) pressHotkey('g')
  await gameHasKeyboard()
}

test.beforeEach(async () => {
  dir = newDataDir()
  log = join(dir, 'game.log')
  game = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/fake-game.ps1', '-Log', log])
  await expect.poll(gameLog, { timeout: 20_000 }).toContain('ready')
  clickWindows(5, 5)
  ;({ app, page } = await launchApp(dir))
  app.process().stderr?.on('data', (data: Buffer) => console.log(`app: ${data}`))
  await page.getByRole('button', { name: 'はじめる' }).click()
})
test.afterEach(async () => {
  input('Up 0x11; Up 0x12; Mouse 4')
  game.kill()
  await app.close()
})

test('double-clicking the close button gives the keyboard back', async () => {
  const s = await scale()
  const b = (await page.locator('nav .btn-primary').boundingBox())!
  const [x, y] = [Math.round((b.x + b.width / 2) * s), Math.round((b.y + b.height / 2) * s)]
  input(`At ${x} ${y}; Rest 100; Mouse 2; Mouse 4; Rest 60; Mouse 2; Mouse 4`)
  await gameHasKeyboard()
})

test('hammering the hotkey ends in a clean state', async () => {
  input(Array.from({ length: 21 }, () => `${tap('g')}; Rest 40`).join('\n'))
  await close()
})

test('holding the hotkey down toggles once', async () => {
  pressHotkey('g')
  await gameHasKeyboard()
  const flips = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    const g = globalThis as unknown as { shows: number }
    g.shows = 0
    w.on('show', () => g.shows++)
    return 0
  })
  expect(flips).toBe(0)
  input(hold('g', 25))
  await page.waitForTimeout(800)
  const shows = await app.evaluate(() => (globalThis as unknown as { shows: number }).shows)
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  expect(shows).toBe(1)
})

test('holding the new-note hotkey makes one note', async () => {
  input(hold('n', 25))
  await page.waitForTimeout(1200)
  expect(saved().notes).toHaveLength(1)
})

test('closing with the hotkey during a drag lets go of the window', async () => {
  await page.getByRole('button', { name: 'メモ', exact: true }).click()
  const s = await scale()
  const box = async () => (await page.locator('[data-widget]').boundingBox())!
  const b = await box()
  const [x, y] = [Math.round((b.x + 4) * s), Math.round((b.y + 5) * s)]
  input(`At ${x} ${y}; Rest 80; Mouse 2; 1..5 | % { At (${x} + 10 * $_) (${y} + 6 * $_); Rest 40 }; ${tap('g')}; Rest 500; Mouse 4; Rest 100; ${tap('g')}; Rest 700`)
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  const before = await box()
  input('1..5 | % { At (300 + 40 * $_) 300; Rest 40 }')
  expect(await box()).toEqual(before)
  await close()
})

test('the game quitting while the overlay is open does no harm', async () => {
  game.kill()
  await page.waitForTimeout(1200)
  if (await page.locator('[data-mode=active]').count()) pressHotkey('g')
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
  pressHotkey('g')
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  await page.getByRole('button', { name: 'メモ', exact: true }).click()
  await expect(page.locator('textarea.note-text')).toBeFocused()
})

test('random real keys and clicks leave overlay and game working', async ({}, { repeatEachIndex }) => {
  test.setTimeout(150_000)
  // Another course with each of --repeat-each.
  let seed = 7 + repeatEachIndex
  const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Windows' own dialog would stay in front, and rightly so.
  page.on('filechooser', () => undefined)
  const { width, height } = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().size)
  const s = await scale()
  for (let round = 0; round < 6; round++) {
    const steps = Array.from({ length: 40 }, () => {
      const at = `At ${next(Math.round(width * s))} ${next(Math.round((height - 60) * s))}`
      const kind = next(10)
      if (kind < 3) return `${at}; Mouse 2; Mouse 4`
      if (kind < 5) return `${at}; Mouse 2; Rest 20; At ${next(Math.round(width * s))} ${next(Math.round((height - 60) * s))}; Mouse 4`
      if (kind < 7) return tap('gsdnh'[next(5)])
      if (kind < 8) return 'Down 0x1B; Up 0x1B'
      return `Down ${0x41 + next(26)}; Rest 5; Up ${0x41 + next(26)}`
    })
    input(steps.map((x) => `${x}; Rest ${next(120)}`).join('\n') + '\n0x41..0x5A | % { Up $_ }')
    await close()
    pressHotkey('g')
    await expect(page.locator('[data-mode=active]')).toBeVisible()
    await expect(page.locator('nav')).toBeVisible()
  }
  expect(errors).toEqual([])
})
