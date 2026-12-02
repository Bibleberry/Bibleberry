import { EXPECTED_DATASET, EXPECTED_PROJECT_ID, validateStagingTarget } from '../staging-fixtures.ts'
import { SYNTHETIC_SERIES_ID } from '../../src/gateway/fixtures/stagingAcceptanceFixtures.ts'
import { isPlainObject } from '../../src/gateway/projection.ts'
import { isReservedIdentity, stagingTarget, stripDraftPrefix } from './contract.ts'
import { sha256 } from './packageFiles.ts'
import { canonicalDocumentSha256, canonicalJson, PENDING_LIVE_INTERFACE } from './plan.ts'
import type { PassedPlanImportResult } from './plan.ts'

/**
 * Fixed staging positive-control fixtures consumed read-only from the accepted
 * rehearsal inventory. Raw preflight and cleanup require all of these controls.
 */
export const REQUIRED_RESERVED_POSITIVE_CONTROLS = [SYNTHETIC_SERIES_ID, 'month-2027-01'] as const

const FIXED_RESERVED_CONTROL_TYPES: Readonly<Record<string, string>> = {
  [SYNTHETIC_SERIES_ID]: 'challengeSeries',
  'month-2027-01': 'monthlyPublication',
}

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
  readonly atomicRequired: boolean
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
  /** Explicit declaration that deleteOwnedDocumentsGuarded executes all guards atomically. */
  readonly supportsAtomicGuardedDelete?: boolean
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
  readonly requiredReservedControlIds: readonly string[]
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

export interface SafeCleanupOrderResult {
  readonly order: readonly string[]
  readonly hasStrongCycle: boolean
  readonly cycleDocumentIds: readonly string[]
}

export interface OfflineCleanupResult {
  readonly status: 'verified' | 'held'
  readonly planDigest: string
  readonly holdReasons: readonly string[]
  readonly deletionOrder: readonly string[]
  readonly deletedDocumentIds: readonly string[]
  readonly requestedRetainedAssetIds: readonly string[]
  readonly verifiedRetainedAssetIds: readonly string[]
  readonly preservedReservedIds: readonly string[]
  readonly gatewayWithdrawalCheck: 'separate-evidence-required'
  readonly importReady: false
  readonly liveServiceInvoked: false
  readonly pendingLiveInterface: string
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function hasUniqueNonEmptyStrings(values: unknown): values is readonly string[] {
  if (!Array.isArray(values)) return false
  const seen = new Set<string>()
  for (const item of values) {
    if (!isNonEmptyString(item) || seen.has(item)) return false
    seen.add(item)
  }
  return true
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

function resolveRequiredReservedControls(extra?: readonly string[]): {
  readonly ok: boolean
  readonly ids: readonly string[]
} {
  if (extra === undefined) {
    return { ok: true, ids: [...REQUIRED_RESERVED_POSITIVE_CONTROLS].sort() }
  }
  if (!hasUniqueNonEmptyStrings(extra)) {
    return { ok: false, ids: [...REQUIRED_RESERVED_POSITIVE_CONTROLS].sort() }
  }
  return {
    ok: true,
    ids: [...new Set([...REQUIRED_RESERVED_POSITIVE_CONTROLS, ...extra])].sort(),
  }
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

function isValidReceiptEntries(
  results: unknown,
  plannedIds: readonly string[],
): results is readonly StrictCreateReceiptEntry[] {
  if (!Array.isArray(results)) return false
  const ids: string[] = []
  for (const entry of results) {
    if (!isPlainObject(entry) || !isNonEmptyString(entry.id) || !isNonEmptyString(entry.rev)) {
      return false
    }
    ids.push(entry.id)
  }
  return sameSortedSet(ids, plannedIds)
}

export async function runOfflineServicePreflight(
  planResult: PassedPlanImportResult,
  transport: StagingTransport,
  options: { readonly additionalReservedControlIds?: readonly string[] } = {},
): Promise<OfflinePreflightResult> {
  const planDigest = computePlanDigest(planResult)
  const resolvedControls = resolveRequiredReservedControls(options.additionalReservedControlIds)
  const requiredReservedControlIds = resolvedControls.ids
  const assetIds = planResult.plan.assets.map(asset => asset.id).sort()
  const holdReasons = verifyTransportSafety(transport)
  if (planResult.plan.sourceProof.held) {
    holdReasons.push('source-proof-pending-or-held')
  }
  if (!resolvedControls.ok) {
    holdReasons.push('invalid-additional-reserved-control-ids')
  }
  const base = {
    target: stagingTarget,
    perspective: 'raw' as const,
    planDigest,
    requiredReservedControlIds,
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
      missingAssetIds: assetIds,
    }
  }

  const conflictIds = allConflictIdsForPlan(planResult)
  const slugs = [...new Set(planResult.plan.documents.map(doc => doc.slug).filter((s): s is string => Boolean(s)))].sort()
  const intendedMonths = [...new Set(planResult.plan.documents.map(doc => doc.intendedMonth).filter((m): m is string => Boolean(m)))].sort()
  const slotDates = [...new Set(planResult.plan.documents.flatMap(doc => doc.slotDates))].sort()

  let response: PreflightQueryResponse
  try {
    response = await transport.queryRawPreflight({
      target: stagingTarget,
      perspective: 'raw',
      conflictIds,
      slugs,
      intendedMonths,
      slotDates,
      assetIds,
      reservedControlIds: requiredReservedControlIds,
    })
  } catch {
    return {
      ...base,
      status: 'held',
      holdReasons: ['preflight-transport-failed'],
      collisions: { documentIds: [], slugs: [], monthsOrSlots: [] },
      preservedReservedIds: [],
      existingSharedAssetIds: [],
      missingAssetIds: assetIds,
    }
  }

  const validSlugMatches = isPlainObject(response)
    && Array.isArray(response.existingSlugMatches)
    && response.existingSlugMatches.every(entry =>
      isPlainObject(entry) && isNonEmptyString(entry.slug) && isNonEmptyString(entry.documentId))
  const validMonthMatches = isPlainObject(response)
    && Array.isArray(response.existingMonthOrSlotMatches)
    && response.existingMonthOrSlotMatches.every(entry =>
      isPlainObject(entry) && isNonEmptyString(entry.key) && isNonEmptyString(entry.documentId))

  if (!isPlainObject(response)
    || !hasUniqueNonEmptyStrings(response.existingConflictIds)
    || !validSlugMatches
    || !validMonthMatches
    || !hasUniqueNonEmptyStrings(response.existingAssetIds)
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
  const rawControls = response.reservedControlsFound
  const controlsWellFormed = hasUniqueNonEmptyStrings(rawControls)
  const requiredSet = new Set(requiredReservedControlIds)
  const foundSet = new Set(controlsWellFormed ? rawControls : [])
  const missingControls = requiredReservedControlIds.filter(id => !foundSet.has(id))
  const unexpectedControls = controlsWellFormed ? rawControls.filter(id => !requiredSet.has(id)) : []

  if (!controlsWellFormed) {
    reasons.push('malformed-or-duplicate-positive-controls')
  }
  for (const id of missingControls) {
    reasons.push(`positive-control-missing:${id}`)
  }
  for (const id of unexpectedControls) {
    reasons.push(`unexpected-positive-control:${id}`)
  }

  const existingConflictIds = [...response.existingConflictIds].sort()
  if (existingConflictIds.length > 0) {
    reasons.push('id-collision')
  }
  if (response.existingSlugMatches.length > 0) {
    reasons.push('slug-collision')
  }
  if (response.existingMonthOrSlotMatches.length > 0) {
    reasons.push('month-or-slot-collision')
  }

  const assetSet = new Set(assetIds)
  const unexpectedAssets = response.existingAssetIds.filter(id => !assetSet.has(id))
  if (unexpectedAssets.length > 0) {
    reasons.push('unexpected-preflight-asset-id')
  }
  const existingSharedSet = new Set(response.existingAssetIds.filter(id => assetSet.has(id)))
  const existingSharedAssetIds = assetIds.filter(id => existingSharedSet.has(id))
  const missingAssetIds = assetIds.filter(id => !existingSharedSet.has(id))
  if (missingAssetIds.length > 0) {
    reasons.push(`missing-required-assets:${missingAssetIds.join(',')}`)
  }

  const preservedReservedIds = controlsWellFormed
    ? requiredReservedControlIds.filter(id => foundSet.has(id))
    : []

  return {
    ...base,
    status: reasons.length === 0 ? 'passed' : 'held',
    holdReasons: reasons,
    collisions: {
      documentIds: existingConflictIds,
      slugs: response.existingSlugMatches,
      monthsOrSlots: response.existingMonthOrSlotMatches,
    },
    preservedReservedIds,
    existingSharedAssetIds,
    missingAssetIds,
  }
}

function inspectRawReadbackBatch(
  readback: unknown,
  allowedScopeIds: ReadonlySet<string>,
): {
  readonly valid: boolean
  readonly byId: ReadonlyMap<string, RawDocumentRecord>
  readonly reasons: readonly string[]
} {
  if (!Array.isArray(readback)) {
    return { valid: false, byId: new Map(), reasons: ['malformed-readback-response'] }
  }
  const byId = new Map<string, RawDocumentRecord>()
  const reasons: string[] = []
  for (const record of readback) {
    if (!isPlainObject(record)
      || !isNonEmptyString(record._id)
      || !isNonEmptyString(record._type)
      || !isNonEmptyString(record._rev)) {
      reasons.push('malformed-readback-record')
      continue
    }
    if (byId.has(record._id)) {
      reasons.push(`duplicate-readback-record:${record._id}`)
      continue
    }
    if (!allowedScopeIds.has(record._id)) {
      reasons.push(`unexpected-readback-id:${record._id}`)
      continue
    }
    byId.set(record._id, record as RawDocumentRecord)
  }
  return { valid: reasons.length === 0, byId, reasons }
}

function verifyReadbackAgainstPlan(
  planResult: PassedPlanImportResult,
  readback: unknown,
  allowedScopeIds: ReadonlySet<string>,
  expectedRevsById?: ReadonlyMap<string, string>,
): {
  readonly readbackValid: boolean
  readonly allAbsent: boolean
  readonly exactMatch: boolean
  readonly reasons: readonly string[]
  readonly verifiedEntries: readonly { readonly id: string; readonly rev: string; readonly documentSha256: string }[]
} {
  const batch = inspectRawReadbackBatch(readback, allowedScopeIds)
  if (!batch.valid) {
    return {
      readbackValid: false,
      allAbsent: false,
      exactMatch: false,
      reasons: batch.reasons,
      verifiedEntries: [],
    }
  }

  if (batch.byId.size === 0) {
    return { readbackValid: true, allAbsent: true, exactMatch: false, reasons: [], verifiedEntries: [] }
  }

  const byBaseId = new Map<string, RawDocumentRecord[]>()
  for (const record of batch.byId.values()) {
    const baseId = stripDraftPrefix(record._id)
    byBaseId.set(baseId, [...(byBaseId.get(baseId) ?? []), record])
  }

  const reasons: string[] = []
  const verifiedEntries: { id: string; rev: string; documentSha256: string }[] = []

  for (const planned of planResult.plan.documents) {
    const baseId = stripDraftPrefix(planned.id)
    const siblings = byBaseId.get(baseId) ?? []
    const exact = batch.byId.get(planned.id)
    if (!exact) {
      reasons.push(`missing-document:${planned.id}`)
      continue
    }
    if (siblings.length > 1) {
      reasons.push(`unexpected-sibling:${baseId}`)
    }
    if (!isNonEmptyString(exact._rev)) {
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
      rev: isNonEmptyString(exact._rev) ? exact._rev : '',
      documentSha256: actualDigest,
    })
  }

  return {
    readbackValid: true,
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
  if (planResult.plan.sourceProof.held) {
    rejectReasons.push('source-proof-pending-or-held')
  }
  if (preflight.status !== 'passed' || preflight.planDigest !== planDigest) {
    rejectReasons.push('preflight-not-passed-for-plan')
  }
  if (preflight.missingAssetIds.length > 0) {
    rejectReasons.push('preflight-missing-required-assets')
  }
  if (!sameSortedSet(preflight.preservedReservedIds, preflight.requiredReservedControlIds)) {
    rejectReasons.push('preflight-positive-controls-unverified')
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

  let createResponse: StrictCreateResponse
  try {
    createResponse = await transport.strictCreateDocuments({
      target: stagingTarget,
      planDigest,
      conflictPolicy: 'create-only',
      mutations,
    })
  } catch {
    return {
      ...base,
      status: 'held',
      outcome: 'ambiguous-hold-for-investigation',
      holdReasons: ['create-transport-failed'],
    }
  }

  if (!isPlainObject(createResponse)) {
    return {
      ...base,
      status: 'held',
      outcome: 'readback-verification-failed',
      holdReasons: ['malformed-create-response'],
    }
  }

  if (createResponse.outcome === 'conflict') {
    const conflicting = Array.isArray(createResponse.conflictingIds)
      ? createResponse.conflictingIds.filter(isNonEmptyString).join(',')
      : 'unknown'
    return {
      ...base,
      status: 'held',
      outcome: 'conflict-held',
      holdReasons: [`create-conflict:${conflicting}`],
    }
  }

  const conflictIds = allConflictIdsForPlan(planResult)
  const conflictScope = new Set(conflictIds)

  if (createResponse.outcome === 'ambiguous') {
    let readback: readonly RawDocumentRecord[]
    try {
      readback = await transport.readbackRawDocuments(conflictIds)
    } catch {
      return {
        ...base,
        status: 'held',
        outcome: 'ambiguous-hold-for-investigation',
        holdReasons: ['readback-transport-failed'],
      }
    }

    const hasReceiptObject = createResponse.recordedReceipt !== undefined
    const receipt = createResponse.recordedReceipt
    const hasTrustworthyReceipt = Boolean(
      isPlainObject(receipt)
      && isNonEmptyString(receipt.transactionId)
      && isValidReceiptEntries(receipt.results, plannedIds),
    )
    const expectedRevs = hasTrustworthyReceipt
      ? new Map(receipt!.results.map(entry => [entry.id, entry.rev]))
      : undefined
    const check = verifyReadbackAgainstPlan(planResult, readback, conflictScope, expectedRevs)

    if (!check.readbackValid) {
      return {
        ...base,
        status: 'held',
        outcome: 'ambiguous-hold-for-investigation',
        holdReasons: check.reasons,
      }
    }
    if (check.allAbsent) {
      if (hasReceiptObject) {
        return {
          ...base,
          status: 'held',
          outcome: 'ambiguous-hold-for-investigation',
          holdReasons: ['contradictory-receipt-and-empty-readback'],
        }
      }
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
        ...(hasTrustworthyReceipt ? [] : [hasReceiptObject ? 'malformed-recorded-receipt' : 'unprovable-ownership-without-receipt']),
        ...check.reasons,
      ],
    }
  }

  if (createResponse.outcome !== 'created'
    || !isNonEmptyString(createResponse.transactionId)
    || !isValidReceiptEntries(createResponse.results, plannedIds)) {
    return {
      ...base,
      status: 'held',
      outcome: 'readback-verification-failed',
      holdReasons: ['malformed-create-receipt'],
    }
  }

  let readback: readonly RawDocumentRecord[]
  try {
    readback = await transport.readbackRawDocuments(conflictIds)
  } catch {
    return {
      ...base,
      status: 'held',
      outcome: 'readback-verification-failed',
      holdReasons: ['readback-transport-failed'],
    }
  }

  const expectedRevs = new Map(createResponse.results.map(entry => [entry.id, entry.rev]))
  const check = verifyReadbackAgainstPlan(planResult, readback, conflictScope, expectedRevs)
  if (!check.readbackValid || !check.exactMatch) {
    return {
      ...base,
      status: 'held',
      outcome: 'readback-verification-failed',
      holdReasons: check.allAbsent ? ['created-documents-missing-on-readback'] : check.reasons,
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
 * Computes a deterministic document deletion order where strongly referencing documents
 * precede the documents they reference. Weak references do not block deletion, whereas
 * strong-reference cycles cannot be safely ordered sequentially and require atomic deletion.
 */
export function computeSafeCleanupOrder(planResult: PassedPlanImportResult): SafeCleanupOrderResult {
  const docs = [...planResult.plan.documents].sort((a, b) => a.id.localeCompare(b.id))
  const byBaseId = new Map(docs.map(doc => [stripDraftPrefix(doc.id), doc.id]))
  const inboundCount = new Map<string, number>(docs.map(doc => [doc.id, 0]))
  const outgoing = new Map<string, string[]>(docs.map(doc => [doc.id, []]))

  for (const doc of docs) {
    for (const refBaseId of doc.strongReferences) {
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

  const cycleDocumentIds = docs.map(doc => doc.id).filter(id => !placed.has(id))
  return {
    order: [...order, ...cycleDocumentIds],
    hasStrongCycle: cycleDocumentIds.length > 0,
    cycleDocumentIds,
  }
}

export async function planAndVerifyOfflineCleanup(
  planResult: PassedPlanImportResult,
  ownedReceipt: OwnedDocumentReceipt,
  transport: StagingTransport,
  cleanupAuthorization: CleanupAuthorization,
  additionalReservedControlIds?: readonly string[],
): Promise<OfflineCleanupResult> {
  const planDigest = computePlanDigest(planResult)
  const requestedRetainedAssetIds = planResult.plan.assets.map(asset => asset.id).sort()
  const orderResult = computeSafeCleanupOrder(planResult)
  const deletionOrder = orderResult.order
  const resolvedControls = resolveRequiredReservedControls(additionalReservedControlIds)
  const requiredReservedIds = resolvedControls.ids

  const base = {
    planDigest,
    deletionOrder,
    requestedRetainedAssetIds,
    gatewayWithdrawalCheck: 'separate-evidence-required' as const,
    importReady: false as const,
    liveServiceInvoked: false as const,
    pendingLiveInterface: PENDING_LIVE_INTERFACE,
  }

  const holdReasons = verifyTransportSafety(transport)
  if (!resolvedControls.ok) {
    holdReasons.push('invalid-additional-reserved-control-ids')
  }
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
  if (orderResult.hasStrongCycle && transport.supportsAtomicGuardedDelete !== true) {
    holdReasons.push(`strong-reference-cycle-requires-atomic-delete:${orderResult.cycleDocumentIds.join(',')}`)
  }

  if (holdReasons.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons,
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  const conflictIds = allConflictIdsForPlan(planResult)
  const conflictScope = new Set(conflictIds)
  const preservationIds = [...new Set([...requiredReservedIds, ...requestedRetainedAssetIds])].sort()
  const preservationScope = new Set(preservationIds)

  // Pre-cleanup raw readback of owned documents + reserved controls + retained assets
  let preOwnedRaw: readonly RawDocumentRecord[]
  let prePreservationRaw: readonly RawDocumentRecord[]
  try {
    preOwnedRaw = await transport.readbackRawDocuments(conflictIds)
    prePreservationRaw = await transport.readbackRawDocuments(preservationIds)
  } catch {
    return {
      ...base,
      status: 'held',
      holdReasons: ['pre-cleanup-readback-transport-failed'],
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  const expectedRevs = new Map(ownedReceipt.documents.map(doc => [doc.id, doc.rev]))
  const preCleanupCheck = verifyReadbackAgainstPlan(planResult, preOwnedRaw, conflictScope, expectedRevs)
  if (!preCleanupCheck.readbackValid) {
    return {
      ...base,
      status: 'held',
      holdReasons: preCleanupCheck.reasons,
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }
  if (preCleanupCheck.allAbsent) {
    return {
      ...base,
      status: 'held',
      holdReasons: ['owned-documents-already-absent'],
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }
  if (!preCleanupCheck.exactMatch) {
    return {
      ...base,
      status: 'held',
      holdReasons: preCleanupCheck.reasons,
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  const prePreservation = inspectRawReadbackBatch(prePreservationRaw, preservationScope)
  if (!prePreservation.valid) {
    return {
      ...base,
      status: 'held',
      holdReasons: prePreservation.reasons.map(reason => `pre-cleanup-${reason}`),
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }
  const prePreservationReasons: string[] = []
  const prePreservationSnapshots = new Map<string, { readonly type: string; readonly rev: string; readonly digest: string }>()
  for (const id of requiredReservedIds) {
    const record = prePreservation.byId.get(id)
    if (!record) {
      prePreservationReasons.push(`pre-cleanup-reserved-control-missing:${id}`)
      continue
    }
    const expectedType = FIXED_RESERVED_CONTROL_TYPES[id]
    if (expectedType && record._type !== expectedType) {
      prePreservationReasons.push(`pre-cleanup-reserved-control-type-mismatch:${id}`)
      continue
    }
    prePreservationSnapshots.set(id, {
      type: record._type,
      rev: record._rev,
      digest: canonicalDocumentSha256(stripDocumentedServerMetadata(record)),
    })
  }
  for (const id of requestedRetainedAssetIds) {
    const record = prePreservation.byId.get(id)
    if (!record) {
      prePreservationReasons.push(`pre-cleanup-shared-asset-missing:${id}`)
      continue
    }
    if (record._type !== 'sanity.imageAsset') {
      prePreservationReasons.push(`pre-cleanup-shared-asset-type-mismatch:${id}`)
      continue
    }
    prePreservationSnapshots.set(id, {
      type: record._type,
      rev: record._rev,
      digest: canonicalDocumentSha256(stripDocumentedServerMetadata(record)),
    })
  }
  if (prePreservationReasons.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons: prePreservationReasons,
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: requestedRetainedAssetIds.filter(id => prePreservationSnapshots.has(id)),
      preservedReservedIds: requiredReservedIds.filter(id => prePreservationSnapshots.has(id)),
    }
  }

  const ownedIdSet = new Set(plannedIds)
  const ownedBaseIds = [...new Set(plannedIds.map(stripDraftPrefix))].sort()
  let inboundRefs: readonly InboundReferenceRecord[]
  try {
    inboundRefs = await transport.queryInboundReferences(ownedBaseIds)
  } catch {
    return {
      ...base,
      status: 'held',
      holdReasons: ['inbound-reference-query-failed'],
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: requestedRetainedAssetIds,
      preservedReservedIds: requiredReservedIds,
    }
  }
  if (!Array.isArray(inboundRefs) || !inboundRefs.every(ref =>
    isPlainObject(ref)
    && isNonEmptyString(ref.targetBaseId)
    && isNonEmptyString(ref.referencingId)
    && (ref.perspective === 'published' || ref.perspective === 'draft' || ref.perspective === 'raw'))) {
    return {
      ...base,
      status: 'held',
      holdReasons: ['malformed-inbound-references-response'],
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: requestedRetainedAssetIds,
      preservedReservedIds: requiredReservedIds,
    }
  }
  const externalRefs = inboundRefs.filter(ref => !ownedIdSet.has(ref.referencingId))
  if (externalRefs.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons: externalRefs.map(ref => `external-inbound-reference:${ref.referencingId}->${ref.targetBaseId}`),
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: requestedRetainedAssetIds,
      preservedReservedIds: requiredReservedIds,
    }
  }

  const guards = deletionOrder.map(id => ({ id, ifRevisionId: expectedRevs.get(id)! }))
  let cleanupResponse: GuardedCleanupResponse
  try {
    cleanupResponse = await transport.deleteOwnedDocumentsGuarded({
      target: stagingTarget,
      owner: cleanupAuthorization.owner,
      planDigest,
      retainAssets: true,
      atomicRequired: orderResult.hasStrongCycle,
      deletionOrder,
      guards,
    })
  } catch {
    return {
      ...base,
      status: 'held',
      holdReasons: ['cleanup-transport-failed'],
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  if (!isPlainObject(cleanupResponse)) {
    return {
      ...base,
      status: 'held',
      holdReasons: ['malformed-cleanup-response'],
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  if (cleanupResponse.revisionGuardSupported !== true || cleanupResponse.outcome !== 'deleted') {
    return {
      ...base,
      status: 'held',
      holdReasons: [cleanupResponse.revisionGuardSupported !== true || cleanupResponse.outcome === 'unsupported-revision-guard'
        ? 'revision-guard-unsupported'
        : 'cleanup-revision-conflict'],
      deletedDocumentIds: [],
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  const receiptReasons: string[] = []
  if (!isNonEmptyString(cleanupResponse.transactionId)) {
    receiptReasons.push('cleanup-receipt-missing-transaction-id')
  }
  if (!hasUniqueNonEmptyStrings(cleanupResponse.deletedIds)
    || !sameSortedSet(cleanupResponse.deletedIds, plannedIds)) {
    receiptReasons.push('cleanup-receipt-deleted-ids-mismatch')
  }
  const reportedDeletedIds = Array.isArray(cleanupResponse.deletedIds)
    ? cleanupResponse.deletedIds.filter(isNonEmptyString).sort()
    : []

  const postQueryIds = [...new Set([...conflictIds, ...requiredReservedIds, ...requestedRetainedAssetIds])].sort()
  const postScope = new Set(postQueryIds)
  let postReadbackRaw: readonly RawDocumentRecord[]
  try {
    postReadbackRaw = await transport.readbackRawDocuments(postQueryIds)
  } catch {
    return {
      ...base,
      status: 'held',
      holdReasons: [...receiptReasons, 'post-cleanup-readback-transport-failed'],
      deletedDocumentIds: reportedDeletedIds,
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  const postBatch = inspectRawReadbackBatch(postReadbackRaw, postScope)
  if (!postBatch.valid) {
    return {
      ...base,
      status: 'held',
      holdReasons: [...receiptReasons, ...postBatch.reasons.map(reason => `post-cleanup-${reason}`)],
      deletedDocumentIds: reportedDeletedIds,
      verifiedRetainedAssetIds: [],
      preservedReservedIds: [],
    }
  }

  const remainingOwned = conflictIds.filter(id => postBatch.byId.has(id))
  const postPreservationReasons: string[] = []
  const verifiedReservedIds: string[] = []
  const verifiedRetainedAssetIds: string[] = []

  for (const id of requiredReservedIds) {
    const record = postBatch.byId.get(id)
    const before = prePreservationSnapshots.get(id)!
    if (!record) {
      postPreservationReasons.push(`reserved-fixture-missing:${id}`)
      continue
    }
    if (record._type !== before.type) {
      postPreservationReasons.push(`reserved-fixture-type-mismatch:${id}`)
      continue
    }
    if (record._rev !== before.rev
      || canonicalDocumentSha256(stripDocumentedServerMetadata(record)) !== before.digest) {
      postPreservationReasons.push(`reserved-fixture-changed:${id}`)
      continue
    }
    verifiedReservedIds.push(id)
  }

  for (const id of requestedRetainedAssetIds) {
    const record = postBatch.byId.get(id)
    const before = prePreservationSnapshots.get(id)!
    if (!record) {
      postPreservationReasons.push(`retained-asset-missing:${id}`)
      continue
    }
    if (record._type !== 'sanity.imageAsset' || record._type !== before.type) {
      postPreservationReasons.push(`retained-asset-type-mismatch:${id}`)
      continue
    }
    if (record._rev !== before.rev
      || canonicalDocumentSha256(stripDocumentedServerMetadata(record)) !== before.digest) {
      postPreservationReasons.push(`retained-asset-changed:${id}`)
      continue
    }
    verifiedRetainedAssetIds.push(id)
  }

  const postReasons = [
    ...receiptReasons,
    ...remainingOwned.map(id => `owned-document-not-removed:${id}`),
    ...postPreservationReasons,
  ]

  if (postReasons.length > 0) {
    return {
      ...base,
      status: 'held',
      holdReasons: postReasons,
      deletedDocumentIds: reportedDeletedIds,
      verifiedRetainedAssetIds,
      preservedReservedIds: verifiedReservedIds,
    }
  }

  return {
    ...base,
    status: 'verified',
    holdReasons: [],
    deletedDocumentIds: reportedDeletedIds,
    verifiedRetainedAssetIds,
    preservedReservedIds: verifiedReservedIds,
  }
}
