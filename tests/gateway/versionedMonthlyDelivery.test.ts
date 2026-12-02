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
