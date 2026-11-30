import { defineConfig, devices } from '@playwright/test'

// Disable Playwright's automatic failure-page snapshot. A sign-in form may contain a code.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1'

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  reporter: 'line',
  timeout: 60_000,
  use: {
    ...devices['Desktop Chrome'],
    timezoneId: 'America/New_York',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
})
