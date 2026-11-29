import type { Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
  buildDefaultCurrentMonthPayload,
  buildDefaultHistoricalMonthPayload,
  buildGuestParticipationStorageValue,
  buildGuestShelfStorageValue,
  buildNewsPayload,
  challenge,
  currentMonthId,
  documentId,
  monthId,
  participationKey,
  serverContext,
  shelfKey,
} from '../fixtures/m1aGatewayFixtures.ts'

const current = `/api/months/${currentMonthId}`
const historical = `/api/months/${monthId}`
const catalog = '/api/challenges'
const news = '/api/news'
const savedPosition = {
  [`cms:${documentId}`]: { updatedOn: '2026-10-31', screenId: 'step-2' },
}
const catalogPayload = { ok: true, challenges: [challenge] }

let server: ViteDevServer
let harnessUrl: URL

test.beforeAll(async () => {
  server = await createServer({
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Today test server did not bind a port')
  harnessUrl = new URL(`http://127.0.0.1:${address.port}/tests/readerShell/today-requests/index.html`)
})

test.afterAll(async () => {
  await server?.close()
})

async function seed(page: Page, focus: string | null, withSavedPosition = false) {
  await page.addInitScript(entries => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value)
  }, {
    [shelfKey]: buildGuestShelfStorageValue({
      activeFocusMonth: focus,
      months: focus ? [{ yearMonth: focus, admissionKind: 'readerSelected', isProtected: true }] : [],
    }),
    [participationKey]: buildGuestParticipationStorageValue({
      inProgressChallenges: withSavedPosition ? savedPosition : {},
    }),
  })
}

function openToday(page: Page, bootstrap = currentMonthId) {
  const url = new URL(harnessUrl)
  url.searchParams.set('bootstrap', bootstrap)
  return page.goto(url.toString())
}

function traces(page: Page) {
  const requests: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/')) requests.push(path)
  })
  return requests
}

function continuation(page: Page) {
  return page.getByTestId('today-continue-study').locator('[data-continue-kind]')
}

for (const focus of [null, currentMonthId, '2026-12']) {
  test(`loads only the authorized month with ${focus ?? 'no'} focus, including a new Today visit`, async ({ page }) => {
    await seed(page, focus)
    const requests = traces(page)
    await page.route(`**${current}`, route => route.fulfill({ json: buildDefaultCurrentMonthPayload() }))
    await openToday(page)
    await expect(page.getByTestId('today-primary-cta')).toBeVisible()
    await page.getByRole('button', { name: 'Leave Today' }).click()
    await page.getByRole('button', { name: 'Return to Today' }).click()
    await expect(page.getByTestId('today-primary-cta')).toBeVisible()
    await expect(continuation(page)).toHaveCount(0)
    expect(requests).toEqual([current, current])
  })
}

for (const bootstrapStatus of [200, 404]) {
  test(`uses the corrected gateway month with a ${bootstrapStatus} bootstrap response`, async ({ page }) => {
    await seed(page, currentMonthId)
    const requests = traces(page)
    await page.route(`**${historical}`, route => {
      expect(route.request().headers()['x-bibleberry-timezone']).toBe('America/New_York')
      return route.fulfill({
        status: bootstrapStatus,
        json: bootstrapStatus === 200 ? buildDefaultHistoricalMonthPayload() : { ok: false },
      })
    })
    await page.route(`**${news}`, route => route.fulfill({ json: buildNewsPayload() }))
    await page.route(`**${current}`, route => {
      expect(route.request().headers()['x-bibleberry-timezone']).toBe('America/New_York')
      return route.fulfill({ json: buildDefaultCurrentMonthPayload() })
    })
    await openToday(page, monthId)
    await expect(page.getByTestId('r06-today-authorized-date')).toHaveText(serverContext.authorizedLocalDate)
    await expect(page.getByTestId('today-primary-cta')).toBeVisible()
    await expect(continuation(page)).toHaveCount(0)
    expect(requests).toEqual(bootstrapStatus === 200 ? [historical, current] : [historical, news, current])
  })
}

test('uses News context for a confirmed unpublished month and stays neutral', async ({ page }) => {
  await seed(page, currentMonthId)
  const requests = traces(page)
  await page.route(`**${current}`, route => route.fulfill({ status: 404, json: { ok: false } }))
  await page.route(`**${news}`, route => route.fulfill({ json: buildNewsPayload() }))
  await openToday(page)
  await expect(page.getByTestId('today-primary-teaching')).toHaveAttribute('data-primary-status', 'unavailable')
  // The rollover watermark is written only after News confirms the local date.
  await expect.poll(() => page.evaluate(key => {
    return JSON.parse(localStorage.getItem(key) ?? '{}').rolloverWatermark?.lastNewCurrentYearMonth
  }, shelfKey)).toBe(currentMonthId)
  await expect(continuation(page)).toHaveCount(0)
  expect(requests).toEqual([current, news])
})

test('keeps historical authorization and saved position when Today fails, then reloads on retry', async ({ page }) => {
  await seed(page, monthId, true)
  const requests = traces(page)
  let todayFailed = true
  await page.route(`**${current}`, route => route.fulfill({
    status: todayFailed ? 503 : 200,
    json: todayFailed ? { ok: false } : buildDefaultCurrentMonthPayload(),
  }))
  await page.route(`**${historical}`, route => route.fulfill({ json: buildDefaultHistoricalMonthPayload() }))
  await page.route(`**${catalog}`, route => route.fulfill({ json: catalogPayload }))

  await openToday(page)
  const retry = page.getByTestId('today-retry-cta')
  await expect(retry).toBeVisible()
  await expect(continuation(page)).toHaveAttribute('data-continue-kind', 'resumeInProgress')
  await continuation(page).getByRole('button', { name: /Continue Your Study/ }).click()
  const intent = await page.getByTestId('opened-challenge').textContent()
  expect(JSON.parse(intent ?? '{}')).toMatchObject({ challengeId: `cms:${documentId}`, entry: 'resume' })
  expect(await page.evaluate(key => (
    JSON.parse(localStorage.getItem(key) ?? '{}').data.inProgressChallenges
  ), participationKey)).toEqual(savedPosition)
  expect(requests[0]).toBe(current)
  expect(requests.slice(1).sort()).toEqual([catalog, historical].sort())

  todayFailed = false
  await retry.click()
  await expect(page.getByTestId('today-primary-cta')).toBeVisible()
  await expect(continuation(page)).toHaveAttribute('data-continue-kind', 'resumeInProgress')
  expect(requests[3]).toBe(current)
  expect(requests.slice(4).sort()).toEqual([catalog, historical].sort())
})

test('hides old authorizations immediately when either provider changes', async ({ page }) => {
  await seed(page, monthId, true)
  const requests = traces(page)
  const releaseCatalog = Promise.withResolvers<void>()
  const releaseMonth = Promise.withResolvers<void>()
  await page.route(`**${current}`, async route => {
    const replacement = route.request().headers()['x-test-provider'] === 'replacement'
    if (replacement) await releaseMonth.promise
    await route.fulfill({ json: buildDefaultCurrentMonthPayload() })
  })
  await page.route(`**${historical}`, route => route.fulfill({ json: buildDefaultHistoricalMonthPayload() }))
  await page.route(`**${catalog}`, async route => {
    if (route.request().headers()['x-test-provider'] === 'original') {
      await route.fulfill({ json: catalogPayload })
    } else {
      await releaseCatalog.promise
      await route.fulfill({ json: { ok: true, challenges: [] } })
    }
  })
  await openToday(page)
  await expect(continuation(page)).toHaveAttribute('data-continue-kind', 'resumeInProgress')

  try {
    await page.getByRole('button', { name: 'Replace catalogue provider' }).click()
    await expect(continuation(page)).toHaveCount(0)
    releaseCatalog.resolve()
    await expect(continuation(page)).toHaveAttribute('data-continue-kind', 'openFocusMonth')
    expect(requests.filter(path => path === current)).toHaveLength(1)

    await page.getByRole('button', { name: 'Replace month provider' }).click()
    await expect(page.getByTestId('today-primary-teaching')).toHaveAttribute('data-primary-status', 'loading')
    await expect(continuation(page)).toHaveCount(0)
  } finally {
    releaseCatalog.resolve()
    releaseMonth.resolve()
  }

  await expect(page.getByTestId('today-primary-cta')).toBeVisible()
  await expect(continuation(page)).toHaveAttribute('data-continue-kind', 'openFocusMonth')
  for (const path of [current, historical, catalog]) {
    expect(requests.filter(request => request === path)).toHaveLength(path === current ? 2 : 3)
  }
})

test('ignores a late gateway response after leaving and returning to Today', async ({ page }) => {
  await seed(page, currentMonthId)
  let callCount = 0
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  await page.route(`**${current}`, async route => {
    const call = ++callCount
    await (call === 1 ? first.promise : second.promise)
    await route.fulfill({
      json: buildDefaultCurrentMonthPayload({
        ...serverContext,
        authorizedLocalDate: call === 1 ? '2026-11-14' : serverContext.authorizedLocalDate,
      }),
    })
  })
  const requests = traces(page)
  try {
    await openToday(page)
    await expect.poll(() => callCount).toBe(1)
    await page.getByRole('button', { name: 'Leave Today' }).click()
    await page.getByRole('button', { name: 'Return to Today' }).click()
    await expect.poll(() => callCount).toBe(2)

    const staleResponse = page.waitForResponse(response => new URL(response.url()).pathname === current)
    first.resolve()
    await (await staleResponse).finished()
    await expect(page.getByTestId('today-primary-teaching')).toHaveAttribute('data-primary-status', 'loading')
    second.resolve()
    await expect(page.getByTestId('r06-today-authorized-date')).toHaveText(serverContext.authorizedLocalDate)
    await expect(continuation(page)).toHaveCount(0)
    expect(requests).toEqual([current, current])
  } finally {
    first.resolve()
    second.resolve()
  }
})
