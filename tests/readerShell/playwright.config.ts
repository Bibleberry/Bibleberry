import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: [
    'shell.spec.ts',
    'native-url/native-url.spec.ts',
    'month-shelf.spec.ts',
    'responsiveAccessibility.spec.ts',
    'foundations-overview.spec.ts',
    'saved-scripture-capture.spec.ts',
    'guided-tutorial/shell.spec.ts',
    // Saffron Pavilion (#328): connected G09 J1–J7 on production bundles.
    'g09-connected/journeys.spec.ts',
  ],
  fullyParallel: false,
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    ...devices['Desktop Chrome'],
    timezoneId: 'America/New_York',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
