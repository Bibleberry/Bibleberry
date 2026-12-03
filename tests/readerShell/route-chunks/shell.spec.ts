import { expect, test } from '@playwright/test'
import {
  R06_AUTHORIZED_DATE,
  R06_CHALLENGE_ID,
  R06_FIXTURE_TIME,
  R06_PARTICIPATION_KEY,
  R06_PROFILE_KEY,
  R06_SCREEN_DEEPENING,
  r06GuestStorageSeed,
  resolveR06GatewayFixture,
} from '../../../scripts/performance/r06-release-fixtures.ts'
import { serveProductionBundle, type ServedBundle } from '../g09-connected/productionBundle.ts'

let bundle: ServedBundle

test.beforeAll(async () => {
  bundle = await serveProductionBundle('r06')
})

test.afterAll(async () => {
  await bundle?.close()
})

test('defers unvisited routes and recovers a failed Library load without losing guest state', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 640 })
  await page.clock.setFixedTime(new Date(R06_FIXTURE_TIME))
  await page.addInitScript(seed => {
    for (const [key, value] of Object.entries(seed)) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value))
    }
  }, {
    ...r06GuestStorageSeed,
    [R06_PARTICIPATION_KEY]: {
      ...r06GuestStorageSeed[R06_PARTICIPATION_KEY],
      data: {
        ...r06GuestStorageSeed[R06_PARTICIPATION_KEY].data,
        inProgressChallenges: {
          [R06_CHALLENGE_ID]: { updatedOn: R06_AUTHORIZED_DATE, screenId: R06_SCREEN_DEEPENING },
        },
      },
    },
  })
  await page.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const result = resolveR06GatewayFixture(request.method(), url.pathname, url.search, request.postData())
    await route.fulfill(result.kind === 'fixture' ? { json: result.payload } : { status: 404 })
  })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())

  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const routeAssets: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (/^\/assets\/(?:LibraryLanding|MonthScreenHost|FieldNotebookHost|SavedScriptureHost|SettingsLanding|NewsReaderHost|ViewDiscoveriesGallery)-.*\.js$/.test(path)) {
      routeAssets.push(path)
    }
  })
  const libraryChunk = '**/assets/LibraryLanding-*.js'
  const failedLibraryRequests: string[] = []
  page.on('requestfailed', request => {
    const path = new URL(request.url()).pathname
    if (/^\/assets\/LibraryLanding-.*\.js$/.test(path)) failedLibraryRequests.push(path)
  })
  const { promise: holdChunk, resolve: releaseChunk } = Promise.withResolvers<void>()
  // The module preload and the dynamic import can request the same chunk separately.
  // Fail every attempt in this document, including one that starts after the preload fails.
  await page.route(libraryChunk, async route => {
    await holdChunk
    await route.abort()
  })

  const guestState = () => page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [
    R06_PROFILE_KEY, R06_PARTICIPATION_KEY,
  ])
  const tab = (name: string) => page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name, exact: true })

  await page.goto(bundle.url)
  await expect(page.getByTestId('today-primary-cta')).toHaveText('Resume Today’s Reading')
  const before = await guestState()
  expect(routeAssets).toEqual([])

  await tab('Library').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Opening page…' })).toBeVisible()
  releaseChunk()
  await expect(page.getByRole('alert')).toHaveText('The page could not load. Reload Bibleberry to try again.')
  expect(failedLibraryRequests.length).toBeGreaterThan(0)
  expect(routeAssets).toEqual(failedLibraryRequests)
  const failedChunk = failedLibraryRequests[0]
  const requestsBeforeReload = routeAssets.length
  await expect(tab('Today')).toBeVisible()
  const reload = page.getByRole('button', { name: 'Reload Bibleberry', exact: true })
  await page.keyboard.press('Tab')
  await expect(reload).toBeFocused()
  await page.unroute(libraryChunk)
  const [libraryResponse] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === failedChunk),
    page.keyboard.press('Enter'),
  ])
  expect(libraryResponse.ok()).toBe(true)
  await expect(page.getByRole('heading', { name: 'Library', exact: true, level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/#\/library$/)
  expect(await guestState()).toEqual(before)
  expect(routeAssets.slice(requestsBeforeReload)).toEqual([failedChunk])
  expect(pageErrors).toEqual([])
})
