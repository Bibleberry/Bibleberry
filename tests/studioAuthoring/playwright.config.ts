import {defineConfig} from '@playwright/test'

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: {browserName: 'chromium'},
})
