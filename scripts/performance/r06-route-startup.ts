import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'
import {
  R06_CHALLENGE_SLUG,
  R06_CHALLENGE_TITLE,
  R06_FIXTURE_TIME_ZONE,
  r06GuestStorageSeed,
} from './r06-release-fixtures.ts'
import { configureCdp, installObservers, R06_EMULATION_PROFILES } from './r06-release-reader.ts'
import { startR06ReleaseServer } from './r06-release-server.ts'

const artifacts = process.argv.slice(2)
assert.ok(artifacts.length, 'Pass the verified preflight dist directories to measure.')

type Profile = (typeof R06_EMULATION_PROFILES)[number]

async function withPage<T>(
  browser: Browser,
  origin: string,
  profile: Profile,
  onboarded: boolean,
  measure: (page: Page) => Promise<T>,
) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    timezoneId: R06_FIXTURE_TIME_ZONE,
    serviceWorkers: 'block',
    storageState: {
      cookies: [],
      origins: onboarded ? [{
        origin,
        localStorage: Object.entries(r06GuestStorageSeed).map(([name, value]) => ({
          name, value: JSON.stringify(value),
        })),
      }] : [],
    },
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(30_000)
    await installObservers(page)
    await configureCdp(await context.newCDPSession(page), profile)
    return await measure(page)
  } finally {
    await context.close()
  }
}

const opening = (page: Page) => page.getByRole('heading', { name: `${R06_CHALLENGE_TITLE} — Opening`, exact: true })
const primary = (page: Page) => page.getByTestId('today-primary-cta')
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Primary navigation' })

async function waterfall(page: Page) {
  const resources = await page.evaluate(() => performance.getEntriesByType('resource').flatMap(entry => {
    const resource = entry as PerformanceResourceTiming
    const url = new URL(resource.name)
    if (url.origin !== location.origin || !/^\/(?:assets|api)\//.test(url.pathname)) return []
    return [{
      path: url.pathname,
      startMs: Math.round(resource.startTime),
      endMs: Math.round(resource.responseEnd),
      gzipBodyBytes: resource.encodedBodySize,
      rawBodyBytes: resource.decodedBodySize,
      transferBytes: resource.transferSize,
    }]
  }))
  assert.ok(resources.some(resource => resource.path.startsWith('/assets/') && resource.endMs > resource.startMs),
    'Expected browser resource timings for the release assets.')
  return resources
}

async function measureArtifact(browser: Browser, artifact: string) {
  const server = await startR06ReleaseServer(resolve(artifact))
  try {
    const results = []
    for (const profile of R06_EMULATION_PROFILES) {
      const samples = []
      for (let repetition = 0; repetition < 3; repetition += 1) {
        const external = await withPage(browser, server.baseUrl, profile, false, async page => {
          const started = performance.now()
          await page.goto(new URL(`/challenge/${R06_CHALLENGE_SLUG}`, server.baseUrl).href, { waitUntil: 'load' })
          await opening(page).waitFor()
          const coldExternalMs = Math.round(performance.now() - started)
          assert.equal(await navigation(page).isVisible(), false)
          return { coldExternalMs, waterfall: await waterfall(page) }
        })
        const today = await withPage(browser, server.baseUrl, profile, true, async page => {
          await page.goto(server.baseUrl, { waitUntil: 'load' })
          await primary(page).waitFor()
          const startup = await waterfall(page)
          const challengeStarted = performance.now()
          await primary(page).click()
          await opening(page).waitFor()
          const firstChallengeMs = Math.round(performance.now() - challengeStarted)
          await page.getByRole('button', { name: 'Exit', exact: true }).click()
          await primary(page).waitFor()
          const libraryStarted = performance.now()
          await navigation(page).getByRole('button', { name: 'Library', exact: true }).click()
          await page.getByRole('main', { name: 'Shelf', exact: true }).waitFor()
          return {
            firstChallengeMs,
            firstLibraryMs: Math.round(performance.now() - libraryStarted),
            startup,
            throughLibrary: await waterfall(page),
          }
        })
        samples.push({ external, today })
      }
      results.push({ profile: profile.name, samples })
    }
    return { artifact: resolve(artifact), results }
  } finally {
    await server.stop()
  }
}

const browser = await chromium.launch({ headless: true })
try {
  const measurements = []
  for (const artifact of artifacts) measurements.push(await measureArtifact(browser, artifact))
  console.log(JSON.stringify({ browser: browser.version(), measurements }, null, 2))
} finally {
  await browser.close()
}
