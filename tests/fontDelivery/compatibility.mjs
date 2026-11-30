import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { chromium, expect, firefox, webkit } from '@playwright/test'
import { startR06ReleaseServer } from '../../scripts/performance/r06-release-server.ts'
import {
  R06_BLOCKED_FONT_STYLESHEET, R06_FIXTURE_TIME, R06_FIXTURE_TIME_ZONE, r06GuestStorageSeed,
} from '../../scripts/performance/r06-release-fixtures.ts'

const [engine, r06Dist, webDist, fixtureDir] = process.argv.slice(2)
const launcher = { chromium, firefox, webkit }[engine]
assert(launcher && fixtureDir, 'Provide browser engine, candidate R06 dist, candidate web dist, and fixture dir')
const css = await readFile(join(fixtureDir, 'google.css'), 'utf8')
const urls = new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)]+/g))
const browser = await launcher.launch()
try {
  for (const [isR06, dist] of [[true, r06Dist], [false, webDist]]) {
    const server = await startR06ReleaseServer(dist)
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        timezoneId: R06_FIXTURE_TIME_ZONE,
      })
      try {
        await page.clock.setFixedTime(new Date(R06_FIXTURE_TIME))
        if (isR06) {
          await page.addInitScript(seed => {
            for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value))
          }, r06GuestStorageSeed)
        }
        const gate = Promise.withResolvers()
        let stylesheetRequested = false
        await page.route('**/*', async route => {
          const url = route.request().url()
          if (new URL(url).origin === server.baseUrl) return route.continue()
          if (url === R06_BLOCKED_FONT_STYLESHEET) {
            stylesheetRequested = true
            await gate.promise
            return route.fulfill({ contentType: 'text/css', body: css })
          }
          if (urls.has(url)) {
            return route.fulfill({
              path: join(fixtureDir, basename(url)),
              contentType: 'font/woff2',
              headers: { 'Access-Control-Allow-Origin': '*' },
            })
          }
          return route.abort()
        })
        try {
          await page.goto(server.baseUrl, { waitUntil: 'commit' })
          const action = isR06
            ? page.getByTestId('today-primary-cta').filter({ hasText: 'Open Today’s Reading' })
            : page.getByRole('button', { name: 'Continue', exact: true })
          await expect(action).toBeVisible({ timeout: 10000 })
          await expect(page.locator('#google-fonts')).toHaveAttribute('media', 'print')
          assert.equal(await page.evaluate(() => document.fonts.size), 0)
          await expect.poll(() => stylesheetRequested).toBe(true)
        } finally {
          gate.resolve()
        }
        await expect(page.locator('#google-fonts')).toHaveAttribute('media', 'all')
        const loaded = await page.evaluate(async () => {
          const faces = await Promise.all(['500 18px Lora', '400 18px Poppins']
            .map(spec => document.fonts.load(spec, 'Bibleberry')))
          return faces.every(list => list.length > 0)
        })
        assert(loaded)
        console.log(`${engine} ${browser.version()} ${isR06 ? 'R06' : 'flag-off'} passed`)
      } finally {
        await page.close()
      }
    } finally {
      await server.stop()
    }
  }
} finally {
  await browser.close()
}
