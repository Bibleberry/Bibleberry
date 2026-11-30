import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import { startR06ReleaseServer } from '../../scripts/performance/r06-release-server.ts'
import {
  R06_BLOCKED_FONT_STYLESHEET, R06_CHALLENGE_TITLE, R06_FIXTURE_TIME,
  R06_FIXTURE_TIME_ZONE, r06GuestStorageSeed,
} from '../../scripts/performance/r06-release-fixtures.ts'

const [baseR06, candidateR06, baseWeb, candidateWeb, fixtureDir] = process.argv.slice(2)
assert(fixtureDir, 'Provide baseline R06, candidate R06, baseline web, candidate web, and font fixture directories')
const css = await readFile(join(fixtureDir, 'google.css'), 'utf8')
const fonts = new Map(await Promise.all(
  [...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)]+/g))].map(async url =>
    [url, await readFile(join(fixtureDir, basename(url)))])
))
const runs = Number(process.env.FONT_RUNS ?? 5)
assert(Number.isInteger(runs) && runs >= 0)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const scenarios = [
  ['available', 25, 25],
  ['delayed', 3000, 650],
  ['blocked', null, null],
  ['blocked-binaries', 25, null],
]

async function sample(server, surface, variant, [scenario, cssDelay, fontDelay], width) {
  server.resetRunState()
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    timezoneId: R06_FIXTURE_TIME_ZONE,
    serviceWorkers: 'block',
    storageState: {
      cookies: [],
      origins: surface === 'r06' ? [{
        origin: new URL(server.baseUrl).origin,
        localStorage: Object.entries(r06GuestStorageSeed).map(([name, value]) =>
          ({ name, value: JSON.stringify(value) })),
      }] : [],
    },
  })
  try {
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 150, downloadThroughput: 200 * 1024,
      uploadThroughput: 96 * 1024, connectionType: 'cellular3g',
    })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const waterfall = new Map()
    let navigationTime
    cdp.on('Network.requestWillBeSent', event => {
      navigationTime ??= event.timestamp
      waterfall.set(event.requestId, {
        url: event.request.url.replace(server.baseUrl.replace(/\/$/, ''), ''),
        initiator: event.initiator.type,
        startMs: (event.timestamp - navigationTime) * 1000,
      })
    })
    for (const [eventName, outcome] of [
      ['Network.loadingFinished', 'finished'], ['Network.loadingFailed', 'failed'],
    ]) {
      cdp.on(eventName, event => {
        const entry = waterfall.get(event.requestId)
        if (entry) Object.assign(entry, {
          outcome, endMs: (event.timestamp - navigationTime) * 1000,
          wireBytes: event.encodedDataLength,
        })
      })
    }
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await context.route('**/*', async route => {
      const url = route.request().url()
      if (url.startsWith(server.baseUrl)) return route.continue()
      if (url === R06_BLOCKED_FONT_STYLESHEET && cssDelay !== null) {
        await delay(cssDelay)
        return route.fulfill({ contentType: 'text/css', body: css })
      }
      if (fonts.has(url) && fontDelay !== null) {
        await delay(fontDelay)
        return route.fulfill({
          contentType: 'font/woff2',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: fonts.get(url),
        })
      }
      if (url !== R06_BLOCKED_FONT_STYLESHEET && !fonts.has(url)) errors.push(url)
      return route.abort('blockedbyclient')
    })
    const isR06 = surface === 'r06'
    const action = isR06
      ? page.getByTestId('today-primary-cta').filter({ hasText: 'Open Today’s Reading' })
      : page.getByRole('button', { name: 'Continue', exact: true })
    await page.clock.setFixedTime(new Date(R06_FIXTURE_TIME))
    await page.addInitScript(() => {
      window.fontSample = { shifts: [], violations: [] }
      new PerformanceObserver(list => {
        const entry = list.getEntries().find(item => item.name === 'first-contentful-paint')
        if (entry) window.fontSample.fcpMs = entry.startTime
      }).observe({ type: 'paint', buffered: true })
      addEventListener('securitypolicyviolation', event =>
        window.fontSample.violations.push(event.violatedDirective))
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.fontSample.shifts.push({
            time: entry.startTime, value: entry.value,
          })
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    const response = await page.goto(server.baseUrl, { waitUntil: 'commit' })
    assert.equal(await response.headerValue('content-security-policy'), "frame-ancestors 'none'")
    // Scope the timestamp to the first rAF that observes a visible, enabled action.
    const actionMs = await page.waitForFunction(({ isR06 }) => {
      const nodes = isR06 ? document.querySelectorAll('[data-testid="today-primary-cta"]')
        : document.querySelectorAll('button')
      const text = isR06 ? 'Open Today’s Reading' : 'Continue'
      const match = [...nodes].find(node => !node.disabled && node.getClientRects().length &&
        getComputedStyle(node).visibility === 'visible' && node.textContent.trim() === text)
      return match ? performance.now() : false
    }, { isR06 }, { timeout: 10000 }).then(handle => handle.jsonValue()).catch(async error => {
      throw new Error(await page.locator('body').innerText(), { cause: error })
    })
    const heading = page.getByRole('heading', { level: 1, name: isR06 ? 'Today' : /A quiet place/ })
    await expect(heading).toBeVisible()
    await expect(action).toBeEnabled()
    await page.waitForLoadState('load')
    if (variant === 'candidate' && cssDelay !== null) {
      await expect(page.locator('#google-fonts')).toHaveAttribute('media', 'all')
    }
    const observed = await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return [...document.fonts].filter(face => face.status === 'loaded')
        .map(face => [face.family, face.weight])
    })
    const requests = [...waterfall.values()]
    await page.waitForFunction(() => window.fontSample.fcpMs, null, { timeout: 10000 })
    const snapshot = await page.evaluate(() => window.fontSample)
    // Check all six face/weight combinations even where the landing page uses fewer weights.
    const faceChecks = await page.evaluate(async ({ cssAvailable, fontAvailable }) => {
      const faceChecks = []
      if (cssAvailable) {
        for (const family of ['Lora', 'Poppins']) {
          for (const weight of [400, 500, 600]) {
            const loaded = await document.fonts.load(`${weight} 18px "${family}"`, 'Bibleberry')
              .catch(error => {
                if (fontAvailable) throw error
                return []
              })
            faceChecks.push([family, weight, loaded.length])
          }
        }
      }
      return faceChecks
    }, { cssAvailable: cssDelay !== null, fontAvailable: fontDelay !== null })
    // CLS uses the largest session window (1s gap, maximum 5s), before keyboard input.
    let cls = 0, first = 0, last = -Infinity, sum = 0
    for (const { time, value } of snapshot.shifts) {
      if (time - last >= 1000 || time - first >= 5000) {
        first = time
        sum = 0
      }
      last = time
      cls = Math.max(cls, sum += value)
    }
    assert(snapshot.fcpMs > 0)
    assert.deepEqual(snapshot.violations, [])
    assert.deepEqual(errors, [])
    assert.equal(faceChecks.length, cssDelay === null ? 0 : 6)
    assert(faceChecks.every(([, , count]) => fontDelay === null ? count === 0 : count > 0))
    if (fontDelay === null) assert.deepEqual(observed, [])
    else for (const family of ['Lora', 'Poppins']) assert(observed.some(([f]) => f === family))

    const headingStyle = await heading.evaluate(node => ({
      family: getComputedStyle(node).fontFamily,
      size: parseFloat(getComputedStyle(node).fontSize),
      width: node.getBoundingClientRect().width,
    }))
    assert.match(headingStyle.family, /Lora.*\bserif\b/)
    assert(headingStyle.size >= 16 && headingStyle.width <= width + 1)
    assert.match(await page.locator('body').evaluate(node => getComputedStyle(node).fontFamily), /Poppins.*sans-serif/)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    const cssRequests = requests.filter(entry => entry.url === R06_BLOCKED_FONT_STYLESHEET)
    assert.equal(cssRequests.length, 1)
    if (scenario === 'delayed' && variant === 'candidate') {
      assert(snapshot.fcpMs < cssRequests[0].endMs && actionMs < cssRequests[0].endMs)
    }
    if (process.env.FONT_SCREENSHOTS_DIR && width === 320) {
      await page.screenshot({ path: join(process.env.FONT_SCREENSHOTS_DIR, `${surface}-${variant}-${scenario}.png`) })
    }
    for (let i = 0; i < 20 && !await action.evaluate(node => node === document.activeElement); i++) {
      await page.keyboard.press('Tab')
    }
    await expect(action).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', {
      name: isR06 ? `${R06_CHALLENGE_TITLE} — Opening` : /Nothing to catch up on/,
    })).toBeVisible()
    return { surface, variant, scenario, width, actionMs, cls, ...snapshot, pageFaces: observed, faceChecks, requests }
  } finally {
    await context.close()
  }
}

try {
  const pairs = [['r06', baseR06, candidateR06], ['web', baseWeb, candidateWeb]]
  console.log(JSON.stringify({ chromium: browser.version(), runs }))
  for (const [surface, before, after] of pairs) {
    const baseline = await startR06ReleaseServer(before)
    const candidate = await startR06ReleaseServer(after)
    try {
      for (const scenario of scenarios) {
        for (let run = 0; run < runs; run++) {
          const pair = [[baseline, 'baseline'], [candidate, 'candidate']]
          if (run % 2) pair.reverse()
          for (const [server, variant] of pair) {
            console.log(JSON.stringify(await sample(server, surface, variant, scenario, 390)))
          }
        }
      }
      for (const width of [320, 768]) {
        for (const scenario of scenarios.slice(0, 3)) {
          console.log(JSON.stringify(await sample(baseline, surface, 'baseline', scenario, width)))
          console.log(JSON.stringify(await sample(candidate, surface, 'candidate', scenario, width)))
        }
      }
    } finally {
      await Promise.all([baseline.stop(), candidate.stop()])
    }
  }
} finally {
  await browser.close()
}
