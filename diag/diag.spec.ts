import { spawn } from 'node:child_process'
import { _electron, test } from '@playwright/test'
import { clickWindows, foregroundWindow, newDataDir, powershell, pressHotkey } from '../e2e/helpers'

const FLAGS: Record<string, string[]> = {
  plain: [],
  scale150: ['--force-device-scale-factor=1.5'],
  scale125: ['--force-device-scale-factor=1.25'],
  warp: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11-warp', '--enable-gpu-rasterization'],
  warp150: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11-warp', '--force-device-scale-factor=1.5']
}
const colorAt = (x: number, y: number): string =>
  powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$i = New-Object System.Drawing.Bitmap 1, 1
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(${Math.round(x)}, ${Math.round(y)}, 0, 0, $i.Size)
$c = $i.GetPixel(0,0); "$($c.R),$($c.G),$($c.B)"`).trim()

for (const [name, flags] of Object.entries(FLAGS))
  for (const kind of ['maximized', 'topmost'])
    for (const close of ['button', 'hotkey', 'escape', 'taskbar']) {
      test(`${name} ${kind} ${close}`, async () => {
        const other = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'diag/desktop.ps1', '-Kind', kind])
        await new Promise((r) => setTimeout(r, 3500))
        const app = await _electron.launch({ args: ['.', '--lang=ja', ...flags], env: { ...(process.env as Record<string, string>), GS_DATA_DIR: newDataDir() } })
        try {
          const page = await app.firstWindow()
          await page.getByRole('button', { name: 'はじめる' }).click()
          await page.getByRole('button', { name: 'メモ', exact: true }).click()
          await page.keyboard.insertText('ピン留め')
          const note = page.locator('[data-widget=note]')
          await note.getByRole('button', { name: 'ゲーム中も表示' }).click()
          if (close === 'button')
            console.log(name, 'gpu', JSON.stringify(await app.evaluate(({ app: a }) => a.getGPUFeatureStatus())))
          await page.waitForTimeout(600)
          if (close === 'button') await page.locator('[data-dock] .btn-primary').click()
          if (close === 'hotkey') pressHotkey('g')
          if (close === 'escape') { await page.keyboard.press('Escape'); await page.keyboard.press('Escape') }
          if (close === 'taskbar') clickWindows(600, 745)
          await page.waitForTimeout(700)
          const out: string[] = []
          for (let i = 0; i < 4; i++) {
            const box = await note.boundingBox().catch(() => null)
            const s = await app.evaluate(({ BrowserWindow, screen }) => {
              const w = BrowserWindow.getAllWindows()[0]
              const c = w.getBounds()
              return { v: w.isVisible(), f: w.isFocusable(), t: w.isAlwaysOnTop(), b: [c.x, c.y, c.width, c.height].join(), wa: JSON.stringify(screen.getPrimaryDisplay().workArea), k: screen.getPrimaryDisplay().scaleFactor }
            })
            const [bx, by] = s.b.split(',').map(Number)
            const colors = box ? [colorAt((bx + box.x + box.width - 30) * s.k, (by + box.y + 20) * s.k), colorAt(20 * s.k, 300)] : []
            out.push(`${JSON.stringify(s)} note=${JSON.stringify(box)} on/beside=${colors.join(' / ')} vis=${await page.evaluate(() => document.visibilityState + ' ' + document.querySelector('[data-mode]')?.getAttribute('data-mode'))}`)
            await page.waitForTimeout(600)
          }
          console.log(`== ${name} ${kind} ${close} front=${foregroundWindow()}\n${out.join('\n')}`)
        } finally {
          other.kill()
          await app.close()
        }
      })
    }
