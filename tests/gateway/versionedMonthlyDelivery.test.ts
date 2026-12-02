import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleGatewayRequest } from '../../src/gateway/handler.ts'
import {
  validateAndProjectLibraryMonthSummary,
  validateAndProjectMonthDetail,
  validateAndProjectMonthPreview,
  validateAndProjectNewsArticle,
} from '../../src/gateway/monthlyProjection.ts'
import { validateAndProjectChallenge } from '../../src/gateway/projection.ts'
import type { GatewayEnv } from '../../src/gateway/types.ts'
import { createGatewayMonthProvider } from '../../src/cms/reader/monthProvider.ts'
import { reconcileFinishedChallengeMonthAwards } from '../../src/cms/reader/monthAwardReconciliation.ts'
import { admitGatewayMonthProgressAwards } from '../../src/participation/awards.ts'
import { createEnvelopePersistenceAdapter } from '../../src/participation/persistence.ts'
import { createReaderParticipationStore } from '../../src/participation/store.ts'
import { admitTrustedCatalogChallenge } from '../../src/participation/admission.ts'
import { parseLocalCalendarDate } from '../../src/participation/identity.ts'
import {
  deriveMonthSlotPresentations,
  groupMonthSlotsByWeek,
} from '../../src/components/month/monthScreenModel.ts'
import { deriveTodayPrimaryAction } from '../../src/readerShell/today/primaryActionModel.ts'
import { evaluateClaimEligibility } from '../../src/accountVerification/eligibility.ts'
import { createTrustedScreenOrderReader } from '../../src/accountVerification/trustedScreenOrder.ts'
import type { CmsChallenge } from '../../src/cms/sanity/types.ts'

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

  // 1ms before previewAvailableAt — even in UTC+14 (Pacific/Kiritimati where local date is already 2098-03-21!)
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

  // News before previewAvailableAt -> withheld
  const newsBefore = validateAndProjectNewsArticle(previewNews, '2098-03-21', 'monthlyPreview', beforePreview.getTime())
  assert.equal(newsBefore.ok, false)

  // Exactly at previewAvailableAt -> preview and linked News admitted; preview has empty slots (no roster leak)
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

  const newsAt = validateAndProjectNewsArticle(previewNews, '2098-03-20', 'monthlyPreview', atPreview.getTime())
  assert.equal(newsAt.ok, true)

  // 1ms before month availableAt (even in UTC+14 where local date is 2098-04-02!) -> detail 404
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

  // At month availableAt (even in UTC-11 where local date is still 2098-04-01 or earlier!) -> batch 1 served, batch 2 withheld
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
  const detailJson = await detailAtRes.json() as { releaseContractVersion: number; month: { totalChallenges: number; slots: Array<{ dayOfMonth: number; availability: string }>; introduction: { version: string }; discoveries: unknown[] } }
  assert.equal(detailJson.releaseContractVersion, 2)
  assert.equal(detailJson.month.totalChallenges, 2)
  assert.deepEqual(detailJson.month.discoveries, [])
  assert.equal(JSON.stringify(detailJson).includes('v2-ch-21'), false)
  assert.equal(JSON.stringify(detailJson).includes('v2-day-21'), false)
  assert.deepEqual(
    detailJson.month.slots.map(s => [s.dayOfMonth, s.availability]),
    [[1, 'available'], [2, 'noChallenge'], [15, 'available']],
  )

  // At batch 2 instant -> batch 2 appears, and intro version remains IDENTICAL!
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
  // Leap February 2028-02-29 valid, explicitly available in January 2028!
  const ym = '2028-02'
  const monthId = `month-${ym}`
  const ch29 = makeV2Challenge('v2-leap-29', 'v2-leap-29', 'Leap Day Teaching', monthId)
  const brokenCh = makeV2Challenge('v2-broken-10', 'v2-broken-10', 'Broken Sibling', monthId, { screens: [] })
  const v2Leap = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 10, brokenCh),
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

  // Open on Jan 30 (before civil month Feb!) -> valid sibling continues, broken sibling is 'unavailable' (not 'noChallenge')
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
      [[10, 'unavailable'], [15, 'unavailable'], [29, 'available']],
    )
    // Withdrawn & broken IDs must never leak
    assert.equal(JSON.stringify(res.document).includes('v2-withdrawn-15'), false)
    assert.equal(JSON.stringify(res.document).includes('v2-broken-10'), false)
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

test('reader provider, sparse calendar weeks, Today neutral gaps, read-ahead same-day Finish, and v2 award deferral', async () => {
  const ym = '2098-04'
  const monthId = `month-${ym}`
  const ch1 = makeV2Challenge('v2-ch-01', 'v2-day-01', 'Day 1 Teaching', monthId)
  const ch15 = makeV2Challenge('v2-ch-15', 'v2-day-15', 'Day 15 Read-Ahead', monthId)
  const v2Month = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 1, ch1),
    makeBreakSlot(ym, 2),
    makeScheduledSlot(ym, 15, ch15),
  ])

  const now = new Date('2098-04-02T15:00:00Z')
  const gatewayFetch: typeof fetch = async (input, init) => {
    const req = new Request(input, init)
    return handleGatewayRequest(req, ENV, {
      getNow: () => now,
      fetchImpl: async () => new Response(JSON.stringify({ result: v2Month }), { status: 200 }),
    })
  }

  const provider = createGatewayMonthProvider({
    baseUrl: 'https://gateway.test',
    fetchImpl: gatewayFetch,
    resolveTimeZone: () => 'UTC',
  })

  // 1. Load v2 preview & detail through actual reader provider
  const preview = await provider.loadMonthPreview(ym)
  assert.equal(preview.status, 'ready')
  if (preview.status === 'ready') {
    assert.equal(preview.month.releaseContractVersion, 2)
    assert.deepEqual(preview.month.slots, [])
  }

  const detail = await provider.loadMonth(ym)
  assert.equal(detail.status, 'ready')
  if (detail.status !== 'ready') return
  assert.equal(detail.month.releaseContractVersion, 2)
  assert.equal(detail.month.rosterVersion, undefined)
  assert.equal(detail.month.totalChallenges, 2)

  // 2. Sparse calendar week grouping places day 1 & 2 in Week 1 and day 15 in its own later calendar week
  const presentations = deriveMonthSlotPresentations(2098, 4, detail.month.slots)
  assert.equal(presentations[1].status, 'noChallenge')
  assert.equal(presentations[1].interactive, false)
  const weeks = groupMonthSlotsByWeek(ym, presentations)
  assert.equal(weeks.length, 2)
  assert.deepEqual(weeks[0].slots.map(s => s.dayOfMonth), [1, 2])
  assert.deepEqual(weeks[1].slots.map(s => s.dayOfMonth), [15])

  // 3. Today on 2098-04-02 (planned break) -> neutral exploreMonth with noChallengeScheduled
  const todayOnBreak = deriveTodayPrimaryAction({ currentMonth: detail })
  assert.equal(todayOnBreak.primary.status, 'exploreMonth')
  if (todayOnBreak.primary.status === 'exploreMonth') {
    assert.equal(todayOnBreak.primary.reason, 'noChallengeScheduled')
  }

  // 4. Read-ahead + multiple distinct same-day Finish on 2098-04-02 (completing day 1 AND day 15!)
  const mem = new Map<string, string>()
  const driver = {
    async read(key: string) { return mem.get(key) ?? null },
    async write(key: string, value: string) { mem.set(key, value) },
    async remove(key: string) { mem.delete(key) },
  }
  const store = createReaderParticipationStore(
    createEnvelopePersistenceAdapter({ storageKey: 'v2-test', driver }),
  )
  await store.whenReady()
  const admitted1 = admitTrustedCatalogChallenge({
    documentId: 'v2-ch-01',
    screens: [{ id: 'v2-ch-01-s1' }, { id: 'v2-ch-01-s2' }],
  })!
  const admitted15 = admitTrustedCatalogChallenge({
    documentId: 'v2-ch-15',
    screens: [{ id: 'v2-ch-15-s1' }, { id: 'v2-ch-15-s2' }],
  })!
  const finishDate = parseLocalCalendarDate('2098-04-02')!

  const write1 = store.dispatch({ type: 'completeChallenge', challengeId: admitted1.challengeId, completedOn: finishDate, finalScreenId: 'v2-ch-01-s2' })
  const write15 = store.dispatch({ type: 'completeChallenge', challengeId: admitted15.challengeId, completedOn: finishDate, finalScreenId: 'v2-ch-15-s2' })
  await Promise.all([write1, write15])

  const snap = store.getSnapshot()
  assert.equal(snap.status, 'ready')
  if (snap.status === 'ready') {
    assert.equal(snap.data.completedChallenges['cms:v2-ch-01']?.completedOn, '2098-04-02')
    assert.equal(snap.data.completedChallenges['cms:v2-ch-15']?.completedOn, '2098-04-02')
  }

  // Reconcile read-ahead day 15 on April 2 -> succeeds ('noAwards' because v2 awards are deferred, NOT 'unverifiedMonth'!)
  const cmsCh15 = {
    documentId: 'v2-ch-15',
    calendarSlot: { monthId: ym, documentId: monthId, monthTitle: v2Month.title, publicationDate: '2098-04-15', dayOfMonth: 15 },
  } as unknown as CmsChallenge
  const reconStatus = await reconcileFinishedChallengeMonthAwards({
    store,
    monthProvider: provider,
    challenge: cmsCh15,
    admittedChallenge: admitted15,
    completionWrite: Promise.resolve(),
  })
  assert.equal(reconStatus, 'noAwards')

  // Progress counts both released completions (2/2) with zero awards
  const prog = await provider.loadMonthProgress(ym, ['cms:v2-ch-01', 'cms:v2-ch-15'])
  assert.equal(prog.status, 'ready')
  if (prog.status === 'ready') {
    assert.equal(prog.progress.releaseContractVersion, 2)
    assert.equal(prog.progress.completedInMonthCount, 2)
    assert.equal(prog.progress.totalChallenges, 2)
    assert.deepEqual(prog.progress.discoveries, [])
    assert.deepEqual(admitGatewayMonthProgressAwards({ ok: true, serverContext: prog.serverContext, ...prog.progress }), [])
  }
})

test('trusted account verifier defers v2 even with legacy finalization/Cards, and trusted screen order reads released v2 Challenge', async () => {
  const ym = '2098-04'
  const monthId = `month-${ym}`
  const ch1 = makeV2Challenge('v2-ch-01', 'v2-day-01', 'Day 1 Teaching', monthId)
  const v2MonthWithLegacyFinalization = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 1, ch1),
  ], {
    rosterFinalization: { isFinalized: true, rosterVersion: 1, finalizedChallengeIds: ['v2-ch-01'] },
  })

  // Award verifier must return deferVersionedMonth (no attestation, no DB deferral write)
  const decision = evaluateClaimEligibility({
    accountId: '00000000-0000-4000-8000-000000000001',
    awardId: `card:monthly:${ym}:full-month`,
    completedChallengeIds: ['cms:v2-ch-01'],
    month: { status: 'found', document: v2MonthWithLegacyFinalization, revision: 'rev-1', dataset: 'staging' },
    sanityProjectId: '80016lrq',
    releasedThroughDate: '2098-04-30',
    verificationKey: 'vk-test-1',
  })
  assert.deepEqual(decision, { decision: 'deferVersionedMonth' })

  // Trusted screen order reader reads v2 Challenge at UTC release instant with whole-roster monthlyAssignments
  const chWithWholeRoster = {
    ...ch1,
    monthlyAssignments: [v2MonthWithLegacyFinalization],
  }
  const reader = createTrustedScreenOrderReader({
    projectId: '80016lrq',
    dataset: 'staging',
    readToken: 'test-token',
    now: () => new Date('2098-04-01T14:00:00Z'),
    fetchImpl: async () => new Response(JSON.stringify({ result: chWithWholeRoster }), { status: 200 }),
  })
  const found = await reader.readReleasedScreenOrder('cms:v2-ch-01')
  assert.equal(found.status, 'found')
  if (found.status === 'found') {
    assert.deepEqual(found.screenIds, ['v2-ch-01-s1', 'v2-ch-01-s2'])
  }

  // Before UTC availableAt -> notFound
  const readerBefore = createTrustedScreenOrderReader({
    projectId: '80016lrq',
    dataset: 'staging',
    readToken: 'test-token',
    now: () => new Date('2098-04-01T13:59:59Z'),
    fetchImpl: async () => new Response(JSON.stringify({ result: chWithWholeRoster }), { status: 200 }),
  })
  const notFound = await readerBefore.readReleasedScreenOrder('cms:v2-ch-01')
  assert.equal(notFound.status, 'notFound')

  // Whole-roster collision on sibling slot denies direct Challenge too
  const collidedMonth = makeSparseV2Month(ym, [
    makeScheduledSlot(ym, 1, ch1),
    makeScheduledSlot(ym, 1, makeV2Challenge('v2-ch-02', 'v2-day-02', 'Collision', monthId)),
  ])
  const directCollided = validateAndProjectChallenge(
    { ...ch1, monthlyAssignments: [collidedMonth] },
    Date.parse('2098-04-01T14:00:00Z'),
    '2098-04-01',
  )
  assert.equal(directCollided.ok, false)
  if (!directCollided.ok) {
    assert.equal(directCollided.reason, 'duplicateSlotAssignment')
  }
})
