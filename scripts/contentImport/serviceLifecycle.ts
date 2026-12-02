import { EXPECTED_DATASET, EXPECTED_PROJECT_ID, validateStagingTarget } from '../staging-fixtures.ts'
import { isPlainObject } from '../../src/gateway/projection.ts'
import { isReservedIdentity, stagingTarget, stripDraftPrefix } from './contract.ts'
import { sha256 } from './packageFiles.ts'
import { canonicalDocumentSha256, canonicalJson, PENDING_LIVE_INTERFACE } from './plan.ts'
import type { PassedPlanImportResult } from './plan.ts'

export const DEFAULT_RESERVED_POSITIVE_CONTROLS = ['r05-3b-series', 'month-2027-01'] as const

const DOCUMENTED_SERVER_FIELDS = new Set(['_rev', '_createdAt', '_updatedAt'])

export interface RawDocumentRecord {
  readonly _id: string
  readonly _rev: string
  readonly _type: string
  readonly _createdAt?: string
  readonly _updatedAt?: string
  readonly [key: string]: unknown
}

export interface PreflightQueryRequest {
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly perspective: 'raw'
  readonly conflictIds: readonly string[]
  readonly slugs: readonly string[]
  readonly intendedMonths: readonly string[]
  readonly slotDates: readonly string[]
  readonly assetIds: readonly string[]
  readonly reservedControlIds: readonly string[]
}

export interface PreflightQueryResponse {
  readonly existingConflictIds: readonly string[]
  readonly existingSlugMatches: readonly { readonly slug: string; readonly documentId: string }[]
  readonly existingMonthOrSlotMatches: readonly { readonly key: string; readonly documentId: string }[]
  readonly existingAssetIds: readonly string[]
  readonly reservedControlsFound: readonly string[]
}

export interface StrictCreateRequest {
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly planDigest: string
  readonly conflictPolicy: 'create-only'
  readonly mutations: readonly {
    readonly action: 'create'
    readonly document: Record<string, unknown>
  }[]
}

export interface StrictCreateReceiptEntry {
  readonly id: string
  readonly rev: string
}

export type StrictCreateResponse =
  | {
      readonly outcome: 'created'
      readonly transactionId: string
      readonly results: readonly StrictCreateReceiptEntry[]
    }
  | {
      readonly outcome: 'conflict'
      readonly conflictingIds: readonly string[]
    }
  | {
      readonly outcome: 'ambiguous'
      readonly recordedReceipt?: {
        readonly transactionId: string
        readonly results: readonly StrictCreateReceiptEntry[]
      }
    }

export interface InboundReferenceRecord {
  readonly targetBaseId: string
  readonly referencingId: string
  readonly perspective: 'published' | 'draft' | 'raw'
}

export interface GuardedCleanupRequest {
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly owner: string
  readonly planDigest: string
  readonly retainAssets: true
  readonly deletionOrder: readonly string[]
  readonly guards: readonly { readonly id: string; readonly ifRevisionId: string }[]
}

export type GuardedCleanupResponse =
  | {
      readonly outcome: 'deleted'
      readonly revisionGuardSupported: true
      readonly transactionId: string
      readonly deletedIds: readonly string[]
    }
  | {
      readonly outcome: 'revision-conflict' | 'unsupported-revision-guard'
      readonly revisionGuardSupported: boolean
      readonly conflictingIds?: readonly string[]
    }

/**
 * Deterministic offline transport contract for testing service preflight, strict create,
 * raw readback, and revision-guarded cleanup without invoking live Sanity endpoints.
 */
export interface StagingTransport {
  readonly mode: 'injected-test-double'
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly perspective: 'raw'
  queryRawPreflight(request: PreflightQueryRequest): Promise<PreflightQueryResponse>
  strictCreateDocuments(request: StrictCreateRequest): Promise<StrictCreateResponse>
  readbackRawDocuments(ids: readonly string[]): Promise<readonly RawDocumentRecord[]>
  queryInboundReferences(baseIds: readonly string[]): Promise<readonly InboundReferenceRecord[]>
  deleteOwnedDocumentsGuarded(request: GuardedCleanupRequest): Promise<GuardedCleanupResponse>
}

export interface CreateAuthorization {
  readonly action: 'strict-create'
  readonly owner: string
  readonly planDigest: string
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly documentIds: readonly string[]
}

export interface CleanupAuthorization {
  readonly action: 'cleanup'
  readonly owner: string
  readonly planDigest: string
  readonly transactionId: string
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly documentIds: readonly string[]
  readonly retainAssets: true
}

export interface OwnedDocumentReceipt {
  readonly owner: string
  readonly transactionId: string
  readonly planDigest: string
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly documents: readonly {
    readonly id: string
    readonly rev: string
    readonly documentSha256: string
  }[]
}

export interface OfflinePreflightResult {
  readonly status: 'passed' | 'held'
  readonly target: { readonly projectId: string; readonly dataset: string }
  readonly perspective: 'raw'
  readonly planDigest: string
  readonly holdReasons: readonly string[]
  readonly collisions: {
    readonly documentIds: readonly string[]
    readonly slugs: readonly { readonly slug: string; readonly documentId: string }[]
    readonly monthsOrSlots: readonly { readonly key: string; readonly documentId: string }[]
  }
  readonly preservedReservedIds: readonly string[]
  readonly existingSharedAssetIds: readonly string[]
  readonly missingAssetIds: readonly string[]
  readonly importReady: false
  readonly liveServiceInvoked: false
  readonly pendingLiveInterface: string
}

export interface OfflineCreateReadbackResult {
  readonly status: 'verified' | 'retry-safe' | 'held'
  readonly outcome:
    | 'created-and-verified'
    | 'recovered-with-receipt'
    | 'absent-after-ambiguous'
    | 'conflict-held'
    | 'ambiguous-hold-for-investigation'
    | 'readback-verification-failed'
    | 'authorization-or-target-rejected'
  readonly planDigest: string
  readonly holdReasons: readonly string[]
  readonly ownedReceipt?: OwnedDocumentReceipt
  readonly importReady: false
  readonly liveServiceInvoked: false
  readonly pendingLiveInterface: string
}

export interface OfflineCleanupResult {
  readonly status: 'verified' | 'held'
  readonly planDigest: string
  readonly holdReasons: readonly string[]
  readonly deletionOrder: readonly string[]
  readonly deletedDocumentIds: readonly string[]
  readonly retainedAssetIds: readonly string[]
  readonly preservedReservedIds: readonly string[]
  readonly gatewayWithdrawalCheck: 'separate-evidence-required'
  readonly importReady: false
  readonly liveServiceInvoked: false
  readonly pendingLiveInterface: string
}

function sameSortedSet(actual: readonly string[], expected: readonly string[]): boolean {
  const left = [...new Set(actual)].sort()
  const right = [...new Set(expected)].sort()
  return left.length === actual.length
    && right.length === expected.length
    && left.length === right.length
    && left.every((value, index) => value === right[index])
}

function isPinnedStagingTarget(target: { readonly projectId?: string; readonly dataset?: string }): boolean {
  return target.projectId === EXPECTED_PROJECT_ID
    && target.dataset === EXPECTED_DATASET
    && validateStagingTarget({
      SANITY_PROJECT_ID: target.projectId,
      SANITY_DATASET: target.dataset,
    }).valid
}

function stripDocumentedServerMetadata(record: RawDocumentRecord): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (!DOCUMENTED_SERVER_FIELDS.has(key)) cleaned[key] = value
  }
  return cleaned
}

export function computePlanDigest(planResult: PassedPlanImportResult): string {
  return sha256(Buffer.from(canonicalJson(planResult.plan)))
}

function allConflictIdsForPlan(planResult: PassedPlanImportResult): string[] {
  return [...new Set(planResult.plan.documents.flatMap(doc => doc.conflictIds))].sort()
}

function verifyTransportSafety(transport: StagingTransport): string[] {
  const reasons: string[] = []
  if (transport.mode !== 'injected-test-double') {
    reasons.push('transport must be an injected offline test double')
  }
  if (!isPinnedStagingTarget(transport.target)) {
    reasons.push('transport target does not match pinned staging project/dataset')
  }
  if (transport.perspective !== 'raw') {
    reasons.push('transport must operate in draft-visible raw perspective')
  }
  return reasons
}

export async function runOfflineServicePreflight(
  planResult: PassedPlanImportResult,
  transport: StagingTransport,
  options: { readonly reservedControlIds?: readonly string[] } = {},
): Promise<OfflinePreflightResult> {
  const planDigest = computePlanDigest(planResult)
  const holdReasons = verifyTransportSafety(transport)
  const base = {
    target: stagingTarget,
    perspective: 'raw' as const,
    planDigest,
    importReady: false as const,
    liveServiceInvoked: false as const,
    pendingLiveInterface: PENDING_LIVE_INTERFACE,
  }
  if (holdReasons.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons,
      collisions: { documentIds: [], slugs: [], monthsOrSlots: [] },
      preservedReservedIds: [],
      existingSharedAssetIds: [],
      missingAssetIds: [],
    }
  }

  const conflictIds = allConflictIdsForPlan(planResult)
  const slugs = [...new Set(planResult.plan.documents.map(doc => doc.slug).filter((s): s is string => Boolean(s)))].sort()
  const intendedMonths = [...new Set(planResult.plan.documents.map(doc => doc.intendedMonth).filter((m): m is string => Boolean(m)))].sort()
  const slotDates = [...new Set(planResult.plan.documents.flatMap(doc => doc.slotDates))].sort()
  const assetIds = planResult.plan.assets.map(asset => asset.id).sort()
  const reservedControlIds = [...(options.reservedControlIds ?? DEFAULT_RESERVED_POSITIVE_CONTROLS)].sort()

  const response = await transport.queryRawPreflight({
    target: stagingTarget,
    perspective: 'raw',
    conflictIds,
    slugs,
    intendedMonths,
    slotDates,
    assetIds,
    reservedControlIds,
  })

  if (!isPlainObject(response)
    || !Array.isArray(response.existingConflictIds)
    || !Array.isArray(response.existingSlugMatches)
    || !Array.isArray(response.existingMonthOrSlotMatches)
    || !Array.isArray(response.existingAssetIds)
    || !Array.isArray(response.reservedControlsFound)) {
    return {
      ...base,
      status: 'held',
      holdReasons: ['malformed-preflight-response'],
      collisions: { documentIds: [], slugs: [], monthsOrSlots: [] },
      preservedReservedIds: [],
      existingSharedAssetIds: [],
      missingAssetIds: assetIds,
    }
  }

  const reasons: string[] = []
  const reservedControlsFound = [...new Set(response.reservedControlsFound)].sort()
  if (reservedControlsFound.length === 0) {
    reasons.push('positive-control-missing')
  }
  const existingConflictIds = [...new Set(response.existingConflictIds)].sort()
  if (existingConflictIds.length > 0) {
    reasons.push('id-collision')
  }
  if (response.existingSlugMatches.length > 0) {
    reasons.push('slug-collision')
  }
  if (response.existingMonthOrSlotMatches.length > 0) {
    reasons.push('month-or-slot-collision')
  }

  const existingSharedSet = new Set(response.existingAssetIds)
  const existingSharedAssetIds = assetIds.filter(id => existingSharedSet.has(id))
  const missingAssetIds = assetIds.filter(id => !existingSharedSet.has(id))

  return {
    ...base,
    status: reasons.length === 0 ? 'passed' : 'held',
    holdReasons: reasons,
    collisions: {
      documentIds: existingConflictIds,
      slugs: response.existingSlugMatches,
      monthsOrSlots: response.existingMonthOrSlotMatches,
    },
    preservedReservedIds: reservedControlsFound,
    existingSharedAssetIds,
    missingAssetIds,
  }
}

function verifyReadbackAgainstPlan(
  planResult: PassedPlanImportResult,
  readback: readonly RawDocumentRecord[],
  expectedRevsById?: ReadonlyMap<string, string>,
): {
  readonly allAbsent: boolean
  readonly exactMatch: boolean
  readonly reasons: readonly string[]
  readonly verifiedEntries: readonly { readonly id: string; readonly rev: string; readonly documentSha256: string }[]
} {
  const byId = new Map<string, RawDocumentRecord>()
  const byBaseId = new Map<string, RawDocumentRecord[]>()
  for (const record of readback) {
    if (!isPlainObject(record) || typeof record._id !== 'string') continue
    byId.set(record._id, record)
    const baseId = stripDraftPrefix(record._id)
    byBaseId.set(baseId, [...(byBaseId.get(baseId) ?? []), record])
  }

  if (byId.size === 0) {
    return { allAbsent: true, exactMatch: false, reasons: [], verifiedEntries: [] }
  }

  const reasons: string[] = []
  const verifiedEntries: { id: string; rev: string; documentSha256: string }[] = []

  for (const planned of planResult.plan.documents) {
    const baseId = stripDraftPrefix(planned.id)
    const siblings = byBaseId.get(baseId) ?? []
    const exact = byId.get(planned.id)
    if (!exact) {
      reasons.push(`missing-document:${planned.id}`)
      continue
    }
    if (siblings.length > 1) {
      reasons.push(`unexpected-sibling:${baseId}`)
    }
    if (typeof exact._rev !== 'string' || !exact._rev.trim()) {
      reasons.push(`missing-revision:${planned.id}`)
    }
    if (expectedRevsById) {
      const expectedRev = expectedRevsById.get(planned.id)
      if (!expectedRev || exact._rev !== expectedRev) {
        reasons.push(`revision-mismatch:${planned.id}`)
      }
    }
    const actualDigest = canonicalDocumentSha256(stripDocumentedServerMetadata(exact))
    if (actualDigest !== planned.documentSha256) {
      reasons.push(`digest-mismatch:${planned.id}`)
    }
    verifiedEntries.push({
      id: planned.id,
      rev: typeof exact._rev === 'string' ? exact._rev : '',
      documentSha256: actualDigest,
    })
  }

  return {
    allAbsent: false,
    exactMatch: reasons.length === 0 && verifiedEntries.length === planResult.plan.documents.length,
    reasons,
    verifiedEntries,
  }
}

export async function runOfflineStrictCreateAndReadback(
  planResult: PassedPlanImportResult,
  preflight: OfflinePreflightResult,
  rawDocuments: readonly Record<string, unknown>[],
  transport: StagingTransport,
  authorization: CreateAuthorization,
): Promise<OfflineCreateReadbackResult> {
  const planDigest = computePlanDigest(planResult)
  const base = {
    planDigest,
    importReady: false as const,
    liveServiceInvoked: false as const,
    pendingLiveInterface: PENDING_LIVE_INTERFACE,
  }

  const rejectReasons = verifyTransportSafety(transport)
  if (preflight.status !== 'passed' || preflight.planDigest !== planDigest) {
    rejectReasons.push('preflight-not-passed-for-plan')
  }
  if (authorization.action !== 'strict-create') {
    rejectReasons.push('authorization-action-must-be-strict-create')
  }
  if (authorization.planDigest !== planDigest) {
    rejectReasons.push('authorization-plan-digest-mismatch')
  }
  if (!isPinnedStagingTarget(authorization.target)) {
    rejectReasons.push('authorization-target-mismatch')
  }
  if (authorization.owner !== planResult.plan.cleanup.owner) {
    rejectReasons.push('authorization-owner-mismatch')
  }
  const plannedIds = planResult.plan.documents.map(doc => doc.id)
  if (!sameSortedSet(authorization.documentIds, plannedIds)) {
    rejectReasons.push('authorization-document-ids-mismatch')
  }

  const rawById = new Map<string, Record<string, unknown>>()
  for (const doc of rawDocuments) {
    if (isPlainObject(doc) && typeof doc._id === 'string') {
      rawById.set(doc._id, doc)
    }
  }
  for (const planned of planResult.plan.documents) {
    const raw = rawById.get(planned.id)
    if (!raw || canonicalDocumentSha256(raw) !== planned.documentSha256) {
      rejectReasons.push(`payload-revalidation-mismatch:${planned.id}`)
    }
  }
  if (rawById.size !== planResult.plan.documents.length) {
    rejectReasons.push('payload-document-count-mismatch')
  }

  if (rejectReasons.length > 0) {
    return {
      ...base,
      status: 'held',
      outcome: 'authorization-or-target-rejected',
      holdReasons: rejectReasons,
    }
  }

  const mutations = planResult.plan.documents.map(planned => ({
    action: 'create' as const,
    document: rawById.get(planned.id)!,
  }))

  const createResponse = await transport.strictCreateDocuments({
    target: stagingTarget,
    planDigest,
    conflictPolicy: 'create-only',
    mutations,
  })

  if (createResponse.outcome === 'conflict') {
    return {
      ...base,
      status: 'held',
      outcome: 'conflict-held',
      holdReasons: [`create-conflict:${createResponse.conflictingIds.join(',')}`],
    }
  }

  const conflictIds = allConflictIdsForPlan(planResult)

  if (createResponse.outcome === 'ambiguous') {
    const readback = await transport.readbackRawDocuments(conflictIds)
    const receipt = createResponse.recordedReceipt
    const hasTrustworthyReceipt = Boolean(
      receipt
      && typeof receipt.transactionId === 'string'
      && receipt.transactionId.trim().length > 0
      && sameSortedSet(receipt.results.map(entry => entry.id), plannedIds)
      && receipt.results.every(entry => typeof entry.rev === 'string' && entry.rev.trim().length > 0),
    )
    const expectedRevs = hasTrustworthyReceipt
      ? new Map(receipt!.results.map(entry => [entry.id, entry.rev]))
      : undefined
    const check = verifyReadbackAgainstPlan(planResult, readback, expectedRevs)

    if (check.allAbsent) {
      return {
        ...base,
        status: 'retry-safe',
        outcome: 'absent-after-ambiguous',
        holdReasons: [],
      }
    }
    if (check.exactMatch && hasTrustworthyReceipt) {
      return {
        ...base,
        status: 'verified',
        outcome: 'recovered-with-receipt',
        holdReasons: [],
        ownedReceipt: {
          owner: authorization.owner,
          transactionId: receipt!.transactionId,
          planDigest,
          target: stagingTarget,
          documents: check.verifiedEntries,
        },
      }
    }
    return {
      ...base,
      status: 'held',
      outcome: 'ambiguous-hold-for-investigation',
      holdReasons: [
        ...(hasTrustworthyReceipt ? [] : ['unprovable-ownership-without-receipt']),
        ...check.reasons,
      ],
    }
  }

  // Normal created response: verify receipt completeness and raw readback
  if (typeof createResponse.transactionId !== 'string'
    || !createResponse.transactionId.trim()
    || !sameSortedSet(createResponse.results.map(entry => entry.id), plannedIds)
    || createResponse.results.some(entry => typeof entry.rev !== 'string' || !entry.rev.trim())) {
    return {
      ...base,
      status: 'held',
      outcome: 'readback-verification-failed',
      holdReasons: ['malformed-create-receipt'],
    }
  }

  const expectedRevs = new Map(createResponse.results.map(entry => [entry.id, entry.rev]))
  const readback = await transport.readbackRawDocuments(conflictIds)
  const check = verifyReadbackAgainstPlan(planResult, readback, expectedRevs)
  if (!check.exactMatch) {
    return {
      ...base,
      status: 'held',
      outcome: 'readback-verification-failed',
      holdReasons: check.reasons,
    }
  }

  return {
    ...base,
    status: 'verified',
    outcome: 'created-and-verified',
    holdReasons: [],
    ownedReceipt: {
      owner: authorization.owner,
      transactionId: createResponse.transactionId,
      planDigest,
      target: stagingTarget,
      documents: check.verifiedEntries,
    },
  }
}

/**
 * Computes a deterministic document deletion order where referencing documents
 * precede the documents they reference (safe for strong references).
 */
export function computeSafeCleanupOrder(planResult: PassedPlanImportResult): string[] {
  const docs = [...planResult.plan.documents].sort((a, b) => a.id.localeCompare(b.id))
  const byBaseId = new Map(docs.map(doc => [stripDraftPrefix(doc.id), doc.id]))
  const inboundCount = new Map<string, number>(docs.map(doc => [doc.id, 0]))
  const outgoing = new Map<string, string[]>(docs.map(doc => [doc.id, []]))

  for (const doc of docs) {
    for (const refBaseId of doc.references) {
      const targetId = byBaseId.get(refBaseId)
      if (!targetId || targetId === doc.id) continue
      outgoing.get(doc.id)!.push(targetId)
      inboundCount.set(targetId, (inboundCount.get(targetId) ?? 0) + 1)
    }
  }

  const ready = docs.map(doc => doc.id).filter(id => inboundCount.get(id) === 0).sort()
  const order: string[] = []
  const placed = new Set<string>()

  while (ready.length > 0) {
    const current = ready.shift()!
    if (placed.has(current)) continue
    placed.add(current)
    order.push(current)
    for (const target of outgoing.get(current) ?? []) {
      const next = (inboundCount.get(target) ?? 1) - 1
      inboundCount.set(target, next)
      if (next === 0 && !placed.has(target)) {
        ready.push(target)
        ready.sort()
      }
    }
  }

  // Deterministic tie-break for weak-reference cycles (e.g. month <-> previewNews)
  for (const doc of docs) {
    if (!placed.has(doc.id)) order.push(doc.id)
  }
  return order
}

export async function planAndVerifyOfflineCleanup(
  planResult: PassedPlanImportResult,
  ownedReceipt: OwnedDocumentReceipt,
  transport: StagingTransport,
  cleanupAuthorization: CleanupAuthorization,
  preservedReservedIds: readonly string[] = DEFAULT_RESERVED_POSITIVE_CONTROLS,
): Promise<OfflineCleanupResult> {
  const planDigest = computePlanDigest(planResult)
  const retainedAssetIds = planResult.plan.assets.map(asset => asset.id).sort()
  const deletionOrder = computeSafeCleanupOrder(planResult)
  const base = {
    planDigest,
    deletionOrder,
    retainedAssetIds,
    gatewayWithdrawalCheck: 'separate-evidence-required' as const,
    importReady: false as const,
    liveServiceInvoked: false as const,
    pendingLiveInterface: PENDING_LIVE_INTERFACE,
  }

  const holdReasons = verifyTransportSafety(transport)
  if (cleanupAuthorization.action !== 'cleanup') {
    holdReasons.push('separate-cleanup-authorization-required')
  }
  if (cleanupAuthorization.retainAssets !== true || planResult.plan.cleanup.assets !== 'retain') {
    holdReasons.push('asset-retention-required')
  }
  if (cleanupAuthorization.planDigest !== planDigest || ownedReceipt.planDigest !== planDigest) {
    holdReasons.push('cleanup-plan-digest-mismatch')
  }
  if (cleanupAuthorization.transactionId !== ownedReceipt.transactionId) {
    holdReasons.push('cleanup-transaction-id-mismatch')
  }
  if (cleanupAuthorization.owner !== ownedReceipt.owner || cleanupAuthorization.owner !== planResult.plan.cleanup.owner) {
    holdReasons.push('cleanup-owner-mismatch')
  }
  if (!isPinnedStagingTarget(cleanupAuthorization.target) || !isPinnedStagingTarget(ownedReceipt.target)) {
    holdReasons.push('cleanup-target-mismatch')
  }
  const plannedIds = planResult.plan.documents.map(doc => doc.id)
  if (!sameSortedSet(cleanupAuthorization.documentIds, plannedIds)
    || !sameSortedSet(ownedReceipt.documents.map(doc => doc.id), plannedIds)) {
    holdReasons.push('cleanup-document-ids-mismatch')
  }
  if (cleanupAuthorization.documentIds.some(id => id.startsWith('image-') || isReservedIdentity(id))) {
    holdReasons.push('cleanup-must-be-owned-documents-only')
  }

  if (holdReasons.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons,
      deletedDocumentIds: [],
      preservedReservedIds: [],
    }
  }

  const conflictIds = allConflictIdsForPlan(planResult)
  const currentRaw = await transport.readbackRawDocuments(conflictIds)
  const expectedRevs = new Map(ownedReceipt.documents.map(doc => [doc.id, doc.rev]))
  const preCleanupCheck = verifyReadbackAgainstPlan(planResult, currentRaw, expectedRevs)
  if (preCleanupCheck.allAbsent) {
    return {
      ...base,
      status: 'held',
      holdReasons: ['owned-documents-already-absent'],
      deletedDocumentIds: [],
      preservedReservedIds: [],
    }
  }
  if (!preCleanupCheck.exactMatch) {
    return {
      ...base,
      status: 'held',
      holdReasons: preCleanupCheck.reasons,
      deletedDocumentIds: [],
      preservedReservedIds: [],
    }
  }

  const ownedIdSet = new Set(plannedIds)
  const ownedBaseIds = [...new Set(plannedIds.map(stripDraftPrefix))].sort()
  const inboundRefs = await transport.queryInboundReferences(ownedBaseIds)
  const externalRefs = inboundRefs.filter(ref => !ownedIdSet.has(ref.referencingId))
  if (externalRefs.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons: externalRefs.map(ref => `external-inbound-reference:${ref.referencingId}->${ref.targetBaseId}`),
      deletedDocumentIds: [],
      preservedReservedIds: [],
    }
  }

  const guards = deletionOrder.map(id => ({ id, ifRevisionId: expectedRevs.get(id)! }))
  const cleanupResponse = await transport.deleteOwnedDocumentsGuarded({
    target: stagingTarget,
    owner: cleanupAuthorization.owner,
    planDigest,
    retainAssets: true,
    deletionOrder,
    guards,
  })

  if (!cleanupResponse.revisionGuardSupported || cleanupResponse.outcome !== 'deleted') {
    return {
      ...base,
      status: 'held',
      holdReasons: [cleanupResponse.outcome === 'unsupported-revision-guard'
        ? 'revision-guard-unsupported'
        : 'cleanup-revision-conflict'],
      deletedDocumentIds: [],
      preservedReservedIds: [],
    }
  }

  const normalizedReserved = [...new Set(preservedReservedIds)].sort()
  const postReadback = await transport.readbackRawDocuments([...conflictIds, ...normalizedReserved])
  const postIds = new Set(postReadback.map(doc => doc._id))
  const remainingOwned = conflictIds.filter(id => postIds.has(id))
  const missingReserved = normalizedReserved.filter(id => !postIds.has(id))

  if (remainingOwned.length > 0 || missingReserved.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons: [
        ...remainingOwned.map(id => `owned-document-not-removed:${id}`),
        ...missingReserved.map(id => `reserved-fixture-missing:${id}`),
      ],
      deletedDocumentIds: [...cleanupResponse.deletedIds].sort(),
      preservedReservedIds: normalizedReserved.filter(id => postIds.has(id)),
    }
  }

  return {
    ...base,
    status: 'verified',
    holdReasons: [],
    deletedDocumentIds: [...cleanupResponse.deletedIds].sort(),
    preservedReservedIds: normalizedReserved,
  }
}
