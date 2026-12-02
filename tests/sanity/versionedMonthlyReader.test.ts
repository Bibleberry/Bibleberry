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
import { parseLocalCalendarDate } from '../../src/participation/identity.ts'
import {
  deriveMonthSlotPresentations,
  groupMonthSlotsByWeek,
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
