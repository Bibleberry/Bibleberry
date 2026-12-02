import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectAccountRecovery } from '../../src/accountRecovery/projection.ts'
import {
  accountA, accountB, accountEnvelope, award, catalog, citation, completionId, embargoedId, positionId,
} from './fixtures.ts'

const binding = { accountId: accountA, installation: {} }

test('projects one account revision with released records and detached readback data', () => {
  const envelope = accountEnvelope()
  const projection = projectAccountRecovery(envelope, binding, 4, catalog)!
  assert.equal(projection.accountId, accountA)
  assert.equal(projection.installation, binding.installation)
  assert.equal(projection.revision, 4)
  assert.deepEqual(projection.completed, [{
    id: completionId,
    title: 'October Challenge A',
    completedOn: '2026-11-15',
    dateProvenance: 'clientReported',
    clientClaimedOn: '2026-11-14',
  }])
  assert.equal(projection.citations[0].sourceChallengeId, completionId)
  assert.deepEqual(projection.positions[positionId], {
    updatedOn: '2026-11-14', screenId: 'unknown-opaque-key', unresolvedConflict: true,
  })
  assert.equal(projection.lastOpened?.challengeId, positionId)
  assert.equal(projection.notebook.allEarnedCards[0].earnedCard?.title, 'November Reading Card')
  assert.deepEqual(projection.awardProvenance[award.awardId], {
    dateProvenance: 'clientReported', clientClaimedOn: '2026-11-14',
  })
  // Retired Shelf state stays stored on the account but is not projected.
  assert.equal('shelf' in projection, false)
  envelope.data.savedScriptures[0].reference = 'Changed after read'
  assert.equal(projection.citations[0].reference, 'John 3:16')
})

test('release allowlist and earned rows gate all rendering, independently of date provenance', () => {
  const envelope = accountEnvelope()
  const embargoedAward = 'card:monthly:2026-12:unreleased'
  const blocked = 'Embargoed test metadata'
  const candidate = {
    ...envelope,
    pendingAwardVerification: [award.awardId, embargoedAward],
    data: {
      ...envelope.data,
      completedChallenges: {
        [embargoedId]: envelope.data.completedChallenges[completionId],
      },
      inProgressChallenges: { [embargoedId]: envelope.data.inProgressChallenges[positionId] },
      lastOpenedChallenge: { challengeId: embargoedId, openedOn: '2026-11-16' },
      earnedAwards: { [embargoedAward]: { ...award, earnedCard: { ...award.earnedCard, title: blocked } } },
      savedScriptures: [
        citation(blocked, embargoedId),
        { ...citation('John 3:16'), sourceChallengeId: 'pilot:fake' },
        { ...citation('Psalm 23:1'), key: 'bad' },
        citation('Mark 4:1'),
      ],
      shelf: { months: [{ yearMonth: '2026-07', admissionKind: 'readerSelected' }], activeFocusMonth: '2026-12' },
    },
  }
  const projection = projectAccountRecovery(candidate, binding, 4, catalog)!
  assert.deepEqual(projection.completed, [])
  assert.deepEqual(projection.positions, {})
  assert.equal(projection.lastOpened, null)
  assert.deepEqual(projection.notebook.allEarnedCards, [])
  assert.deepEqual(projection.citations.map(c => c.reference), ['Mark 4:1'])
  assert.doesNotMatch(JSON.stringify(projection), /2026-12|2026-07|Embargoed test metadata/)
})

test('unreleased or unmatched art cannot replace the catalog asset', () => {
  const envelope = accountEnvelope()
  const key = award.awardId
  const project = (assetRevision: string) => projectAccountRecovery({
    ...envelope,
    data: { ...envelope.data, earnedAwards: {
      [key]: {
        ...award,
        earnedCard: { ...award.earnedCard, assetRevision, title: 'Untrusted content',
          imageUrl: 'https://cdn.sanity.io/images/80016lrq/staging/untrusted-800x1000.svg' },
      },
    } },
  }, binding, 4, catalog)!.notebook.allEarnedCards[0]
  assert.equal(project(award.earnedCard.assetRevision).title, award.earnedCard.title)
  assert.equal(project('withdrawn-art').hasCardSnapshot, false)
})

test('stored Shelf state is ignored while inconsistent readbacks are still refused', () => {
  const envelope = accountEnvelope(accountB)
  const b = { ...binding, accountId: accountB }
  const stored = projectAccountRecovery(envelope, b, 4, catalog)
  assert.ok(stored)
  const absent = { ...envelope, data: { ...envelope.data, shelf: undefined } }
  assert.deepEqual(projectAccountRecovery(absent, b, 4, catalog), stored)
  const malformedShelf = {
    ...envelope, data: { ...envelope.data, shelf: { months: [], activeFocusMonth: 'tomorrow' } },
  }
  assert.deepEqual(projectAccountRecovery(malformedShelf, b, 4, catalog), stored)
  assert.equal(projectAccountRecovery(envelope, binding, 4, catalog), null)
  assert.equal(projectAccountRecovery(envelope, b, 5, catalog), null)
  assert.equal(projectAccountRecovery({ ...envelope, namespace: 'pilot' }, b, 4, catalog), null)
  assert.equal(projectAccountRecovery({ ...envelope, data: { ...envelope.data, savedScriptures: null } }, b, 4, catalog), null)
})
