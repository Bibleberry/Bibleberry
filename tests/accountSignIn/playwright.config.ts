import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'emailCodeSignIn.spec.ts',
  workers: 1,
  use: { browserName: 'chromium', trace: 'retain-on-failure' },
})
