import { createServer } from 'vite'
import { chromium } from 'playwright'
import * as fixtures from '../fixtures/m1aGatewayFixtures.ts'

const vite = await createServer({
  configFile: 'vite.config.ts',
  cacheDir: 'node_modules/.vite/reader-shell-issue-437',
  define: {
    'import.meta.env.VITE_ENABLE_R06_SHELL': JSON.stringify('true'),
    'import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN': JSON.stringify(''),
    'import.meta.env.VITE_GATEWAY_ORIGIN': JSON.stringify(''),
    'import.meta.env.VITE_ENABLE_FIELD_NOTEBOOK': JSON.stringify('false'),
    'import.meta.env.VITE_ENABLE_SAVED_SCRIPTURE': JSON.stringify('false'),
  },
  server: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
})
await vite.listen()
const address = vite.httpServer.address()
if (!address || typeof address === 'string') throw new Error('Vite server did not bind a port')
const chromiumPath = process.env.CHROMIUM_PATH ?? '/usr/bin/chromium'
const browser = await chromium.launch({ headless: true, executablePath: chromiumPath, args: ['--no-sandbox'] })

const scenarios = [
  { width: 320, label: 'mobile-320' },
  { width: 375, label: 'mobile-375' },
  { width: 768, label: 'tablet-768' },
  { width: 320, label: 'mobile-320-text-200', largeText: true },
  { width: 375, label: 'mobile-375-fallback-font', fallback: true },
  { width: 320, label: 'mobile-320-long-title', longTitle: true },
]

try {
  for (const scenario of scenarios) {
    const page = await browser.newPage({
      viewport: { width: scenario.width, height: 800 },
      reducedMotion: 'reduce',
    })
    await page.addInitScript(() => {
      window.__layoutShifts = []
      window.__fontEvents = []
      document.addEventListener('DOMContentLoaded', () => {
        document.fonts.addEventListener('loading', () => window.__fontEvents.push({ type: 'loading', time: performance.now() }))
        document.fonts.addEventListener('loadingdone', () => window.__fontEvents.push({ type: 'loadingdone', time: performance.now() }))
      })
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__layoutShifts.push({
            value: entry.value,
            startTime: entry.startTime,
            sources: entry.sources?.map(source => source.node?.className || source.node?.nodeName),
          })
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await page.addInitScript(({ key, value, largeText, fallback }) => {
      localStorage.setItem(key, value)
      if (largeText || fallback) {
        const style = document.createElement('style')
        style.textContent = `html { ${largeText ? 'font-size: 200% !important;' : ''} } body { ${fallback ? 'font-family: Arial, sans-serif !important;' : ''} }`
        document.documentElement.append(style)
      }
    }, {
      key: fixtures.readerProfileKey,
      value: fixtures.buildReaderProfileStorageValue(),
      largeText: scenario.largeText ?? false,
      fallback: scenario.fallback ?? false,
    })
    await page.route('**/api/months/2026-11', async route => {
      await new Promise(resolve => setTimeout(resolve, 1200))
      const month = fixtures.buildDefaultCurrentMonthPayload()
      if (scenario.longTitle) {
        const slot = month.month.slots.find(item => item.dayOfMonth === fixtures.todayDay)
        if (slot) slot.title = 'A Very Long Authorized Reading Title That Must Wrap Without Clipping on Small Screens'
      }
      await route.fulfill({ json: month })
    })
    await page.route('**/api/months/2026-11/progress', route =>
      route.fulfill({ json: fixtures.buildCurrentMonthProgressPayload([]) }),
    )
    await page.route('**/api/library/months**', route =>
      route.fulfill({ json: fixtures.buildLibraryMonthsPayload() }),
    )
    await page.route('**/api/news**', route => route.fulfill({
      json: fixtures.buildNewsPayload(new URL(route.request().url()).searchParams.get('category')),
    }))
    await page.route('**/api/challenges/**', route =>
      route.fulfill({ json: { ok: true, challenge: fixtures.todayChallenge } }),
    )
    await page.route('**/api/challenges', route => route.fulfill({
      json: { ok: true, challenges: [fixtures.todayChallenge, fixtures.challenge] },
    }))
    await page.goto(`http://127.0.0.1:${address.port}/`)
    if (scenario.largeText || scenario.fallback) {
      await page.addStyleTag({ content: `${scenario.largeText ? 'html { font-size: 200% !important; }' : ''} ${scenario.fallback ? '.r06-today__title { font-family: Arial, sans-serif !important; }' : ''}` })
    }
    await page.getByTestId('today-primary-teaching').waitFor()
    const initial = await page.evaluate(() => ({
      status: document.querySelector('[data-testid="today-primary-teaching"]').dataset.primaryStatus,
      headerHeight: document.querySelector('.r06-today__header').getBoundingClientRect().height,
      primaryHeight: document.querySelector('[data-testid="today-primary-teaching"]').getBoundingClientRect().height,
      ctaAvailable: Boolean(document.querySelector('[data-testid="today-primary-cta"]')),
      fontStatus: document.fonts.status,
    }))
    await page.getByTestId('today-primary-cta').waitFor({ timeout: 7000 }).catch(() => {})
    await page.waitForTimeout(200)
    const result = await page.evaluate(() => ({
      shifts: window.__layoutShifts,
      fontEvents: window.__fontEvents,
      ctaAvailable: Boolean(document.querySelector('[data-testid="today-primary-cta"]')),
      fontStatus: document.fonts.status,
      fontFamily: getComputedStyle(document.querySelector('.r06-today__title')).fontFamily,
      titleFontSize: getComputedStyle(document.querySelector('.r06-today__title')).fontSize,
      titleHeight: document.querySelector('.r06-today__title').getBoundingClientRect().height,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      primaryScrollHeight: document.querySelector('[data-testid="today-primary-teaching"]').scrollHeight,
      primaryClientHeight: document.querySelector('[data-testid="today-primary-teaching"]').clientHeight,
    }))
    console.log(JSON.stringify({ scenario: scenario.label, initial, result }))
    await page.close()
  }
} finally {
  await browser.close()
  await vite.close()
}
