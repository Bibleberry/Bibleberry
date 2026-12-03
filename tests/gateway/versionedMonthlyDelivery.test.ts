import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleGatewayRequest } from '../../src/gateway/handler.ts'
import {
  evaluateMonthProgress,
  validateAndProjectLibraryMonthSummary,
  validateAndProjectMonthDetail,
  validateAndProjectMonthPreview,
  validateAndProjectNewsArticle,
} from '../../src/gateway/monthlyProjection.ts'
import { validateAndProjectChallenge } from '../../src/gateway/projection.ts'
import type { GatewayEnv } from '../../src/gateway/types.ts'

const ENV: GatewayEnv = {
  SANITY_PROJECT_ID: '80016lrq',
  SANITY_DATASET: 'staging',
  SANITY_READ_TOKEN: 'test-token-do-not-leak',
}

function makeIntroScreen(key: string, heading: string) {
  return {
    _key: key,
    _type: 'introductionScreen',
    heading,
    blocks: [
      { _key: `${key}-b1`, _type: 'statementBlock', text: `Intro statement for ${heading}.` },
    ],
  }
}

function makeV2Challenge(id: string, slug: string, title: string, monthDocId: string, overrides: Record<string, unknown> = {}) {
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
      reference: 'John 15:1-5',
      translation: 'WEBP',
      textStatus: 'provided',
      passage: 'I am the true vine.',
      usageRightsConfirmed: true,
      practiceStatus: 'notConfigured',
    },
    screens: [
      {
        _key: `${id}-s1`,
        _type: 'challengeScreen',
        heading: 'Screen 1',
        blocks: [{ _key: `${id}-b1`, _type: 'statementBlock', text: `Teaching for ${title}.` }],
      },
      {
        _key: `${id}-s2`,
        _type: 'challengeScreen',
        heading: 'Final Screen',
        blocks: [{ _key: `${id}-b2`, _type: 'statementBlock', text: `Closing for ${title}.` }],
      },
    ],
    companionLinks: null,
    assignedMonthIds: [monthDocId],
    ...overrides,
  }
}

function makeSparseV2Month(yearMonth: string, slots: Record<string, unknown>[], overrides: Record<string, unknown> = {}) {
  const year = Number(yearMonth.slice(0, 4))
  const month = Number(yearMonth.slice(5, 7))
  return {
    _id: `month-${yearMonth}`,
    _type: 'monthlyPublication',
    yearMonth,
    year,
    month,
    title: `Sparse Program ${yearMonth}`,
    subtitle: 'Version 2 flexible monthly program',
    publicationStatus: 'scheduled',
    withdrawn: false,
    releaseContractVersion: 2,
    availableAt: `${yearMonth}-01T14:00:00Z`,
    previewAvailableAt: '2098-03-20T14:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: `${yearMonth}-01T14:00:00Z`,
      previewAvailableAt: '2098-03-20T14:00:00Z',
    },
    introduction: {
      previewScreens: [makeIntroScreen('intro-1', 'Preview Screen')],
      welcomeScreen: makeIntroScreen('welcome', 'Welcome Screen'),
    },
    slots,
    ...overrides,
  }
}

function makeScheduledSlot(
  yearMonth: string,
  day: number,
  challenge: Record<string, unknown>,
  availableAt?: string,
) {
  const dd = String(day).padStart(2, '0')
  const date = `${yearMonth}-${dd}`
  return {
    _key: `day-${dd}`,
    dayOfMonth: day,
    date,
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

function makeBreakSlot(yearMonth: string, day: number) {
  const dd = String(day).padStart(2, '0')
  return {
    _key: `day-${dd}`,
    dayOfMonth: day,
    date: `${yearMonth}-${dd}`,
    slotStatus: 'break',
    rawChallengeRef: null,
    slotReleaseEvidence: {},
    challenge: null,
  }
}

function makeWithdrawnSlot(yearMonth: string, day: number, challengeId: string) {
  const dd = String(day).padStart(2, '0')
  return {
    _key: `day-${dd}`,
    dayOfMonth: day,
    date: `${yearMonth}-${dd}`,
    slotStatus: 'withdrawn',
    rawChallengeRef: challengeId,
    withdrawalReason: 'Editorial withdrawal',
    hasWithdrawalReason: true,
    slotReleaseEvidence: { challenge: { _ref: challengeId } },
    challenge: null,
  }
}

test('v2 exact UTC boundaries, extreme timezones, batch withholding, and linked preview News', async () => {
  const ym = '2098-04'
  const monthId = `month-${ym}`
  const ch1 = makeV2Challenge('v2-ch-01', 'v2-day-01', 'Day 1 Teaching', monthId)
  const ch15 = makeV2Challenge('v2-ch-15', 'v2-day-15', 'Day 15 Read-Ahead', monthId)
  const ch21 = makeV2Challenge('v2-ch-21', 'v2-day-21', 'Day 21 Batch Two', monthId)

  const v2Month = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 1, ch1),
    makeBreakSlot(ym, 2),
    makeScheduledSlot(ym, 15, ch15),
    makeScheduledSlot(ym, 21, ch21, '2098-04-15T14:00:00Z'),
  ])

  const previewNews = {
    _id: `news-preview-${ym}`,
    _type: 'newsArticle',
    title: 'April Preview Announcement',
    slug: 'april-2098-preview',
    category: 'monthlyPreview',
    summary: 'Safe preview announcement summary.',
    publishOnDate: '2098-03-20',
    withdrawn: false,
    body: [{ _key: 'p1', _type: 'block', style: 'normal', markDefs: [], children: [{ _key: 's1', _type: 'span', text: 'Preview.', marks: [] }] }],
    relatedMonth: v2Month,
  }

  // Valid April program scheduled 3 months early (Jan 15 preview, Feb 15 program): no arbitrary lead cap,
  // and identical UTC availability across extreme timezones spanning different local calendar months.
  {
    const earlyApril = makeSparseV2Month(ym, [makeScheduledSlot(ym, 1, ch1)], {
      previewAvailableAt: '2098-01-15T14:00:00Z',
      availableAt: '2098-02-15T14:00:00Z',
      releaseEvidence: {
        releaseContractVersion: 2,
        previewAvailableAt: '2098-01-15T14:00:00Z',
        availableAt: '2098-02-15T14:00:00Z',
      },
    })
    const earlyNews = { ...previewNews, publishOnDate: '2098-01-15', relatedMonth: earlyApril }

    // Jan 15 preview (3 months ahead of April) succeeds; detail/progress/direct remain 404
    const jan15 = new Date('2098-01-15T14:00:00Z')
    const pRes = await handleGatewayRequest(
      new Request(`https://gateway.test/api/months/${ym}/preview`, { headers: { 'X-Bibleberry-Timezone': 'Pacific/Niue' } }),
      ENV,
      { getNow: () => jan15, fetchImpl: async () => new Response(JSON.stringify({ result: earlyApril }), { status: 200 }) },
    )
    assert.equal(pRes.status, 200)
    assert.equal(validateAndProjectNewsArticle(earlyNews, '2098-01-15', 'monthlyPreview', jan15.getTime()).ok, true)
    const dJan15 = await handleGatewayRequest(
      new Request(`https://gateway.test/api/months/${ym}`),
      ENV,
      { getNow: () => jan15, fetchImpl: async () => new Response(JSON.stringify({ result: earlyApril }), { status: 200 }) },
    )
    assert.equal(dJan15.status, 404)

    // Feb 15 program (2 months ahead of April) succeeds consistently on Month detail, progress, and direct Challenge
    const feb15 = new Date('2098-02-15T14:00:00Z')
    const dFeb15 = await handleGatewayRequest(
      new Request(`https://gateway.test/api/months/${ym}`),
      ENV,
      { getNow: () => feb15, fetchImpl: async () => new Response(JSON.stringify({ result: earlyApril }), { status: 200 }) },
    )
    assert.equal(dFeb15.status, 200)
    const progFeb15 = await handleGatewayRequest(
      new Request(`https://gateway.test/api/months/${ym}/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completedChallengeIds: [`cms:${ch1._id}`] }),
      }),
      ENV,
      { getNow: () => feb15, fetchImpl: async () => new Response(JSON.stringify({ result: earlyApril }), { status: 200 }) },
    )
    assert.equal(progFeb15.status, 200)
    assert.equal(
      validateAndProjectChallenge({ ...ch1, monthlyAssignments: [earlyApril] }, feb15.getTime(), '2098-02-15').ok,
      true,
    )

    // Same UTC instant spanning different local calendar months (Feb 28 in Pacific/Niue vs Mar 1 in Pacific/Kiritimati)
    const monthBoundaryUtc = new Date('2098-02-28T23:30:00Z')
    for (const tz of ['Pacific/Niue', 'Pacific/Kiritimati']) {
      const tzRes = await handleGatewayRequest(
        new Request(`https://gateway.test/api/months/${ym}`, { headers: { 'X-Bibleberry-Timezone': tz } }),
        ENV,
        { getNow: () => monthBoundaryUtc, fetchImpl: async () => new Response(JSON.stringify({ result: earlyApril }), { status: 200 }) },
      )
      assert.equal(tzRes.status, 200, `Expected identical v2 UTC admission in ${tz}`)
    }

    // Genuine absent far-future month answers neutral 404
    const absentRes = await handleGatewayRequest(
      new Request('https://gateway.test/api/months/2099-01'),
      ENV,
      { getNow: () => new Date('2026-12-01T12:00:00Z'), fetchImpl: async () => new Response(JSON.stringify({ result: null }), { status: 200 }) },
    )
    assert.equal(absentRes.status, 404)
  }

  // 1ms before previewAvailableAt — even in UTC+14 (Pacific/Kiritimati where local date is already 2098-03-21)
  const beforePreview = new Date('2098-03-20T13:59:59.999Z')
  const previewBeforeRes = await handleGatewayRequest(
    new Request(`https://gateway.test/api/months/${ym}/preview`, {
      headers: { 'X-Bibleberry-Timezone': 'Pacific/Kiritimati' },
    }),
    ENV,
    {
      getNow: () => beforePreview,
      fetchImpl: async () => new Response(JSON.stringify({ result: v2Month }), { status: 200 }),
    },
  )
  assert.equal(previewBeforeRes.status, 404)
  assert.equal(
    validateAndProjectNewsArticle(previewNews, '2098-03-21', 'monthlyPreview', beforePreview.getTime()).ok,
    false,
  )

  // Exactly at previewAvailableAt -> preview and linked News admitted; preview has empty slots
  const atPreview = new Date('2098-03-20T14:00:00.000Z')
  const previewAtRes = await handleGatewayRequest(
    new Request(`https://gateway.test/api/months/${ym}/preview`, {
      headers: { 'X-Bibleberry-Timezone': 'Pacific/Niue' },
    }),
    ENV,
    {
      getNow: () => atPreview,
      fetchImpl: async () => new Response(JSON.stringify({ result: v2Month }), { status: 200 }),
    },
  )
  assert.equal(previewAtRes.status, 200)
  const previewJson = await previewAtRes.json() as Record<string, unknown>
  assert.equal(previewJson.releaseContractVersion, 2)
  assert.deepEqual((previewJson.month as Record<string, unknown>).slots, [])
  assert.equal(JSON.stringify(previewJson).includes('v2-day-01'), false)
  assert.equal(JSON.stringify(previewJson).includes('v2-day-21'), false)
  assert.equal(
    validateAndProjectNewsArticle(previewNews, '2098-03-20', 'monthlyPreview', atPreview.getTime()).ok,
    true,
  )

  // 1ms before month availableAt (even in UTC+14) -> detail 404
  const beforeMonth = new Date('2098-04-01T13:59:59.999Z')
  const detailBeforeRes = await handleGatewayRequest(
    new Request(`https://gateway.test/api/months/${ym}`, {
      headers: { 'X-Bibleberry-Timezone': 'Pacific/Kiritimati' },
    }),
    ENV,
    {
      getNow: () => beforeMonth,
      fetchImpl: async () => new Response(JSON.stringify({ result: v2Month }), { status: 200 }),
    },
  )
  assert.equal(detailBeforeRes.status, 404)

  // At month availableAt (even in UTC-11) -> batch 1 served, batch 2 withheld
  const atMonth = new Date('2098-04-01T14:00:00.000Z')
  const detailAtRes = await handleGatewayRequest(
    new Request(`https://gateway.test/api/months/${ym}`, {
      headers: { 'X-Bibleberry-Timezone': 'Pacific/Niue' },
    }),
    ENV,
    {
      getNow: () => atMonth,
      fetchImpl: async () => new Response(JSON.stringify({ result: v2Month }), { status: 200 }),
    },
  )
  assert.equal(detailAtRes.status, 200)
  const detailJson = await detailAtRes.json() as {
    releaseContractVersion: number
    month: {
      totalChallenges: number
      slots: Array<{ dayOfMonth: number; availability: string }>
      introduction: { version: string }
      discoveries: unknown[]
    }
  }
  assert.equal(detailJson.releaseContractVersion, 2)
  assert.equal(detailJson.month.totalChallenges, 2)
  assert.deepEqual(detailJson.month.discoveries, [])
  assert.equal(JSON.stringify(detailJson).includes('v2-ch-21'), false)
  assert.equal(JSON.stringify(detailJson).includes('v2-day-21'), false)
  assert.deepEqual(
    detailJson.month.slots.map(s => [s.dayOfMonth, s.availability]),
    [[1, 'available'], [2, 'noChallenge'], [15, 'available']],
  )

  // At batch 2 instant -> batch 2 appears, and intro version remains identical
  const atBatch2 = new Date('2098-04-15T14:00:00.000Z')
  const detailB2 = validateAndProjectMonthDetail(
    v2Month, ym, { authorizedLocalDate: '2098-04-15', effectiveTimeZone: 'UTC' }, undefined, atBatch2.getTime(),
  )
  assert.equal(detailB2.ok, true)
  if (detailB2.ok) {
    assert.equal(detailB2.document.month.totalChallenges, 3)
    assert.equal(detailB2.document.month.introduction.version, detailJson.month.introduction.version)
  }
})

test('v2 early next-month availability, leap February, sibling resilience, and zero-released-slot withdrawal', () => {
  const ym = '2028-02'
  const monthId = `month-${ym}`
  const ch29 = makeV2Challenge('v2-leap-29', 'v2-leap-29', 'Leap Day Teaching', monthId)
  const brokenCh = makeV2Challenge('v2-broken-10', 'v2-broken-10', 'Broken Sibling', monthId, { screens: [] })
  const missingMembershipCh = makeV2Challenge('v2-unproven-12', 'v2-unproven-12', 'Missing Membership', monthId, {
    assignedMonthIds: undefined,
  })
  const v2Leap = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 10, brokenCh),
    makeScheduledSlot(ym, 12, missingMembershipCh),
    makeScheduledSlot(ym, 29, ch29),
    makeWithdrawnSlot(ym, 15, 'v2-withdrawn-15'),
  ], {
    availableAt: '2028-01-30T15:00:00Z',
    previewAvailableAt: '2028-01-20T15:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: '2028-01-30T15:00:00Z',
      previewAvailableAt: '2028-01-20T15:00:00Z',
    },
  })

  // Open on Jan 30 (before civil month Feb) -> valid sibling continues, broken/unproven siblings are 'unavailable'
  const res = validateAndProjectMonthDetail(
    v2Leap,
    ym,
    { authorizedLocalDate: '2028-01-30', effectiveTimeZone: 'America/New_York' },
    undefined,
    Date.parse('2028-01-30T15:00:00Z'),
  )
  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.document.month.phase, 'active')
    assert.equal(res.document.month.totalChallenges, 1)
    assert.deepEqual(
      res.document.month.slots.map(s => [s.dayOfMonth, s.availability]),
      [[10, 'unavailable'], [12, 'unavailable'], [15, 'unavailable'], [29, 'available']],
    )
    assert.equal(JSON.stringify(res.document).includes('v2-withdrawn-15'), false)
    assert.equal(JSON.stringify(res.document).includes('v2-broken-10'), false)
    assert.equal(JSON.stringify(res.document).includes('v2-unproven-12'), false)
  }

  // Withdraw the last remaining released slot -> preview stays valid, detail & Library return embargoed
  const allWithdrawn = makeSparseV2Month(ym, [
    makeWithdrawnSlot(ym, 29, 'v2-leap-29'),
  ], {
    availableAt: '2028-01-30T15:00:00Z',
    previewAvailableAt: '2028-01-20T15:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: '2028-01-30T15:00:00Z',
      previewAvailableAt: '2028-01-20T15:00:00Z',
    },
  })
  assert.equal(
    validateAndProjectMonthPreview(allWithdrawn, ym, { authorizedLocalDate: '2028-01-30', effectiveTimeZone: 'UTC' }, Date.parse('2028-01-30T15:00:00Z')).ok,
    true,
  )
  assert.equal(
    validateAndProjectMonthDetail(allWithdrawn, ym, { authorizedLocalDate: '2028-03-05', effectiveTimeZone: 'UTC' }, undefined, Date.parse('2028-03-05T15:00:00Z')).ok,
    false,
  )
  assert.equal(
    validateAndProjectLibraryMonthSummary(allWithdrawn, { authorizedLocalDate: '2028-03-05', effectiveTimeZone: 'UTC' }, undefined, Date.parse('2028-03-05T15:00:00Z')).ok,
    false,
  )
})

test('v2 rejects mixed managed Challenge with forbidden standalone releaseAt and rejects wrong-month upstream records', () => {
  const ym = '2098-04'
  const monthId = `month-${ym}`
  const nowTime = Date.parse('2098-04-02T15:00:00Z')
  const ctx = { authorizedLocalDate: '2098-04-02', effectiveTimeZone: 'UTC' }

  // 1. Mixed managed Challenge with standalone releaseAt (null, elapsed, future) must fail closed
  for (const forbiddenReleaseAt of [null, '2098-04-01T00:00:00Z', '2098-05-01T00:00:00Z']) {
    const mixedCh = makeV2Challenge('v2-mixed-01', 'v2-mixed-01', 'Mixed Standalone Timestamp', monthId, {
      releaseAt: forbiddenReleaseAt,
      challengeReleaseEvidence: { releasePolicy: 'monthly', releaseAt: forbiddenReleaseAt },
    })
    const v2Month = makeSparseV2Month(ym, [makeScheduledSlot(ym, 1, mixedCh)])

    // Direct Challenge rejects mixed managed record
    const direct = validateAndProjectChallenge({ ...mixedCh, monthlyAssignments: [v2Month] }, nowTime, '2098-04-02')
    assert.equal(direct.ok, false)

    // Month detail & progress suppress mixed slot -> 0 eligible slots -> embargoed
    assert.equal(validateAndProjectMonthDetail(v2Month, ym, ctx, undefined, nowTime).ok, false)
    assert.equal(evaluateMonthProgress(v2Month, ym, ctx, ['cms:v2-mixed-01'], undefined, nowTime).ok, false)
  }

  // 2. Request-to-source month identity mismatch: valid 2098-05 source returned for requested 2098-04
  const wrongMonth = makeSparseV2Month('2098-05', [
    makeScheduledSlot('2098-05', 1, makeV2Challenge('v2-may-01', 'v2-may-01', 'May Secret', 'month-2098-05')),
  ], {
    availableAt: '2098-04-01T14:00:00Z',
    previewAvailableAt: '2098-03-20T14:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: '2098-04-01T14:00:00Z',
      previewAvailableAt: '2098-03-20T14:00:00Z',
    },
  })

  assert.equal(validateAndProjectMonthPreview(wrongMonth, '2098-04', ctx, nowTime).ok, false)
  assert.equal(validateAndProjectMonthDetail(wrongMonth, '2098-04', ctx, undefined, nowTime).ok, false)
  assert.equal(evaluateMonthProgress(wrongMonth, '2098-04', ctx, [], undefined, nowTime).ok, false)

  const mismatchedPreviewNews = {
    _id: 'news-preview-2098-04',
    _type: 'newsArticle',
    title: 'April Preview Mismatch',
    slug: 'april-preview-mismatch',
    category: 'monthlyPreview',
    summary: 'Must not admit May month under April News.',
    publishOnDate: '2098-03-20',
    withdrawn: false,
    body: [{ _key: 'p1', _type: 'block', style: 'normal', markDefs: [], children: [{ _key: 's1', _type: 'span', text: 'Preview.', marks: [] }] }],
    relatedMonth: wrongMonth,
  }
  assert.equal(
    validateAndProjectNewsArticle(mismatchedPreviewNews, '2098-04-02', 'monthlyPreview', nowTime).ok,
    false,
  )

  // 3. Whole-roster collision on sibling slot denies direct Challenge too
  const ch1 = makeV2Challenge('v2-ch-01', 'v2-day-01', 'Day 1 Teaching', monthId)
  const collidedMonth = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 1, ch1),
    makeScheduledSlot(ym, 1, makeV2Challenge('v2-ch-02', 'v2-day-02', 'Collision', monthId)),
  ])
  const directCollided = validateAndProjectChallenge(
    { ...ch1, monthlyAssignments: [collidedMonth] },
    nowTime,
    '2098-04-02',
  )
  assert.equal(directCollided.ok, false)
  if (!directCollided.ok) {
    assert.equal(directCollided.reason, 'duplicateSlotAssignment')
  }
})

function makeV2ScriptureCard(
  slug: string,
  cardCategory: 'monthlyThematic' | 'monthlyFull',
  yearMonth: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    _id: `card-${slug}`,
    _type: 'scriptureCard',
    title: `Synthetic Card (${slug})`,
    slug,
    cardCategory,
    plannedYearMonth: yearMonth,
    assetRevision: 'v1',
    artwork: {
      url: `https://cdn.sanity.io/images/80016lrq/staging/synthetic-${slug}-1200x1600.png`,
    },
    illustrationAlt: `Synthetic 3:4 portrait illustration for ${slug}.`,
    accessibleTranscription: `Synthetic biblical study transcription for ${slug}.`,
    scriptureCitation: {
      book: 'Psalms',
      reference: 'Psalm 51:17',
      translation: 'WEBP',
    },
    theologicalThemes: ['Synthetic Theme'],
    keywords: ['synthetic-card'],
    rightsAndAttribution: {
      attribution: 'Synthetic QA Fixture',
      rightsStatus: 'Synthetic test asset only',
      usageRightsConfirmed: true,
    },
    shareEligible: true,
    publicationStatus: 'released',
    withdrawn: false,
    ...overrides,
  }
}

test('v2 anonymous thematic Discoveries, shared qualifying Challenges, finalized full-month goal, and batch-release protection', async () => {
  const ym = '2098-06'
  const monthId = `month-${ym}`
  const ch1 = makeV2Challenge('v2-d-01', 'v2-d-01', 'Synthetic Study 1', monthId)
  const ch2 = makeV2Challenge('v2-d-02', 'v2-d-02', 'Synthetic Study 2', monthId)
  const ch3 = makeV2Challenge('v2-d-03', 'v2-d-03', 'Synthetic Study 3', monthId)
  const ch4 = makeV2Challenge('v2-d-04', 'v2-d-04', 'Synthetic Study 4 (Batch 2)', monthId)

  const cardA = makeV2ScriptureCard(`${ym}-alpha-secret`, 'monthlyThematic', ym)
  const cardB = makeV2ScriptureCard(`${ym}-beta-secret`, 'monthlyThematic', ym)
  const cardHeld = makeV2ScriptureCard(`${ym}-held-secret`, 'monthlyThematic', ym, { publicationStatus: 'held' })
  const cardFull = makeV2ScriptureCard(`${ym}-full-crown`, 'monthlyFull', ym)

  const v2Month = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 1, ch1),
    makeScheduledSlot(ym, 2, ch2),
    makeScheduledSlot(ym, 3, ch3),
    makeScheduledSlot(ym, 15, ch4, '2098-06-15T14:00:00Z'),
  ], {
    availableAt: '2098-06-01T14:00:00Z',
    previewAvailableAt: '2098-05-25T14:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: '2098-06-01T14:00:00Z',
      previewAvailableAt: '2098-05-25T14:00:00Z',
    },
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 1,
      finalizedChallengeIds: [ch1._id, ch2._id, ch3._id, ch4._id],
    },
    discoveries: [
      {
        _key: 'alpha',
        discoverySlug: 'secret-alpha-motif',
        title: 'Secret Alpha Title',
        qualifyingChallengeIds: [ch1._id, ch2._id],
        rawCardRef: cardA._id,
        card: cardA,
      },
      {
        _key: 'beta',
        discoverySlug: 'secret-beta-motif',
        title: 'Secret Beta Title',
        // ch1 contributes to BOTH alpha and beta; ch4 is in batch 2
        qualifyingChallengeIds: [ch1._id, ch4._id],
        rawCardRef: cardB._id,
        card: cardB,
      },
      {
        _key: 'held',
        discoverySlug: 'held-unpublished-motif',
        title: 'Held Card Discovery Should Stay Hidden',
        qualifyingChallengeIds: [ch3._id],
        rawCardRef: cardHeld._id,
        card: cardHeld,
      },
    ],
    fullMonthCard: {
      title: 'Complete June',
      rawCardRef: cardFull._id,
      card: cardFull,
    },
  })

  // 1. Preview exposes zero discoveries, slugs, titles, or Cards
  const atPreview = Date.parse('2098-05-26T14:00:00Z')
  const preview = validateAndProjectMonthPreview(
    v2Month, ym, { authorizedLocalDate: '2098-05-26', effectiveTimeZone: 'UTC' }, atPreview,
  )
  assert.equal(preview.ok, true)
  const previewJson = JSON.stringify(preview)
  for (const secret of ['secret-alpha-motif', 'Secret Alpha Title', 'secret-beta-motif', 'Secret Beta Title', 'held-unpublished-motif', 'full-crown', 'cdn.sanity.io']) {
    assert.equal(previewJson.includes(secret), false, `Preview leaked ${secret}`)
  }

  // 2. Detail at Batch 1 (June 5): thematic summaries are anonymous (no titles, no descriptive slugs),
  // held Card discovery is withheld without breaking teaching, fullMonth is LAST with targetCount 4 (not 3!)
  const atBatch1 = Date.parse('2098-06-05T14:00:00Z')
  const ctxBatch1 = { authorizedLocalDate: '2098-06-05', effectiveTimeZone: 'UTC' }
  const detail = validateAndProjectMonthDetail(
    v2Month, ym, ctxBatch1, { sanityProjectId: '80016lrq', sanityDataset: 'staging' }, atBatch1,
  )
  assert.equal(detail.ok, true)
  if (!detail.ok) return
  assert.equal(detail.document.month.totalChallenges, 3)
  assert.deepEqual(detail.document.month.discoveries, [
    { discoveryId: `hidden:${ym}:1`, kind: 'thematic', targetCount: 2 },
    { discoveryId: `hidden:${ym}:2`, kind: 'thematic', targetCount: 2 },
    { discoveryId: `discovery:${ym}:full-month`, kind: 'fullMonth', title: 'Complete June', targetCount: 4 },
  ])
  const detailJson = JSON.stringify(detail.document)
  for (const secret of ['secret-alpha-motif', 'Secret Alpha Title', 'secret-beta-motif', 'Secret Beta Title', 'held-unpublished-motif', 'Held Card Discovery', 'full-crown', 'cdn.sanity.io', 'accessibleTranscription']) {
    assert.equal(detailJson.includes(secret), false, `Month detail leaked ${secret}`)
  }

  // 3. Finishing shared Challenge ch1 advances BOTH anonymous discoveries (1 of 2 each) without revealing either
  const afterCh1 = evaluateMonthProgress(
    v2Month, ym, ctxBatch1, [`cms:${ch1._id}`], { sanityProjectId: '80016lrq', sanityDataset: 'staging' }, atBatch1,
  )
  assert.equal(afterCh1.ok, true)
  if (!afterCh1.ok) return
  assert.equal(afterCh1.document.thematicEarnedCount, 0)
  assert.equal(afterCh1.document.thematicTotalCount, 2)
  assert.deepEqual(afterCh1.document.discoveries, [
    { discoveryId: `hidden:${ym}:1`, kind: 'thematic', achievedCount: 1, targetCount: 2, isEarned: false },
    { discoveryId: `hidden:${ym}:2`, kind: 'thematic', achievedCount: 1, targetCount: 2, isEarned: false },
    { discoveryId: `discovery:${ym}:full-month`, kind: 'fullMonth', title: 'Complete June', achievedCount: 1, targetCount: 4, isEarned: false },
  ])
  assert.equal(JSON.stringify(afterCh1.document).includes('Secret Alpha Title'), false)
  assert.equal(JSON.stringify(afterCh1.document).includes('secret-alpha-motif'), false)

  // 4. Completing all 3 Batch 1 Challenges (and even forging future ch4!) earns ONLY Alpha,
  // keeps Beta anonymous at 1 of 2, and does NOT prematurely earn full-month (3 of 4)!
  const afterBatch1All = evaluateMonthProgress(
    v2Month,
    ym,
    ctxBatch1,
    [`cms:${ch1._id}`, `cms:${ch2._id}`, `cms:${ch3._id}`, `cms:${ch4._id}`],
    { sanityProjectId: '80016lrq', sanityDataset: 'staging' },
    atBatch1,
  )
  assert.equal(afterBatch1All.ok, true)
  if (!afterBatch1All.ok) return
  assert.equal(afterBatch1All.document.thematicEarnedCount, 1)
  assert.equal(afterBatch1All.document.discoveries[0].isEarned, true)
  assert.equal(afterBatch1All.document.discoveries[0].discoveryId, `discovery:${ym}:secret-alpha-motif`)
  assert.equal(afterBatch1All.document.discoveries[0].title, 'Secret Alpha Title')
  assert.equal(afterBatch1All.document.discoveries[0].awardId, `card:monthly:${ym}:secret-alpha-motif`)
  assert.equal(afterBatch1All.document.discoveries[0].earnedCard?.cardDocumentId, cardA._id)
  // Beta stays anonymous & unearned
  assert.deepEqual(afterBatch1All.document.discoveries[1], {
    discoveryId: `hidden:${ym}:2`, kind: 'thematic', achievedCount: 1, targetCount: 2, isEarned: false,
  })
  // Full-month stays unearned at 3 of 4 (never prematurely awarded on Batch 1!)
  assert.equal(afterBatch1All.document.discoveries[2].kind, 'fullMonth')
  assert.equal(afterBatch1All.document.discoveries[2].achievedCount, 3)
  assert.equal(afterBatch1All.document.discoveries[2].targetCount, 4)
  assert.equal(afterBatch1All.document.discoveries[2].isEarned, false)
  assert.equal(afterBatch1All.document.discoveries[2].earnedCard, undefined)
  assert.equal(JSON.stringify(afterBatch1All.document).includes('Secret Beta Title'), false)
  assert.equal(JSON.stringify(afterBatch1All.document).includes('full-crown'), false)

  // 5. Once Batch 2 opens (June 15) and ch4 is completed -> Beta AND Full-Month are earned!
  const atBatch2 = Date.parse('2098-06-15T14:00:00Z')
  const ctxBatch2 = { authorizedLocalDate: '2098-06-15', effectiveTimeZone: 'UTC' }
  const afterAll = evaluateMonthProgress(
    v2Month,
    ym,
    ctxBatch2,
    [`cms:${ch1._id}`, `cms:${ch2._id}`, `cms:${ch3._id}`, `cms:${ch4._id}`],
    { sanityProjectId: '80016lrq', sanityDataset: 'staging' },
    atBatch2,
  )
  assert.equal(afterAll.ok, true)
  if (!afterAll.ok) return
  assert.equal(afterAll.document.thematicEarnedCount, 2)
  assert.equal(afterAll.document.discoveries[1].isEarned, true)
  assert.equal(afterAll.document.discoveries[1].title, 'Secret Beta Title')
  assert.equal(afterAll.document.discoveries[1].earnedCard?.cardDocumentId, cardB._id)
  assert.equal(afterAll.document.discoveries[2].isEarned, true)
  assert.equal(afterAll.document.discoveries[2].awardId, `card:monthly:${ym}:full-month`)
  assert.equal(afterAll.document.discoveries[2].earnedCard?.cardDocumentId, cardFull._id)

  // 6. Unfinalized v2 month: ordinary teaching and thematic Discoveries still deliver,
  // while fullMonthCard is conservatively withheld (never prematurely awarded).
  const unfinalizedMonth = { ...v2Month, rosterFinalization: undefined }
  const unfinalizedProg = evaluateMonthProgress(
    unfinalizedMonth,
    ym,
    ctxBatch2,
    [`cms:${ch1._id}`, `cms:${ch2._id}`, `cms:${ch3._id}`, `cms:${ch4._id}`],
    { sanityProjectId: '80016lrq', sanityDataset: 'staging' },
    atBatch2,
  )
  assert.equal(unfinalizedProg.ok, true)
  if (unfinalizedProg.ok) {
    assert.equal(unfinalizedProg.document.discoveries.length, 2)
    assert.equal(unfinalizedProg.document.discoveries.every(d => d.kind === 'thematic'), true)
    assert.equal(JSON.stringify(unfinalizedProg.document).includes('full-crown'), false)
  }

  // 7. Duplicate Card linked across two discoveries fails closed for both without breaking teaching
  const dupMonth = {
    ...v2Month,
    discoveries: [
      { ...v2Month.discoveries[0] },
      { ...v2Month.discoveries[1], rawCardRef: cardA._id, card: cardA },
    ],
  }
  const dupDetail = validateAndProjectMonthDetail(
    dupMonth, ym, ctxBatch2, { sanityProjectId: '80016lrq', sanityDataset: 'staging' }, atBatch2,
  )
  assert.equal(dupDetail.ok, true)
  if (dupDetail.ok) {
    assert.equal(dupDetail.document.month.totalChallenges, 4)
    assert.equal(dupDetail.document.month.discoveries.length, 1)
    assert.equal(dupDetail.document.month.discoveries[0].kind, 'fullMonth')
  }

  // 8. Finalized roster commitment integrity: v1 with formally withdrawn slot suppresses fullMonth;
  // v2 missing priorRosters suppresses fullMonth; valid v2 amendment WITH priorRosters activates fullMonth;
  // emergency individual Challenge withdrawal shrinks active requirement without breaking v1.
  const withdrawnSlotV1 = {
    ...v2Month,
    slots: [
      v2Month.slots[0],
      v2Month.slots[1],
      v2Month.slots[2],
      makeWithdrawnSlot(ym, 15, ch4._id),
    ],
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 1,
      finalizedChallengeIds: [ch1._id, ch2._id, ch3._id],
    },
  }
  const withdrawnV1Detail = validateAndProjectMonthDetail(
    withdrawnSlotV1, ym, ctxBatch2, { sanityProjectId: '80016lrq', sanityDataset: 'staging' }, atBatch2,
  )
  assert.equal(withdrawnV1Detail.ok, true)
  if (withdrawnV1Detail.ok) {
    assert.equal(withdrawnV1Detail.document.month.discoveries.some(d => d.kind === 'fullMonth'), false)
  }

  const missingPriorV2 = {
    ...withdrawnSlotV1,
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 2,
      finalizedChallengeIds: [ch1._id, ch2._id, ch3._id],
      priorRosters: [],
    },
  }
  const missingPriorV2Detail = validateAndProjectMonthDetail(
    missingPriorV2, ym, ctxBatch2, { sanityProjectId: '80016lrq', sanityDataset: 'staging' }, atBatch2,
  )
  assert.equal(missingPriorV2Detail.ok, true)
  if (missingPriorV2Detail.ok) {
    assert.equal(missingPriorV2Detail.document.month.discoveries.some(d => d.kind === 'fullMonth'), false)
  }

  const validAmendedV2 = {
    ...withdrawnSlotV1,
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 2,
      finalizedAt: '2098-06-16T00:00:00Z',
      finalizedChallengeIds: [ch1._id, ch2._id, ch3._id],
      priorRosters: [
        {
          rosterVersion: 1,
          finalizedChallengeIds: [ch1._id, ch2._id, ch3._id, ch4._id],
          supersededAt: '2098-06-16T00:00:00Z',
          reason: 'Emergency slot withdrawal',
        },
      ],
    },
  }
  const validAmendedV2Prog = evaluateMonthProgress(
    validAmendedV2,
    ym,
    ctxBatch2,
    [`cms:${ch1._id}`, `cms:${ch2._id}`, `cms:${ch3._id}`],
    { sanityProjectId: '80016lrq', sanityDataset: 'staging' },
    atBatch2,
  )
  assert.equal(validAmendedV2Prog.ok, true)
  if (validAmendedV2Prog.ok) {
    const fullDisc = validAmendedV2Prog.document.discoveries.find(d => d.kind === 'fullMonth')
    assert.ok(fullDisc)
    assert.equal(fullDisc.targetCount, 3)
    assert.equal(fullDisc.isEarned, true)
  }

  // Emergency individual Challenge withdrawal on v1 suppresses that Challenge and shrinks active target cleanly
  const emergencyWithdrawnV1 = {
    ...v2Month,
    slots: [
      v2Month.slots[0],
      v2Month.slots[1],
      v2Month.slots[2],
      { ...v2Month.slots[3], challenge: { ...ch4, withdrawn: true } },
    ],
  }
  const emergencyProg = evaluateMonthProgress(
    emergencyWithdrawnV1,
    ym,
    ctxBatch2,
    [`cms:${ch1._id}`, `cms:${ch2._id}`, `cms:${ch3._id}`],
    { sanityProjectId: '80016lrq', sanityDataset: 'staging' },
    atBatch2,
  )
  assert.equal(emergencyProg.ok, true)
  if (emergencyProg.ok) {
    const fullDisc = emergencyProg.document.discoveries.find(d => d.kind === 'fullMonth')
    assert.ok(fullDisc)
    assert.equal(fullDisc.targetCount, 3)
    assert.equal(fullDisc.isEarned, true)
  }

  // 9. Amended Discovery correlation via earnedProofs: forged/guessed proof returns identical anonymous response
  // (zero slug oracle), while genuine prior-earn proof with exact CDN imageUrl correlates canonical ID without re-awarding.
  const amendedAlphaMonth = {
    ...v2Month,
    discoveries: [
      { ...v2Month.discoveries[0], qualifyingChallengeIds: [ch1._id, ch2._id, ch3._id] },
      v2Month.discoveries[1],
    ],
  }
  const forgedProofProg = evaluateMonthProgress(
    amendedAlphaMonth,
    ym,
    ctxBatch2,
    [`cms:${ch1._id}`, `cms:${ch2._id}`],
    { sanityProjectId: '80016lrq', sanityDataset: 'staging' },
    atBatch2,
    [
      {
        discoveryId: `discovery:${ym}:secret-alpha-motif`,
        cardDocumentId: cardA._id,
        imageUrl: 'https://cdn.sanity.io/images/80016lrq/staging/wrong-guessed-hash-1200x1600.png',
      },
    ],
  )
  assert.equal(forgedProofProg.ok, true)
  if (forgedProofProg.ok) {
    assert.equal(forgedProofProg.document.discoveries[0].discoveryId, `hidden:${ym}:1`)
    assert.equal(forgedProofProg.document.discoveries[0].title, undefined)
    assert.equal(JSON.stringify(forgedProofProg.document).includes('Secret Alpha Title'), false)
  }

  const validProofProg = evaluateMonthProgress(
    amendedAlphaMonth,
    ym,
    ctxBatch2,
    [`cms:${ch1._id}`, `cms:${ch2._id}`],
    { sanityProjectId: '80016lrq', sanityDataset: 'staging' },
    atBatch2,
    [
      {
        discoveryId: `discovery:${ym}:secret-alpha-motif`,
        cardDocumentId: cardA._id,
        imageUrl: (cardA.artwork as { url: string }).url,
      },
    ],
  )
  assert.equal(validProofProg.ok, true)
  if (validProofProg.ok) {
    assert.equal(validProofProg.document.discoveries[0].discoveryId, `discovery:${ym}:secret-alpha-motif`)
    assert.equal(validProofProg.document.discoveries[0].title, 'Secret Alpha Title')
    assert.equal(validProofProg.document.discoveries[0].achievedCount, 2)
    assert.equal(validProofProg.document.discoveries[0].targetCount, 3)
    assert.equal(validProofProg.document.discoveries[0].isEarned, false)
    assert.equal(validProofProg.document.discoveries[0].awardId, undefined)
    assert.equal(validProofProg.document.discoveries[0].earnedCard, undefined)
  }
})
