import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { _electron, test } from '@playwright/test'
import { clickWindows, newDataDir, powershell, pressHotkey } from '../e2e/helpers'
const ARGS = process.env.GS_ARGS!.split(' ')
const color = (x: number, y: number): string => powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$i = New-Object System.Drawing.Bitmap 1,1
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(${Math.round(x)}, ${Math.round(y)}, 0, 0, $i.Size)
$c = $i.GetPixel(0,0); "$($c.R),$($c.G),$($c.B)"`).trim()
const CASES: [string, 'before' | 'after' | 'maximized', string[], Record<string, string>][] = [
  ['nodcomp shrink1 before', 'before', [], { GS_SHRINK: '1' }],
  ['nodcomp shrink1 after', 'after', [], { GS_SHRINK: '1' }],
  ['nodcomp shrink-1 before', 'before', [], { GS_SHRINK: '-1' }],
  ['nodcomp shrink48 before', 'before', [], { GS_SHRINK: '48' }],
  ['nodcomp shrink1 dbg', 'before', ['--v=1'], { GS_SHRINK: '1' }],
  ['nodcomp d3d9', 'before', ['--use-angle=d3d9'], {}],
  ['nodcomp again', 'before', [], {}]
]
for (const [name, when, extra, env] of CASES)
  test(name, async () => {
    const dir = newDataDir()
    const start = () => spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', when === 'maximized' ? 'diag/desktop.ps1' : 'e2e/fake-game.ps1', ...(when === 'maximized' ? ['-Kind', 'maximized'] : ['-Log', join(dir, 'game.log')])])
    let g = when === 'after' ? undefined : start()
    if (g) { await new Promise((r) => setTimeout(r, 5000)); clickWindows(5, 5) }
    const app = await _electron.launch({ args: ['.', '--lang=ja', ...ARGS, ...extra], env: { ...(process.env as Record<string, string>), ...env, GS_DATA_DIR: dir } })
    app.process().stderr?.on('data', (d: Buffer) => { for (const l of String(d).split('\n')) if (/gpu_process_host|angle|dxgi|d3d11|lost|swap.?chain/i.test(l) && !/Histogram/.test(l)) console.log(name, 'ERR', l.slice(0, 260)) })
    const page = await app.firstWindow()
    await page.waitForSelector('[data-mode=active]')
    const status = async (at: string) => console.log('STATUS', name, at, await app.evaluate(({ app: a }) => [a.getGPUFeatureStatus().gpu_compositing, a.getAppMetrics().filter((m) => m.type === 'GPU').map((m) => m.pid).join()].join(' | ')))
    await page.waitForTimeout(1500)
    await status('start')
    await page.getByRole('button', { name: 'はじめる' }).click()
    await page.getByRole('button', { name: '電卓', exact: true }).click()
    const calc = page.locator('[data-widget=calc]')
    await calc.getByRole('button', { name: 'ゲーム中も表示' }).click()
    if (!g) { g = start(); await page.waitForTimeout(5000); clickWindows(5, 5); await page.waitForTimeout(1000); await status('game started'); if (await page.locator('[data-mode=passive]').count()) { pressHotkey('g'); await page.waitForTimeout(1000) } }
    for (let i = 0; i < 3; i++) {
      pressHotkey('g')
      await page.waitForTimeout(1500)
      const b = (await calc.boundingBox())!
      await status(`closed ${i} calc=${color(b.x + 8, b.y + 45)} side=${color(10, 10)} ${await page.locator('[data-mode]').first().getAttribute('data-mode')}`)
      pressHotkey('g')
      await page.waitForTimeout(1000)
      await status(`open ${i} side=${color(10, 10)}`)
    }
    await app.close()
    g?.kill()
  })
