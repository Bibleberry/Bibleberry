import { createServer, type ViteDevServer } from 'vite'
import type { Page } from '@playwright/test'
import { expect, test } from '../smoke/helpers/frameSafeTest.ts'
import * as fixtures from './fixtures/m1aGatewayFixtures.ts'

/**
 * Cedar Dovetail (Issue #398): comprehensive R06 Saved Scripture capture and
 * canonical Bible-book browsing regression suite.
 *
 * Covers:
 * - Genuine in-app capture across every supported R06 Scripture-bearing surface:
 *   1. R06 Challenge reader (primary Scripture, screen Scripture block, optional deeper study)
 *   2. R06 Monthly Introduction & Welcome (`scriptureBlock` without fabricated translations)
 *   3. R06 Earned Scripture Card viewer (Collections Landing, Field Notebook, Month Screen)
 * - Duplicate save/remove, rights/manuscript boundaries, invalid & withheld sources
 * - Bible-book browse, recent-first default, search, empty/no-results, removal & reload durability
 * - Storage write failure & truthful Retry save recovery
 * - Narrow mobile viewports (320px & 375px), 200% text reflow, >= 44px controls, reduced motion
 */

let server: ViteDevServer
let url: string

const CARD_SCRIPTURE_REF = 'Proverbs 3:5–6'
const CARD_SCRIPTURE_TRANSLATION = 'WEB'
const RESTRICTED_PASSAGE_SENTINEL = 'RESTRICTED_COPYRIGHT_MANUSCRIPT_MUST_NOT_PERSIST'

const cardWithDistinctScripture = Object.freeze({
  ...fixtures.currentThematicEarnedCard,
  scripture: Object.freeze({
    book: 'Proverbs',
    reference: CARD_SCRIPTURE_REF,
    translation: CARD_SCRIPTURE_TRANSLATION,
  }),
})

function buildRichTodayChallenge() {
  return {
    ...fixtures.todayChallenge,
    screens: [
      {
        _key: 'nov-step-1',
        _type: 'challengeScreen' as const,
        screenLabel: 'Step 1',
        heading: 'November screen 1',
        blocks: [
          {
            _key: 'text-1',
            _type: 'statementBlock' as const,
            text: 'Synthetic teaching screen 1.',
          },
          {
            _key: 'screen-scripture',
            _type: 'scriptureBlock' as const,
            scripture: {
              reference: 'Romans 8:28',
              translation: 'WEBP',
              textStatus: 'provided' as const,
              passage: RESTRICTED_PASSAGE_SENTINEL,
              practiceStatus: 'notConfigured' as const,
              usageRightsConfirmed: true,
            },
          },
        ],
      },
      {
        _key: 'nov-step-2',
        _type: 'challengeScreen' as const,
        screenLabel: 'Step 2',
        heading: 'November screen 2',
        blocks: [
          {
            _key: 'optional-1',
            _type: 'optionalStudyBlock' as const,
            title: 'Optional deeper Scripture study',
            reviewStatus: 'approved' as const,
            body: [
              {
                _key: 'opt-p1',
                _type: 'block' as const,
                style: 'normal' as const,
                children: [
                  {
                    _key: 'opt-s1',
                    _type: 'span' as const,
                    text: 'Optional reflection notes.',
                    marks: [],
                  },
                ],
                markDefs: [],
              },
            ],
            scriptures: [
              {
                _key: 'opt-scripture-1',
                _type: 'scriptureReference' as const,
                reference: 'Colossians 3:16',
                translation: 'Not configured',
                textStatus: 'referenceOnly' as const,
                practiceStatus: 'notConfigured' as const,
                usageRightsConfirmed: false,
              },
            ],
          },
        ],
      },
    ],
  }
}

function buildMonthWithScriptureIntro(options: { includeMalformedIntroScripture?: boolean } = {}) {
  const base = fixtures.buildDefaultCurrentMonthPayload()
  const previewBlocks: Record<string, unknown>[] = [
    { _key: 'intro-statement', _type: 'statementBlock', text: 'Synthetic month overview.' },
    {
      _key: 'intro-scripture',
      _type: 'scriptureBlock',
      scripture: {
        // Deliberately omit `translation` to verify MonthIntroductionView does not fabricate WEBP.
        reference: 'Isaiah 40:31',
        textStatus: 'referenceOnly',
        practiceStatus: 'notConfigured',
        usageRightsConfirmed: false,
      },
    },
  ]
  if (options.includeMalformedIntroScripture) {
    previewBlocks.push({
      _key: 'intro-malformed-scripture',
      _type: 'scriptureBlock',
      scripture: {
        reference: 'Not a valid citation',
        translation: 'WEB',
        textStatus: 'referenceOnly',
        practiceStatus: 'notConfigured',
        usageRightsConfirmed: false,
      },
    })
  }
  return {
    ...base,
    month: {
      ...base.month,
      introduction: {
        ...base.month.introduction,
        previewScreens: [
          {
            id: 'overview',
            title: 'Test month overview',
            blocks: previewBlocks,
          },
        ],
        welcomeScreen: {
          id: 'welcome',
          title: 'Test month welcome',
          ctaLabel: 'Begin the Month',
          blocks: [
            { _key: 'welcome-statement', _type: 'statementBlock', text: 'Synthetic welcome text.' },
            {
              _key: 'welcome-scripture',
              _type: 'scriptureBlock',
              scripture: {
                reference: 'Philippians 4:6–7',
                translation: 'WEB',
                textStatus: 'referenceOnly',
                practiceStatus: 'notConfigured',
                usageRightsConfirmed: false,
              },
            },
          ],
        },
      },
    },
  }
}

async function startReader() {
  const vite = await createServer({
    cacheDir: 'node_modules/.vite/reader-shell-saved-scripture-capture',
    define: {
      'import.meta.env.VITE_ENABLE_R06_SHELL': JSON.stringify('true'),
      'import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_GATEWAY_ORIGIN': JSON.stringify(''),
    },
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'silent',
  })
  await vite.listen()
  const address = vite.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Reader test server did not bind a port')
  url = `http://127.0.0.1:${address.port}/`
  return vite
}

async function mockGateway(
  page: Page,
  options: { includeMalformedIntroScripture?: boolean; previewMonthId?: string } = {},
) {
  const richToday = buildRichTodayChallenge()
  const monthPayload = buildMonthWithScriptureIntro({
    includeMalformedIntroScripture: options.includeMalformedIntroScripture,
  })

  await page.route(fixtures.currentThematicCardImageUrl, route =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: fixtures.SYNTHETIC_CARD_SVG,
    }),
  )
  await page.route(`**/api/challenges/${fixtures.todaySlug}`, route =>
    route.fulfill({ json: { ok: true, challenge: richToday } }),
  )
  await page.route(`**/api/challenges/${fixtures.teachingSlug}`, route =>
    route.fulfill({ json: { ok: true, challenge: fixtures.challenge } }),
  )
  await page.route(`**/api/challenges/${fixtures.unreleasedFutureSlug}`, route =>
    route.fulfill({ status: 404, json: { ok: false, error: 'Not found' } }),
  )
  await page.route('**/api/challenges/november-challenge-12', route =>
    route.fulfill({
      json: {
        ok: true,
        challenge: fixtures.buildUnauthorizedChallengeFixture({
          slug: 'november-challenge-12',
          documentId: 'november-reading-12',
          dayOfMonth: 12,
        }),
      },
    }),
  )
  await page.route('**/api/challenges', route =>
    route.fulfill({ json: { ok: true, challenges: [richToday, fixtures.challenge] } }),
  )
  await page.route(`**/api/months/${fixtures.currentMonthId}/progress`, route => {
    const ids = (route.request().postDataJSON()?.completedChallengeIds ?? []) as string[]
    const baseProgress = fixtures.buildCurrentMonthProgressPayload(ids)
    return route.fulfill({
      json: {
        ...baseProgress,
        discoveries: baseProgress.discoveries.map(item =>
          item.discoveryId === fixtures.currentThematicDiscovery.discoveryId && item.isEarned
            ? { ...item, earnedCard: cardWithDistinctScripture }
            : item,
        ),
      },
    })
  })
  await page.route(`**/api/months/${fixtures.monthId}/progress`, route => {
    const ids = (route.request().postDataJSON()?.completedChallengeIds ?? []) as string[]
    return route.fulfill({ json: fixtures.buildHistoricalMonthProgressPayload(ids) })
  })
  await page.route(`**/api/months/${fixtures.currentMonthId}`, route =>
    route.fulfill({ json: monthPayload }),
  )
  await page.route(`**/api/months/${fixtures.monthId}`, route =>
    route.fulfill({ json: fixtures.buildDefaultHistoricalMonthPayload() }),
  )
  if (options.previewMonthId) {
    const previewId = options.previewMonthId
    await page.route(`**/api/months/${previewId}`, route =>
      route.fulfill({ status: 404, json: { ok: false, error: 'Not found' } }),
    )
    await page.route(`**/api/months/${previewId}/preview`, route =>
      route.fulfill({
        json: {
          ok: true,
          serverContext: fixtures.serverContext,
          month: {
            monthId: previewId,
            documentId: `month-${previewId}`,
            year: 2026,
            month: 12,
            daysInMonth: 31,
            phase: 'advancePreview',
            monthStartsOn: '2026-12-01',
            title: 'December advance preview',
            introduction: {
              version: 'intro-2026-12-v1',
              previewScreens: [
                {
                  id: 'dec-preview-1',
                  title: 'December preview overview',
                  blocks: [
                    { _key: 'dec-st', _type: 'statementBlock', text: 'Preview introduction text.' },
                  ],
                },
              ],
            },
            slots: Array.from({ length: 31 }, (_, index) => {
              const dayOfMonth = index + 1
              return {
                dayOfMonth,
                date: `${previewId}-${String(dayOfMonth).padStart(2, '0')}`,
                title: `Upcoming December Day ${dayOfMonth}`,
                availability: 'comingSoon' as const,
              }
            }),
          },
        },
      }),
    )
  } else {
    await page.route('**/api/months/*/preview', route =>
      route.fulfill({ status: 404, json: { ok: false, error: 'Not found' } }),
    )
  }
  await page.route('**/api/library/months**', route =>
    route.fulfill({ json: fixtures.buildLibraryMonthsPayload() }),
  )
  await page.route('**/api/news**', route => {
    const category = new URL(route.request().url()).searchParams.get('category')
    const baseNews = fixtures.buildNewsPayload(category)
    if (!options.previewMonthId) {
      return route.fulfill({ json: baseNews })
    }
    const previewArticle = {
      id: `news-preview-${options.previewMonthId}`,
      documentId: `news-preview-${options.previewMonthId}`,
      category: 'monthlyPreview' as const,
      title: 'December 2026 preview',
      summary: 'Advance preview for December 2026.',
      publishedOn: '2026-11-15',
      destination: { kind: 'month' as const, monthId: options.previewMonthId },
    }
    const articles = category && category !== 'monthlyPreview'
      ? baseNews.articles
      : [previewArticle, ...baseNews.articles]
    return route.fulfill({ json: { ...baseNews, articles } })
  })
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Primary navigation' })
const selectTab = (page: Page, label: 'Today' | 'Library' | 'Collections' | 'More') =>
  nav(page).getByRole('button', { name: label, exact: true }).click()

async function readParticipationRaw(page: Page) {
  return page.evaluate(key => localStorage.getItem(key), fixtures.participationKey)
}

async function readParticipationData(page: Page) {
  const raw = await readParticipationRaw(page)
  return raw ? JSON.parse(raw).data : null
}

test.beforeAll(async () => {
  server = await startReader()
})

test.afterAll(async () => {
  await server?.close()
})

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'))
  await page.route('https://**', route => route.abort())
  await page.addInitScript(
    ({ key, value }) => {
      if (window !== window.top || localStorage.getItem(key) !== null) return
      localStorage.setItem(key, value)
    },
    { key: fixtures.readerProfileKey, value: fixtures.buildReaderProfileStorageValue() },
  )
})

test('captures Scripture across R06 teaching, Month Intro/Welcome, and Earned Card Viewer with canonical Bible-book browse, deduplication, and zero side effects', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  await page.setViewportSize({ width: 375, height: 700 })
  await mockGateway(page)
  await page.goto(url)

  // 1. R06 Teaching: Primary Scripture, inline Scripture block, and optional deeper study Scripture
  await page.getByTestId('today-primary-cta').click()

  const savePsalm = page.getByRole('button', { name: 'Save Psalm 23:1 (WEB) to Saved Scripture' })
  await savePsalm.click()
  const removePsalm = page.getByRole('button', { name: 'Remove Psalm 23:1 (WEB) from Saved Scripture' })
  await expect(removePsalm).toHaveAttribute('aria-pressed', 'true')

  // Duplicate toggle off and back on must not create duplicate records
  await removePsalm.click()
  await expect(savePsalm).toHaveAttribute('aria-pressed', 'false')
  await savePsalm.click()
  await expect(removePsalm).toHaveAttribute('aria-pressed', 'true')

  const saveRomans = page.getByRole('button', { name: 'Save Romans 8:28 (WEBP) to Saved Scripture' })
  await saveRomans.click()
  await expect(page.getByRole('button', { name: 'Remove Romans 8:28 (WEBP) from Saved Scripture' })).toHaveAttribute('aria-pressed', 'true')

  // Advance to screen 2, expand optional study, save reference-only Colossians 3:16 ('Not configured' -> null)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: /Optional deeper Scripture study/ }).click()
  const saveColossians = page.getByRole('button', { name: 'Save Colossians 3:16 to Saved Scripture' })
  await expect(saveColossians).toBeVisible()
  await saveColossians.click()
  await expect(page.getByRole('button', { name: 'Remove Colossians 3:16 from Saved Scripture' })).toHaveAttribute('aria-pressed', 'true')

  // Exit WITHOUT Finish: saving Scripture must never complete Challenge, issue awards, or touch Shelf
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  const afterTeachingRaw = await readParticipationRaw(page)
  expect(afterTeachingRaw).not.toContain(RESTRICTED_PASSAGE_SENTINEL)
  const afterTeaching = JSON.parse(afterTeachingRaw!).data
  expect(afterTeaching.completedChallenges).toEqual({})
  expect(afterTeaching.earnedAwards ?? {}).toEqual({})
  expect(afterTeaching.savedScriptures).toHaveLength(3)
  expect(afterTeaching.savedScriptures.find((s: { reference: string }) => s.reference === 'Colossians 3:16')).toMatchObject({
    translation: null,
    sourceChallengeId: `cms:${fixtures.todayDocumentId}`,
  })
  const rawShelf = await page.evaluate(key => localStorage.getItem(key), fixtures.shelfKey)
  const parsedShelf = rawShelf ? JSON.parse(rawShelf) : null
  expect(parsedShelf?.state ?? { activeFocusMonth: null, months: [] }).toEqual({
    activeFocusMonth: null,
    months: [],
  })

  // 2. R06 Monthly Introduction & Welcome (`scriptureBlock` items)
  await page.getByTestId('today-current-month-link').click()
  await expect(page.getByRole('heading', { name: 'Test month overview' })).toBeVisible()
  // Missing translation in intro scriptureBlock must stay unspecified (never fabricated as WEBP)
  const saveIsaiah = page.getByRole('button', { name: 'Save Isaiah 40:31 to Saved Scripture' })
  await expect(saveIsaiah).toBeVisible()
  await saveIsaiah.click()
  await expect(page.getByRole('button', { name: 'Remove Isaiah 40:31 from Saved Scripture' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Test month welcome' })).toBeVisible()
  const savePhilippians = page.getByRole('button', { name: 'Save Philippians 4:6–7 (WEB) to Saved Scripture' })
  await expect(savePhilippians).toBeVisible()
  await savePhilippians.click()
  await page.getByRole('button', { name: 'Begin the Month', exact: true }).click()

  const afterIntro = await readParticipationData(page)
  const isaiahRecord = afterIntro.savedScriptures.find((s: { reference: string }) => s.reference === 'Isaiah 40:31')
  expect(isaiahRecord.translation).toBeNull()
  expect(isaiahRecord.sourceChallengeId).toBeUndefined()

  // Unearned discovery on Month Screen must never expose Card viewer or Save Scripture control
  await expect(page.getByRole('button', { name: /Save Scripture/i })).toHaveCount(0)

  // 3. Earn a Card by finishing Today's Challenge, then capture from EarnedScriptureCardViewer
  await selectTab(page, 'Today')
  await selectTab(page, 'Today')
  await page.getByTestId('today-primary-cta').click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect.poll(async () => Object.keys((await readParticipationData(page))?.earnedAwards ?? {})).toEqual([
    fixtures.currentThematicAwardId,
  ])
  const awardsBeforeCardSave = (await readParticipationData(page)).earnedAwards

  // The cleared Scripture citation remains saveable when the Card artwork cannot be shared.
  await selectTab(page, 'Collections')
  const cardTrigger = page.getByRole('button', { name: /Open Scripture Card: November Reading Card/ }).first()
  await cardTrigger.click()
  const cardDialog = page.getByRole('dialog', { name: cardWithDistinctScripture.title })
  await expect(cardDialog).toBeVisible()
  await expect(cardDialog.getByRole('button', { name: `Share ${cardWithDistinctScripture.title}` })).toBeDisabled()
  await expect(cardDialog).toContainText('artwork rights are not cleared for export')
  const saveProverbs = cardDialog.getByRole('button', {
    name: `Save ${CARD_SCRIPTURE_REF} (${CARD_SCRIPTURE_TRANSLATION}) to Saved Scripture`,
  })
  await saveProverbs.click()
  await expect(
    cardDialog.getByRole('button', {
      name: `Remove ${CARD_SCRIPTURE_REF} (${CARD_SCRIPTURE_TRANSLATION}) from Saved Scripture`,
    }),
  ).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(cardTrigger).toBeFocused()

  // Verify earned award metadata (earnedOn, cardDocumentId) was not altered by saving Scripture
  const awardsAfterCardSave = (await readParticipationData(page)).earnedAwards
  expect(awardsAfterCardSave[fixtures.currentThematicAwardId].earnedOn).toBe(
    awardsBeforeCardSave[fixtures.currentThematicAwardId].earnedOn,
  )

  // 4. Open Saved Scripture: verify all 6 genuinely captured records, Bible-book browse, search, removal & reload
  await page.getByRole('main').getByRole('button', { name: 'Saved Scripture', exact: true }).click()
  const main = page.getByRole('main')
  await expect(main.getByText('6 saved references')).toBeVisible()
  await expect(main.getByRole('button', { name: 'Recently Saved', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // Browse by Bible Book: canonical Genesis..Revelation order across all 6 books
  await main.getByRole('button', { name: 'Browse by Bible Book', exact: true }).click()
  await expect(main.locator('.saved-scripture-book-btn__name')).toHaveText([
    'Psalms',
    'Proverbs',
    'Isaiah',
    'Romans',
    'Philippians',
    'Colossians',
  ])

  // Inspect Proverbs -> Details (no passage text, no links) -> Remove -> returns to remaining 5 books
  await main.getByRole('button', { name: 'Proverbs: 1 saved reference' }).click()
  await expect(main.getByRole('heading', { name: 'Proverbs', level: 2 })).toBeFocused()
  await main.getByRole('button', { name: `View details for ${CARD_SCRIPTURE_REF} (${CARD_SCRIPTURE_TRANSLATION})` }).click()
  const detailsDialog = page.getByRole('dialog')
  await expect(detailsDialog).toContainText(CARD_SCRIPTURE_REF)
  await expect(detailsDialog.locator('a[href]')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await main.getByRole('button', { name: `Remove ${CARD_SCRIPTURE_REF} (${CARD_SCRIPTURE_TRANSLATION}) from Saved Scripture` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove reference' }).click()
  await expect(main.locator('.saved-scripture-book-btn__name')).toHaveText([
    'Psalms',
    'Isaiah',
    'Romans',
    'Philippians',
    'Colossians',
  ])

  // Search matching + keyboard delete to empty + Clear search buttons keep focus on Search input inside a selected book
  await main.getByRole('button', { name: 'Psalms: 1 saved reference' }).click()
  const psalmsHeading = main.getByRole('heading', { name: 'Psalms', level: 2 })
  await expect(psalmsHeading).toBeFocused()

  const searchBox = main.getByRole('searchbox', { name: 'Search Saved Scripture' })
  await searchBox.focus()
  await page.keyboard.type('23')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(psalmsHeading).toBeVisible()
  await expect(searchBox).toBeFocused()

  await page.keyboard.type('Revelation 22:21')
  await expect(searchBox).toHaveValue('Revelation 22:21')
  await expect(main.getByRole('heading', { name: 'No matching Saved Scripture' })).toBeVisible()
  await main.getByRole('button', { name: 'Clear search', exact: true }).click()
  await expect(psalmsHeading).toBeVisible()
  await expect(searchBox).toBeFocused()
  await page.keyboard.type('Isaiah')
  await expect(searchBox).toHaveValue('Isaiah')
  await expect(main.locator('.saved-scripture-card__reference')).toHaveText(['Isaiah 40:31'])
  await main.getByRole('button', { name: 'Clear search text' }).click()
  await expect(psalmsHeading).toBeVisible()
  await expect(searchBox).toBeFocused()

  // Reload confirms durable 5 records and intact completed Challenge / earned Card
  await page.reload()
  await expect(main.getByText('5 saved references')).toBeVisible()
  const afterReload = await readParticipationData(page)
  expect(afterReload.savedScriptures).toHaveLength(5)
  expect(Object.keys(afterReload.completedChallenges)).toEqual([`cms:${fixtures.todayDocumentId}`])
  expect(Object.keys(afterReload.earnedAwards)).toEqual([fixtures.currentThematicAwardId])
  expect(errors).toEqual([])
})

test('withholds capture on embargoed/unauthorized/preview-withheld routes and disables invalid citations cleanly', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await mockGateway(page, { includeMalformedIntroScripture: true, previewMonthId: '2026-12' })

  // Embargoed future Challenge fails closed with no Save Scripture control
  await page.goto(`${url}#/challenge/${fixtures.unreleasedFutureSlug}`)
  await expect(page.getByRole('heading', { name: 'Challenge unavailable' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Save Scripture/i })).toHaveCount(0)

  // Unreviewed/unauthorized Challenge fails closed with no Save Scripture control or sentinel leak
  await page.goto(`${url}#/challenge/november-challenge-12`)
  await expect(page.getByRole('heading', { name: 'Challenge unavailable' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Save Scripture/i })).toHaveCount(0)
  expect(await page.content()).not.toContain(fixtures.RESTRICTED_MANUSCRIPT_SENTINEL)

  // Advance preview reached through authorized News preview link withholds Welcome screen and its Scripture block
  await page.goto(url)
  await selectTab(page, 'More')
  await page.getByRole('button', { name: 'View All News', exact: true }).click()
  await page.getByRole('link', { name: /Preview December 2026/ }).click()
  await expect(page.getByRole('heading', { name: 'December preview overview' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Philippians/i })).toHaveCount(0)

  // Malformed Scripture reference on an otherwise valid Month Intro disables mutation and stores nothing
  await page.getByRole('button', { name: 'Close introduction' }).click()
  await selectTab(page, 'Today')
  await page.getByTestId('today-current-month-link').click()
  const malformedBtn = page.getByRole('button', { name: 'Save Not a valid citation (WEB) to Saved Scripture' })
  await expect(malformedBtn).toBeDisabled()
  await expect(page.getByText('This Scripture reference is not in a valid citation format.')).toBeVisible()
  expect(await readParticipationData(page)).toBeNull()
})

test('surfaces truthful write failure alert on Save Scripture and persists cleanly after Retry save', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await mockGateway(page)
  await page.goto(url)
  await page.getByTestId('today-primary-cta').click()

  // Inject QuotaExceededError on participation writes
  await page.evaluate(key => {
    const orig = Storage.prototype.setItem
    ;(window as unknown as { __origSetItem?: typeof Storage.prototype.setItem }).__origSetItem = orig
    Storage.prototype.setItem = function (name, value) {
      if (name === key) {
        throw new DOMException('Synthetic storage full', 'QuotaExceededError')
      }
      orig.call(this, name, value)
    }
  }, fixtures.participationKey)

  await page.getByRole('button', { name: 'Save Psalm 23:1 (WEB) to Saved Scripture' }).click()
  const alert = page.getByRole('alert').first()
  await expect(alert).toContainText('Could not write your latest Saved Scripture change')
  const retryBtn = page.getByRole('button', { name: 'Retry save' }).first()
  await expect(retryBtn).toBeVisible()
  const retryBox = (await retryBtn.boundingBox())!
  expect(retryBox.width).toBeGreaterThanOrEqual(44)
  expect(retryBox.height).toBeGreaterThanOrEqual(44)

  // Restore storage and retry -> persists durably across reload and appears in Saved Scripture
  await page.evaluate(() => {
    const win = window as unknown as { __origSetItem?: typeof Storage.prototype.setItem }
    if (win.__origSetItem) Storage.prototype.setItem = win.__origSetItem
  })
  await retryBtn.click()
  await expect(page.getByRole('button', { name: 'Retry save' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await selectTab(page, 'Collections')
  await page.getByRole('main').getByRole('button', { name: 'Saved Scripture', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('main').locator('.saved-scripture-card__reference')).toHaveText(['Psalm 23:1'])
})

for (const width of [320, 375] as const) {
  test(`R06 capture and Bible-book browse reflow cleanly at ${width}px, 200% text, 44px touch targets, and reduced motion`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 640 })
    await mockGateway(page)
    await page.goto(url)
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })

    const audit = async (surface: string) => {
      const result = await page.evaluate(() => {
        const clientWidth = document.documentElement.clientWidth
        const viewport = document.querySelector('.r06-viewport')
        const visible = (el: Element) => {
          const box = el.getBoundingClientRect()
          return box.width > 0 && box.height > 0
        }
        const label = (el: Element) =>
          (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)
        let longestMotionSeconds = 0
        for (const el of document.querySelectorAll('*')) {
          const style = getComputedStyle(el)
          for (const value of [...style.transitionDuration.split(','), ...style.animationDuration.split(',')]) {
            const trimmed = value.trim()
            const seconds = parseFloat(trimmed) * (trimmed.endsWith('ms') ? 0.001 : 1)
            if (seconds > longestMotionSeconds) longestMotionSeconds = seconds
          }
        }
        return {
          documentOverflow: document.documentElement.scrollWidth - clientWidth,
          viewportOverflow: viewport ? viewport.scrollWidth - viewport.clientWidth : 0,
          clippedRight: [...document.querySelectorAll('button, a[href], h1, h2, h3, p, li')]
            .filter(el => visible(el) && el.getBoundingClientRect().right > clientWidth + 1)
            .map(label),
          smallButtons: [...document.querySelectorAll('button')]
            .filter(el => {
              const box = el.getBoundingClientRect()
              return visible(el) && (box.width < 44 || box.height < 44)
            })
            .map(el => `${label(el)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
          longestMotionSeconds,
        }
      })
      expect.soft(result, `${surface} at ${width}px / 200%`).toEqual({
        documentOverflow: 0,
        viewportOverflow: 0,
        clippedRight: [],
        smallButtons: [],
        longestMotionSeconds: expect.any(Number),
      })
      expect.soft(result.longestMotionSeconds, `${surface} motion`).toBeLessThanOrEqual(0.01)
    }

    // 1. Challenge reader with SaveScriptureControl
    await page.getByTestId('today-primary-cta').click()
    await page.getByRole('button', { name: 'Save Psalm 23:1 (WEB) to Saved Scripture' }).click()
    await audit('Challenge reader with SaveScriptureControl')
    await page.getByRole('button', { name: 'Exit', exact: true }).click()

    // 2. Month Introduction with scriptureBlock SaveScriptureControl
    await page.getByTestId('today-current-month-link').click()
    await page.getByRole('button', { name: 'Save Isaiah 40:31 to Saved Scripture' }).click()
    await audit('Month Introduction with SaveScriptureControl')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByRole('button', { name: 'Begin the Month', exact: true }).click()

    // 3. Saved Scripture: Recently Saved, Browse by Bible Book, Selected Book, and Active Search (with Clear button)
    await selectTab(page, 'Collections')
    await page.getByRole('main').getByRole('button', { name: 'Saved Scripture', exact: true }).click()
    await audit('Saved Scripture Recently Saved')

    await page.getByRole('main').getByRole('button', { name: 'Browse by Bible Book', exact: true }).click()
    await audit('Saved Scripture Browse by Bible Book')

    await page.getByRole('main').getByRole('button', { name: 'Psalms: 1 saved reference' }).click()
    await audit('Saved Scripture Selected Bible Book')

    await page.getByRole('main').getByRole('searchbox', { name: 'Search Saved Scripture' }).fill('Psalm')
    await audit('Saved Scripture Active Search')
  })
}
