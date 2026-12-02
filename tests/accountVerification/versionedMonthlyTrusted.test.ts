import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateClaimEligibility } from '../../src/accountVerification/eligibility.ts'
import { createTrustedScreenOrderReader } from '../../src/accountVerification/trustedScreenOrder.ts'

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
      { _key: `${id}-s1`, _type: 'challengeScreen', heading: 'Screen 1', blocks: [{ _key: `${id}-b1`, _type: 'statementBlock', text: `Teaching ${title}.` }] },
      { _key: `${id}-s2`, _type: 'challengeScreen', heading: 'Final Screen', blocks: [{ _key: `${id}-b2`, _type: 'statementBlock', text: `Closing ${title}.` }] },
    ],
    companionLinks: null,
    assignedMonthIds: [monthDocId],
    ...overrides,
  }
}

test('trusted account verifier defers v2 even with legacy finalization, and trusted screen order enforces UTC release and no standalone releaseAt', async () => {
  const ym = '2098-04'
  const monthId = `month-${ym}`
  const ch1 = makeV2Challenge('v2-ch-01', 'v2-day-01', 'Day 1 Teaching', monthId)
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
    releaseEvidence: { releaseContractVersion: 2, availableAt: '2098-04-01T14:00:00Z' },
    rosterFinalization: { isFinalized: true, rosterVersion: 1, finalizedChallengeIds: ['v2-ch-01'] },
    slots: [
      { _key: 'day-01', dayOfMonth: 1, date: '2098-04-01', slotStatus: 'scheduled', rawChallengeRef: ch1._id, challengeRef: ch1._id, slotReleaseEvidence: { challenge: { _ref: ch1._id } }, challenge: ch1 },
    ],
  }

  // Award verifier returns deferVersionedMonth (no attestation, no DB deferral write)
  const decision = evaluateClaimEligibility({
    accountId: '00000000-0000-4000-8000-000000000001',
    awardId: `card:monthly:${ym}:full-month`,
    completedChallengeIds: ['cms:v2-ch-01'],
    month: { status: 'found', document: v2Month, revision: 'rev-1', dataset: 'staging' },
    sanityProjectId: '80016lrq',
    releasedThroughDate: '2098-04-30',
    verificationKey: 'vk-test-1',
  })
  assert.deepEqual(decision, { decision: 'deferVersionedMonth' })

  // Trusted screen order reads released v2 Challenge at UTC release instant
  const chWithWholeRoster = { ...ch1, monthlyAssignments: [v2Month] }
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
  assert.equal((await readerBefore.readReleasedScreenOrder('cms:v2-ch-01')).status, 'notFound')

  // Mixed managed Challenge with forbidden standalone releaseAt (null or elapsed) -> notFound
  for (const forbidden of [null, '2098-04-01T00:00:00Z']) {
    const mixed = {
      ...ch1,
      releaseAt: forbidden,
      challengeReleaseEvidence: { releasePolicy: 'monthly', releaseAt: forbidden },
      monthlyAssignments: [v2Month],
    }
    const readerMixed = createTrustedScreenOrderReader({
      projectId: '80016lrq',
      dataset: 'staging',
      readToken: 'test-token',
      now: () => new Date('2098-04-01T14:00:00Z'),
      fetchImpl: async () => new Response(JSON.stringify({ result: mixed }), { status: 200 }),
    })
    assert.equal((await readerMixed.readReleasedScreenOrder('cms:v2-ch-01')).status, 'notFound')
  }
})
