import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { SYNTHETIC_SERIES_ID } from '../../src/gateway/fixtures/stagingAcceptanceFixtures.ts'
import { sha256 } from '../../scripts/contentImport/packageFiles.ts'
import { planImport } from '../../scripts/contentImport/plan.ts'
import type { PassedPlanImportResult } from '../../scripts/contentImport/plan.ts'
import { PINNED_WEBP_SOURCE_METADATA } from '../../scripts/contentImport/sourceProof.ts'
import {
  computePlanDigest,
  computeSafeCleanupOrder,
  planAndVerifyOfflineCleanup,
  REQUIRED_RESERVED_POSITIVE_CONTROLS,
  runOfflineServicePreflight,
  runOfflineStrictCreateAndReadback,
} from '../../scripts/contentImport/serviceLifecycle.ts'
import type {
  CleanupAuthorization,
  CreateAuthorization,
  InboundReferenceRecord,
  RawDocumentRecord,
  StagingTransport,
} from '../../scripts/contentImport/serviceLifecycle.ts'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==', 'base64')
const assetId = `image-${createHash('sha1').update(png).digest('hex')}-1x1-png`
const ref = (_ref: string, weak = true) => ({ _type: 'reference', _ref, ...(weak ? { _weak: true } : {}) })
const slug = (current: string) => ({ _type: 'slug', current })

async function makePassedPlan(
  t: TestContext,
  options: { strongCycle?: boolean } = {},
): Promise<{
  planResult: PassedPlanImportResult
  rawDocuments: Record<string, unknown>[]
}> {
  const dir = await mkdtemp(join(tmpdir(), 'quartz-lifecycle-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const linkWeak = !options.strongCycle
  const rawDocuments: Record<string, unknown>[] = [
    {
      _id: 'news-preview-2026-12',
      _type: 'newsArticle',
      title: 'Synthetic QA preview',
      slug: slug('qa-lifecycle-preview'),
      summary: 'Synthetic summary.',
      category: 'monthlyPreview',
      publishOnDate: '2026-11-28',
      body: [{
        _key: 'p1',
        _type: 'block',
        style: 'normal',
        markDefs: [],
        children: [{ _key: 's1', _type: 'span', text: 'Synthetic body.', marks: [] }],
      }],
      coverImage: { _type: 'image', asset: ref(assetId), alt: 'Synthetic pixel' },
      relatedMonth: ref('month-2026-12', linkWeak),
    },
    {
      _id: 'qa-lifecycle-challenge',
      _type: 'challenge',
      title: 'Synthetic QA Challenge',
      slug: slug('qa-lifecycle-challenge'),
      challengeType: 'teaching',
      primaryScripture: {
        _type: 'scriptureReference',
        reference: 'Psalm 19:1',
        translation: 'Not configured',
        textStatus: 'referenceOnly',
        practiceStatus: 'notConfigured',
      },
      screens: [{
        _key: 's1',
        _type: 'challengeScreen',
        blocks: [{ _key: 'b1', _type: 'statementBlock', text: 'Synthetic teaching.', label: 'Synthetic QA' }],
      }],
    },
    {
      _id: 'month-2026-12',
      _type: 'monthlyPublication',
      yearMonth: '2026-12',
      year: 2026,
      month: 12,
      title: 'Synthetic December 2026',
      publicationStatus: 'held',
      previewNews: ref('news-preview-2026-12', linkWeak),
      slots: [{
        _key: 'day-01',
        _type: 'monthlyCalendarSlot',
        date: '2026-12-01',
        dayOfMonth: 1,
        slotStatus: 'scheduled',
        challenge: ref('qa-lifecycle-challenge', false),
      }],
    },
  ]
  const payloadBytes = Buffer.from(JSON.stringify(rawDocuments))
  const manifest = {
    version: 1,
    target: { projectId: '80016lrq', dataset: 'staging' },
    packageId: 'quartz-lifecycle-qa',
    provenance: { testOnly: true, source: 'Generated lifecycle test double fixture' },
    payload: { path: 'payload.json', format: 'json', sha256: sha256(payloadBytes) },
    documents: [
      { id: 'news-preview-2026-12', type: 'newsArticle', intendedMonth: '2026-12', slotDates: [], references: ['month-2026-12'] },
      { id: 'qa-lifecycle-challenge', type: 'challenge', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [] },
      { id: 'month-2026-12', type: 'monthlyPublication', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: ['qa-lifecycle-challenge', 'news-preview-2026-12'] },
    ],
    assets: [{
      id: assetId,
      path: 'pixel.png',
      sha256: sha256(png),
      rights: { attribution: 'Test fixture', basis: 'Synthetic pixel', scope: 'private-staging-test' },
    }],
    conflictPolicy: 'create-only',
    cleanup: {
      owner: 'test-operator',
      documentIds: ['news-preview-2026-12', 'qa-lifecycle-challenge', 'month-2026-12'],
      assets: 'retain',
    },
  }
  await writeFile(join(dir, 'pixel.png'), png)
  await writeFile(join(dir, 'payload.json'), payloadBytes)
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  const planResult = await planImport(dir)
  assert.equal(planResult.packageValidation, 'passed', JSON.stringify(planResult.issues))
  if (planResult.packageValidation !== 'passed') throw new Error('expected valid plan')
  return { planResult, rawDocuments }
}

function makeInMemoryTransport(options: {
  initialDocs?: RawDocumentRecord[]
  existingAssetIds?: string[]
  inboundRefs?: InboundReferenceRecord[]
  revisionGuardSupported?: boolean
  supportsAtomicGuardedDelete?: boolean
  createMode?: 'normal' | 'conflict' | 'ambiguous-absent' | 'ambiguous-with-receipt' | 'ambiguous-no-receipt' | 'ambiguous-partial'
} = {}) {
  const store = new Map<string, RawDocumentRecord>([
    [SYNTHETIC_SERIES_ID, { _id: SYNTHETIC_SERIES_ID, _rev: 'rev-reserved-1', _type: 'challengeSeries' }],
    ['month-2027-01', { _id: 'month-2027-01', _rev: 'rev-reserved-2', _type: 'monthlyPublication' }],
  ])
  for (const existingAssetId of options.existingAssetIds ?? [assetId]) {
    store.set(existingAssetId, { _id: existingAssetId, _rev: 'rev-asset-1', _type: 'sanity.imageAsset' })
  }
  for (const doc of options.initialDocs ?? []) {
    store.set(doc._id, doc)
  }
  let revCounter = 1
  const counters = { createCalls: 0, deleteCalls: 0 }

  const transport: StagingTransport = {
    mode: 'injected-test-double',
    target: { projectId: '80016lrq', dataset: 'staging' },
    perspective: 'raw',
    supportsAtomicGuardedDelete: options.supportsAtomicGuardedDelete,
    async queryRawPreflight(request) {
      const existingConflictIds = request.conflictIds.filter(id => store.has(id))
      const existingSlugMatches: { slug: string; documentId: string }[] = []
      for (const doc of store.values()) {
        const currentSlug = (doc.slug as { current?: string } | undefined)?.current
        if (currentSlug && request.slugs.includes(currentSlug)) {
          existingSlugMatches.push({ slug: currentSlug, documentId: doc._id })
        }
      }
      const existingMonthOrSlotMatches: { key: string; documentId: string }[] = []
      for (const doc of store.values()) {
        if (typeof doc.yearMonth === 'string' && request.intendedMonths.includes(doc.yearMonth)) {
          existingMonthOrSlotMatches.push({ key: doc.yearMonth, documentId: doc._id })
        }
      }
      return {
        existingConflictIds,
        existingSlugMatches,
        existingMonthOrSlotMatches,
        existingAssetIds: request.assetIds.filter(id => store.has(id)),
        reservedControlsFound: request.reservedControlIds.filter(id => store.has(id)),
      }
    },
    async strictCreateDocuments(request) {
      counters.createCalls += 1
      const mode = options.createMode ?? 'normal'
      if (mode === 'conflict') {
        return { outcome: 'conflict', conflictingIds: [String(request.mutations[0].document._id)] }
      }
      if (mode === 'ambiguous-absent') {
        return { outcome: 'ambiguous' }
      }
      const results: { id: string; rev: string }[] = []
      const toWrite = mode === 'ambiguous-partial' ? request.mutations.slice(0, 1) : request.mutations
      for (const mutation of toWrite) {
        assert.equal(mutation.action, 'create')
        const id = String(mutation.document._id)
        const rev = `rev-tx-${revCounter++}`
        store.set(id, {
          ...mutation.document,
          _id: id,
          _type: String(mutation.document._type),
          _rev: rev,
          _createdAt: '2026-12-01T12:00:00Z',
          _updatedAt: '2026-12-01T12:00:00Z',
        })
        results.push({ id, rev })
      }
      if (mode === 'ambiguous-with-receipt') {
        return { outcome: 'ambiguous', recordedReceipt: { transactionId: 'tx-recovered-1', results } }
      }
      if (mode === 'ambiguous-no-receipt' || mode === 'ambiguous-partial') {
        return { outcome: 'ambiguous' }
      }
      return { outcome: 'created', transactionId: 'tx-create-1', results }
    },
    async readbackRawDocuments(ids) {
      return ids.flatMap(id => {
        const found = store.get(id)
        return found ? [found] : []
      })
    },
    async queryInboundReferences(baseIds) {
      return (options.inboundRefs ?? []).filter(entry => baseIds.includes(entry.targetBaseId))
    },
    async deleteOwnedDocumentsGuarded(request) {
      counters.deleteCalls += 1
      assert.equal(request.retainAssets, true)
      if (options.revisionGuardSupported === false) {
        return { outcome: 'unsupported-revision-guard', revisionGuardSupported: false }
      }
      for (const guard of request.guards) {
        const existing = store.get(guard.id)
        if (!existing || existing._rev !== guard.ifRevisionId) {
          return { outcome: 'revision-conflict', revisionGuardSupported: true, conflictingIds: [guard.id] }
        }
      }
      const deletedIds: string[] = []
      for (const guard of request.guards) {
        store.delete(guard.id)
        deletedIds.push(guard.id)
      }
      return { outcome: 'deleted', revisionGuardSupported: true, transactionId: 'tx-cleanup-1', deletedIds }
    },
  }
  return { transport, store, counters }
}

test('runs full offline preflight, strict-create, raw readback and separately authorized revision-guarded cleanup with verified shared asset retention', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const { transport, store } = makeInMemoryTransport()

  assert.deepEqual([...REQUIRED_RESERVED_POSITIVE_CONTROLS].sort(), ['month-2027-01', SYNTHETIC_SERIES_ID])

  const preflight = await runOfflineServicePreflight(planResult, transport)
  assert.equal(preflight.status, 'passed')
  assert.equal(preflight.importReady, false)
  assert.equal(preflight.liveServiceInvoked, false)
  assert.deepEqual(preflight.preservedReservedIds, ['month-2027-01', SYNTHETIC_SERIES_ID])
  assert.deepEqual(preflight.existingSharedAssetIds, [assetId])
  assert.deepEqual(preflight.missingAssetIds, [])

  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }
  const createResult = await runOfflineStrictCreateAndReadback(planResult, preflight, rawDocuments, transport, createAuth)
  assert.equal(createResult.status, 'verified')
  assert.equal(createResult.outcome, 'created-and-verified')
  assert.equal(createResult.importReady, false)
  assert.equal(createResult.liveServiceInvoked, false)
  assert.ok(createResult.ownedReceipt)

  const cleanupAuth: CleanupAuthorization = {
    action: 'cleanup',
    owner: 'test-operator',
    planDigest,
    transactionId: createResult.ownedReceipt.transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
    retainAssets: true,
  }
  const cleanupResult = await planAndVerifyOfflineCleanup(
    planResult,
    createResult.ownedReceipt,
    transport,
    cleanupAuth,
  )
  assert.equal(cleanupResult.status, 'verified')
  assert.equal(cleanupResult.importReady, false)
  assert.equal(cleanupResult.liveServiceInvoked, false)
  assert.deepEqual(cleanupResult.deletedDocumentIds, planResult.plan.cleanup.documentIds)
  assert.deepEqual(cleanupResult.requestedRetainedAssetIds, [assetId])
  assert.deepEqual(cleanupResult.verifiedRetainedAssetIds, [assetId])
  assert.deepEqual(cleanupResult.preservedReservedIds, ['month-2027-01', SYNTHETIC_SERIES_ID])
  assert.equal(cleanupResult.gatewayWithdrawalCheck, 'separate-evidence-required')
  // Strong referrer month-2026-12 precedes strongly referenced qa-lifecycle-challenge
  assert.ok(cleanupResult.deletionOrder.indexOf('month-2026-12') < cleanupResult.deletionOrder.indexOf('qa-lifecycle-challenge'))
  assert.ok(store.has(assetId))
})

test('preflight holds on missing individual positive controls, wrong/duplicate controls, absent assets, and never invokes strictCreateDocuments', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }

  // 1. Missing only SYNTHETIC_SERIES_ID (month-2027-01 still present)
  const missingSeries = makeInMemoryTransport()
  missingSeries.store.delete(SYNTHETIC_SERIES_ID)
  const pfMissingSeries = await runOfflineServicePreflight(planResult, missingSeries.transport)
  assert.equal(pfMissingSeries.status, 'held')
  assert.ok(pfMissingSeries.holdReasons.includes(`positive-control-missing:${SYNTHETIC_SERIES_ID}`))
  const createBlocked1 = await runOfflineStrictCreateAndReadback(planResult, pfMissingSeries, rawDocuments, missingSeries.transport, createAuth)
  assert.equal(createBlocked1.status, 'held')
  assert.equal(missingSeries.counters.createCalls, 0)

  // 2. Missing only month-2027-01 (SYNTHETIC_SERIES_ID still present)
  const missingMonth = makeInMemoryTransport()
  missingMonth.store.delete('month-2027-01')
  const pfMissingMonth = await runOfflineServicePreflight(planResult, missingMonth.transport)
  assert.equal(pfMissingMonth.status, 'held')
  assert.ok(pfMissingMonth.holdReasons.includes('positive-control-missing:month-2027-01'))

  // 3. Wrong/unexpected and duplicate positive control responses
  const wrongControlTransport: StagingTransport = {
    ...makeInMemoryTransport().transport,
    async queryRawPreflight() {
      return {
        existingConflictIds: [],
        existingSlugMatches: [],
        existingMonthOrSlotMatches: [],
        existingAssetIds: [assetId],
        reservedControlsFound: ['month-2027-01', 'r05-3b-series'], // wrong ID
      }
    },
  }
  const pfWrong = await runOfflineServicePreflight(planResult, wrongControlTransport)
  assert.equal(pfWrong.status, 'held')
  assert.ok(pfWrong.holdReasons.includes(`positive-control-missing:${SYNTHETIC_SERIES_ID}`))
  assert.ok(pfWrong.holdReasons.includes('unexpected-positive-control:r05-3b-series'))

  const dupControlTransport: StagingTransport = {
    ...makeInMemoryTransport().transport,
    async queryRawPreflight() {
      return {
        existingConflictIds: [],
        existingSlugMatches: [],
        existingMonthOrSlotMatches: [],
        existingAssetIds: [assetId],
        reservedControlsFound: ['month-2027-01', 'month-2027-01'],
      }
    },
  }
  const pfDup = await runOfflineServicePreflight(planResult, dupControlTransport)
  assert.equal(pfDup.status, 'held')
  assert.ok(pfDup.holdReasons.includes('malformed-or-duplicate-positive-controls'))

  // 4. Absent required referenced asset holds preflight and blocks strictCreateDocuments
  const absentAsset = makeInMemoryTransport({ existingAssetIds: [] })
  const pfAbsentAsset = await runOfflineServicePreflight(planResult, absentAsset.transport)
  assert.equal(pfAbsentAsset.status, 'held')
  assert.deepEqual(pfAbsentAsset.missingAssetIds, [assetId])
  assert.ok(pfAbsentAsset.holdReasons.includes(`missing-required-assets:${assetId}`))
  const createBlockedAsset = await runOfflineStrictCreateAndReadback(planResult, pfAbsentAsset, rawDocuments, absentAsset.transport, createAuth)
  assert.equal(createBlockedAsset.status, 'held')
  assert.equal(absentAsset.counters.createCalls, 0)
})

test('fails closed on production target and raw ID/slug/month collisions', async t => {
  const { planResult } = await makePassedPlan(t)

  const prodTransport: StagingTransport = {
    ...makeInMemoryTransport().transport,
    target: { projectId: '80016lrq', dataset: 'production' },
  }
  const prodPreflight = await runOfflineServicePreflight(planResult, prodTransport)
  assert.equal(prodPreflight.status, 'held')
  assert.ok(prodPreflight.holdReasons.some(reason => reason.includes('pinned staging')))

  const colliding = makeInMemoryTransport({
    initialDocs: [
      { _id: 'drafts.qa-lifecycle-challenge', _rev: 'rev-existing', _type: 'challenge' },
      { _id: 'other-doc', _rev: 'rev-slug', _type: 'newsArticle', slug: { current: 'qa-lifecycle-preview' } },
      { _id: 'month-2026-12', _rev: 'rev-month', _type: 'monthlyPublication', yearMonth: '2026-12' },
    ],
  })
  const collisionPreflight = await runOfflineServicePreflight(planResult, colliding.transport)
  assert.equal(collisionPreflight.status, 'held')
  assert.ok(collisionPreflight.holdReasons.includes('id-collision'))
  assert.ok(collisionPreflight.holdReasons.includes('slug-collision'))
  assert.ok(collisionPreflight.holdReasons.includes('month-or-slot-collision'))
})

test('handles valid ambiguous create controls and rejects malformed, unexpected, contradictory, or failing readback/receipts without granting retry', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }

  // 1. Confirmed empty readback with no receipt => retry-safe
  const absentDouble = makeInMemoryTransport({ createMode: 'ambiguous-absent' })
  const pf1 = await runOfflineServicePreflight(planResult, absentDouble.transport)
  const res1 = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, absentDouble.transport, createAuth)
  assert.equal(res1.status, 'retry-safe')
  assert.equal(res1.outcome, 'absent-after-ambiguous')

  // 2. Exact match + trustworthy receipt => verified
  const recoveredDouble = makeInMemoryTransport({ createMode: 'ambiguous-with-receipt' })
  const pf2 = await runOfflineServicePreflight(planResult, recoveredDouble.transport)
  const res2 = await runOfflineStrictCreateAndReadback(planResult, pf2, rawDocuments, recoveredDouble.transport, createAuth)
  assert.equal(res2.status, 'verified')
  assert.equal(res2.outcome, 'recovered-with-receipt')

  // 3. Malformed-only readback `[{}]` after ambiguous create => held (NEVER retry-safe)
  const malformedOnlyTransport: StagingTransport = {
    ...makeInMemoryTransport({ createMode: 'ambiguous-absent' }).transport,
    async readbackRawDocuments() {
      return [{} as RawDocumentRecord]
    },
  }
  const resMalformedOnly = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, malformedOnlyTransport, createAuth)
  assert.equal(resMalformedOnly.status, 'held')
  assert.ok(resMalformedOnly.holdReasons.includes('malformed-readback-record'))

  // 4. Mixed readback (valid + unexpected out-of-scope ID) => held
  const unexpectedIdTransport: StagingTransport = {
    ...makeInMemoryTransport({ createMode: 'ambiguous-with-receipt' }).transport,
    async readbackRawDocuments(ids) {
      const base = await recoveredDouble.transport.readbackRawDocuments(ids)
      return [...base, { _id: 'unrelated-doc', _rev: 'rev-x', _type: 'challenge' }]
    },
  }
  const resUnexpected = await runOfflineStrictCreateAndReadback(planResult, pf2, rawDocuments, unexpectedIdTransport, createAuth)
  assert.equal(resUnexpected.status, 'held')
  assert.ok(resUnexpected.holdReasons.includes('unexpected-readback-id:unrelated-doc'))

  // 5. Contradictory receipt (claims docs created) + confirmed empty readback => held (NEVER retry-safe)
  const contradictoryTransport: StagingTransport = {
    ...makeInMemoryTransport().transport,
    async strictCreateDocuments() {
      return {
        outcome: 'ambiguous',
        recordedReceipt: {
          transactionId: 'tx-claimed',
          results: planResult.plan.documents.map((doc, idx) => ({ id: doc.id, rev: `rev-${idx}` })),
        },
      }
    },
    async readbackRawDocuments() {
      return []
    },
  }
  const resContradictory = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, contradictoryTransport, createAuth)
  assert.equal(resContradictory.status, 'held')
  assert.ok(resContradictory.holdReasons.includes('contradictory-receipt-and-empty-readback'))

  // 6. Malformed receipt structure => controlled hold (no uncaught exception)
  const badReceiptTransport: StagingTransport = {
    ...makeInMemoryTransport({ createMode: 'ambiguous-no-receipt' }).transport,
    async strictCreateDocuments(req) {
      await makeInMemoryTransport({ createMode: 'ambiguous-no-receipt' }).transport.strictCreateDocuments(req)
      return {
        outcome: 'ambiguous',
        recordedReceipt: { transactionId: 123, results: null } as unknown as { transactionId: string; results: [] },
      }
    },
    async readbackRawDocuments(ids) {
      return recoveredDouble.transport.readbackRawDocuments(ids)
    },
  }
  const resBadReceipt = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, badReceiptTransport, createAuth)
  assert.equal(resBadReceipt.status, 'held')
  assert.ok(resBadReceipt.holdReasons.includes('malformed-recorded-receipt'))

  // 7. Readback transport throws error => controlled hold (NEVER retry-safe)
  const throwingReadbackTransport: StagingTransport = {
    ...makeInMemoryTransport({ createMode: 'ambiguous-absent' }).transport,
    async readbackRawDocuments() {
      throw new Error('simulated upstream timeout')
    },
  }
  const resReadFailure = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, throwingReadbackTransport, createAuth)
  assert.equal(resReadFailure.status, 'held')
  assert.ok(resReadFailure.holdReasons.includes('readback-transport-failed'))
})

test('cleanup holds without deleting on missing pre-cleanup controls/assets, rejects bad receipts, detects deleted retained assets, rejects malformed post-readback, and gates strong-reference cycles', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }

  // 1. Missing pre-cleanup reserved control => held, deleteOwnedDocumentsGuarded NEVER invoked
  const preMissingControl = makeInMemoryTransport()
  const pf1 = await runOfflineServicePreflight(planResult, preMissingControl.transport)
  const cr1 = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, preMissingControl.transport, createAuth)
  assert.ok(cr1.ownedReceipt)
  preMissingControl.store.delete(SYNTHETIC_SERIES_ID)
  const cleanupAuth1: CleanupAuthorization = {
    action: 'cleanup',
    owner: 'test-operator',
    planDigest,
    transactionId: cr1.ownedReceipt.transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
    retainAssets: true,
  }
  const clPreMissing = await planAndVerifyOfflineCleanup(planResult, cr1.ownedReceipt, preMissingControl.transport, cleanupAuth1)
  assert.equal(clPreMissing.status, 'held')
  assert.ok(clPreMissing.holdReasons.includes(`pre-cleanup-reserved-control-missing:${SYNTHETIC_SERIES_ID}`))
  assert.equal(preMissingControl.counters.deleteCalls, 0)

  // 2. Extra ID in deletion receipt => held
  const extraReceiptDouble = makeInMemoryTransport()
  const pf2 = await runOfflineServicePreflight(planResult, extraReceiptDouble.transport)
  const cr2 = await runOfflineStrictCreateAndReadback(planResult, pf2, rawDocuments, extraReceiptDouble.transport, createAuth)
  assert.ok(cr2.ownedReceipt)
  const extraReceiptTransport: StagingTransport = {
    ...extraReceiptDouble.transport,
    async deleteOwnedDocumentsGuarded(request) {
      const res = await extraReceiptDouble.transport.deleteOwnedDocumentsGuarded(request)
      if (res.outcome === 'deleted') {
        return { ...res, deletedIds: [...res.deletedIds, 'unrelated-extra-doc'] }
      }
      return res
    },
  }
  const clExtra = await planAndVerifyOfflineCleanup(planResult, cr2.ownedReceipt, extraReceiptTransport, {
    ...cleanupAuth1,
    transactionId: cr2.ownedReceipt.transactionId,
  })
  assert.equal(clExtra.status, 'held')
  assert.ok(clExtra.holdReasons.includes('cleanup-receipt-deleted-ids-mismatch'))

  // 3. Transport removes shared asset during cleanup => held, verifiedRetainedAssetIds empty
  const assetDeletedDouble = makeInMemoryTransport()
  const pf3 = await runOfflineServicePreflight(planResult, assetDeletedDouble.transport)
  const cr3 = await runOfflineStrictCreateAndReadback(planResult, pf3, rawDocuments, assetDeletedDouble.transport, createAuth)
  assert.ok(cr3.ownedReceipt)
  const assetDeletingTransport: StagingTransport = {
    ...assetDeletedDouble.transport,
    async deleteOwnedDocumentsGuarded(request) {
      const res = await assetDeletedDouble.transport.deleteOwnedDocumentsGuarded(request)
      assetDeletedDouble.store.delete(assetId)
      return res
    },
  }
  const clAssetLost = await planAndVerifyOfflineCleanup(planResult, cr3.ownedReceipt, assetDeletingTransport, {
    ...cleanupAuth1,
    transactionId: cr3.ownedReceipt.transactionId,
  })
  assert.equal(clAssetLost.status, 'held')
  assert.ok(clAssetLost.holdReasons.includes(`retained-asset-missing:${assetId}`))
  assert.deepEqual(clAssetLost.requestedRetainedAssetIds, [assetId])
  assert.deepEqual(clAssetLost.verifiedRetainedAssetIds, [])

  // 4. Malformed post-cleanup readback => held
  const badPostDouble = makeInMemoryTransport()
  const pf4 = await runOfflineServicePreflight(planResult, badPostDouble.transport)
  const cr4 = await runOfflineStrictCreateAndReadback(planResult, pf4, rawDocuments, badPostDouble.transport, createAuth)
  assert.ok(cr4.ownedReceipt)
  let readbackCount = 0
  const badPostTransport: StagingTransport = {
    ...badPostDouble.transport,
    async readbackRawDocuments(ids) {
      readbackCount += 1
      if (readbackCount >= 3) return [{} as RawDocumentRecord]
      return badPostDouble.transport.readbackRawDocuments(ids)
    },
  }
  const clBadPost = await planAndVerifyOfflineCleanup(planResult, cr4.ownedReceipt, badPostTransport, {
    ...cleanupAuth1,
    transactionId: cr4.ownedReceipt.transactionId,
  })
  assert.equal(clBadPost.status, 'held')
  assert.ok(clBadPost.holdReasons.includes('post-cleanup-malformed-readback-record'))

  // 5. External inbound reference + revision mismatch + unsupported revision guard
  const extRefDouble = makeInMemoryTransport({
    inboundRefs: [{ targetBaseId: 'qa-lifecycle-challenge', referencingId: 'external-month-2027-02', perspective: 'published' }],
  })
  const pf5 = await runOfflineServicePreflight(planResult, extRefDouble.transport)
  const cr5 = await runOfflineStrictCreateAndReadback(planResult, pf5, rawDocuments, extRefDouble.transport, createAuth)
  assert.ok(cr5.ownedReceipt)
  const clExtRef = await planAndVerifyOfflineCleanup(planResult, cr5.ownedReceipt, extRefDouble.transport, {
    ...cleanupAuth1,
    transactionId: cr5.ownedReceipt.transactionId,
  })
  assert.equal(clExtRef.status, 'held')
  assert.ok(clExtRef.holdReasons.some(reason => reason.startsWith('external-inbound-reference:')))
  assert.equal(extRefDouble.counters.deleteCalls, 0)

  // 6. Strong-reference cycle holds unless transport explicitly supports atomic guarded delete
  const { planResult: cyclePlan, rawDocuments: cycleRaw } = await makePassedPlan(t, { strongCycle: true })
  const cycleOrder = computeSafeCleanupOrder(cyclePlan)
  assert.equal(cycleOrder.hasStrongCycle, true)
  assert.deepEqual([...cycleOrder.cycleDocumentIds].sort(), ['month-2026-12', 'news-preview-2026-12', 'qa-lifecycle-challenge'])

  const cycleDigest = computePlanDigest(cyclePlan)
  const cycleCreateAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest: cycleDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: cyclePlan.plan.cleanup.documentIds,
  }
  const nonAtomicDouble = makeInMemoryTransport({ supportsAtomicGuardedDelete: false })
  const pfCycle = await runOfflineServicePreflight(cyclePlan, nonAtomicDouble.transport)
  const crCycle = await runOfflineStrictCreateAndReadback(cyclePlan, pfCycle, cycleRaw, nonAtomicDouble.transport, cycleCreateAuth)
  assert.ok(crCycle.ownedReceipt)
  const cycleCleanupAuth: CleanupAuthorization = {
    action: 'cleanup',
    owner: 'test-operator',
    planDigest: cycleDigest,
    transactionId: crCycle.ownedReceipt.transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: cyclePlan.plan.cleanup.documentIds,
    retainAssets: true,
  }
  const clCycleHeld = await planAndVerifyOfflineCleanup(cyclePlan, crCycle.ownedReceipt, nonAtomicDouble.transport, cycleCleanupAuth)
  assert.equal(clCycleHeld.status, 'held')
  assert.ok(clCycleHeld.holdReasons.some(reason => reason.startsWith('strong-reference-cycle-requires-atomic-delete:')))
  assert.equal(nonAtomicDouble.counters.deleteCalls, 0)

  const atomicDouble = makeInMemoryTransport({ supportsAtomicGuardedDelete: true })
  const pfAtomic = await runOfflineServicePreflight(cyclePlan, atomicDouble.transport)
  const crAtomic = await runOfflineStrictCreateAndReadback(cyclePlan, pfAtomic, cycleRaw, atomicDouble.transport, cycleCreateAuth)
  assert.ok(crAtomic.ownedReceipt)
  const clCycleAtomic = await planAndVerifyOfflineCleanup(cyclePlan, crAtomic.ownedReceipt, atomicDouble.transport, {
    ...cycleCleanupAuth,
    transactionId: crAtomic.ownedReceipt.transactionId,
  })
  assert.equal(clCycleAtomic.status, 'verified')
})

test('retains ambiguous exact-without-receipt, partial-write, cleanup revision-mismatch, and unsupported-revision-guard regressions', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }

  // 1. Ambiguous exact docs present WITHOUT receipt => held (unprovable ownership)
  const noReceiptDouble = makeInMemoryTransport({ createMode: 'ambiguous-no-receipt' })
  const pfNoReceipt = await runOfflineServicePreflight(planResult, noReceiptDouble.transport)
  const crNoReceipt = await runOfflineStrictCreateAndReadback(planResult, pfNoReceipt, rawDocuments, noReceiptDouble.transport, createAuth)
  assert.equal(crNoReceipt.status, 'held')
  assert.equal(crNoReceipt.outcome, 'ambiguous-hold-for-investigation')
  assert.ok(crNoReceipt.holdReasons.includes('unprovable-ownership-without-receipt'))

  // 2. Ambiguous partial write => held for investigation
  const partialDouble = makeInMemoryTransport({ createMode: 'ambiguous-partial' })
  const pfPartial = await runOfflineServicePreflight(planResult, partialDouble.transport)
  const crPartial = await runOfflineStrictCreateAndReadback(planResult, pfPartial, rawDocuments, partialDouble.transport, createAuth)
  assert.equal(crPartial.status, 'held')
  assert.equal(crPartial.outcome, 'ambiguous-hold-for-investigation')

  // 3. Cleanup revision mismatch (external edit after receipt) => held without invoking delete
  const revMismatchDouble = makeInMemoryTransport()
  const pfRev = await runOfflineServicePreflight(planResult, revMismatchDouble.transport)
  const crRev = await runOfflineStrictCreateAndReadback(planResult, pfRev, rawDocuments, revMismatchDouble.transport, createAuth)
  assert.ok(crRev.ownedReceipt)
  const existing = revMismatchDouble.store.get('qa-lifecycle-challenge')!
  revMismatchDouble.store.set('qa-lifecycle-challenge', { ...existing, _rev: 'rev-external-edit' })
  const clRev = await planAndVerifyOfflineCleanup(planResult, crRev.ownedReceipt, revMismatchDouble.transport, {
    action: 'cleanup',
    owner: 'test-operator',
    planDigest,
    transactionId: crRev.ownedReceipt.transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
    retainAssets: true,
  })
  assert.equal(clRev.status, 'held')
  assert.ok(clRev.holdReasons.includes('revision-mismatch:qa-lifecycle-challenge'))
  assert.equal(revMismatchDouble.counters.deleteCalls, 0)

  // 4. Cleanup unsupported revision guard (boolean false) => held
  const noGuardDouble = makeInMemoryTransport({ revisionGuardSupported: false })
  const pfGuard = await runOfflineServicePreflight(planResult, noGuardDouble.transport)
  const crGuard = await runOfflineStrictCreateAndReadback(planResult, pfGuard, rawDocuments, noGuardDouble.transport, createAuth)
  assert.ok(crGuard.ownedReceipt)
  const clNoGuard = await planAndVerifyOfflineCleanup(planResult, crGuard.ownedReceipt, noGuardDouble.transport, {
    action: 'cleanup',
    owner: 'test-operator',
    planDigest,
    transactionId: crGuard.ownedReceipt.transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
    retainAssets: true,
  })
  assert.equal(clNoGuard.status, 'held')
  assert.ok(clNoGuard.holdReasons.includes('revision-guard-unsupported'))
})

test('rejects malformed expected-ID pre/post preservation records, wrong asset/fixture types, altered preservation records, and truthy non-boolean revisionGuardSupported', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }
  const makeCleanupAuth = (transactionId: string): CleanupAuthorization => ({
    action: 'cleanup',
    owner: 'test-operator',
    planDigest,
    transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
    retainAssets: true,
  })

  // 1. Pre-cleanup malformed expected-ID record (missing _rev) => held, delete NOT invoked
  const preMissingRev = makeInMemoryTransport()
  const pf1 = await runOfflineServicePreflight(planResult, preMissingRev.transport)
  const cr1 = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, preMissingRev.transport, createAuth)
  assert.ok(cr1.ownedReceipt)
  preMissingRev.store.set(assetId, { _id: assetId, _type: 'sanity.imageAsset' } as RawDocumentRecord)
  const cl1 = await planAndVerifyOfflineCleanup(planResult, cr1.ownedReceipt, preMissingRev.transport, makeCleanupAuth(cr1.ownedReceipt.transactionId))
  assert.equal(cl1.status, 'held')
  assert.ok(cl1.holdReasons.includes('pre-cleanup-malformed-readback-record'))
  assert.equal(preMissingRev.counters.deleteCalls, 0)

  // 2. Pre-cleanup wrong asset type and wrong reserved fixture type => held, delete NOT invoked
  const preWrongType = makeInMemoryTransport()
  const pf2 = await runOfflineServicePreflight(planResult, preWrongType.transport)
  const cr2 = await runOfflineStrictCreateAndReadback(planResult, pf2, rawDocuments, preWrongType.transport, createAuth)
  assert.ok(cr2.ownedReceipt)
  preWrongType.store.set(assetId, { _id: assetId, _rev: 'rev-a', _type: 'challenge' })
  preWrongType.store.set(SYNTHETIC_SERIES_ID, { _id: SYNTHETIC_SERIES_ID, _rev: 'rev-s', _type: 'newsArticle' })
  const cl2 = await planAndVerifyOfflineCleanup(planResult, cr2.ownedReceipt, preWrongType.transport, makeCleanupAuth(cr2.ownedReceipt.transactionId))
  assert.equal(cl2.status, 'held')
  assert.ok(cl2.holdReasons.includes(`pre-cleanup-shared-asset-type-mismatch:${assetId}`))
  assert.ok(cl2.holdReasons.includes(`pre-cleanup-reserved-control-type-mismatch:${SYNTHETIC_SERIES_ID}`))
  assert.equal(preWrongType.counters.deleteCalls, 0)

  // 3. Post-cleanup malformed expected-ID record (missing _rev) => held, NOT verified
  const postMissingRev = makeInMemoryTransport()
  const pf3 = await runOfflineServicePreflight(planResult, postMissingRev.transport)
  const cr3 = await runOfflineStrictCreateAndReadback(planResult, pf3, rawDocuments, postMissingRev.transport, createAuth)
  assert.ok(cr3.ownedReceipt)
  const postMissingRevTransport: StagingTransport = {
    ...postMissingRev.transport,
    async deleteOwnedDocumentsGuarded(request) {
      const res = await postMissingRev.transport.deleteOwnedDocumentsGuarded(request)
      postMissingRev.store.set(assetId, { _id: assetId, _type: 'sanity.imageAsset' } as RawDocumentRecord)
      return res
    },
  }
  const cl3 = await planAndVerifyOfflineCleanup(planResult, cr3.ownedReceipt, postMissingRevTransport, makeCleanupAuth(cr3.ownedReceipt.transactionId))
  assert.equal(cl3.status, 'held')
  assert.ok(cl3.holdReasons.includes('post-cleanup-malformed-readback-record'))

  // 4. Post-cleanup wrong asset type AND altered reserved fixture revision => held, NOT verified
  const postAltered = makeInMemoryTransport()
  const pf4 = await runOfflineServicePreflight(planResult, postAltered.transport)
  const cr4 = await runOfflineStrictCreateAndReadback(planResult, pf4, rawDocuments, postAltered.transport, createAuth)
  assert.ok(cr4.ownedReceipt)
  const postAlteredTransport: StagingTransport = {
    ...postAltered.transport,
    async deleteOwnedDocumentsGuarded(request) {
      const res = await postAltered.transport.deleteOwnedDocumentsGuarded(request)
      postAltered.store.set(assetId, { _id: assetId, _rev: 'rev-asset-1', _type: 'challenge' })
      postAltered.store.set('month-2027-01', { _id: 'month-2027-01', _rev: 'rev-replaced', _type: 'monthlyPublication' })
      return res
    },
  }
  const cl4 = await planAndVerifyOfflineCleanup(planResult, cr4.ownedReceipt, postAlteredTransport, makeCleanupAuth(cr4.ownedReceipt.transactionId))
  assert.equal(cl4.status, 'held')
  assert.ok(cl4.holdReasons.includes(`retained-asset-type-mismatch:${assetId}`))
  assert.ok(cl4.holdReasons.includes('reserved-fixture-changed:month-2027-01'))
  assert.deepEqual(cl4.verifiedRetainedAssetIds, [])
  assert.deepEqual(cl4.preservedReservedIds, [SYNTHETIC_SERIES_ID])

  // 5. Truthy non-boolean revisionGuardSupported ('false') => held, NOT verified
  const truthyGuardDouble = makeInMemoryTransport()
  const pf5 = await runOfflineServicePreflight(planResult, truthyGuardDouble.transport)
  const cr5 = await runOfflineStrictCreateAndReadback(planResult, pf5, rawDocuments, truthyGuardDouble.transport, createAuth)
  assert.ok(cr5.ownedReceipt)
  const truthyGuardTransport: StagingTransport = {
    ...truthyGuardDouble.transport,
    async deleteOwnedDocumentsGuarded(request) {
      const res = await truthyGuardDouble.transport.deleteOwnedDocumentsGuarded(request)
      return { ...res, revisionGuardSupported: 'false' as unknown as true }
    },
  }
  const cl5 = await planAndVerifyOfflineCleanup(planResult, cr5.ownedReceipt, truthyGuardTransport, makeCleanupAuth(cr5.ownedReceipt.transactionId))
  assert.equal(cl5.status, 'held')
  assert.ok(cl5.holdReasons.includes('revision-guard-unsupported'))
})

test('v2 reference-only tranche completes offline lifecycle while embedded WEBP tranche holds at preflight and create without invoking transport', async t => {
  async function buildV2LifecycleTranche(embeddedWebp: boolean) {
    const dir = await mkdtemp(join(tmpdir(), 'quartz-v2-lifecycle-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const challengeId = 'qa-v2-lc-challenge'
    const monthId = 'month-2026-12'
    const rawDocuments: Record<string, unknown>[] = [
      {
        _id: challengeId,
        _type: 'challenge',
        title: 'Synthetic v2 Lifecycle Challenge',
        slug: slug('qa-v2-lc-challenge'),
        challengeType: 'teaching',
        releasePolicy: 'monthly',
        primaryScripture: embeddedWebp
          ? {
              _type: 'scriptureReference',
              reference: 'Psalm 19:1',
              translation: 'WEBP',
              textStatus: 'provided',
              passage: 'Synthetic placeholder awaiting #514 verifier.',
              usageRightsConfirmed: true,
              practiceStatus: 'notConfigured',
            }
          : {
              _type: 'scriptureReference',
              reference: 'Psalm 19:1',
              translation: 'Not configured',
              textStatus: 'referenceOnly',
              practiceStatus: 'notConfigured',
            },
        screens: [{
          _key: 'screen-1',
          _type: 'challengeScreen',
          blocks: [{ _key: 'stmt-1', _type: 'statementBlock', text: 'Synthetic v2 teaching.' }],
        }],
      },
      {
        _id: monthId,
        _type: 'monthlyPublication',
        yearMonth: '2026-12',
        year: 2026,
        month: 12,
        title: 'Synthetic v2 Lifecycle Month',
        releaseContractVersion: 2,
        availableAt: '2026-12-01T05:00:00Z',
        publicationStatus: 'scheduled',
        coverImage: { _type: 'image', asset: ref(assetId), alt: 'Synthetic pixel' },
        introduction: {
          _type: 'monthlyIntroduction',
          previewScreens: [{
            _key: 'preview-1',
            _type: 'introductionScreen',
            blocks: [{ _key: 'p-stmt', _type: 'statementBlock', text: 'Synthetic preview.' }],
          }],
          welcomeScreen: {
            _key: 'welcome-1',
            _type: 'introductionScreen',
            blocks: [{ _key: 'w-stmt', _type: 'statementBlock', text: 'Synthetic welcome.' }],
          },
        },
        slots: [
          {
            _key: 'day-01',
            _type: 'monthlyCalendarSlot',
            date: '2026-12-01',
            dayOfMonth: 1,
            slotStatus: 'scheduled',
            challenge: ref(challengeId),
          },
          {
            _key: 'day-02',
            _type: 'monthlyCalendarSlot',
            date: '2026-12-02',
            dayOfMonth: 2,
            slotStatus: 'break',
          },
        ],
      },
    ]
    const payloadBytes = Buffer.from(JSON.stringify(rawDocuments))
    const manifest: Record<string, unknown> = {
      version: 2,
      target: { projectId: '80016lrq', dataset: 'staging' },
      packageId: embeddedWebp ? 'quartz-v2-lc-webp' : 'quartz-v2-lc-refonly',
      provenance: { testOnly: true, source: 'Generated offline v2 lifecycle fixture' },
      payload: { path: 'payload.json', format: 'json', sha256: sha256(payloadBytes) },
      documents: [
        { id: challengeId, type: 'challenge', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [] },
        { id: monthId, type: 'monthlyPublication', intendedMonth: '2026-12', slotDates: ['2026-12-01', '2026-12-02'], references: [challengeId] },
      ],
      assets: [{
        id: assetId,
        path: 'pixel.png',
        sha256: sha256(png),
        rights: { attribution: 'Test fixture', basis: 'Synthetic pixel', scope: 'private-staging-test' },
      }],
      conflictPolicy: 'create-only',
      cleanup: { owner: 'v2-operator', documentIds: [challengeId, monthId], assets: 'retain' },
    }
    if (embeddedWebp) {
      manifest.scriptureSource = {
        translation: 'WEBP',
        editionId: 'engwebp',
        artifactFormat: 'usfm-zip',
        artifactSha256: PINNED_WEBP_SOURCE_METADATA.artifacts['usfm-zip'].sha256,
      }
    }
    await writeFile(join(dir, 'pixel.png'), png)
    await writeFile(join(dir, 'payload.json'), payloadBytes)
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
    const planResult = await planImport(dir)
    assert.equal(planResult.packageValidation, 'passed', JSON.stringify(planResult.issues))
    return { planResult: planResult as PassedPlanImportResult, rawDocuments }
  }

  // 1. Reference-only v2 tranche completes full offline lifecycle
  const refOnly = await buildV2LifecycleTranche(false)
  const mem = makeInMemoryTransport()
  const pf = await runOfflineServicePreflight(refOnly.planResult, mem.transport)
  assert.equal(pf.status, 'passed', JSON.stringify(pf.holdReasons))
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'v2-operator',
    planDigest: computePlanDigest(refOnly.planResult),
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: refOnly.planResult.plan.documents.map(doc => doc.id),
  }
  const cr = await runOfflineStrictCreateAndReadback(refOnly.planResult, pf, refOnly.rawDocuments, mem.transport, createAuth)
  assert.equal(cr.status, 'verified')
  assert.ok(cr.ownedReceipt)
  const cleanupAuth: CleanupAuthorization = {
    action: 'cleanup',
    owner: 'v2-operator',
    planDigest: computePlanDigest(refOnly.planResult),
    transactionId: cr.ownedReceipt.transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: refOnly.planResult.plan.documents.map(doc => doc.id),
    retainAssets: true,
  }
  const cl = await planAndVerifyOfflineCleanup(refOnly.planResult, cr.ownedReceipt, mem.transport, cleanupAuth)
  assert.equal(cl.status, 'verified')
  assert.deepEqual(cl.verifiedRetainedAssetIds, [assetId])

  // 2. Embedded WEBP v2 tranche holds fail-closed at preflight and create without invoking transport
  const webp = await buildV2LifecycleTranche(true)
  let transportInvoked = false
  const guardTransport: StagingTransport = {
    ...makeInMemoryTransport().transport,
    async queryRawPreflight() {
      transportInvoked = true
      throw new Error('should not invoke queryRawPreflight while sourceProof is held')
    },
    async strictCreateDocuments() {
      transportInvoked = true
      throw new Error('should not invoke strictCreateDocuments while sourceProof is held')
    },
  }
  const webpPf = await runOfflineServicePreflight(webp.planResult, guardTransport)
  assert.equal(webpPf.status, 'held')
  assert.ok(webpPf.holdReasons.includes('source-proof-pending-or-held'))
  assert.equal(transportInvoked, false)

  const webpCreateAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'v2-operator',
    planDigest: computePlanDigest(webp.planResult),
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: webp.planResult.plan.documents.map(doc => doc.id),
  }
  const webpCr = await runOfflineStrictCreateAndReadback(webp.planResult, webpPf, webp.rawDocuments, guardTransport, webpCreateAuth)
  assert.equal(webpCr.status, 'held')
  assert.equal(webpCr.outcome, 'authorization-or-target-rejected')
  assert.ok(webpCr.holdReasons.includes('source-proof-pending-or-held'))
  assert.equal(transportInvoked, false)
})
