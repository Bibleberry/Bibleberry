import assert from 'node:assert/strict'
import test from 'node:test'
import { createEmptyAccountEnvelope, reconcileGuestIntoAccount } from '../../src/accountSync/reconcile.ts'
import type { GuestParticipationEnvelopeV2 } from '../../src/accountSync/types.ts'
import { createTrustedScreenOrderReader } from '../../src/accountVerification/trustedScreenOrder.ts'
import { parseLocalCalendarDate, parseStoredChallengeId } from '../../src/participation/identity.ts'
import { validChallengeFixture } from '../sanity/fixtures.ts'

const accountId = '550e8400-e29b-41d4-a716-446655440000'
const documentId = 'jade-kestrel-boundary'
const challengeId = parseStoredChallengeId(`cms:${documentId}`)!
const contentRevision = 'publishedRev'
const now = '2026-11-04T12:00:00.000Z'
const screens = [...validChallengeFixture.screens].reverse()
const accountPosition = { screenId: screens[0]._key, updatedOn: parseLocalCalendarDate('2026-11-04')! }
const guestPosition = { screenId: screens[1]._key, updatedOn: parseLocalCalendarDate('2026-11-03')! }

const month = {
  _id: 'month-2026-11',
  title: 'Structural test month',
  yearMonth: '2026-11',
  editorialStatus: 'scheduled',
  slots: [{ challengeRef: documentId, date: '2026-11-04', dayOfMonth: 4, slotStatus: 'scheduled' }],
}
const published = {
  ...validChallengeFixture,
  _id: documentId,
  _rev: contentRevision,
  editorialEligibility: { adaptationReviewed: true, reviewedAt: '2026-11-01T00:00:00.000Z' },
  withdrawn: false,
  unapprovedBlockCount: 0,
  monthlyAssignments: [month],
  screens,
}
const withdrawn = { ...published, monthlyAssignments: [{ ...month, withdrawn: true }] }

function createCmsFixture() {
  let document: unknown = published
  const reader = createTrustedScreenOrderReader({
    projectId: 'synthetic',
    dataset: 'staging',
    readToken: 'fixture-token',
    now: () => new Date(now),
    fetchImpl: async () => Response.json({ result: document }),
  })
  return { reader, publish: (value: unknown) => { document = value } }
}

const guestEnvelope: GuestParticipationEnvelopeV2 = {
  schemaVersion: 2,
  data: {
    completedChallenges: {},
    inProgressChallenges: { [challengeId]: guestPosition },
    savedChallenges: {},
    savedScriptures: [],
    lastOpenedChallenge: null,
    earnedAwards: {},
  },
}

test('accepted reconciliation supplies the competing guest position only as evidence', async () => {
  const account = createEmptyAccountEnvelope({ accountId })
  const reconciled = reconcileGuestIntoAccount({
    mode: 'existingAccountMerge',
    guest: { envelope: guestEnvelope },
    account: { ...account, data: { ...account.data, inProgressChallenges: { [challengeId]: accountPosition } } },
    context: { expectedAccountId: accountId, maxCredibleDateUtcPlus14: accountPosition.updatedOn },
  })
  assert.ok(reconciled.ok)
  assert.equal(reconciled.mergedAccount.data.inProgressChallenges[challengeId]?.screenId, accountPosition.screenId)
  assert.equal(reconciled.guestClearanceEligible, false)
  const evidence = reconciled.unresolvedItems.find(item => item.kind === 'undecidableReadingPosition')
  assert.ok(evidence)
  assert.deepEqual(evidence.guestPosition, guestPosition)

  const { reader } = createCmsFixture()
  // A matching revision added by a caller passes comparison. Comparison assumes admission.
  const forged = { ...evidence.guestPosition, contentRevision }
  assert.deepEqual(await reader.compareFreshPositions(
    challengeId, { ...accountPosition, contentRevision }, forged,
  ), { status: 'resolved', furthest: 'guest' })
})

test('a final successful published read cannot fence a subsequent withdrawal', async () => {
  const boundAccount = { ...accountPosition, contentRevision }
  const boundGuest = { ...guestPosition, contentRevision }
  const unchanged = createCmsFixture()
  const changed = createCmsFixture()

  const lastRead = await changed.reader.compareFreshPositions(challengeId, boundAccount, boundGuest)
  assert.deepEqual(lastRead, { status: 'resolved', furthest: 'guest' })
  changed.publish(withdrawn)
  // A writer sees the same successful last observation in both histories. A month withdrawal
  // need not change the Challenge revision and does not participate in the account lock.
  assert.deepEqual(lastRead, await unchanged.reader.compareFreshPositions(challengeId, boundAccount, boundGuest))
  assert.deepEqual(await changed.reader.compareFreshPositions(challengeId, boundAccount, boundGuest), {
    status: 'unresolved', reason: 'screenOrderUnavailable',
  })
})
