import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'nativeBack.spec.ts',
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 375, height: 600 },
    timezoneId: 'America/New_York',
    trace: 'retain-on-failure',
  },
})
