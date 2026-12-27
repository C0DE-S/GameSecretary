import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { launchApp, newDataDir } from './helpers'

// Quitting while something else is still on its way: the process has to end by itself.
let server: Server
let site: string
test.beforeAll(async () => {
  server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Page</h1><input autofocus>'))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})
test.afterAll(() => void server.close())

const DELAYS = [0, 10, 30, 50, 80, 150, 400]
for (const web of [true, false]) {
  test(`quitting right after closing ends the app ${web ? 'with' : 'without'} a web page`, async () => {
    test.setTimeout(180_000)
    const stuck: string[] = []
    for (const delay of DELAYS) {
      const { app, page } = await launchApp(newDataDir())
      const child = app.process()
      let output = ''
      child.stderr?.on('data', (data: Buffer) => (output += data))
      await page.getByRole('button', { name: 'はじめる' }).click()
      await page.getByRole('button', { name: 'メモ', exact: true }).click()
      await page.keyboard.insertText('書きかけ')
      if (web) {
        await page.getByRole('button', { name: 'ブラウザ', exact: true }).click()
        await page.locator('[data-widget=web] input').first().fill(site)
        await page.keyboard.press('Enter')
        await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((w) => w.getType() === 'webview' && w.getTitle() !== ''))).toBe(true)
        await page.locator('nav').click({ position: { x: 4, y: 4 } })
      }
      const ended = new Promise<boolean>((done) => {
        child.once('exit', () => done(true))
        setTimeout(() => done(false), 6000)
      })
      await page.keyboard.press('Escape')
      if (web) await page.keyboard.press('Escape')
      await page.waitForTimeout(delay)
      await app.evaluate(({ app: electron }) => void setImmediate(() => electron.quit())).catch(() => undefined)
      if (!(await ended)) {
        stuck.push(`${delay} ms: ${output.slice(-600)}`)
        child.kill('SIGKILL')
      }
    }
    expect(stuck).toEqual([])
  })
}
