import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLocalCalendarDate } from '../../src/participation/identity.ts'
import { deriveMergeConfirmation, verifyMergeReceipt } from '../../src/accountFeedback/verifiedMerge.ts'
import { accountA, accountB, completedId, day, makeController, makeGuest, resumeId } from './fixtures.ts'

async function successfulTransfer(setup = makeController()) {
  const action = await setup.controller.signIn({ method: 'google' })
  const outcome = action.syncOutcome!
  const verified = verifyMergeReceipt(accountA, outcome)
  if (typeof verified === 'string') assert.fail(verified)
  return { outcome, verified, evidence: setup.getEvidence()! }
}

test('uses durable envelope and matching guest evidence for each preservation claim', async () => {
  const { verified, evidence } = await successfulTransfer()
  assert.deepEqual(deriveMergeConfirmation(verified, evidence), {
    categories: ['completions', 'savedScripture', 'earnedCards', 'resumableReading'],
    shelfConflict: false,
  })
  assert.equal(deriveMergeConfirmation(verified, { ...evidence, guest: makeGuest({ empty: true }) }), 'unverified')
  assert.equal(deriveMergeConfirmation(verified, { ...evidence, committedEnvelope: {
    ...evidence.committedEnvelope, revision: evidence.committedEnvelope.revision + 1,
  } }), 'unverified')
  assert.equal(deriveMergeConfirmation(verified, { ...evidence, committedEnvelope: {
    ...evidence.committedEnvelope, data: { ...evidence.committedEnvelope.data, earnedAwards: {} },
  } }), 'partial')
})

test('fails closed on missing, mismatched or incomplete receipts', async () => {
  const { outcome, verified } = await successfulTransfer()
  assert.equal(verifyMergeReceipt(accountB, outcome), 'unverified')
  for (const receipt of [
    undefined,
    { ...verified.receipt, ok: false },
    { ...verified.receipt, status: 'failed' as const },
    { ...verified.receipt, idempotencyKey: 'different' },
    { ...verified.receipt, committedGuestFingerprint: 'different' },
    { ...verified.receipt, durableRevision: 0 },
    { ...verified.receipt, durableRevision: 4 },
    { ...verified.receipt, accountId: accountB },
  ]) assert.equal(verifyMergeReceipt(accountA, { ...outcome, receipt }), 'unverified')
  assert.equal(verifyMergeReceipt(accountA, { ...outcome, guestClearanceDecision: undefined }), 'unverified')
  assert.equal(verifyMergeReceipt(accountA, { ...outcome, receipt: {
    ...verified.receipt, unresolvedCount: 1, unresolvedPersistedOnServer: true,
  } }), 'partial')
  assert.equal(verifyMergeReceipt(accountA, { ...outcome, guestClearanceDecision: {
    shouldClearGuestStorage: false, reason: 'localGuestMutatedInFlight',
  } }), 'partial')
})

test('uses actual Shelf precedence including explicit empty account Shelf', async () => {
  for (const shelf of ['none', 'same', 'conflict', 'empty'] as const) {
    const { verified, evidence } = await successfulTransfer(makeController({ shelf, guest: makeGuest({ withShelf: true }) }))
    const result = deriveMergeConfirmation(verified, evidence)
    if (typeof result === 'string') assert.fail(result)
    assert.equal(result.shelfConflict, shelf === 'conflict' || shelf === 'empty', shelf)
  }
})

test('omits all account-only categories and preserves rejected guest input for recovery', async () => {
  const { evidence: original } = await successfulTransfer()
  const { verified, evidence } = await successfulTransfer(makeController({
    guest: makeGuest({ empty: true }), initialEnvelope: original.committedEnvelope,
  }))
  assert.equal(deriveMergeConfirmation(verified, evidence), 'empty')

  const malformed = makeController({ guest: makeGuest({ malformed: true }) })
  const result = await malformed.controller.signIn({ method: 'google' })
  assert.equal(verifyMergeReceipt(accountA, result.syncOutcome!), 'partial')
  assert.equal(malformed.clearCalls, 0)
})

test('duplicate reply requires evidence of the original committed reconciliation', async () => {
  const setup = makeController({ shelf: 'conflict', guest: makeGuest({ withShelf: true }) })
  const { outcome, evidence } = await successfulTransfer(setup)
  const duplicate = await setup.controller.retrySync()
  const verified = verifyMergeReceipt(accountA, duplicate.syncOutcome!)
  if (typeof verified === 'string') assert.fail(verified)
  assert.equal(verified.duplicate, true)
  assert.equal(deriveMergeConfirmation(verified, evidence), 'unverified')
  assert.equal(deriveMergeConfirmation(verified, { ...evidence, originalOutcome: outcome,
    committedEnvelope: { ...evidence.committedEnvelope, revision: verified.receipt.durableRevision + 1 },
  }), 'unverified')
  assert.deepEqual(deriveMergeConfirmation(verified, { ...evidence, originalOutcome: outcome }), {
    categories: ['completions', 'savedScripture', 'earnedCards', 'resumableReading'],
    shelfConflict: true,
  })
})

test('omits an award without a Card snapshot and resume superseded by an account completion', async () => {
  const guest = makeGuest()
  const guestData = structuredClone(guest.envelope.data) as {
    earnedAwards: Record<string, { earnedCard?: unknown }>
  }
  for (const award of Object.values(guestData.earnedAwards)) delete award.earnedCard
  const { evidence: previous } = await successfulTransfer()
  const setup = makeController({
    guest: { ...guest, envelope: { schemaVersion: 2, data: guestData } },
    initialEnvelope: {
      ...previous.committedEnvelope,
      data: {
        ...previous.committedEnvelope.data,
        completedChallenges: {
          ...previous.committedEnvelope.data.completedChallenges,
          [resumeId]: { completedOn: day, dateProvenance: 'serverVerified' },
        },
      },
    },
  })
  const { verified, evidence } = await successfulTransfer(setup)
  assert.deepEqual(deriveMergeConfirmation(verified, evidence), {
    categories: ['completions', 'savedScripture'],
    shelfConflict: false,
  })
})

test('does not treat unverified Shelf displacement as a preserved result', async () => {
  const { verified, evidence } = await successfulTransfer(makeController({
    shelf: 'conflict',
    guest: makeGuest({ withShelf: true }),
  }))
  const { committedEnvelope } = evidence
  assert.equal(deriveMergeConfirmation(verified, {
    ...evidence,
    committedEnvelope: {
      ...committedEnvelope,
      data: { ...committedEnvelope.data, shelf: { months: [] } },
    },
  }), 'partial')
})


test('rejects malformed durable records even when their keys match the guest activity', async () => {
  const { verified, evidence } = await successfulTransfer()
  const { committedEnvelope } = evidence
  for (const data of [
    { ...committedEnvelope.data, completedChallenges: { [completedId]: null } },
    { ...committedEnvelope.data, savedScriptures: committedEnvelope.data.savedScriptures.map(record => ({
      ...record, reference: 'Different reference',
    })) },
  ]) {
    const malformed = { ...committedEnvelope, data } as typeof committedEnvelope
    assert.equal(deriveMergeConfirmation(verified, { ...evidence, committedEnvelope: malformed }), 'partial')
  }
})


test('requires the canonical earned date and Card content on fresh and duplicate receipts', async () => {
  const setup = makeController()
  const { outcome, verified, evidence } = await successfulTransfer(setup)
  const { committedEnvelope } = evidence
  const [[awardId, award]] = Object.entries(committedEnvelope.data.earnedAwards)
  const duplicate = await setup.controller.retrySync()
  const verifiedDuplicate = verifyMergeReceipt(accountA, duplicate.syncOutcome!)
  if (typeof verifiedDuplicate === 'string') assert.fail(verifiedDuplicate)
  for (const changed of [
    { ...award, earnedOn: parseLocalCalendarDate('2026-10-19')! },
    { ...award, earnedCard: { ...award.earnedCard!, title: 'Different Card content' } },
  ]) {
    const mismatched = {
      ...evidence,
      committedEnvelope: {
        ...committedEnvelope,
        data: { ...committedEnvelope.data, earnedAwards: { [awardId]: changed } },
      },
    }
    assert.equal(deriveMergeConfirmation(verified, mismatched), 'partial')
    assert.equal(deriveMergeConfirmation(verifiedDuplicate, { ...mismatched, originalOutcome: outcome }), 'partial')
  }
})

test('accepts the earlier credible account date chosen by reconciliation', async () => {
  const { evidence: previous } = await successfulTransfer()
  const { committedEnvelope } = previous
  const [[awardId, award]] = Object.entries(committedEnvelope.data.earnedAwards)
  const earlier = parseLocalCalendarDate('2026-10-17')!
  const { verified, evidence } = await successfulTransfer(makeController({
    initialEnvelope: {
      ...committedEnvelope,
      data: {
        ...committedEnvelope.data,
        earnedAwards: { [awardId]: { ...award, earnedOn: earlier, dateProvenance: 'serverVerified' } },
      },
    },
  }))
  assert.equal(evidence.committedEnvelope.data.earnedAwards[awardId].earnedOn, earlier)
  const confirmation = deriveMergeConfirmation(verified, evidence)
  if (typeof confirmation === 'string') assert.fail(confirmation)
  assert.ok(confirmation.categories.includes('earnedCards'))
})
