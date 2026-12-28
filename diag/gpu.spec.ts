import { test } from '@playwright/test'
import { launchApp, newDataDir } from '../e2e/helpers'
for (const n of [1, 2])
  test(`status ${n}`, async () => {
    const { app, page } = await launchApp(newDataDir())
    for (let i = 0; i < 4; i++) {
      console.log('STATUS', i, await app.evaluate(({ app: a }) => [a.getGPUFeatureStatus().gpu_compositing, a.isHardwareAccelerationEnabled(), a.commandLine.getSwitchValue('use-angle'), a.commandLine.hasSwitch('ignore-gpu-blocklist'), process.argv.join(' ')].join(' | ')))
      if (i === 1) await app.evaluate(({ app: a }) => a.getGPUInfo('complete'))
      await page.waitForTimeout(1500)
    }
    await app.close()
  })
