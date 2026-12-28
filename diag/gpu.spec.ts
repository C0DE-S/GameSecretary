import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { _electron, test } from '@playwright/test'
import { clickWindows, newDataDir } from '../e2e/helpers'
const ARGS = process.env.GS_ARGS!.split(' ')
for (const [name, game, extra] of [['nogame', false, []], ['game', true, []], ['game-nowatchdog', true, ['--disable-gpu-watchdog']], ['game-inproc', true, ['--disable-gpu-sandbox']], ['nogame2', false, []]] as [string, boolean, string[]][])
  test(name, async () => {
    const dir = newDataDir()
    const g = game ? spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/fake-game.ps1', '-Log', join(dir, 'game.log')]) : undefined
    if (game) { await new Promise((r) => setTimeout(r, 5000)); clickWindows(5, 5) }
    const app = await _electron.launch({ args: ['.', '--lang=ja', ...ARGS, ...extra], env: { ...(process.env as Record<string, string>), GS_DATA_DIR: dir } })
    app.process().stderr?.on('data', (d: Buffer) => console.log(name, 'ERR', String(d).slice(0, 500)))
    const page = await app.firstWindow()
    await page.waitForSelector('[data-mode=active]')
    for (let i = 0; i < 4; i++) {
      console.log('STATUS', name, i, await app.evaluate(({ app: a }) => [a.getGPUFeatureStatus().gpu_compositing, a.isHardwareAccelerationEnabled(), a.getAppMetrics().filter((m) => m.type === 'GPU').map((m) => m.pid).join()].join(' | ')))
      await page.waitForTimeout(1500)
    }
    await app.close()
    g?.kill()
  })
