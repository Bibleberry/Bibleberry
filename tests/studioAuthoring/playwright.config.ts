import {defineConfig} from '@playwright/test'

export default defineConfig({
  testDir: '.',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: {browserName: 'chromium'},
})
