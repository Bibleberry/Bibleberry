import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { test } from 'node:test'
import { parseArguments } from '../../scripts/contentImport/cli.ts'
import { loadPackage } from '../../scripts/contentImport/package.ts'
import type { LoadedPackage } from '../../scripts/contentImport/package.ts'
import {
  applyImport,
  applyRemoval,
  planImport,
  planRemoval,
  receiptId,
  StagingError,
} from '../../scripts/contentImport/staging.ts'
import { FakeSanity } from './fakeSanity.ts'
import { challengeId, makeChallenge, makeDocuments, MONTH_ID, writePackage } from './fixturePackage.ts'

const env = { SANITY_WRITE_TOKEN: 'test-token' }

async function packageFrom(documents: unknown[] = makeDocuments(), packageId = 'gh-test-2098-05'): Promise<LoadedPackage> {
  const dir = await writePackage(documents, { packageId })
  try {
    const loaded = await loadPackage(dir)
    if (!loaded.ok) assert.fail(JSON.stringify(loaded.issues))
    return loaded.package
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function importInto(sanity: FakeSanity, pkg: LoadedPackage) {
  const options = { env, fetchImpl: sanity.fetch }
  const plan = await planImport(pkg, options)
  return applyImport(pkg, plan.digest.slice(0, 12), options)
}

test('writing needs the staging token from the environment and refuses other targets and CLI credentials', async () => {
  const pkg = await packageFrom()
  const sanity = new FakeSanity()
  await assert.rejects(planImport(pkg, { env: {}, fetchImpl: sanity.fetch }), /SANITY_WRITE_TOKEN/)
  await assert.rejects(planImport(pkg, { env: { ...env, SANITY_DATASET: 'production' }, fetchImpl: sanity.fetch }), /Prohibited dataset/)
  await assert.rejects(planImport(pkg, { env: { SANITY_WRITE_TOKEN: 'wrong' }, fetchImpl: sanity.fetch }), /HTTP 401/)
  assert.ok('error' in parseArguments(['apply', 'dir', '--token=abc']))
  assert.ok('error' in parseArguments(['apply', 'dir', '--at', '2098-01-01T00:00:00Z']))
})

test('plan, confirm, atomic create with readback, then an idempotent re-run', async () => {
  const pkg = await packageFrom()
  const sanity = new FakeSanity()
  const options = { env, fetchImpl: sanity.fetch }

  const plan = await planImport(pkg, options)
  assert.deepEqual(plan.blocked, [])
  assert.equal(plan.actions.filter(action => action.kind === 'create').length, 28)
  assert.equal(plan.assets[0].existingAssetId, undefined)
  await assert.rejects(applyImport(pkg, 'abcdefabcdef', options), /Confirmation does not match/)
  await assert.rejects(applyImport(pkg, plan.digest.slice(0, 6), options), /Confirmation does not match/)
  assert.equal(sanity.docs.size, 0)

  const result = await applyImport(pkg, plan.digest.slice(0, 12), options)
  assert.equal(result.written.length, 28)
  assert.equal(result.uploadedAssets.length, 1)
  assert.deepEqual(result.readback, { verified: 28, mismatched: [] })
  const month = sanity.docs.get(MONTH_ID)!
  assert.match(String((month.coverImage as { asset: { _ref: string } }).asset._ref), /^image-[0-9a-f]{40}-1x1-png$/)
  assert.equal(Object.hasOwn(month.coverImage as object, '_sanityAsset'), false)
  const receipt = sanity.docs.get(receiptId(pkg.packageId))!
  assert.equal(receipt._type, 'bibleberryImportReceipt')
  assert.equal((receipt.documents as unknown[]).length, 28)
  assert.equal((sanity.docs.get(challengeId(1))!.primaryScripture as { passage: string }).passage, 'Synthetic placeholder passage text for day 1.')

  const again = await planImport(pkg, options)
  assert.equal(again.actions.every(action => action.kind === 'unchanged'), true)
  const rerun = await applyImport(pkg, again.digest.slice(0, 12), options)
  assert.equal(rerun.written.length, 0)
})

test('a corrected package updates only its own unedited documents, with a revision guard', async () => {
  const sanity = new FakeSanity()
  await importInto(sanity, await packageFrom())
  const corrected = makeDocuments()
  const index = corrected.findIndex(document => (document as { _id: string })._id === challengeId(2))
  corrected[index] = makeChallenge(2, { title: 'Corrected title' })
  const pkg = await packageFrom(corrected)
  const options = { env, fetchImpl: sanity.fetch }

  const plan = await planImport(pkg, options)
  const update = plan.actions.find(action => action.kind === 'update')
  assert.deepEqual(update && update.kind === 'update' ? update.changedFields : [], ['title'])

  // A concurrent Studio edit after the plan was confirmed fails the whole transaction.
  sanity.beforeNextMutation = () => {
    const current = sanity.docs.get(challengeId(2))!
    sanity.docs.set(current._id, { ...current, _rev: sanity.nextRev() })
  }
  await assert.rejects(applyImport(pkg, plan.digest.slice(0, 12), options), /unexpected revision/)
  assert.equal(sanity.docs.get(challengeId(2))!.title, 'Synthetic teaching day 2')

  const fresh = await planImport(pkg, options)
  const result = await applyImport(pkg, fresh.digest.slice(0, 12), options)
  assert.deepEqual(result.written, [challengeId(2)])
  assert.equal(sanity.docs.get(challengeId(2))!.title, 'Corrected title')
})

test('documents edited in Studio, unowned documents, drafts, slug clashes, missing references and double scheduling block the plan', async () => {
  const sanity = new FakeSanity()
  await importInto(sanity, await packageFrom())
  const edited = sanity.docs.get(challengeId(3))!
  sanity.put({ ...edited, title: 'Edited in Studio' })
  sanity.put({ ...sanity.docs.get(challengeId(4))!, _id: `drafts.${challengeId(4)}` })

  const corrected = makeDocuments().map(document => {
    const id = (document as { _id: string })._id
    return id === challengeId(3) || id === challengeId(4) ? { ...(document as object), title: 'New wording' } : document
  })
  corrected.push(makeChallenge(40, { releasePolicy: undefined, series: { _type: 'reference', _ref: 'missing-series', _weak: true } }))
  const pkg = await packageFrom(corrected.map(document => JSON.parse(JSON.stringify(document))))
  const plan = await planImport(pkg, { env, fetchImpl: sanity.fetch })
  const blocked = plan.blocked.join('\n')
  assert.match(blocked, /gh-test-2098-05-03: was edited in staging after this package imported it/)
  assert.match(blocked, /drafts\.gh-test-2098-05-04 exists in staging/)
  assert.match(blocked, /references missing-series, which is neither in the package nor published in staging/)
  await assert.rejects(applyImport(pkg, plan.digest.slice(0, 12), { env, fetchImpl: sanity.fetch }), StagingError)

  const other = new FakeSanity()
  other.put({ _id: challengeId(7), _type: 'challenge', title: 'Somebody else' })
  other.put({ _id: 'other-challenge', _type: 'challenge', slug: { _type: 'slug', current: 'gh-test-2098-05-08' } })
  other.put({ _id: 'month-2098-06', _type: 'monthlyPublication', slots: [{ _key: 'day-01', challenge: { _type: 'reference', _ref: challengeId(9) } }] })
  const otherPlan = await planImport(await packageFrom(), { env, fetchImpl: other.fetch })
  const otherBlocked = otherPlan.blocked.join('\n')
  assert.match(otherBlocked, /gh-test-2098-05-07: already exists in staging and was not created by this package/)
  assert.match(otherBlocked, /slug "gh-test-2098-05-08" is already used by other-challenge/)
  assert.match(otherBlocked, /month-2098-06 in staging already schedules gh-test-2098-05-09/)
})

test('removal deletes only unedited documents this package owns, keeps images, and respects outside references', async () => {
  const sanity = new FakeSanity()
  const pkg = await packageFrom()
  await importInto(sanity, pkg)
  const options = { env, fetchImpl: sanity.fetch }

  sanity.put({ _id: 'outside-news', _type: 'newsArticle', relatedMonth: { _type: 'reference', _ref: MONTH_ID } })
  const blockedPlan = await planRemoval(pkg, options)
  assert.match(blockedPlan.blocked.join('\n'), /outside-news \(not part of this package\) references documents/)
  sanity.docs.delete('outside-news')

  const plan = await planRemoval(pkg, options)
  assert.deepEqual(plan.blocked, [])
  assert.equal(plan.remove.length, 28)
  await assert.rejects(applyRemoval(pkg, 'abcdefabcdef', options), /Confirmation does not match/)
  const result = await applyRemoval(pkg, plan.digest.slice(0, 12), options)
  assert.equal(result.removed.length, 28)
  assert.deepEqual(result.stillPresent, [])
  assert.deepEqual([...sanity.docs.values()].map(doc => doc._type), ['sanity.imageAsset'])

  const nothing = await planRemoval(pkg, options)
  assert.match(nothing.blocked.join(''), /no import receipt/)
})

test('identical content that the package did not create is never claimed, so removal cannot delete it', async () => {
  const sanity = new FakeSanity()
  const pkg = await packageFrom()
  const options = { env, fetchImpl: sanity.fetch }

  // A Studio-authored Challenge that is byte-for-byte what the package would write.
  const series = pkg.documents.find(document => document.type === 'challengeSeries')!
  const studioAuthored = sanity.put(series.raw)
  const plan = await planImport(pkg, options)
  assert.match(plan.blocked.join('\n'), /gh-test-series-2098-05: already exists in staging and was not created by this package/)
  await assert.rejects(applyImport(pkg, plan.digest.slice(0, 12), options), /Plan is blocked/)
  assert.equal(sanity.docs.has(receiptId(pkg.packageId)), false)
  assert.match((await planRemoval(pkg, options)).blocked.join(''), /no import receipt/)
  assert.equal(sanity.docs.get(studioAuthored._id)!._rev, studioAuthored._rev)
})

test('a second package with the same documents cannot take ownership from the first', async () => {
  const sanity = new FakeSanity()
  const first = await packageFrom()
  await importInto(sanity, first)
  const options = { env, fetchImpl: sanity.fetch }

  const second = await packageFrom(makeDocuments(), 'gh-test-2098-05-copy')
  const plan = await planImport(second, options)
  assert.equal(plan.actions.every(action => action.kind === 'blocked'), true)
  await assert.rejects(applyImport(second, plan.digest.slice(0, 12), options), /Plan is blocked/)
  assert.equal(sanity.docs.has(receiptId(second.packageId)), false)
  assert.match((await planRemoval(second, options)).blocked.join(''), /no import receipt/)
  assert.equal((await planRemoval(first, options)).remove.length, 28)
})

test('a corrected package cannot silently drop documents it imported', async () => {
  const sanity = new FakeSanity()
  const pkg = await packageFrom()
  await importInto(sanity, pkg)
  const receiptRev = sanity.docs.get(receiptId(pkg.packageId))!._rev
  const options = { env, fetchImpl: sanity.fetch }

  const trimmed = await packageFrom(makeDocuments().filter(document => (document as { _type: string })._type !== 'newsArticle'))
  const plan = await planImport(trimmed, options)
  assert.match(plan.blocked.join('\n'), /news-preview-2098-05 was imported by this package but is missing from it/)
  await assert.rejects(applyImport(trimmed, plan.digest.slice(0, 12), options), /Plan is blocked/)
  assert.equal(sanity.docs.get(receiptId(pkg.packageId))!._rev, receiptRev)
  assert.equal((await planRemoval(pkg, options)).remove.length, 28)
})
