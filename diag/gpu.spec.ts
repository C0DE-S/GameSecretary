import { _electron, test } from '@playwright/test'
import { newDataDir } from '../e2e/helpers'
const WARP = ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11-warp', '--enable-gpu-rasterization']
for (const [name, flags] of Object.entries({ plain: [], warp: WARP, argv: [...WARP, '--disable-direct-composition'], verbose: [...WARP, '--enable-logging=stderr', '--v=0'], warp2: WARP }))
  test(name, async () => {
    const app = await _electron.launch({ args: ['.', '--lang=ja', ...flags], env: { ...(process.env as Record<string, string>), GS_DATA_DIR: newDataDir() } })
    if (name === 'verbose') app.process().stderr?.on('data', (d: Buffer) => console.log(String(d).slice(0, 600)))
    const page = await app.firstWindow()
    for (const ms of [0, 500, 1500, 3000]) {
      await page.waitForTimeout(ms)
      console.log(name, ms, await app.evaluate(async ({ app: a }) => {
        const i = JSON.stringify(await a.getGPUInfo('complete'))
        return [a.getGPUFeatureStatus().gpu_compositing, a.isHardwareAccelerationEnabled(), i.match(/"directComposition":\w+/)?.[0], i.match(/"glRenderer":"[^"]*/)?.[0], a.commandLine.hasSwitch('disable-gpu'), a.commandLine.getSwitchValue('use-angle'), a.commandLine.getSwitchValue('use-gl')].join(' | ')
      }))
    }
    await app.close()
  })
