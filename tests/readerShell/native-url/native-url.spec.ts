import type { Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { validateAndProjectChallenge } from '../../../src/gateway/projection.ts'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
  RESTRICTED_MANUSCRIPT_SENTINEL,
  awardId,
  buildChallengeFixture,
  buildCurrentMonthProgressPayload,
  buildDefaultCurrentMonthPayload,
  buildDefaultHistoricalMonthPayload,
  buildHistoricalMonthProgressPayload,
  challenge,
  currentMonthId,
  documentId,
  monthId,
  monthIntroKey,
  participationKey,
  readerProfileKey,
  teachingSlug,
  todayChallenge,
  todaySlug,
  unreleasedFutureDay,
  unreleasedFutureSlug,
} from '../fixtures/m1aGatewayFixtures.ts'

test.use({ viewport: { width: 375, height: 640 } })

const link = (slug: string) => `https://reader.example.test/challenge/${slug}`
const historicalLink = `${link(teachingSlug)}?origin=month&yearMonth=${monthId}`
const withdrawnSlug = 'withdrawn-native-journey'
const journeyDate = new Date('2026-11-15T12:00:00Z')
const embargoed = buildChallengeFixture({
  yearMonth: currentMonthId,
  dayOfMonth: unreleasedFutureDay,
  documentId: 'embargoed-native-journey',
  slug: unreleasedFutureSlug,
  title: 'Synthetic embargoed challenge',
  seriesId: 'native-series',
  seriesTitle: 'Native test series',
  scriptureReference: 'John 1:1',
  releaseAt: '2026-11-16T00:00:00Z',
  reviewedAt: '2026-11-01T12:00:00Z',
  screenKeyPrefix: 'embargoed',
  screenHeadingPrefix: 'Embargoed screen',
  bodyText: RESTRICTED_MANUSCRIPT_SENTINEL,
})
const embargoedDocument = {
  ...embargoed,
  monthlyAssignments: [{
    _id: `month-${currentMonthId}`,
    yearMonth: currentMonthId,
    title: 'November test publication',
    editorialStatus: 'scheduled',
    slots: [{
      challengeRef: embargoed._id,
      slotStatus: 'scheduled',
      date: embargoed.calendarSlot.publicationDate,
      dayOfMonth: unreleasedFutureDay,
    }],
  }],
}
const withdrawnDocument = { ...challenge, slug: withdrawnSlug, withdrawn: true }

let server: ViteDevServer
let harnessUrl: string

test.beforeAll(async () => {
  server = await createServer({
    cacheDir: 'node_modules/.vite/r06-native-url',
    plugins: [{
      name: 'r06-native-url-test-entry',
      configureServer(vite) {
        vite.middlewares.use((request, _response, next) => {
          // Use a real root URL so the R06 browser-path fallback sees an ordinary boot.
          if (request.url === '/') request.url = '/tests/readerShell/native-url/index.html'
          next()
        })
      },
    }],
    define: {
      'import.meta.env.VITE_ENABLE_R06_SHELL': JSON.stringify('true'),
      'import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_GATEWAY_ORIGIN': JSON.stringify(''),
    },
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'silent',
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Native harness failed to bind')
  harnessUrl = `http://127.0.0.1:${address.port}/`
})

test.afterAll(async () => {
  await server?.close()
})

test.beforeEach(async ({ context }) => {
  await context.clock.setFixedTime(journeyDate)
  await context.route('https://**', route => route.abort())
  await context.route('**/api/**', route => route.fulfill({ status: 404, json: { ok: false } }))
  for (const fixture of [challenge, todayChallenge]) {
    await context.route(`**/api/challenges/${fixture.slug}`, route =>
      route.fulfill({ json: { ok: true, challenge: fixture } }),
    )
  }
  // Mirror the gateway's neutral response using its actual projection decisions
  // on synthetic upstream documents. The browser never receives restricted teaching.
  for (const [document, reason] of [
    [embargoedDocument, 'embargoed'],
    [withdrawnDocument, 'withdrawn'],
  ] as const) {
    const projection = validateAndProjectChallenge(document, journeyDate.getTime(), '2026-11-15')
    expect(projection).toEqual({ ok: false, reason })
    await context.route(`**/api/challenges/${document.slug}`, route =>
      route.fulfill({ status: 404, json: { ok: false, error: 'Challenge not found' } }),
    )
  }
  await context.route(`**/api/months/${monthId}`, route =>
    route.fulfill({ json: buildDefaultHistoricalMonthPayload() }),
  )
  await context.route(`**/api/months/${currentMonthId}`, route =>
    route.fulfill({ json: buildDefaultCurrentMonthPayload() }),
  )
  await context.route('**/api/months/*/progress', route => {
    const ids = route.request().postDataJSON().completedChallengeIds as string[]
    const buildProgress = new URL(route.request().url()).pathname.includes(monthId)
      ? buildHistoricalMonthProgressPayload
      : buildCurrentMonthProgressPayload
    return route.fulfill({ json: buildProgress(ids) })
  })
})

async function emit(page: Page, url: string) {
  await page.evaluate(raw => window.nativeUrlTest!.emit!(raw), url)
}

function position(page: Page) {
  return page.getByRole('progressbar', { name: 'Challenge screen position' })
}

function today(page: Page) {
  return page.getByRole('heading', { name: 'Today', exact: true })
}

async function storedParticipation(page: Page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.data, participationKey)
}

async function expectPendingOnboarding(page: Page) {
  await expect(page.getByTestId('onboarding-step-heading')).toHaveCount(0)
  const profile = await page.evaluate(
    key => JSON.parse(localStorage.getItem(key) ?? 'null')?.profile,
    readerProfileKey,
  )
  expect(profile).toMatchObject({ introStatus: 'pending', tutorialStatus: 'pending' })
  expect(await page.evaluate(key => localStorage.getItem(key), monthIntroKey)).toBeNull()
}

test('native cold launch bypasses first use, ignores duplicates, and preserves Exit position and Finish credit', async ({
  page,
}) => {
  await page.addInitScript(launchUrl => { window.nativeUrlTest = { launchUrl } }, historicalLink)
  const challengeGets: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/challenges/')) {
      challengeGets.push(new URL(request.url()).pathname)
    }
  })
  await page.goto(harnessUrl)
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
  await expectPendingOnboarding(page)

  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
  await emit(page, link(teachingSlug))
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
  expect(challengeGets.filter(path => path.endsWith(teachingSlug))).toHaveLength(1)
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(today(page)).toBeVisible()
  expect(Object.keys((await storedParticipation(page))?.completedChallenges ?? {})).toHaveLength(0)

  // Advance only the mocked wall clock so a deliberate reopen clears the dedupe window.
  await page.clock.setFixedTime(new Date('2026-11-15T12:00:03Z'))
  await emit(page, historicalLink)
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(today(page)).toBeVisible()
  await expect.poll(async () => Object.keys((await storedParticipation(page))?.earnedAwards ?? {}))
    .toEqual([awardId])
  expect(Object.keys((await storedParticipation(page)).completedChallenges)).toEqual([`cms:${documentId}`])
  await expectPendingOnboarding(page)
  const finishedParticipation = await storedParticipation(page)

  await emit(page, 'malformed after finish')
  await page.getByRole('button', { name: 'Return to Today' }).click()
  await expect(today(page)).toBeVisible()
  expect(await storedParticipation(page)).toEqual(finishedParticipation)
})

test('warm native entry preempts Introduction and rejected links show neutral recovery', async ({
  page,
}) => {
  await page.goto(harnessUrl)
  await expect(page.getByTestId('onboarding-step-heading')).toBeVisible()
  await emit(page, historicalLink)
  await expect(page.getByRole('heading', { name: 'Reading screen 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(today(page)).toBeVisible()
  await expectPendingOnboarding(page)

  for (const raw of [
    'not a URL',
    `https://untrusted.example.test/challenge/${teachingSlug}`,
    `${link(teachingSlug)}?origin=bogus`,
    link(unreleasedFutureSlug),
    link(withdrawnSlug),
  ]) {
    await emit(page, raw)
    await expect(page.getByRole('heading', { name: 'Challenge unavailable' })).toBeVisible()
    await expect(page.getByText(RESTRICTED_MANUSCRIPT_SENTINEL)).toHaveCount(0)
    await expect(position(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Return to Today' }).click()
    await expect(today(page)).toBeVisible()
  }
  await expectPendingOnboarding(page)
})

test('warm native URL supersedes a deferred launch snapshot and a pending gateway request', async ({
  page,
}) => {
  const requestStarted = Promise.withResolvers<void>()
  const releaseRequest = Promise.withResolvers<void>()
  const responseSent = Promise.withResolvers<void>()
  await page.route(`**/api/challenges/${teachingSlug}`, async route => {
    requestStarted.resolve()
    await releaseRequest.promise
    try {
      await route.fulfill({ json: { ok: true, challenge } })
    } finally {
      responseSent.resolve()
    }
  })
  await page.addInitScript(launchUrl => {
    window.nativeUrlTest = { launchUrl, deferLaunch: true }
  }, historicalLink)
  await page.goto(harnessUrl)
  await page.waitForFunction(() => typeof window.nativeUrlTest?.resolveLaunch === 'function')
  try {
    await emit(page, historicalLink)
    await requestStarted.promise
    await emit(page, historicalLink)
    await emit(page, link(todaySlug))
    await expect(page.getByRole('heading', { name: 'November screen 1' })).toBeVisible()
    await page.evaluate(() => window.nativeUrlTest!.resolveLaunch!())
  } finally {
    releaseRequest.resolve()
  }
  await responseSent.promise
  await expect(page.getByRole('heading', { name: 'November screen 1' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Reading screen 1' })).toHaveCount(0)
  await expectPendingOnboarding(page)
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(today(page)).toBeVisible()
})
