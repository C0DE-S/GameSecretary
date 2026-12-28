import { existsSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AppState } from '../src/shared/types'
import { launchApp, newDataDir, setMode } from './helpers'

let app: ElectronApplication
let page: Page
let dir: string
let server: Server
let site: string
let visits: string[]

const saved = (): AppState | undefined => {
  const file = join(dir, 'data', 'data.json')
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as AppState) : undefined
}
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
const address = () => page.getByRole('textbox', { name: '検索、またはアドレスを入力' })
const visit = async (url: string): Promise<void> => {
  await address().fill(url)
  await address().press('Enter')
}
/** Runs code in the web page. Gives undefined when there is no answer, as when the page is just being replaced. */
const inPage = <T>(code: string): Promise<T> =>
  app.evaluate(
    ({ webContents }, script) =>
      Promise.race([
        webContents.getAllWebContents().find((c) => c.getType() === 'webview')!.executeJavaScript(script) as Promise<unknown>,
        new Promise((done) => setTimeout(done, 1500))
      ]),
    code
  ) as Promise<T>

test.beforeEach(async () => {
  visits = []
  server = createServer((request, response) => {
    visits.push(request.url!)
    if (request.url === '/file') response.setHeader('content-disposition', 'attachment; filename=a.txt')
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(`<title>攻略 ${request.url}</title><h1>${request.url}</h1><a id=new target=_blank href=/second>next</a><div style="height:3000px">`)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  dir = newDataDir()
  ;({ app, page } = await launchApp(dir))
  await button('はじめる').click()
  await button('ブラウザ').click()
})
test.afterEach(async () => {
  await app.close().catch(() => undefined)
  server.close()
})

test('opens pages, goes back, and keeps favorites', async () => {
  await visit(`${site}/first`)
  await expect.poll(() => inPage('document.title')).toBe('攻略 /first')
  await button('お気に入りに追加').click()
  // A link that asks for a new window stays in this one.
  await inPage(`document.getElementById('new').click()`)
  await expect(address()).toHaveValue(`${site}/second`)
  await button('戻る').click()
  await expect(address()).toHaveValue(`${site}/first`)
  await button('最初の画面').click()
  await expect(page.locator('[data-bookmark]')).toHaveText('攻略 /first')
  await page.locator('[data-bookmark] button').first().click()
  await expect(address()).toHaveValue(`${site}/first`)
  await expect.poll(() => saved()?.bookmarks).toMatchObject([{ title: '攻略 /first', url: `${site}/first` }])
})

test('the page stays as it was while the overlay is closed', async () => {
  await visit(`${site}/long`)
  await expect.poll(() => inPage('document.readyState')).toBe('complete')
  await inPage('scrollTo(0, 500)')
  await setMode(page, 'passive')
  await expect(page.locator('[data-widget=web]')).toBeHidden()
  await setMode(page, 'active')
  await expect(page.locator('[data-widget=web]')).toBeVisible()
  expect(await inPage('scrollY')).toBe(500)
  // Shown in game, it keeps its size too.
  await page.locator('[data-widget=web]').getByRole('button', { name: 'ゲーム中も表示' }).click()
  const { height } = (await page.locator('[data-widget=web]').boundingBox())!
  await setMode(page, 'passive')
  expect((await page.locator('[data-widget=web]').boundingBox())!.height).toBe(height)
  expect(await inPage('scrollY')).toBe(500)
  expect(visits.filter((v) => v === '/long')).toHaveLength(1)
})

test('web pages have no access to the overlay, the computer or other programs', async () => {
  await visit(`${site}/first`)
  await expect.poll(() => inPage('document.readyState')).toBe('complete')
  expect(await inPage('[typeof gs, typeof require, typeof process].join()')).toBe('undefined,undefined,undefined')
  expect(await inPage(`Notification.requestPermission()`)).toBe('denied')
  await inPage(`location.href = 'file:///etc/passwd'`).catch(() => undefined)
  await inPage(`location.href = 'steam://run/1'`).catch(() => undefined)
  await page.waitForTimeout(300)
  expect(await inPage('location.pathname')).toBe('/first')
  await inPage(`location.href = '/file'`).catch(() => undefined)
  await expect(page.getByText(/^ダウンロードは、いつものブラウザ/)).toBeVisible()
  expect(await inPage('navigator.userAgent')).not.toMatch(/electron|gamesecretary/i)
})

test('a page that cannot be reached says so', async () => {
  await visit('http://127.0.0.1:1/')
  await expect(page.getByText('ページを開けませんでした。')).toBeVisible()
  await expect(page.getByRole('button', { name: /を検索$/ })).toBeHidden()
  await visit('127.0.0.1:1/x')
  await expect(page.getByRole('button', { name: '「127.0.0.1:1/x」を検索' })).toBeVisible()
  await visit(`${site}/first`)
  await expect(page.getByText('ページを開けませんでした。')).toBeHidden()
})

test('Escape leaves the page first, then closes the overlay', async () => {
  await visit(`${site}/first`)
  await expect.poll(() => inPage('document.readyState')).toBe('complete')
  await page.locator('webview').click()
  await expect.poll(() => inPage('document.hasFocus()')).toBe(true)
  const escape = () =>
    app.evaluate(({ webContents }) => {
      const focused = webContents.getFocusedWebContents()!
      focused.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
      focused.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
      return focused.getType()
    })
  expect(await escape()).toBe('webview')
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('BODY')
  await page.waitForTimeout(200)
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  await escape()
  await expect(page.locator('[data-mode=passive]')).toBeAttached()
})

test('a window can be dragged across a web page', async () => {
  await visit(`${site}/first`)
  await button('電卓').click()
  const calc = page.locator('[data-widget=calc]')
  const web = (await page.locator('webview').boundingBox())!
  const from = (await calc.boundingBox())!
  await page.mouse.move(from.x + 30, from.y + 12)
  await page.mouse.down()
  await page.mouse.move(web.x + 100, web.y + 60, { steps: 10 })
  await page.mouse.up()
  expect(Math.round((await calc.boundingBox())!.x)).toBe(Math.round(web.x + 70))
})

test('a link in a note opens in the browser', async () => {
  await visit(`${site}/first`)
  await button('メモ').click()
  await page.keyboard.insertText(`${site}/second を見る`)
  await page.locator('textarea.note-text').click({ position: { x: 30, y: 12 }, modifiers: ['Control'] })
  await expect(address()).toHaveValue(`${site}/second`)
  // Also when the browser has not been used yet.
  await page.locator('[data-widget=web]').getByRole('button', { name: '閉じる' }).click()
  await page.locator('textarea.note-text').click({ position: { x: 30, y: 12 }, modifiers: ['Control'] })
  await expect(page.locator('[data-widget=web]')).toBeVisible()
  await expect(address()).toHaveValue(`${site}/second`)
})

test('a page that hangs is ended when it goes out of sight', async () => {
  await visit(`${site}/first`)
  await expect.poll(() => inPage('document.readyState')).toBe('complete')
  void inPage('for (;;);').catch(() => undefined)
  await page.waitForTimeout(200)
  await setMode(page, 'passive')
  await page.waitForTimeout(11_000)
  await setMode(page, 'active')
  await expect(page.getByText(/^ページが動かなくなった/)).toBeVisible()
  await button('もう一度試す').click()
  await expect.poll(() => inPage('document.title')).toBe('攻略 /first')
})

test('a page that is only busy when it goes out of sight is kept', async () => {
  for (const hiddenFor of [500, 4000]) {
    await visit(`${site}/busy${hiddenFor}`)
    await expect.poll(() => inPage('location.pathname + document.readyState')).toBe(`/busy${hiddenFor}complete`)
    await inPage('void (window.kept = 1)')
    void inPage('{ const end = Date.now() + 2500; while (Date.now() < end); }').catch(() => undefined)
    await page.waitForTimeout(200)
    await setMode(page, 'passive')
    await page.waitForTimeout(hiddenFor)
    await setMode(page, 'active')
    await expect.poll(() => inPage('window.kept')).toBe(1)
  }
  await page.waitForTimeout(10_000)
  expect(await inPage('window.kept')).toBe(1)
})

test('a page out of sight stops working, and goes on when it is back', async () => {
  await visit(`${site}/first`)
  await inPage('void (window.count = 0, setInterval(() => count++, 10))')
  await expect.poll(() => inPage<number>('count')).toBeGreaterThan(5)
  await setMode(page, 'passive')
  await page.waitForTimeout(500)
  await setMode(page, 'active')
  const first = await inPage<number>('count')
  await setMode(page, 'passive')
  await page.waitForTimeout(1500)
  await setMode(page, 'active')
  // 150 more, had it gone on.
  expect((await inPage<number>('count')) - first).toBeLessThan(90)
  const now = await inPage<number>('count')
  await expect.poll(() => inPage<number>('count')).toBeGreaterThan(now)
})
