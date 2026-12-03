import { createServer, type ViteDevServer } from 'vite'
import type { Page } from '@playwright/test'
import { handleGatewayRequest } from '../../../src/gateway/handler.ts'
import type { GatewayEnv } from '../../../src/gateway/types.ts'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
  buildGuestParticipationStorageValue,
  buildReaderProfileStorageValue,
  monthIntroKey,
  participationKey,
  readerProfileKey,
} from '../fixtures/m1aGatewayFixtures.ts'

/**
 * End-to-end R06 + real Release Gateway verification of version 2 Monthly Discoveries
 * and Scripture Card awards under the December 2, 2026 #504 owner decision.
 *
 * Uses synthetic Sanity-shaped documents and a synthetic 3:4 portrait PNG data asset
 * (no real ministry manuscripts or artwork bundled).
 */

const TEST_ENV: GatewayEnv = {
  SANITY_PROJECT_ID: '80016lrq',
  SANITY_DATASET: 'staging',
  SANITY_READ_TOKEN: 'synthetic-test-token-do-not-leak',
}

// Synthetic 3:4 portrait SVG served for Sanity CDN card artwork URLs in Chromium.
const SYNTHETIC_PORTRAIT_CARD_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400">'
  + '<rect width="300" height="400" fill="#f3ede2"/>'
  + '<rect x="16" y="16" width="268" height="368" fill="none" stroke="#6c584c" stroke-width="4"/>'
  + '<text x="150" y="200" text-anchor="middle" font-size="20" fill="#2c241b">Synthetic 3:4 Card</text>'
  + '</svg>'

const CURRENT_YM = '2026-12'
const HISTORICAL_YM = '2026-11'
const NOW_ISO = '2026-12-10T15:00:00Z'

function makeV2Challenge(id: string, slug: string, title: string, monthDocId: string) {
  return {
    _id: id,
    _type: 'challenge',
    _rev: `rev-${id}`,
    title,
    slug,
    challengeType: 'teaching',
    releasePolicy: 'monthly',
    challengeReleaseEvidence: { releasePolicy: 'monthly' },
    withdrawn: false,
    primaryScripture: {
      reference: 'Psalm 51:17',
      translation: 'WEBP',
      textStatus: 'referenceOnly',
      practiceStatus: 'notConfigured',
    },
    screens: [
      {
        _key: `${id}-s1`,
        _type: 'challengeScreen',
        screenLabel: 'Step 1',
        heading: `${title} — Opening`,
        blocks: [{ _key: `${id}-b1`, _type: 'statementBlock', text: `Synthetic teaching opening for ${title}.` }],
      },
      {
        _key: `${id}-s2`,
        _type: 'challengeScreen',
        screenLabel: 'Step 2',
        heading: `${title} — Closing`,
        blocks: [{ _key: `${id}-b2`, _type: 'statementBlock', text: `Synthetic teaching closing for ${title}.` }],
      },
    ],
    companionLinks: null,
    assignedMonthIds: [monthDocId],
  }
}

function makeV2Card(
  slug: string,
  title: string,
  cardCategory: 'monthlyThematic' | 'monthlyFull',
  yearMonth: string,
  reference: string,
  book?: string,
) {
  return {
    _id: `card-${slug}`,
    _type: 'scriptureCard',
    title,
    slug,
    cardCategory,
    plannedYearMonth: yearMonth,
    assetRevision: 'v1',
    artwork: {
      url: `https://cdn.sanity.io/images/80016lrq/staging/synthetic-${slug}-1200x1600.png`,
    },
    illustrationAlt: `Synthetic 3:4 portrait notebook study graphic for ${title}.`,
    accessibleTranscription: `Synthetic accessible study transcription for ${title} (${reference}).`,
    scriptureCitation: {
      ...(book ? { book } : {}),
      reference,
      translation: 'WEBP',
    },
    theologicalThemes: ['Synthetic Study'],
    keywords: ['synthetic-discovery'],
    rightsAndAttribution: {
      attribution: 'Synthetic QA Fixture',
      rightsStatus: 'Synthetic test asset only',
      usageRightsConfirmed: true,
    },
    shareEligible: true,
    publicationStatus: 'released',
    withdrawn: false,
  }
}

function makeSlot(yearMonth: string, day: number, challenge: Record<string, unknown>, availableAt?: string) {
  const dd = String(day).padStart(2, '0')
  return {
    _key: `day-${dd}`,
    dayOfMonth: day,
    date: `${yearMonth}-${dd}`,
    slotStatus: 'scheduled',
    rawChallengeRef: challenge._id,
    challengeRef: challenge._id,
    ...(availableAt ? { availableAt } : {}),
    slotReleaseEvidence: {
      challenge: { _ref: challenge._id },
      ...(availableAt ? { availableAt } : {}),
    },
    challenge,
  }
}

function buildSyntheticSanityDataset(options: {
  readonly includeCards?: boolean
  readonly finalizeFullMonth?: boolean
} = {}) {
  const includeCards = options.includeCards ?? true
  const finalizeFullMonth = options.finalizeFullMonth ?? true

  const decMonthDocId = `month-${CURRENT_YM}`
  const decCh1 = makeV2Challenge('v2-dec-01', 'v2-dec-01', 'December Study Day 1', decMonthDocId)
  const decCh2 = makeV2Challenge('v2-dec-02', 'v2-dec-02', 'December Study Day 2', decMonthDocId)
  const decCh3 = makeV2Challenge('v2-dec-10', 'v2-dec-10', 'December Study Day 10', decMonthDocId)

  const cardAlpha = makeV2Card(
    `${CURRENT_YM}-alpha-vessels`,
    'Vessels of Mercy Card',
    'monthlyThematic',
    CURRENT_YM,
    'Psalm 51:17, Romans 12:1–2',
  )
  const cardBeta = makeV2Card(
    `${CURRENT_YM}-beta-watchmen`,
    'Watchmen at Dawn Card',
    'monthlyThematic',
    CURRENT_YM,
    'Psalm 130:6',
    'Psalms',
  )
  const cardFull = makeV2Card(
    `${CURRENT_YM}-full-journey`,
    'Full December Journey Card',
    'monthlyFull',
    CURRENT_YM,
    'Romans 12:1',
    'Romans',
  )

  const decMonth: Record<string, unknown> = {
    _id: decMonthDocId,
    _type: 'monthlyPublication',
    yearMonth: CURRENT_YM,
    year: 2026,
    month: 12,
    title: 'Synthetic December Study',
    subtitle: 'Version 2 monthly publication test fixture.',
    publicationStatus: 'scheduled',
    withdrawn: false,
    releaseContractVersion: 2,
    availableAt: '2026-12-01T05:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: '2026-12-01T05:00:00Z',
    },
    introduction: {
      previewScreens: [
        {
          _key: 'intro-1',
          _type: 'introductionScreen',
          heading: 'December Preview',
          blocks: [{ _key: 'b1', _type: 'statementBlock', text: 'Synthetic preview screen.' }],
        },
      ],
      welcomeScreen: {
        _key: 'welcome',
        _type: 'introductionScreen',
        heading: 'Welcome to Synthetic December Study',
        ctaLabel: 'Open December',
        blocks: [{ _key: 'w1', _type: 'statementBlock', text: 'Synthetic welcome screen.' }],
      },
    },
    slots: [
      makeSlot(CURRENT_YM, 1, decCh1),
      makeSlot(CURRENT_YM, 2, decCh2),
      makeSlot(CURRENT_YM, 10, decCh3),
    ],
    ...(finalizeFullMonth
      ? {
          rosterFinalization: {
            isFinalized: true,
            rosterVersion: 1,
            finalizedChallengeIds: [decCh1._id, decCh2._id, decCh3._id],
          },
        }
      : {}),
    ...(includeCards
      ? {
          discoveries: [
            {
              _key: 'alpha-vessels',
              discoverySlug: 'alpha-vessels',
              title: 'Hidden Vessels Discovery',
              // Shared challenge decCh1 contributes to BOTH thematic discoveries
              qualifyingChallengeIds: [decCh1._id, decCh2._id],
              rawCardRef: cardAlpha._id,
              card: cardAlpha,
            },
            {
              _key: 'beta-watchmen',
              discoverySlug: 'beta-watchmen',
              title: 'Hidden Watchmen Discovery',
              qualifyingChallengeIds: [decCh1._id, decCh3._id],
              rawCardRef: cardBeta._id,
              card: cardBeta,
            },
          ],
          fullMonthCard: {
            title: 'Complete December',
            rawCardRef: cardFull._id,
            card: cardFull,
          },
        }
      : {}),
  }

  // Historical v2 month without Cards (verifies historical Library & cardless month behavior)
  const novMonthDocId = `month-${HISTORICAL_YM}`
  const novCh1 = makeV2Challenge('v2-nov-01', 'v2-nov-01', 'November Historical Study 1', novMonthDocId)
  const novMonth: Record<string, unknown> = {
    _id: novMonthDocId,
    _type: 'monthlyPublication',
    yearMonth: HISTORICAL_YM,
    year: 2026,
    month: 11,
    title: 'Synthetic November Archive',
    publicationStatus: 'scheduled',
    withdrawn: false,
    releaseContractVersion: 2,
    availableAt: '2026-11-01T05:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: '2026-11-01T05:00:00Z',
    },
    introduction: {
      previewScreens: [
        {
          _key: 'nov-intro-1',
          _type: 'introductionScreen',
          heading: 'November Preview',
          blocks: [{ _key: 'nb1', _type: 'statementBlock', text: 'Synthetic November preview.' }],
        },
      ],
      welcomeScreen: {
        _key: 'nov-welcome',
        _type: 'introductionScreen',
        heading: 'Welcome to November',
        ctaLabel: 'Open November',
        blocks: [{ _key: 'nw1', _type: 'statementBlock', text: 'Synthetic November welcome.' }],
      },
    },
    slots: [makeSlot(HISTORICAL_YM, 1, novCh1)],
  }

  const challengesBySlug = new Map<string, Record<string, unknown>>([
    [decCh1.slug, { ...decCh1, monthlyAssignments: [decMonth] }],
    [decCh2.slug, { ...decCh2, monthlyAssignments: [decMonth] }],
    [decCh3.slug, { ...decCh3, monthlyAssignments: [decMonth] }],
    [novCh1.slug, { ...novCh1, monthlyAssignments: [novMonth] }],
  ])

  const monthsByDocId = new Map<string, Record<string, unknown>>([
    [decMonthDocId, decMonth],
    [novMonthDocId, novMonth],
  ])

  return {
    decMonth,
    novMonth,
    decCh1,
    decCh2,
    decCh3,
    novCh1,
    cardAlpha,
    cardBeta,
    cardFull,
    challengesBySlug,
    monthsByDocId,
  }
}

let server: ViteDevServer
let baseUrl: string

test.beforeAll(async () => {
  server = await createServer({
    cacheDir: 'node_modules/.vite/reader-shell-v2-discoveries',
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
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') {
    throw new Error('Could not resolve test Vite server port')
  }
  baseUrl = `http://127.0.0.1:${address.port}`
})

test.afterAll(async () => {
  await server?.close()
})

async function installRealGateway(
  page: Page,
  getDataset: () => ReturnType<typeof buildSyntheticSanityDataset>,
  capturedApiPayloads: string[] = [],
) {
  await page.clock.setFixedTime(new Date(NOW_ISO))

  await page.route('https://cdn.sanity.io/images/**', route =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: SYNTHETIC_PORTRAIT_CARD_SVG,
    }),
  )

  await page.route('**/api/**', async route => {
    const req = route.request()
    const dataset = getDataset()
    const gatewayRequest = new Request(req.url(), {
      method: req.method(),
      headers: req.headers(),
      body: req.method() === 'POST' ? (req.postData() ?? undefined) : undefined,
    })

    const response = await handleGatewayRequest(gatewayRequest, TEST_ENV, {
      getNow: () => new Date(NOW_ISO),
      fetchImpl: async input => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url)
        const query = url.searchParams.get('query') ?? ''
        const slugParam = url.searchParams.get('$slug')
        const monthDocIdParam = url.searchParams.get('$monthDocId')

        if (query.includes('_type == "newsArticle"')) {
          return new Response(JSON.stringify({ result: [] }), { status: 200 })
        }
        if (query.includes('yearMonth < $upperBoundYearMonth')) {
          return new Response(JSON.stringify({ result: [dataset.novMonth] }), { status: 200 })
        }
        if (monthDocIdParam) {
          const docId = JSON.parse(monthDocIdParam) as string
          return new Response(
            JSON.stringify({ result: dataset.monthsByDocId.get(docId) ?? null }),
            { status: 200 },
          )
        }
        if (slugParam) {
          const slug = JSON.parse(slugParam) as string
          return new Response(
            JSON.stringify({ result: dataset.challengesBySlug.get(slug) ?? null }),
            { status: 200 },
          )
        }
        return new Response(JSON.stringify({ result: [] }), { status: 200 })
      },
    })

    const bodyText = await response.text()
    capturedApiPayloads.push(`${req.method()} ${new URL(req.url()).pathname} -> ${bodyText}`)
    await route.fulfill({
      status: response.status,
      contentType: response.headers.get('Content-Type') ?? 'application/json',
      body: bodyText,
    })
  })
}

async function seedCompletedOnboarding(
  page: Page,
  extraStorage: Record<string, string> = {},
) {
  await page.addInitScript(
    entries => {
      for (const [key, value] of Object.entries(entries)) {
        if (!localStorage.getItem(key)) {
          localStorage.setItem(key, value)
        }
      }
    },
    {
      [readerProfileKey]: buildReaderProfileStorageValue({
        introStatus: 'completed',
        tutorialStatus: 'completed',
      }),
      [monthIntroKey]: JSON.stringify({
        schemaVersion: 1,
        months: {
          [CURRENT_YM]: { welcomeSeen: true, introVersion: 'v2-seen' },
          [HISTORICAL_YM]: { welcomeSeen: true, introVersion: 'v2-seen' },
        },
      }),
      ...extraStorage,
    },
  )
}

test('v2 full journey: anonymous Discoveries advance on Finish, reveal & earn Scripture Card, survive reload, stay idempotent, and protect unearned content', async ({ page }) => {
  const dataset = buildSyntheticSanityDataset({ includeCards: true, finalizeFullMonth: true })
  const apiPayloads: string[] = []
  await seedCompletedOnboarding(page)
  await installRealGateway(page, () => dataset, apiPayloads)

  // 1. Open Today -> Current Month (December 2026)
  await page.goto(`${baseUrl}/#/`)
  await expect(page.getByTestId('r06-today-landing')).toBeVisible()
  await page.getByRole('button', { name: /Explore This Month|December 2026/i }).first().click()
  await expect(page.getByRole('heading', { name: 'Synthetic December Study' })).toBeVisible()

  // 2. Verify two anonymous unearned thematic Discoveries + separately identified Full-Month Goal LAST
  const discoveriesSection = page.locator('section.month-discoveries')
  const items = discoveriesSection.locator('article.month-discovery')
  await expect(items).toHaveCount(3)

  // Both thematic discoveries are anonymous, untappable, show '?', progress bar, and '0 of 2'
  for (const idx of [0, 1]) {
    const item = items.nth(idx)
    await expect(item).toHaveAttribute('data-discovery-state', 'anonymous')
    await expect(item.locator('.month-discovery__mystery-mark')).toHaveText('?')
    await expect(item.locator('.month-discovery__count')).toHaveText('0 of 2')
    await expect(item.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    await expect(item.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '2')
    await expect(item.locator('button, a')).toHaveCount(0)
  }

  // Full-month goal is LAST, separately identified, untappable while unearned
  const fullItem = items.nth(2)
  await expect(fullItem).toContainText('Full-Month Goal')
  await expect(fullItem).toContainText('Complete December')
  await expect(fullItem.locator('.month-discovery__count')).toHaveText('0 of 3')
  await expect(fullItem.locator('button, a')).toHaveCount(0)

  // Verify zero leakage of unearned titles, slugs, artwork URLs, transcriptions, or qualifying IDs in DOM or API
  const initialDomText = await discoveriesSection.innerText()
  const initialApiLog = apiPayloads.join('\n')
  for (const secret of [
    'Hidden Vessels Discovery',
    'Hidden Watchmen Discovery',
    'alpha-vessels',
    'beta-watchmen',
    'Vessels of Mercy Card',
    'Watchmen at Dawn Card',
    'Full December Journey Card',
    'cdn.sanity.io',
    'accessibleTranscription',
  ]) {
    expect(initialDomText).not.toContain(secret)
    expect(initialApiLog).not.toContain(secret)
  }

  // 3. Finish shared Challenge Day 1 (qualifies for BOTH thematic Discoveries)
  await page.getByRole('button', { name: /December Study Day 1,/ }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic December Study' })).toBeVisible()

  // Both anonymous progress bars advance to 1 of 2; both remain anonymous & untappable!
  await expect(items.nth(0).locator('.month-discovery__count')).toHaveText('1 of 2')
  await expect(items.nth(1).locator('.month-discovery__count')).toHaveText('1 of 2')
  await expect(items.nth(2).locator('.month-discovery__count')).toHaveText('1 of 3')
  await expect(items.nth(0)).toHaveAttribute('data-discovery-state', 'anonymous')
  await expect(items.nth(1)).toHaveAttribute('data-discovery-state', 'anonymous')
  expect(await discoveriesSection.innerText()).not.toContain('Hidden Vessels Discovery')
  expect(await discoveriesSection.innerText()).not.toContain('Hidden Watchmen Discovery')

  // 4. Finish Challenge Day 2 -> completes Discovery 1 -> reveals actual title & uncropped Card!
  await page.getByRole('button', { name: /December Study Day 2,/ }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic December Study' })).toBeVisible()

  // Discovery 1 revealed & earned; Discovery 2 stays anonymous at 1 of 2; Full-Month at 2 of 3
  await expect(items.nth(0)).toHaveAttribute('data-discovery-state', 'earned')
  await expect(items.nth(0)).toContainText('Hidden Vessels Discovery')
  await expect(items.nth(0)).toContainText('Vessels of Mercy Card')
  await expect(items.nth(0).locator('.month-discovery__count')).toHaveText('2 of 2')
  await expect(items.nth(1)).toHaveAttribute('data-discovery-state', 'anonymous')
  await expect(items.nth(1).locator('.month-discovery__mystery-mark')).toHaveText('?')
  await expect(items.nth(1).locator('.month-discovery__count')).toHaveText('1 of 2')
  await expect(items.nth(2).locator('.month-discovery__count')).toHaveText('2 of 3')

  // Verify thumbnail uses object-fit: contain (uncropped!)
  const thumbFit = await items.nth(0).locator('.month-discovery__thumb img').evaluate(
    el => getComputedStyle(el).objectFit,
  )
  expect(thumbFit).toBe('contain')

  // 5. Open earned Card viewer directly from Monthly Discoveries -> verifies uncropped image, transcription, Save Scripture, Share
  await items.nth(0).getByRole('button', { name: /Open earned Scripture card: Vessels of Mercy Card/i }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Vessels of Mercy Card')
  await expect(dialog).toContainText('Psalm 51:17, Romans 12:1–2')
  await expect(dialog.getByText('(WEBP)', { exact: true })).toBeVisible()
  await expect(dialog).toContainText('Synthetic accessible study transcription for Vessels of Mercy Card')
  const viewerFit = await dialog.locator('.earned-card-viewer__image').evaluate(
    el => getComputedStyle(el).objectFit,
  )
  expect(viewerFit).toBe('contain')
  await dialog.getByRole('button', { name: 'Close Scripture card' }).click()
  await expect(dialog).toBeHidden()

  // 6. Verify Today inline announcement appears once, then check Collections -> Field Notebook
  const primaryNav = page.getByRole('navigation', { name: 'Primary navigation' })
  await primaryNav.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByTestId('today-card-announcement')).toBeVisible()
  await page.getByTestId('today-dismiss-announcement').click()
  await expect(page.getByTestId('today-card-announcement')).toBeHidden()

  await primaryNav.getByRole('button', { name: 'Collections', exact: true }).click()
  await expect(page.getByRole('button', { name: /Open Scripture Card: Vessels of Mercy Card/i })).toBeVisible()
  const collectionFit = await page.locator('.notebook-card__media img').first().evaluate(
    el => getComputedStyle(el).objectFit,
  )
  expect(collectionFit).toBe('contain')
  await page.getByRole('button', { name: /Field Notebook/i }).click()
  await expect(page.getByRole('button', { name: /Open Scripture Card: Vessels of Mercy Card/i })).toBeVisible()

  // 7. Reload page -> verify progress and earned Card survive reload!
  await page.reload()
  await expect(page.getByRole('button', { name: /Open Scripture Card: Vessels of Mercy Card/i })).toBeVisible()

  // 8. Re-finish already completed Challenge Day 2 -> idempotent, zero duplicate awards or re-announcement
  await primaryNav.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByTestId('today-card-announcement')).toBeHidden()
  await page.getByRole('button', { name: /Explore This Month|December 2026/i }).first().click()
  await page.getByRole('button', { name: /December Study Day 2,/ }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic December Study' })).toBeVisible()
  const storedRaw = await page.evaluate(key => localStorage.getItem(key), participationKey)
  const stored = JSON.parse(storedRaw ?? '{}')
  expect(Object.keys(stored.data?.earnedAwards ?? {})).toEqual([`card:monthly:${CURRENT_YM}:alpha-vessels`])
})

test('retroactive recognition when Cards are configured after Challenges were already completed, plus cardless historical month support', async ({ page }) => {
  // Reader already completed Day 1 & Day 2 BEFORE Cards were configured in Sanity
  const seededParticipation = buildGuestParticipationStorageValue({
    completedChallenges: {
      'cms:v2-dec-01': { completedOn: '2026-12-01' },
      'cms:v2-dec-02': { completedOn: '2026-12-02' },
    },
  })
  const dataset = buildSyntheticSanityDataset({ includeCards: true, finalizeFullMonth: true })
  await seedCompletedOnboarding(page, { [participationKey]: seededParticipation })
  await installRealGateway(page, () => dataset)

  // Opening Today retroactively recognizes the already-completed Challenges without repeating teaching!
  await page.goto(`${baseUrl}/#/`)
  await expect(page.getByTestId('today-card-announcement')).toBeVisible()
  await expect(page.getByTestId('today-card-announcement')).toContainText('Vessels of Mercy Card')

  // Historical v2 month in Library WITHOUT configured Cards still opens and functions normally
  const primaryNav = page.getByRole('navigation', { name: 'Primary navigation' })
  await primaryNav.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.getByText('Synthetic November Archive')).toBeVisible()
  await page.getByRole('button', { name: /Synthetic November Archive/i }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic November Archive' })).toBeVisible()
  await expect(page.locator('.month-discoveries__empty')).toHaveText('No Monthly Discoveries for this month.')
  await page.getByRole('button', { name: /November Historical Study 1/ }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic November Archive' })).toBeVisible()
  await expect(page.locator('.month-ticker')).toContainText('1 of 1 Challenges')
})

test('late recognition with equal award count from retired rule, amended rule correlation without duplicate mystery, and offline non-first-earned truthfulness', async ({ page }) => {
  // 1. Reader holds 1 retained earned award from a RETIRED Discovery (count = 1)
  //    AND already completed Day 1 & Day 2 for 1 newly configured Discovery (alpha-vessels, count = 1).
  //    Equal count (1 === 1) must NOT skip Today retroactive reconciliation!
  const dataset = buildSyntheticSanityDataset({ includeCards: true, finalizeFullMonth: false })
  // Replace December's discoveries with ONLY 1 configured Discovery (alpha-vessels) so existingEarnedCount === discoveries.length
  ;(dataset.decMonth as Record<string, unknown>).discoveries = [
    ((dataset.decMonth as Record<string, unknown>).discoveries as unknown[])[0],
  ]

  const retiredAwardId = `card:monthly:${CURRENT_YM}:retired-study`
  const seededParticipation = JSON.stringify({
    schemaVersion: 3,
    data: {
      completedChallenges: {
        'cms:v2-dec-01': { completedOn: '2026-12-01' },
        'cms:v2-dec-02': { completedOn: '2026-12-02' },
      },
      inProgressChallenges: {},
      savedChallenges: {},
      savedScriptures: [],
      lastOpenedChallenge: null,
      earnedAwards: {
        [retiredAwardId]: {
          awardId: retiredAwardId,
          kind: 'thematic',
          publicationYearMonth: CURRENT_YM,
          discoveryId: `discovery:${CURRENT_YM}:retired-study`,
          earnedOn: '2026-12-01',
          hubAnnouncementAcked: true,
          cardViewed: true,
          cardDocumentId: `card-${CURRENT_YM}-retired-study`,
          earnedCard: {
            cardDocumentId: `card-${CURRENT_YM}-retired-study`,
            title: 'Retired Study Card',
            publicationYearMonth: CURRENT_YM,
            imageUrl: 'https://cdn.sanity.io/images/80016lrq/staging/retiredstudyhash00001-1200x1600.png',
            assetRevision: 'rev-1',
            illustrationAlt: 'Synthetic retired study artwork',
            accessibleTranscription: 'Synthetic retired transcription',
            scripture: { book: 'Psalms', reference: 'Psalm 19:1', translation: 'WEBP' },
            attribution: 'Bibleberry',
            rightsStatus: 'approved-ministry-use',
            shareEligible: true,
          },
        },
      },
    },
  })

  let failProgressRequests = false
  await seedCompletedOnboarding(page, { [participationKey]: seededParticipation })
  await installRealGateway(page, () => dataset)
  await page.route('**/api/months/*/progress', async route => {
    if (failProgressRequests) {
      await route.fulfill({ status: 500, json: { ok: false, error: 'Offline' } })
      return
    }
    await route.fallback()
  })

  // Opening Today STILL reconciles despite equal award count (1 retained === 1 configured)
  await page.goto(`${baseUrl}/#/`)
  await expect(page.getByTestId('today-card-announcement')).toBeVisible()
  await expect(page.getByTestId('today-card-announcement')).toContainText('Vessels of Mercy Card')
  await expect(page.getByTestId('today-card-announcement')).not.toContainText('Retired Study Card')

  // Reloading Today remains idempotent (both awards preserved, no duplicates)
  await page.getByTestId('today-dismiss-announcement').click()
  await page.reload()
  await expect(page.getByTestId('today-card-announcement')).toBeHidden()
  const storedAfterLate = JSON.parse((await page.evaluate(key => localStorage.getItem(key), participationKey)) ?? '{}')
  expect(Object.keys(storedAfterLate.data?.earnedAwards ?? {}).sort()).toEqual([
    `card:monthly:${CURRENT_YM}:alpha-vessels`,
    retiredAwardId,
  ])

  // 2. Editorial amendment expands alpha-vessels from 2 -> 3 Challenges (adding decCh3):
  //    Month Screen correlates alpha-vessels via earnedProofs -> ONE earned item (2 of 3), ZERO duplicate mystery card!
  const alphaDisc = ((dataset.decMonth as Record<string, unknown>).discoveries as Array<Record<string, unknown>>)[0]
  alphaDisc.qualifyingChallengeIds = [dataset.decCh1._id, dataset.decCh2._id, dataset.decCh3._id]

  await page.getByRole('button', { name: /Explore This Month|December 2026/i }).first().click()
  await expect(page.getByRole('heading', { name: 'Synthetic December Study' })).toBeVisible()
  const discoveriesSection = page.locator('section.month-discoveries')
  const items = discoveriesSection.locator('article.month-discovery')
  // Exactly 2 items: amended alpha-vessels (earned, 2 of 3) + retained retired-study (earned) — zero anonymous duplicate!
  await expect(items).toHaveCount(2)
  await expect(discoveriesSection.locator('[data-discovery-state="anonymous"]')).toHaveCount(0)
  const alphaItem = items.filter({ hasText: 'Hidden Vessels Discovery' })
  await expect(alphaItem).toHaveCount(1)
  await expect(alphaItem).toHaveAttribute('data-discovery-state', 'earned')
  await expect(alphaItem.locator('.month-discovery__count')).toHaveText('2 of 3')
  await expect(alphaItem).toContainText('Vessels of Mercy Card')
  await expect(items.filter({ hasText: 'Retired Study Card' })).toHaveCount(1)

  // 3. Offline progress failure: preserves both earned Cards AND displays honest unavailable notice
  //    without fabricating guessed anonymous target counts.
  failProgressRequests = true
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Synthetic December Study' })).toBeVisible()
  await expect(page.locator('.month-discoveries__offline-note')).toBeVisible()
  await expect(discoveriesSection.locator('[data-discovery-state="anonymous"]')).toHaveCount(0)
  await expect(items.filter({ hasText: 'Vessels of Mercy Card' })).toHaveCount(1)
  await expect(items.filter({ hasText: 'Retired Study Card' })).toHaveCount(1)
})
