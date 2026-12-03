import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleGatewayRequest } from '../../src/gateway/handler.ts'
import type { GatewayEnv } from '../../src/gateway/types.ts'
import { createGatewayMonthProvider } from '../../src/cms/reader/monthProvider.ts'
import { reconcileFinishedChallengeMonthAwards } from '../../src/cms/reader/monthAwardReconciliation.ts'
import { admitGatewayMonthProgressAwards } from '../../src/participation/awards.ts'
import { createEnvelopePersistenceAdapter } from '../../src/participation/persistence.ts'
import { createReaderParticipationStore } from '../../src/participation/store.ts'
import { admitTrustedCatalogChallenge } from '../../src/participation/admission.ts'
import {
  parseCanonicalMonthlyAwardId,
  parseLocalCalendarDate,
  parsePublicationYearMonth,
} from '../../src/participation/identity.ts'
import { emptyReaderParticipationData } from '../../src/participation/model.ts'
import {
  deriveMonthSlotPresentations,
  extractEarnedDiscoveryProofsForMonth,
  groupMonthSlotsByWeek,
  hasUncorrelatedOfflineDiscoveries,
  resolveMonthDiscoveryPresentations,
} from '../../src/components/month/monthScreenModel.ts'
import { deriveTodayPrimaryAction } from '../../src/readerShell/today/primaryActionModel.ts'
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
    blocks: [{ _key: `${key}-b1`, _type: 'statementBlock', text: `Intro for ${heading}.` }],
  }
}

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
      reference: 'John 15:1-5',
      translation: 'WEBP',
      textStatus: 'provided',
      passage: 'I am the true vine.',
      usageRightsConfirmed: true,
      practiceStatus: 'notConfigured',
    },
    screens: [
      { _key: `${id}-s1`, _type: 'challengeScreen', heading: 'Screen 1', blocks: [{ _key: `${id}-b1`, _type: 'statementBlock', text: `Teaching ${title}.` }] },
      { _key: `${id}-s2`, _type: 'challengeScreen', heading: 'Final Screen', blocks: [{ _key: `${id}-b2`, _type: 'statementBlock', text: `Closing ${title}.` }] },
    ],
    companionLinks: null,
    assignedMonthIds: [monthDocId],
  }
}

test('reader provider, sparse calendar weeks, Today neutral gaps, read-ahead same-day Finish, and v2 award deferral', async () => {
  const ym = '2098-04'
  const monthId = `month-${ym}`
  const ch1 = makeV2Challenge('v2-ch-01', 'v2-day-01', 'Day 1 Teaching', monthId)
  const ch15 = makeV2Challenge('v2-ch-15', 'v2-day-15', 'Day 15 Read-Ahead', monthId)
  const v2Month = {
    _id: monthId,
    _type: 'monthlyPublication',
    yearMonth: ym,
    year: 2098,
    month: 4,
    title: 'Sparse Program 2098-04',
    publicationStatus: 'scheduled',
    withdrawn: false,
    releaseContractVersion: 2,
    availableAt: '2098-04-01T14:00:00Z',
    previewAvailableAt: '2098-03-20T14:00:00Z',
    releaseEvidence: {
      releaseContractVersion: 2,
      availableAt: '2098-04-01T14:00:00Z',
      previewAvailableAt: '2098-03-20T14:00:00Z',
    },
    introduction: {
      previewScreens: [makeIntroScreen('intro-1', 'Preview Screen')],
      welcomeScreen: makeIntroScreen('welcome', 'Welcome Screen'),
    },
    slots: [
      { _key: 'day-01', dayOfMonth: 1, date: '2098-04-01', slotStatus: 'scheduled', rawChallengeRef: ch1._id, challengeRef: ch1._id, slotReleaseEvidence: { challenge: { _ref: ch1._id } }, challenge: ch1 },
      { _key: 'day-02', dayOfMonth: 2, date: '2098-04-02', slotStatus: 'break', rawChallengeRef: null, slotReleaseEvidence: {}, challenge: null },
      { _key: 'day-15', dayOfMonth: 15, date: '2098-04-15', slotStatus: 'scheduled', rawChallengeRef: ch15._id, challengeRef: ch15._id, slotReleaseEvidence: { challenge: { _ref: ch15._id } }, challenge: ch15 },
    ],
  }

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

  // 4. Read-ahead + multiple distinct same-day Finish + reload persistence
  const mem = new Map<string, string>()
  const driver = {
    getItem: async (key: string) => mem.get(key) ?? null,
    setItem: async (key: string, value: string) => { mem.set(key, value) },
    removeItem: async (key: string) => { mem.delete(key) },
  }
  const store = createReaderParticipationStore(
    createEnvelopePersistenceAdapter({ storageKey: 'v2-reader-test', driver }),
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

  await store.dispatch({ type: 'completeChallenge', challengeId: admitted1.challengeId, completedOn: finishDate })
  await store.dispatch({ type: 'completeChallenge', challengeId: admitted15.challengeId, completedOn: finishDate })
  store.dispose()

  // Reload from persisted storage envelope and verify both completions survived
  const reloadedStore = createReaderParticipationStore(
    createEnvelopePersistenceAdapter({ storageKey: 'v2-reader-test', driver }),
  )
  await reloadedStore.whenReady()
  const snap = reloadedStore.getSnapshot()
  assert.equal(snap.status, 'ready')
  if (snap.status === 'ready') {
    assert.equal(snap.data.completedChallenges['cms:v2-ch-01']?.completedOn, '2098-04-02')
    assert.equal(snap.data.completedChallenges['cms:v2-ch-15']?.completedOn, '2098-04-02')
  }

  const cmsCh15 = {
    documentId: 'v2-ch-15',
    calendarSlot: { monthId: ym, documentId: monthId, monthTitle: v2Month.title, publicationDate: '2098-04-15', dayOfMonth: 15 },
  } as unknown as CmsChallenge
  const reconStatus = await reconcileFinishedChallengeMonthAwards({
    store: reloadedStore,
    monthProvider: provider,
    challenge: cmsCh15,
    admittedChallenge: admitted15,
    completionWrite: Promise.resolve(),
  })
  assert.equal(reconStatus, 'noAwards')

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

test('v2 Discoveries & Scripture Cards: anonymous pre-earning, retroactive recognition, idempotent repeat Finish, and privacy guardrails', async () => {
  const ym = '2098-07'
  const monthId = `month-${ym}`
  const ch1 = makeV2Challenge('v2-card-ch-01', 'v2-card-day-01', 'Day 1 Study', monthId)
  const ch2 = makeV2Challenge('v2-card-ch-02', 'v2-card-day-02', 'Day 2 Study', monthId)
  const cardDoc = {
    _id: `card-${ym}-hidden-motif`,
    _type: 'scriptureCard',
    title: 'Synthetic Motif Card',
    slug: `${ym}-hidden-motif`,
    cardCategory: 'monthlyThematic',
    plannedYearMonth: ym,
    assetRevision: 'v1',
    artwork: { url: `https://cdn.sanity.io/images/80016lrq/staging/synthetic-${ym}-hidden-motif-1200x1600.png` },
    illustrationAlt: 'Synthetic portrait card illustration.',
    accessibleTranscription: 'Synthetic accessible biblical study transcription.',
    scriptureCitation: { book: 'Psalms', reference: 'Psalm 23:1', translation: 'WEBP' },
    rightsAndAttribution: { attribution: 'Synthetic QA', rightsStatus: 'Synthetic only', usageRightsConfirmed: true },
    shareEligible: true,
    publicationStatus: 'released',
    withdrawn: false,
  }
  const fullCardDoc = {
    ...cardDoc,
    _id: `card-${ym}-full-month`,
    title: 'Synthetic Full Month Card',
    slug: `${ym}-full-month`,
    cardCategory: 'monthlyFull',
    artwork: { url: `https://cdn.sanity.io/images/80016lrq/staging/synthetic-${ym}-full-month-1200x1600.png` },
  }

  // Start with a v2 month that has NO Cards configured yet; reader finishes ch1 & ch2.
  let activeMonthDoc: Record<string, unknown> = {
    _id: monthId,
    _type: 'monthlyPublication',
    yearMonth: ym,
    year: 2098,
    month: 7,
    title: 'July Program',
    publicationStatus: 'scheduled',
    withdrawn: false,
    releaseContractVersion: 2,
    availableAt: '2098-07-01T14:00:00Z',
    releaseEvidence: { releaseContractVersion: 2, availableAt: '2098-07-01T14:00:00Z' },
    introduction: {
      previewScreens: [makeIntroScreen('intro-1', 'Preview')],
      welcomeScreen: makeIntroScreen('welcome', 'Welcome'),
    },
    slots: [
      { _key: 'day-01', dayOfMonth: 1, date: '2098-07-01', slotStatus: 'scheduled', rawChallengeRef: ch1._id, challengeRef: ch1._id, slotReleaseEvidence: { challenge: { _ref: ch1._id } }, challenge: ch1 },
      { _key: 'day-02', dayOfMonth: 2, date: '2098-07-02', slotStatus: 'scheduled', rawChallengeRef: ch2._id, challengeRef: ch2._id, slotReleaseEvidence: { challenge: { _ref: ch2._id } }, challenge: ch2 },
    ],
  }

  const now = new Date('2098-07-05T15:00:00Z')
  const provider = createGatewayMonthProvider({
    baseUrl: 'https://gateway.test',
    fetchImpl: async (input, init) => handleGatewayRequest(new Request(input, init), ENV, {
      getNow: () => now,
      fetchImpl: async () => new Response(JSON.stringify({ result: activeMonthDoc }), { status: 200 }),
    }),
    resolveTimeZone: () => 'UTC',
  })

  const mem = new Map<string, string>()
  const driver = {
    getItem: async (key: string) => mem.get(key) ?? null,
    setItem: async (key: string, value: string) => { mem.set(key, value) },
    removeItem: async (key: string) => { mem.delete(key) },
  }
  const store = createReaderParticipationStore(
    createEnvelopePersistenceAdapter({ storageKey: 'v2-awards-test', driver }),
  )
  await store.whenReady()

  const admitted1 = admitTrustedCatalogChallenge({ documentId: ch1._id, screens: [{ id: `${ch1._id}-s1` }] })!
  const admitted2 = admitTrustedCatalogChallenge({ documentId: ch2._id, screens: [{ id: `${ch2._id}-s1` }] })!
  await store.dispatch({ type: 'completeChallenge', challengeId: admitted1.challengeId, completedOn: parseLocalCalendarDate('2098-07-01')! })

  // Now Cards & finalized roster are configured in Sanity!
  activeMonthDoc = {
    ...activeMonthDoc,
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 1,
      finalizedChallengeIds: [ch1._id, ch2._id],
    },
    discoveries: [
      {
        _key: 'hidden-motif',
        discoverySlug: 'hidden-motif',
        title: 'Revealed Motif Title',
        qualifyingChallengeIds: [ch1._id],
        rawCardRef: cardDoc._id,
        card: cardDoc,
      },
    ],
    fullMonthCard: {
      title: 'Complete July',
      rawCardRef: fullCardDoc._id,
      card: fullCardDoc,
    },
  }

  // 1. Month detail keeps thematic discovery anonymous (hidden ID, no title)
  const detail = await provider.loadMonth(ym)
  assert.equal(detail.status, 'ready')
  if (detail.status !== 'ready') return
  assert.equal(detail.month.discoveries.length, 2)
  assert.equal(detail.month.discoveries[0].discoveryId, `hidden:${ym}:1`)
  assert.equal(detail.month.discoveries[0].title, undefined)
  assert.equal(detail.month.discoveries[1].kind, 'fullMonth')
  assert.equal(detail.month.discoveries[1].title, 'Complete July')

  // 2. Previously completed ch1 is recognized immediately via progress + award admission without repeating teaching!
  const prog1 = await provider.loadMonthProgress(ym, [`cms:${ch1._id}`])
  assert.equal(prog1.status, 'ready')
  if (prog1.status !== 'ready') return
  assert.equal(prog1.progress.discoveries[0].isEarned, true)
  assert.equal(prog1.progress.discoveries[0].title, 'Revealed Motif Title')
  assert.equal(prog1.progress.discoveries[0].earnedCard?.cardDocumentId, cardDoc._id)
  const admittedAwards = admitGatewayMonthProgressAwards({ ok: true, serverContext: prog1.serverContext, ...prog1.progress })
  assert.equal(admittedAwards.length, 1)
  assert.equal(admittedAwards[0].awardId, `card:monthly:${ym}:hidden-motif`)
  await store.dispatch({ type: 'recordEarnedAwards', awards: admittedAwards })

  // 3. Finishing ch2 via reconcileFinishedChallengeMonthAwards earns fullMonthCard too,
  // and repeating Finish on ch2 is idempotent (no duplicate awards, earnedOn preserved).
  await store.dispatch({ type: 'completeChallenge', challengeId: admitted2.challengeId, completedOn: parseLocalCalendarDate('2098-07-05')! })
  const cmsCh2 = {
    documentId: ch2._id,
    calendarSlot: { monthId: ym, documentId: monthId, monthTitle: 'July Program', publicationDate: '2098-07-02', dayOfMonth: 2 },
  } as unknown as CmsChallenge
  const firstRecon = await reconcileFinishedChallengeMonthAwards({
    store,
    monthProvider: provider,
    challenge: cmsCh2,
    admittedChallenge: admitted2,
    completionWrite: Promise.resolve(),
  })
  assert.equal(firstRecon, 'recorded')
  const snapAfter = store.getSnapshot()
  assert.equal(snapAfter.status, 'ready')
  if (snapAfter.status !== 'ready') return
  assert.equal(Object.keys(snapAfter.data.earnedAwards).length, 2)
  assert.equal(snapAfter.data.earnedAwards[`card:monthly:${ym}:full-month`]?.earnedCard?.cardDocumentId, fullCardDoc._id)

  // Repeat Finish reconciliation: idempotent
  await reconcileFinishedChallengeMonthAwards({
    store,
    monthProvider: provider,
    challenge: cmsCh2,
    admittedChallenge: admitted2,
    completionWrite: Promise.resolve(),
  })
  const snapAfterRepeat = store.getSnapshot()
  assert.equal(snapAfterRepeat.status, 'ready')
  if (snapAfterRepeat.status === 'ready') {
    assert.equal(Object.keys(snapAfterRepeat.data.earnedAwards).length, 2)
  }

  // 4. Client privacy guardrail fails closed if an untrusted gateway leaks an unearned thematic title or slug
  const leakyProvider = createGatewayMonthProvider({
    baseUrl: 'https://leaky.test',
    fetchImpl: async () => new Response(JSON.stringify({
      ok: true,
      releaseContractVersion: 2,
      serverContext: { authorizedLocalDate: '2098-07-05', effectiveTimeZone: 'UTC' },
      monthId: ym,
      completedInMonthCount: 0,
      totalChallenges: 2,
      thematicEarnedCount: 0,
      thematicTotalCount: 1,
      discoveries: [
        {
          discoveryId: `discovery:${ym}:leaked-slug`,
          kind: 'thematic',
          title: 'Leaked Secret Title',
          achievedCount: 0,
          targetCount: 1,
          isEarned: false,
        },
      ],
    }), { status: 200 }),
    resolveTimeZone: () => 'UTC',
  })
  const leakyRes = await leakyProvider.loadMonthProgress(ym, [])
  assert.equal(leakyRes.status, 'validationError')
})

test('offline non-first-earned, retired/replaced rules, and online amended rules never guess counts or duplicate goals', async () => {
  const ym = '2098-08'
  const parsedYm = parsePublicationYearMonth(ym)!
  const summaries = [
    { discoveryId: `hidden:${ym}:1`, kind: 'thematic' as const, targetCount: 4 },
    { discoveryId: `hidden:${ym}:2`, kind: 'thematic' as const, targetCount: 4 },
    { discoveryId: `hidden:${ym}:3`, kind: 'thematic' as const, targetCount: 5 },
    { discoveryId: `discovery:${ym}:full-month`, kind: 'fullMonth' as const, title: 'Complete August', targetCount: 10 },
  ]

  const thirdAwardId = parseCanonicalMonthlyAwardId(`card:monthly:${ym}:third-rule`)!
  const thirdCard = {
    cardDocumentId: `card-${ym}-third-rule`,
    title: 'Third Discovery Card',
    publicationYearMonth: parsedYm,
    imageUrl: 'https://cdn.sanity.io/images/80016lrq/staging/thirdrulehash1234567890-1200x1600.png',
    assetRevision: 'rev-1',
    illustrationAlt: 'Synthetic third card alt',
    accessibleTranscription: 'Synthetic third card transcription',
    scripture: { book: 'Psalms', reference: 'Psalm 1:1', translation: 'WEBP' },
    attribution: 'Bibleberry',
    rightsStatus: 'approved-ministry-use',
    shareEligible: true,
  }
  const withThirdEarned = {
    ...emptyReaderParticipationData(),
    earnedAwards: {
      [thirdAwardId]: {
        awardId: thirdAwardId,
        kind: 'thematic' as const,
        publicationYearMonth: parsedYm,
        discoveryId: `discovery:${ym}:third-rule`,
        earnedOn: parseLocalCalendarDate('2098-08-10')!,
        hubAnnouncementAcked: true,
        cardViewed: true,
        cardDocumentId: thirdCard.cardDocumentId,
        earnedCard: thirdCard,
      },
    },
  }

  // 1. Offline with 0 stored thematic awards: shows all 3 anonymous summaries with exact targets (4, 4, 5)
  assert.equal(hasUncorrelatedOfflineDiscoveries(summaries, null, ym, emptyReaderParticipationData()), false)
  const offlineZero = resolveMonthDiscoveryPresentations(summaries, null, ym, emptyReaderParticipationData())
  assert.deepEqual(
    offlineZero.filter(d => d.kind === 'thematic').map(d => d.targetCount),
    [4, 4, 5],
  )

  // 2. Offline with ONLY 3rd earned (targets 4, 4, 5): preserves 3rd earned Card + full-month,
  // emits ZERO guessed/wrong-target anonymous summaries (never discards first 4 to show 4, 5!),
  // and flags explicit offline unavailable state.
  assert.equal(hasUncorrelatedOfflineDiscoveries(summaries, null, ym, withThirdEarned), true)
  const offlineThird = resolveMonthDiscoveryPresentations(summaries, null, ym, withThirdEarned)
  assert.deepEqual(
    offlineThird.map(d => ({ id: d.discoveryId, kind: d.kind, isEarned: d.isEarned })),
    [
      { id: `discovery:${ym}:third-rule`, kind: 'thematic', isEarned: true },
      { id: `discovery:${ym}:full-month`, kind: 'fullMonth', isEarned: false },
    ],
  )

  // 3. Offline with 1 retired earned award + 1 new target-4 summary: preserves retired Card + signals unavailable
  // (never hides the new goal by subtracting 1 - 1 = 0).
  const oneNewSummary = [
    { discoveryId: `hidden:${ym}:1`, kind: 'thematic' as const, targetCount: 4 },
  ]
  assert.equal(hasUncorrelatedOfflineDiscoveries(oneNewSummary, null, ym, withThirdEarned), true)

  // 4. Online with a stored award the gateway cannot correlate (retired, or its Card artwork was revised) +
  // 1 anonymous unearned Discovery: the durable Card is kept, the anonymous goal could be that same goal so it
  // is withheld (no duplicate, no guess), and the explicit unavailable state is raised.
  const onlineRetiredPlusNew = resolveMonthDiscoveryPresentations(
    oneNewSummary,
    {
      releaseContractVersion: 2,
      monthId: ym,
      completedInMonthCount: 1,
      totalChallenges: 4,
      thematicEarnedCount: 0,
      thematicTotalCount: 1,
      discoveries: [
        { discoveryId: `hidden:${ym}:1`, kind: 'thematic', achievedCount: 1, targetCount: 4, isEarned: false },
      ],
    },
    ym,
    withThirdEarned,
  )
  assert.deepEqual(
    onlineRetiredPlusNew.map(d => ({ id: d.discoveryId, isEarned: d.isEarned, achieved: d.achievedCount, target: d.targetCount })),
    [
      { id: `discovery:${ym}:third-rule`, isEarned: true, achieved: 1, target: 1 },
    ],
  )
  assert.equal(
    hasUncorrelatedOfflineDiscoveries(oneNewSummary, {
      releaseContractVersion: 2,
      monthId: ym,
      completedInMonthCount: 1,
      totalChallenges: 4,
      thematicEarnedCount: 0,
      thematicTotalCount: 1,
      discoveries: [
        { discoveryId: `hidden:${ym}:1`, kind: 'thematic', achievedCount: 1, targetCount: 4, isEarned: false },
      ],
    }, ym, withThirdEarned),
    true,
  )

  // 5. Online after amendment expanded already-earned rule (target 5 -> 6): correlated via earnedProofs ->
  // ONE single earned item with accurate 5 of 6 count and retained Card (ZERO duplicate mystery item!).
  const proofs = extractEarnedDiscoveryProofsForMonth(withThirdEarned, ym)
  assert.deepEqual(proofs, [
    {
      discoveryId: `discovery:${ym}:third-rule`,
      cardDocumentId: thirdCard.cardDocumentId,
      imageUrl: thirdCard.imageUrl,
    },
  ])
  const onlineAmended = resolveMonthDiscoveryPresentations(
    summaries,
    {
      releaseContractVersion: 2,
      monthId: ym,
      completedInMonthCount: 5,
      totalChallenges: 10,
      thematicEarnedCount: 0,
      thematicTotalCount: 3,
      discoveries: [
        { discoveryId: `hidden:${ym}:1`, kind: 'thematic', achievedCount: 0, targetCount: 4, isEarned: false },
        { discoveryId: `hidden:${ym}:2`, kind: 'thematic', achievedCount: 0, targetCount: 4, isEarned: false },
        { discoveryId: `discovery:${ym}:third-rule`, kind: 'thematic', title: 'Third Discovery', achievedCount: 5, targetCount: 6, isEarned: false },
        { discoveryId: `discovery:${ym}:full-month`, kind: 'fullMonth', title: 'Complete August', achievedCount: 5, targetCount: 10, isEarned: false },
      ],
    },
    ym,
    withThirdEarned,
  )
  assert.equal(onlineAmended.length, 4)
  const thirdRow = onlineAmended.find(d => d.discoveryId === `discovery:${ym}:third-rule`)
  assert.ok(thirdRow)
  assert.equal(thirdRow.isEarned, true)
  assert.equal(thirdRow.achievedCount, 5)
  assert.equal(thirdRow.targetCount, 6)
  assert.equal(thirdRow.earnedCard?.cardDocumentId, thirdCard.cardDocumentId)
  // Correlated: no unavailable state is raised.
  assert.equal(
    hasUncorrelatedOfflineDiscoveries(summaries, {
      releaseContractVersion: 2,
      monthId: ym,
      completedInMonthCount: 5,
      totalChallenges: 10,
      thematicEarnedCount: 0,
      thematicTotalCount: 3,
      discoveries: [
        { discoveryId: `hidden:${ym}:1`, kind: 'thematic', achievedCount: 0, targetCount: 4, isEarned: false },
        { discoveryId: `hidden:${ym}:2`, kind: 'thematic', achievedCount: 0, targetCount: 4, isEarned: false },
        { discoveryId: `discovery:${ym}:third-rule`, kind: 'thematic', title: 'Third Discovery', achievedCount: 5, targetCount: 6, isEarned: false },
        { discoveryId: `discovery:${ym}:full-month`, kind: 'fullMonth', title: 'Complete August', achievedCount: 5, targetCount: 10, isEarned: false },
      ],
    }, ym, withThirdEarned),
    false,
  )

  // 5b. Online but correlation cannot be proven (e.g. the Card artwork was revised, or the award predates its
  // snapshot, so the earned proof fails): ALL three goals arrive anonymous. The durable earned Card and the
  // full-month goal are preserved; anonymous thematic goals are withheld (one of them may be the earned goal),
  // so nothing is duplicated or guessed, and the unavailable state is explicit.
  const uncorrelatedProgress = {
    releaseContractVersion: 2 as const,
    monthId: ym,
    completedInMonthCount: 5,
    totalChallenges: 10,
    thematicEarnedCount: 0,
    thematicTotalCount: 3,
    discoveries: [
      { discoveryId: `hidden:${ym}:1`, kind: 'thematic' as const, achievedCount: 0, targetCount: 4, isEarned: false },
      { discoveryId: `hidden:${ym}:2`, kind: 'thematic' as const, achievedCount: 0, targetCount: 4, isEarned: false },
      { discoveryId: `hidden:${ym}:3`, kind: 'thematic' as const, achievedCount: 5, targetCount: 6, isEarned: false },
      { discoveryId: `discovery:${ym}:full-month`, kind: 'fullMonth' as const, title: 'Complete August', achievedCount: 5, targetCount: 10, isEarned: false },
    ],
  }
  const onlineUncorrelated = resolveMonthDiscoveryPresentations(summaries, uncorrelatedProgress, ym, withThirdEarned)
  assert.deepEqual(
    onlineUncorrelated.map(d => ({ id: d.discoveryId, kind: d.kind, isEarned: d.isEarned })),
    [
      { id: `discovery:${ym}:third-rule`, kind: 'thematic', isEarned: true },
      { id: `discovery:${ym}:full-month`, kind: 'fullMonth', isEarned: false },
    ],
  )
  assert.equal(onlineUncorrelated[0].earnedCard?.cardDocumentId, thirdCard.cardDocumentId)
  assert.equal(JSON.stringify(onlineUncorrelated).includes('hidden:'), false)
  assert.equal(hasUncorrelatedOfflineDiscoveries(summaries, uncorrelatedProgress, ym, withThirdEarned), true)

  // 6. monthProvider accepts canonical ID + title on isEarned:false ONLY when caller supplied matching earnedProofs
  const correlatedPayload = {
    ok: true,
    releaseContractVersion: 2,
    serverContext: { authorizedLocalDate: '2098-08-12', effectiveTimeZone: 'UTC' },
    monthId: ym,
    completedInMonthCount: 5,
    totalChallenges: 10,
    thematicEarnedCount: 0,
    thematicTotalCount: 1,
    discoveries: [
      {
        discoveryId: `discovery:${ym}:third-rule`,
        kind: 'thematic',
        title: 'Third Discovery',
        achievedCount: 5,
        targetCount: 6,
        isEarned: false,
      },
    ],
  }
  const proofProvider = createGatewayMonthProvider({
    baseUrl: 'https://proof.test',
    fetchImpl: async () => new Response(JSON.stringify(correlatedPayload), { status: 200 }),
    resolveTimeZone: () => 'UTC',
  })
  const rejectedWithoutProof = await proofProvider.loadMonthProgress(ym, [])
  assert.equal(rejectedWithoutProof.status, 'validationError')
  const acceptedWithProof = await proofProvider.loadMonthProgress(ym, [], { earnedProofs: proofs })
  assert.equal(acceptedWithProof.status, 'ready')
})
