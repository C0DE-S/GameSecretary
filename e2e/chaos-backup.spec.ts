import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AppState } from '../src/shared/types'
import { launchApp, newDataDir, setMode } from './helpers'

// Damaged, foreign and ill-timed backups.

let app: ElectronApplication
let page: Page
let dir: string
const data = (...parts: string[]): string => join(dir, 'data', ...parts)
const saved = (): AppState => JSON.parse(readFileSync(data('data.json'), 'utf8')) as AppState
const text = (id: string, content: string) => ({
  id,
  title: content,
  elements: [{ id: `e${id}`, type: 'text', text: content, x: 10, y: 10, w: 0, size: 15, color: '' }]
})
const state = (content: string, extra = {}) => ({
  version: 1,
  notes: [text('n', content)],
  widgets: [{ id: 'w', kind: 'note', refId: 'n', x: 50, y: 50, w: 400, h: 340, pinned: false, opacity: 0.9 }],
  settings: { welcomed: true },
  ...extra
})
async function start(): Promise<void> {
  ;({ app, page } = await launchApp(dir))
}
const choose = (path: string) =>
  app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog
  }, path)
const note = () => page.locator('textarea.note-text')

test.beforeEach(async () => {
  dir = newDataDir()
  mkdirSync(data('backups'), { recursive: true })
  writeFileSync(data('data.json'), JSON.stringify(state('now')))
})
test.afterEach(async () => {
  // Not there when the test was skipped.
  await app?.close().catch(() => undefined)
})

test('a damaged or foreign file changes nothing', async () => {
  test.skip(process.platform !== 'linux', 'Uses python3 to make the files')
  await start()
  const zip = join(dir, 'good.zip')
  await choose(zip)
  expect(await page.evaluate(() => window.gs.exportData())).toBe(true)
  const good = readFileSync(zip)
  execFileSync('python3', ['-I', '-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
w=zipfile.ZipFile(sys.argv[2],'w'); w.writestr('readme.txt','hi'); w.close()
w=zipfile.ZipFile(sys.argv[3],'w'); w.writestr('data.json','{"notes": 5}'); w.close()
w=zipfile.ZipFile(sys.argv[4],'w'); w.writestr('data.json','{"notes": []}'); w.writestr('images/../../evil.png','x'); w.writestr('images/..\\\\..\\\\evil2.png','x'); w.close()`,
    zip, join(dir, 'foreign.zip'), join(dir, 'wrong.zip'), join(dir, 'slip.zip')])
  writeFileSync(join(dir, 'empty.zip'), '')
  writeFileSync(join(dir, 'text.zip'), 'not a zip')
  writeFileSync(join(dir, 'cut.zip'), good.subarray(0, good.length - 30))
  const flipped = Buffer.from(good)
  flipped[60] ^= 0xff
  writeFileSync(join(dir, 'flipped.zip'), flipped)
  for (const name of ['foreign', 'wrong', 'empty', 'text', 'cut', 'flipped', 'missing']) {
    await choose(join(dir, `${name}.zip`))
    expect(await page.evaluate(() => window.gs.importData()), name).toBe(false)
    expect(saved().notes[0].title, name).toBe('now')
  }
  await expect(note()).toHaveValue('now')
  // Paths that lead out of the folder are left alone.
  await choose(join(dir, 'slip.zip'))
  await page.evaluate(() => void window.gs.importData())
  await expect.poll(() => saved().notes.length).toBe(0)
  expect(existsSync(join(dir, 'evil.png'))).toBe(false)
  expect(readdirSync(data('images'))).toEqual([])
})

test('a failed export leaves the earlier file as it was', async () => {
  test.skip(process.platform !== 'linux', 'Uses prlimit to fill the disk')
  const image = '00000000-0000-4000-8000-000000000001.png'
  const old = state('now')
  old.notes[0].elements.push({ id: 'i', type: 'image', file: image, x: 0, y: 0, w: 50, h: 50 } as never)
  writeFileSync(data('data.json'), JSON.stringify(old))
  mkdirSync(data('images'), { recursive: true })
  writeFileSync(data('images', image), Buffer.alloc(3_000_000))
  await start()
  const zip = join(dir, 'mine.zip')
  writeFileSync(zip, 'my only copy')
  await choose(zip)
  // The disk is full after the first megabyte.
  execFileSync('prlimit', ['--pid', String(app.process().pid), '--fsize=1000000'])
  expect(await page.evaluate(() => window.gs.exportData())).toBe(false)
  expect(readFileSync(zip, 'utf8')).toBe('my only copy')
})

test('a change on the way does not undo going back to a backup', async () => {
  writeFileSync(data('backups', '2026-01-01.json'), JSON.stringify(state('from the backup')))
  await start()
  await page.evaluate(() => {
    void window.gs.bootstrap().then((s) => {
      void window.gs.restoreBackup('2026-01-01.json')
      // The save that was waiting for a pause fires just now.
      void window.gs.save(s.state)
    })
  })
  await expect(note()).toHaveValue('from the backup')
  await page.waitForTimeout(800)
  expect(saved().notes[0].title).toBe('from the backup')
})

test('trying one backup after the other keeps them all', async () => {
  const names = Array.from({ length: 13 }, (_, i) => `2026-01-${String(i + 10)}.json`)
  for (const name of names) writeFileSync(data('backups', name), JSON.stringify(state(name)))
  await start()
  for (const name of names.toReversed().slice(0, 5)) {
    await page.evaluate((n) => void window.gs.restoreBackup(n), name)
    await expect(note()).toHaveValue(name)
    await page.waitForTimeout(1100)
  }
  const left = readdirSync(data('backups'))
  expect(names.filter((name) => !left.includes(name))).toEqual([])
})

test('a damaged backup changes nothing', async () => {
  writeFileSync(data('backups', '2026-01-01.json'), '{"notes": [')
  await start()
  expect(await page.evaluate(() => window.gs.restoreBackup('2026-01-01.json'))).toBe(false)
  expect(await page.evaluate(() => window.gs.restoreBackup('../data.json'))).toBe(false)
  await expect(note()).toHaveValue('now')
})

test('everything survives export and import, and the overlay can still be used', async () => {
  await start()
  const zip = join(dir, 'x.zip')
  await choose(zip)
  await page.evaluate(() => window.gs.exportData())
  await note().fill('changed later')
  await expect.poll(() => JSON.stringify(saved())).toContain('changed later')
  await page.evaluate(() => void window.gs.importData())
  await expect(note()).toHaveValue('now')
  await setMode(page, 'passive')
  await setMode(page, 'active')
  await note().fill('typed after')
  await expect.poll(() => JSON.stringify(saved())).toContain('typed after')
  expect(readdirSync(data('backups')).some((f) => f.includes('_'))).toBe(true)
})
