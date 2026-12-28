import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AppState } from '../src/shared/types'
import { launchApp, newDataDir, setMode, windowState } from './helpers'

// Pages that hang, crash, or fight for the keyboard.

let app: ElectronApplication
let page: Page
let dir: string
let server: Server
let base: string
const PAGES: Record<string, string> = {
  plain: '<title>plain</title><h1>plain</h1>',
  hang: '<title>hang</title><h1>hang</h1><script>setTimeout(() => { for (;;); }, 400)</script>',
  stay: `<title>stay</title><h1>stay</h1><script>addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = 'x' })</script>`,
  dialogs: `<title>dialogs</title><h1>dialogs</h1><script>for (let i = 0; i < 30; i++) { alert(i); confirm('?'); try { prompt('?') } catch {} }; document.title = 'done'</script>`,
  popups: `<title>popups</title><h1>popups</h1><button onclick="for (let i = 0; i < 40; i++) window.open('/plain?' + i)">go</button>`,
  thief: `<title>thief</title><input id=i><script>setInterval(() => { i.blur(); i.focus(); window.focus() }, 50)</script>`,
  keys: `<title>keys</title><input id=i autofocus><script>for (const t of ['keydown', 'keyup', 'keypress']) addEventListener(t, (e) => { e.preventDefault(); e.stopImmediatePropagation() }, true)</script>`,
  full: `<title>full</title><button onclick="document.documentElement.requestFullscreen().then(() => document.title = 'FULL', () => document.title = 'refused')">go</button>`,
  sound: `<title>sound</title><script>setInterval(async () => { const c = window.c ??= new AudioContext(); await c.resume(); if (!window.o) { window.o = new OscillatorNode(c); const g = new GainNode(c, { gain: 0.05 }); o.connect(g).connect(c.destination); o.start() } }, 200)</script>`,
  loop: `<title>loop</title><script>setTimeout(() => location.replace('/loop?' + Math.random()), 5)</script>`
}
const saved = (): AppState => JSON.parse(readFileSync(join(dir, 'data', 'data.json'), 'utf8')) as AppState
const address = () => page.getByLabel('アドレスまたは検索').or(page.locator('[data-widget=web] input')).first()
const guest = <T>(run: string): Promise<T> =>
  app.evaluate(({ webContents }, code) => webContents.getAllWebContents().find((w) => w.getType() === 'webview')!.executeJavaScript(code, true) as Promise<unknown>, run) as Promise<T>
const title = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => w.getType() === 'webview')?.getTitle() ?? '')
const go = async (name: string): Promise<void> => {
  await address().fill(`${base}/${name}`)
  await address().press('Enter')
}

test.beforeEach(async () => {
  server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end(PAGES[/^\/(\w+)/.exec(request.url!)?.[1] ?? ''] ?? '')
  }).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  dir = newDataDir()
  mkdirSync(join(dir, 'data'), { recursive: true })
  const text = { id: 'e', type: 'text', text: 'x', x: 10, y: 10, w: 0, size: 15, color: '' }
  writeFileSync(join(dir, 'data', 'data.json'), JSON.stringify({
    notes: [{ id: 'n', title: 'N', elements: [text] }],
    widgets: [
      { id: 'w', kind: 'note', refId: 'n', x: 20, y: 20, w: 400, h: 340, opacity: 1 },
      { id: 'b', kind: 'web', refId: '', x: 500, y: 20, w: 640, h: 520, opacity: 1 }
    ],
    settings: { welcomed: true }
  }))
  ;({ app, page } = await launchApp(dir))
})
test.afterEach(async () => {
  const child = app.process()
  await Promise.race([app.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  if (child.exitCode === null) child.kill('SIGKILL')
  server.closeAllConnections()
  server.close()
})

test('a page that hangs does not take the overlay with it', async () => {
  await go('hang')
  await expect.poll(title).toBe('hang')
  await page.waitForTimeout(900)
  await page.locator('textarea.note-text').fill('still works')
  await setMode(page, 'passive')
  await expect.poll(async () => (await windowState(app)).visible).toBe(false)
  await setMode(page, 'active')
  await go('plain')
  await expect.poll(title, { timeout: 8000 }).toBe('plain')
})

test('a page that crashes can be opened again', async () => {
  await go('plain')
  await expect.poll(title).toBe('plain')
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => w.getType() === 'webview')!.forcefullyCrashRenderer())
  await page.waitForTimeout(500)
  await expect(page.locator('[data-widget=web] [role=alert]')).toBeVisible()
  await page.locator('[data-widget=web]').getByRole('button', { name: '再読み込み' }).click()
  await expect.poll(() => guest('document.body.innerText').catch(() => '')).toBe('plain')
})

test('a page cannot keep the user from leaving', async () => {
  await go('stay')
  await expect.poll(title).toBe('stay')
  await guest('document.body.click()')
  await go('plain')
  await expect.poll(title).toBe('plain')
})

test('dialogs and new windows do not pile up', async () => {
  await go('dialogs')
  await expect.poll(title).toBe('done')
  await go('popups')
  await expect.poll(title).toBe('popups')
  await guest(`document.querySelector('button').click()`)
  await expect.poll(title).toBe('plain')
  expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(2)
})

test('a page cannot take the keyboard from a note', async () => {
  await go('thief')
  await expect.poll(title).toBe('thief')
  await page.locator('textarea.note-text').click()
  await page.waitForTimeout(400)
  await expect(page.locator('textarea.note-text')).toBeFocused()
  expect(await page.evaluate(() => document.hasFocus())).toBe(true)
  await app.evaluate(({ BrowserWindow }) => { for (const keyCode of ['a', 'b', 'c']) BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type: 'char', keyCode }) })
  await expect(page.locator('textarea.note-text')).toHaveValue(/abc/)
})

test('a page cannot swallow Escape', async () => {
  await go('keys')
  await expect.poll(title).toBe('keys')
  await page.locator('webview').click()
  await page.waitForTimeout(200)
  const press = () => app.evaluate(({ webContents }) => {
    const w = webContents.getFocusedWebContents()
    for (const type of ['keyDown', 'keyUp'] as const) w?.sendInputEvent({ type, keyCode: 'Escape' })
    return w?.getType()
  })
  await press()
  await page.waitForTimeout(400)
  if (await page.locator('[data-mode=active]').count()) await press()
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
})

test('a page cannot fill the screen', async () => {
  await go('full')
  await expect.poll(title).toBe('full')
  await guest(`document.querySelector('button').click()`)
  await page.waitForTimeout(800)
  const state = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())
  expect(state).toBe(false)
  await expect(page.locator('nav')).toBeVisible()
  const box = (await page.locator('webview').boundingBox())!
  expect(box.width).toBeLessThan(700)
})

test('a hidden page makes no sound', async () => {
  await go('sound')
  const audible = () => app.evaluate(({ webContents }) => { const w = webContents.getAllWebContents().find((x) => x.getType() === 'webview')!; return w.isCurrentlyAudible() && !w.isAudioMuted() })
  await expect.poll(audible).toBe(true)
  await setMode(page, 'passive')
  await expect.poll(audible, { timeout: 5000 }).toBe(false)
  await page.waitForTimeout(1500)
  expect(await audible()).toBe(false)
})

test('a page that reloads forever leaves the rest working', async () => {
  await go('loop')
  await page.waitForTimeout(3000)
  await page.locator('textarea.note-text').fill('typed during the loop')
  await expect.poll(() => JSON.stringify(saved().notes)).toContain('typed during the loop')
  await page.locator('[data-widget=web]').getByRole('button', { name: '閉じる' }).click()
  await expect(page.locator('webview')).toHaveCount(0)
})
