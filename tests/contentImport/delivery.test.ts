import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { test } from 'node:test'
import { stagingTarget } from '../../scripts/contentImport/contract.ts'
import { previewDelivery } from '../../scripts/contentImport/delivery.ts'
import { loadPackage } from '../../scripts/contentImport/package.ts'
import { BATCH_OPENS, challengeId, makeChallenge, makeDocuments, makeFoundation, makeMonth, writePackage } from './fixturePackage.ts'

async function preview(documents: unknown[], at: string) {
  const dir = await writePackage(documents)
  try {
    const loaded = await loadPackage(dir)
    if (!loaded.ok) assert.fail(loaded.issues.map(issue => `${issue.path}: ${issue.message}`).join('\n'))
    return previewDelivery(loaded.package, stagingTarget, Date.parse(at))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const replaceMonth = (month: Record<string, unknown>) =>
  makeDocuments().map(document => (document as { _type: string })._type === 'monthlyPublication' ? month : document)

test('the whole released program is readable at once; a later batch and a break are honoured', async () => {
  const result = await preview(makeDocuments(), '2098-05-02T12:00:00Z')
  const [month] = result.months
  assert.deepEqual(result.problems, [])
  assert.equal(month.contract, 'v2')
  assert.deepEqual(month.now, { ok: true, phase: 'active', available: 23 })
  assert.equal(month.fullyReleasedAt, new Date(BATCH_OPENS).toISOString())
  const statuses = month.afterRelease.slots.map(slot => slot.status)
  assert.equal(statuses.filter(status => status === 'available').length, 25)
  assert.deepEqual(statuses.slice(-1), ['break'])
  assert.equal(month.preview?.ok, true)
  assert.equal(result.news[0].ok, true)
})

test('held and withdrawn Foundation Readings are honest preview states, not package problems', async () => {
  const result = await preview([
    makeFoundation({ publicationStatus: 'held' }),
    makeFoundation({ _id: 'foundation-withdrawn', slug: { _type: 'slug', current: 'foundation-withdrawn' }, withdrawn: true }),
  ], '2098-05-02T12:00:00Z')
  assert.deepEqual(result.foundations.map(item => item.reason), ['held', 'withdrawn'])
  assert.deepEqual(result.problems, [])
})

test('nothing is delivered before the month opens or while it is held', async () => {
  const early = await preview(makeDocuments(), '2098-04-20T00:00:00Z')
  assert.deepEqual(early.months[0].now, { ok: false, reason: 'embargoed', available: 0 })

  const held = await preview(replaceMonth(makeMonth({ publicationStatus: 'held' })), '2098-05-20T00:00:00Z')
  assert.equal(held.months[0].now.ok, false)
  assert.match(held.months[0].notes.join(' '), /held/)
})

test('a withdrawn slot and a withdrawn Challenge are withheld without hiding the rest of the month', async () => {
  const month = makeMonth()
  const slots = month.slots as Record<string, unknown>[]
  slots[4] = { _key: 'day-05', _type: 'monthlyCalendarSlot', date: '2098-05-05', dayOfMonth: 5, slotStatus: 'withdrawn', withdrawalReason: 'Correction pending' }
  const documents = replaceMonth(month).filter(document => (document as { _id: string })._id !== challengeId(5))
  const withdrawnIndex = documents.findIndex(document => (document as { _id: string })._id === challengeId(6))
  documents[withdrawnIndex] = makeChallenge(6, { withdrawn: true })
  const result = await preview(documents, '2098-05-20T00:00:00Z')
  const byDate = new Map(result.months[0].afterRelease.slots.map(slot => [slot.date, slot]))
  assert.equal(byDate.get('2098-05-05')?.status, 'withdrawn')
  assert.equal(byDate.get('2098-05-06')?.status, 'unavailable')
  assert.equal(result.months[0].now.available, 23)
  assert.match(result.problems.join('\n'), /2098-05-06: gh-test-2098-05-06 will not be delivered/)
})

test('a Challenge that is not monthly-managed is reported instead of silently missing', async () => {
  const documents = makeDocuments()
  const index = documents.findIndex(document => (document as { _id: string })._id === challengeId(3))
  const unmanaged = makeChallenge(3)
  delete unmanaged.releasePolicy
  documents[index] = unmanaged
  const result = await preview(documents, '2098-05-20T00:00:00Z')
  assert.match(result.problems.join('\n'), /gh-test-2098-05-03 will not be delivered \(invalidCalendarAssignment\)/)
})

test('Discoveries on a version 2 month deliver anonymously once Cards are released and do not block the teaching', async () => {
  const month = makeMonth({
    discoveries: [{
      _key: 'd1', _type: 'monthlyDiscovery', discoverySlug: 'planted', title: 'Planted',
      qualifyingChallenges: [{ _key: 'q1', _type: 'reference', _ref: challengeId(1) }],
    }],
  })
  const result = await preview(replaceMonth(month), '2098-05-20T00:00:00Z')
  assert.deepEqual(result.problems, [])
  assert.match(result.months[0].notes.join(' '), /Thematic Discoveries deliver anonymously until earned/)
  assert.equal(result.months[0].now.available, 25)
})
