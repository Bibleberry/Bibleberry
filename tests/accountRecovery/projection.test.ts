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
  assert.deepEqual(projection.shelf?.model.entries.map(entry => [entry.yearMonth, entry.isProtected]), [
    ['2026-08', true], ['2026-10', false],
  ])
  assert.equal(projection.shelf?.model.activeFocusMonth, '2026-09')
  assert.equal(projection.shelf?.model.activeFocusOutsideShelf, true)
  assert.equal(projection.shelf?.updatedOn, '2026-11-05')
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
  assert.equal(projection.shelf?.filtered, true)
  assert.equal(projection.shelf?.model.slotCount, 0)
  assert.equal(projection.shelf?.model.activeFocusMonth, null)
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

test('absent Shelf, explicitly empty Shelf and inconsistent readbacks are distinct', () => {
  const envelope = accountEnvelope(accountB)
  const b = { ...binding, accountId: accountB }
  assert.equal(projectAccountRecovery(envelope, b, 4, catalog)?.shelf?.model.slotCount, 0)
  const absent = { ...envelope, data: { ...envelope.data, shelf: undefined } }
  assert.equal(projectAccountRecovery(absent, b, 4, catalog)?.shelf, null)
  const emptyWithUnreleasedFocus = {
    ...envelope,
    data: { ...envelope.data, shelf: { months: [], activeFocusMonth: '2026-12' } },
  }
  const emptyShelf = projectAccountRecovery(emptyWithUnreleasedFocus, b, 4, catalog)?.shelf
  assert.equal(emptyShelf?.model.slotCount, 0)
  assert.equal(emptyShelf?.model.activeFocusMonth, null)
  assert.equal(emptyShelf?.filtered, false)
  assert.equal(projectAccountRecovery(envelope, binding, 4, catalog), null)
  assert.equal(projectAccountRecovery(envelope, b, 5, catalog), null)
  assert.equal(projectAccountRecovery({ ...envelope, namespace: 'pilot' }, b, 4, catalog), null)
  assert.equal(projectAccountRecovery({ ...envelope, data: { ...envelope.data, savedScriptures: null } }, b, 4, catalog), null)
  assert.equal(projectAccountRecovery({
    ...envelope, data: { ...envelope.data, shelf: { months: [], activeFocusMonth: 'tomorrow' } },
  }, b, 4, catalog), null)
})
