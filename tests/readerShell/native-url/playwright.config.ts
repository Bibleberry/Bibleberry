import { defineConfig } from '@playwright/test'
import readerShellConfig from '../playwright.config.ts'

export default defineConfig({
  ...readerShellConfig,
  testDir: '.',
  testMatch: 'native-url.spec.ts',
  use: {
    ...readerShellConfig.use,
    viewport: { width: 375, height: 640 },
  },
})
