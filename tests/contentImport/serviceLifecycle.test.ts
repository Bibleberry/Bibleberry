import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { sha256 } from '../../scripts/contentImport/packageFiles.ts'
import { planImport } from '../../scripts/contentImport/plan.ts'
import type { PassedPlanImportResult } from '../../scripts/contentImport/plan.ts'
import {
  computePlanDigest,
  planAndVerifyOfflineCleanup,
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
const ref = (_ref: string) => ({ _type: 'reference', _ref, _weak: true })
const slug = (current: string) => ({ _type: 'slug', current })

async function makePassedPlan(t: TestContext): Promise<{
  planResult: PassedPlanImportResult
  rawDocuments: Record<string, unknown>[]
}> {
  const dir = await mkdtemp(join(tmpdir(), 'quartz-lifecycle-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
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
      relatedMonth: ref('month-2026-12'),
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
      previewNews: ref('news-preview-2026-12'),
      slots: [{
        _key: 'day-01',
        _type: 'monthlyCalendarSlot',
        date: '2026-12-01',
        dayOfMonth: 1,
        slotStatus: 'scheduled',
        challenge: ref('qa-lifecycle-challenge'),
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
  createMode?: 'normal' | 'conflict' | 'ambiguous-absent' | 'ambiguous-with-receipt' | 'ambiguous-no-receipt' | 'ambiguous-partial'
} = {}) {
  const store = new Map<string, RawDocumentRecord>([
    ['r05-3b-series', { _id: 'r05-3b-series', _rev: 'rev-reserved-1', _type: 'challengeSeries' }],
    ['month-2027-01', { _id: 'month-2027-01', _rev: 'rev-reserved-2', _type: 'monthlyPublication' }],
  ])
  for (const doc of options.initialDocs ?? []) {
    store.set(doc._id, doc)
  }
  const retainedAssets = new Set(options.existingAssetIds ?? [assetId])
  let revCounter = 1

  const transport: StagingTransport = {
    mode: 'injected-test-double',
    target: { projectId: '80016lrq', dataset: 'staging' },
    perspective: 'raw',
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
        existingAssetIds: request.assetIds.filter(id => retainedAssets.has(id)),
        reservedControlsFound: request.reservedControlIds.filter(id => store.has(id)),
      }
    },
    async strictCreateDocuments(request) {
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
      return (options.inboundRefs ?? []).filter(ref => baseIds.includes(ref.targetBaseId))
    },
    async deleteOwnedDocumentsGuarded(request) {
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
  return { transport, store, retainedAssets }
}

test('runs full offline preflight, strict-create, raw readback and separately authorized revision-guarded cleanup with shared asset retention', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const { transport, retainedAssets } = makeInMemoryTransport()

  const preflight = await runOfflineServicePreflight(planResult, transport)
  assert.equal(preflight.status, 'passed')
  assert.equal(preflight.importReady, false)
  assert.equal(preflight.liveServiceInvoked, false)
  assert.deepEqual(preflight.preservedReservedIds, ['month-2027-01', 'r05-3b-series'])
  assert.deepEqual(preflight.existingSharedAssetIds, [assetId])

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
    preflight.preservedReservedIds,
  )
  assert.equal(cleanupResult.status, 'verified')
  assert.equal(cleanupResult.importReady, false)
  assert.equal(cleanupResult.liveServiceInvoked, false)
  assert.deepEqual(cleanupResult.deletedDocumentIds, planResult.plan.cleanup.documentIds)
  assert.deepEqual(cleanupResult.retainedAssetIds, [assetId])
  assert.deepEqual(cleanupResult.preservedReservedIds, ['month-2027-01', 'r05-3b-series'])
  assert.equal(cleanupResult.gatewayWithdrawalCheck, 'separate-evidence-required')
  assert.ok(retainedAssets.has(assetId))
})

test('fails closed on production target, missing positive controls, and raw ID/slug/month collisions', async t => {
  const { planResult } = await makePassedPlan(t)

  // Production target pin rejected
  const prodTransport: StagingTransport = {
    ...makeInMemoryTransport().transport,
    target: { projectId: '80016lrq', dataset: 'production' },
  }
  const prodPreflight = await runOfflineServicePreflight(planResult, prodTransport)
  assert.equal(prodPreflight.status, 'held')
  assert.ok(prodPreflight.holdReasons.some(reason => reason.includes('pinned staging')))

  // Missing positive control
  const noControl = makeInMemoryTransport()
  noControl.store.clear()
  const missingControlPreflight = await runOfflineServicePreflight(planResult, noControl.transport)
  assert.equal(missingControlPreflight.status, 'held')
  assert.ok(missingControlPreflight.holdReasons.includes('positive-control-missing'))

  // Draft sibling collision + slug collision + month collision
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

test('handles ambiguous create responses across absent retry-safe, receipt-recovered, unprovable ownership, and partial write holds', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }

  // 1. Ambiguous + all absent => retry-safe
  const absentDouble = makeInMemoryTransport({ createMode: 'ambiguous-absent' })
  const preflight1 = await runOfflineServicePreflight(planResult, absentDouble.transport)
  const res1 = await runOfflineStrictCreateAndReadback(planResult, preflight1, rawDocuments, absentDouble.transport, createAuth)
  assert.equal(res1.status, 'retry-safe')
  assert.equal(res1.outcome, 'absent-after-ambiguous')

  // 2. Ambiguous + exact match + trustworthy receipt => verified
  const recoveredDouble = makeInMemoryTransport({ createMode: 'ambiguous-with-receipt' })
  const preflight2 = await runOfflineServicePreflight(planResult, recoveredDouble.transport)
  const res2 = await runOfflineStrictCreateAndReadback(planResult, preflight2, rawDocuments, recoveredDouble.transport, createAuth)
  assert.equal(res2.status, 'verified')
  assert.equal(res2.outcome, 'recovered-with-receipt')
  assert.equal(res2.ownedReceipt?.transactionId, 'tx-recovered-1')

  // 3. Ambiguous + exact docs present WITHOUT receipt => held (unprovable ownership)
  const noReceiptDouble = makeInMemoryTransport({ createMode: 'ambiguous-no-receipt' })
  const preflight3 = await runOfflineServicePreflight(planResult, noReceiptDouble.transport)
  const res3 = await runOfflineStrictCreateAndReadback(planResult, preflight3, rawDocuments, noReceiptDouble.transport, createAuth)
  assert.equal(res3.status, 'held')
  assert.equal(res3.outcome, 'ambiguous-hold-for-investigation')
  assert.ok(res3.holdReasons.includes('unprovable-ownership-without-receipt'))

  // 4. Ambiguous + partial write => held for investigation
  const partialDouble = makeInMemoryTransport({ createMode: 'ambiguous-partial' })
  const preflight4 = await runOfflineServicePreflight(planResult, partialDouble.transport)
  const res4 = await runOfflineStrictCreateAndReadback(planResult, preflight4, rawDocuments, partialDouble.transport, createAuth)
  assert.equal(res4.status, 'held')
  assert.equal(res4.outcome, 'ambiguous-hold-for-investigation')
})

test('holds cleanup on external inbound references, revision mismatch, or unsupported revision guard', async t => {
  const { planResult, rawDocuments } = await makePassedPlan(t)
  const planDigest = computePlanDigest(planResult)
  const createAuth: CreateAuthorization = {
    action: 'strict-create',
    owner: 'test-operator',
    planDigest,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
  }

  // 1. External inbound reference blocks cleanup
  const extRefDouble = makeInMemoryTransport({
    inboundRefs: [{ targetBaseId: 'qa-lifecycle-challenge', referencingId: 'external-month-2027-02', perspective: 'published' }],
  })
  const pf1 = await runOfflineServicePreflight(planResult, extRefDouble.transport)
  const cr1 = await runOfflineStrictCreateAndReadback(planResult, pf1, rawDocuments, extRefDouble.transport, createAuth)
  assert.ok(cr1.ownedReceipt)
  const cleanupAuth1: CleanupAuthorization = {
    action: 'cleanup',
    owner: 'test-operator',
    planDigest,
    transactionId: cr1.ownedReceipt.transactionId,
    target: { projectId: '80016lrq', dataset: 'staging' },
    documentIds: planResult.plan.cleanup.documentIds,
    retainAssets: true,
  }
  const cl1 = await planAndVerifyOfflineCleanup(planResult, cr1.ownedReceipt, extRefDouble.transport, cleanupAuth1)
  assert.equal(cl1.status, 'held')
  assert.ok(cl1.holdReasons.some(reason => reason.startsWith('external-inbound-reference:')))

  // 2. External revision change blocks cleanup
  const revMismatchDouble = makeInMemoryTransport()
  const pf2 = await runOfflineServicePreflight(planResult, revMismatchDouble.transport)
  const cr2 = await runOfflineStrictCreateAndReadback(planResult, pf2, rawDocuments, revMismatchDouble.transport, createAuth)
  assert.ok(cr2.ownedReceipt)
  const existing = revMismatchDouble.store.get('qa-lifecycle-challenge')!
  revMismatchDouble.store.set('qa-lifecycle-challenge', { ...existing, _rev: 'rev-external-edit' })
  const cl2 = await planAndVerifyOfflineCleanup(planResult, cr2.ownedReceipt, revMismatchDouble.transport, {
    ...cleanupAuth1,
    transactionId: cr2.ownedReceipt.transactionId,
  })
  assert.equal(cl2.status, 'held')
  assert.ok(cl2.holdReasons.includes('revision-mismatch:qa-lifecycle-challenge'))

  // 3. Unsupported revision guard blocks cleanup
  const noGuardDouble = makeInMemoryTransport({ revisionGuardSupported: false })
  const pf3 = await runOfflineServicePreflight(planResult, noGuardDouble.transport)
  const cr3 = await runOfflineStrictCreateAndReadback(planResult, pf3, rawDocuments, noGuardDouble.transport, createAuth)
  assert.ok(cr3.ownedReceipt)
  const cl3 = await planAndVerifyOfflineCleanup(planResult, cr3.ownedReceipt, noGuardDouble.transport, {
    ...cleanupAuth1,
    transactionId: cr3.ownedReceipt.transactionId,
  })
  assert.equal(cl3.status, 'held')
  assert.ok(cl3.holdReasons.includes('revision-guard-unsupported'))
})
