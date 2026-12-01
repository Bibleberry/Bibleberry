import { defineConfig, devices } from '@playwright/test'

const origin = 'http://127.0.0.1:14922'

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: '../../test-results/account-recovery',
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 14922 --strictPort',
    cwd: '../..',
    url: `${origin}/tests/accountRecovery/harness/`,
  },
})
