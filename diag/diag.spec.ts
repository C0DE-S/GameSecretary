import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { _electron, test } from '@playwright/test'
import { newDataDir, powershell, pressHotkey } from '../e2e/helpers'

const WARP = ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11-warp', '--enable-gpu-rasterization']
const NO = [...WARP, '--disable-direct-composition']
const FLAGS: Record<string, string[]> = {
  'nodcomp opacity1': NO,
  'nodcomp opacity0.996': NO,
  'dcomp opacity1': WARP,
  'dcomp opacity0.996': WARP,
  'nodcomp opaque-first': NO
}
const colors = (points: [number, number][]): string =>
  powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$i = New-Object System.Drawing.Bitmap 1024, 768
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size)
${points.map(([x, y]) => `$c = $i.GetPixel(${Math.round(x)}, ${Math.round(y)}); "$($c.R),$($c.G),$($c.B)"`).join('\n')}`).trim().replace(/\r?\n/g, ' / ')

for (const [name, flags] of Object.entries(FLAGS))
  test(name, async () => {
    mkdirSync('test-results', { recursive: true })
    const other = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'diag/desktop.ps1', '-Kind', 'maximized'])
    await new Promise((r) => setTimeout(r, 4000))
    const app = await _electron.launch({ args: ['.', '--lang=ja', ...flags], env: { ...(process.env as Record<string, string>), GS_DATA_DIR: newDataDir() } })
    try {
      const page = await app.firstWindow()
      await page.getByRole('button', { name: 'はじめる' }).click()
      await page.getByRole('button', { name: '電卓', exact: true }).click()
      const calc = page.locator('[data-widget=calc]')
      await calc.getByRole('button', { name: 'ゲーム中も表示' }).click()
      const gpu = await app.evaluate(({ app: a }) => a.getGPUFeatureStatus())
      const info = JSON.stringify(await app.evaluate(({ app: a }) => a.getGPUInfo('complete')))
      console.log(name, JSON.stringify(gpu), info.match(/"(directComposition|supportsOverlays|supportsDcomp\w*|glRenderer)":[^,]*/gi)?.join(' '))
      await page.waitForTimeout(500)
      const open = colors([[10, 10], [500, 300]])
      const frames = await page.evaluate(async () => {
        let n = 0
        const end = performance.now() + 1000
        while (performance.now() < end) { await new Promise((r) => requestAnimationFrame(r)); n++ }
        return n
      })
      const opacity = Number(/opacity([\d.]+)/.exec(name)?.[1] ?? 0)
      if (!opacity) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setOpacity(1))
      pressHotkey('g')
      await page.waitForTimeout(1500)
      if (opacity) await app.evaluate(({ BrowserWindow }, o) => BrowserWindow.getAllWindows()[0].setOpacity(o), opacity)
      await page.waitForTimeout(500)
      const box = (await calc.boundingBox())!
      const closed = colors([[box.x + 8, box.y + 45], [box.x + box.width / 2, box.y + 12], [10, 10]])
      pressHotkey('g')
      await page.waitForTimeout(800)
      const again = colors([[10, 10]])
      pressHotkey('g')
      await page.waitForTimeout(800)
      const closedAgain = colors([[box.x + 8, box.y + 45], [10, 10]])
      const mem = await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => `${m.type} ${Math.round((m.memory.privateBytes ?? 0) / 1024)}MB`).join(' '))
      console.log(`== ${name} open(bg/calc)=${open} fps=${frames} closed(calc/calc/game)=${closed} reopened=${again} closed2=${closedAgain} mem=${mem}`)
    } finally {
      other.kill()
      await app.close()
    }
  })
