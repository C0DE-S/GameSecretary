import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  timeout: 40_000,
  // The app owns global hotkeys and the whole screen, so only one copy can run at a time.
  workers: 1,
  reporter: 'list'
})
