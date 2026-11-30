import type {
  CommitAckReceipt,
  CoordinateGuestSyncOutcome,
  GuestReconciliationInput,
  ProposedAccountEarnedAwardRecord,
  ProposedAccountParticipationEnvelope,
  ReconciliationContext,
  ReconciliationResult,
} from '../accountSync/index.ts'
import {
  canSafelyClearGuestStorage,
  createEmptyAccountEnvelope,
  parseAccountId,
  reconcileGuestIntoAccount,
} from '../accountSync/reconcile.ts'
import { validateEarnedCardSnapshot } from '../participation/awards.ts'
import { normalizeSavedScriptureInput, parseLocalCalendarDate } from '../participation/identity.ts'

type Reconciliation = Extract<ReconciliationResult, { ok: true }>

/** A durable revision identifies one receipt within an account. */
export interface MergeReceiptIdentity {
  readonly accountId: string
  readonly durableRevision: number
}

export interface VerifiedMergeReceipt {
  readonly receipt: CommitAckReceipt
  readonly duplicate: boolean
  readonly reconciliation: Reconciliation
}

/** Evidence from the original commit, kept in memory by the account-enabled host. */
export interface CommittedMergeEvidence {
  readonly guest: GuestReconciliationInput
  readonly context?: Partial<ReconciliationContext>
  readonly committedEnvelope: ProposedAccountParticipationEnvelope
  /** Required on duplicate replies, which can carry a different reconciliation proposal. */
  readonly originalOutcome?: CoordinateGuestSyncOutcome
}

export type PreservedCategory = 'completions' | 'savedScripture' | 'earnedCards' | 'resumableReading'

export interface MergeConfirmation {
  readonly categories: readonly PreservedCategory[]
  readonly shelfConflict: boolean
}

function matchingCommitStatus(status: 'committed' | 'alreadyCommittedDuplicate', receiptStatus: CommitAckReceipt['status']) {
  // Some transports replay the original committed receipt unchanged on a duplicate reply.
  return receiptStatus === status || (status === 'alreadyCommittedDuplicate' && receiptStatus === 'committed')
}

export function verifyMergeReceipt(
  accountId: string,
  outcome: CoordinateGuestSyncOutcome,
): VerifiedMergeReceipt | 'partial' | 'unverified' {
  const { status, reconciliation, receipt, guestClearanceDecision } = outcome
  if (!parseAccountId(accountId) || outcome.ok !== true ||
      (status !== 'committed' && status !== 'alreadyCommittedDuplicate') ||
      !reconciliation?.ok || !receipt || receipt.ok !== true ||
      !matchingCommitStatus(status, receipt.status) ||
      reconciliation.mergedAccount.accountId !== accountId || outcome.mode !== reconciliation.mode ||
      (outcome.mode !== 'newAccountTransfer' && outcome.mode !== 'existingAccountMerge') ||
      typeof reconciliation.idempotencyKey !== 'string' || !reconciliation.idempotencyKey.trim() ||
      typeof reconciliation.guestPayloadFingerprint !== 'string' || !reconciliation.guestPayloadFingerprint.trim() ||
      !Number.isSafeInteger(receipt.durableRevision) || outcome.committedRevision !== receipt.durableRevision ||
      !Number.isSafeInteger(receipt.unresolvedCount) || receipt.unresolvedCount < 0 ||
      typeof receipt.unresolvedPersistedOnServer !== 'boolean' ||
      receipt.accountId !== accountId || receipt.idempotencyKey !== reconciliation.idempotencyKey ||
      receipt.committedGuestFingerprint !== reconciliation.guestPayloadFingerprint) {
    return 'unverified'
  }
  if (reconciliation.status !== 'clean' || reconciliation.unresolvedItems.length !== 0 ||
      reconciliation.rejectedRecords.length !== 0 || receipt.unresolvedCount !== 0 ||
      !reconciliation.guestClearanceEligible ||
      guestClearanceDecision?.reason === 'localGuestMutatedInFlight') {
    return 'partial'
  }

  const check = canSafelyClearGuestStorage({
    expectedAccountId: accountId,
    expectedIdempotencyKey: reconciliation.idempotencyKey,
    expectedGuestFingerprint: reconciliation.guestPayloadFingerprint,
    currentGuestFingerprint: receipt.committedGuestFingerprint,
    reconciliation,
    receipt,
  })
  if (!check.shouldClearGuestStorage || !guestClearanceDecision?.shouldClearGuestStorage ||
      guestClearanceDecision.reason !== 'verifiedDurableCommit') {
    return 'unverified'
  }
  return { reconciliation, receipt, duplicate: status === 'alreadyCommittedDuplicate' }
}

function matchesEarnedAward(
  durable: ProposedAccountEarnedAwardRecord | undefined,
  expected: ProposedAccountEarnedAwardRecord | undefined,
): boolean {
  if (!durable || !expected ||
      durable.awardId !== expected.awardId || durable.kind !== expected.kind ||
      durable.publicationYearMonth !== expected.publicationYearMonth ||
      durable.discoveryId !== expected.discoveryId || !parseLocalCalendarDate(durable.earnedOn) ||
      durable.earnedOn !== expected.earnedOn ||
      (durable.cardDocumentId ?? undefined) !== (expected.cardDocumentId ?? undefined)) return false

  if (!expected.earnedCard) return !durable.earnedCard
  const card = validateEarnedCardSnapshot(durable.earnedCard, expected.publicationYearMonth)
  // Validation produces the same fixed field order for both snapshots.
  return card !== null && JSON.stringify(card) === JSON.stringify(expected.earnedCard)
}

export function deriveMergeConfirmation(
  verified: VerifiedMergeReceipt,
  evidence: CommittedMergeEvidence,
): MergeConfirmation | 'empty' | 'partial' | 'unverified' {
  const { receipt } = verified
  const { guest, committedEnvelope, originalOutcome, context } = evidence
  let { reconciliation } = verified
  if (verified.duplicate) {
    if (originalOutcome?.status !== 'committed') return 'unverified'
    const original = verifyMergeReceipt(receipt.accountId, originalOutcome)
    if (typeof original === 'string') return original
    if (original.receipt.idempotencyKey !== receipt.idempotencyKey ||
        original.receipt.committedGuestFingerprint !== receipt.committedGuestFingerprint ||
        original.receipt.durableRevision !== receipt.durableRevision) return 'unverified'
    reconciliation = original.reconciliation
  }

  const { namespace } = reconciliation.mergedAccount
  if (committedEnvelope.accountId !== receipt.accountId ||
      committedEnvelope.revision !== receipt.durableRevision ||
      committedEnvelope.namespace !== namespace ||
      committedEnvelope.schemaVersion !== reconciliation.mergedAccount.schemaVersion) return 'unverified'

  // Reuse canonical normalization to distinguish guest records from pre-existing account records.
  const guestOnly = reconcileGuestIntoAccount({
    mode: 'newAccountTransfer',
    guest,
    account: createEmptyAccountEnvelope({ accountId: receipt.accountId, namespace }),
    context: { ...context, expectedAccountId: receipt.accountId, expectedNamespace: namespace },
  })
  if (!guestOnly.ok || guestOnly.guestPayloadFingerprint !== receipt.committedGuestFingerprint) {
    return 'unverified'
  }
  if (guestOnly.status !== 'clean' || !guestOnly.guestClearanceEligible) return 'partial'

  const source = guestOnly.mergedAccount.data
  const committed = committedEnvelope.data
  const expected = reconciliation.mergedAccount.data
  const completionIds = Object.keys(source.completedChallenges)
  const hasCompletion = (id: string) => {
    const date = expected.completedChallenges[id]?.completedOn
    return Boolean(parseLocalCalendarDate(date)) && committed.completedChallenges[id]?.completedOn === date
  }
  const committedScripture = new Map(committed.savedScriptures
    .filter(record => parseLocalCalendarDate(record?.savedOn) &&
      normalizeSavedScriptureInput(record, namespace)?.key === record.key)
    .map(record => [record.key, record]))
  const expectedScripture = new Map(expected.savedScriptures.map(record => [record.key, record]))
  const savedIds = Object.keys(source.savedChallenges)
  const awardIds = Object.keys(source.earnedAwards)
  const resumeIds = Object.keys(source.inProgressChallenges)
    .filter(id => Object.hasOwn(expected.inProgressChallenges, id))
  const committedShelf = committed.shelf
  const committedMonths = new Set(committedShelf?.months.map(month => month.yearMonth))
  const displaced = new Set(reconciliation.shelfConflicts
    .filter(conflict => conflict.disposition === 'preservedInLibraryNotOnShelf')
    .map(conflict => conflict.yearMonth))
  const guestMonths = source.shelf?.months.map(month => month.yearMonth) ?? []

  const expectedShelf = expected.shelf
  const shelfConflict = reconciliation.mode === 'existingAccountMerge' &&
    committedShelf !== undefined && expectedShelf !== undefined &&
    committedShelf.months.length === expectedShelf.months.length &&
    expectedShelf.months.every(month => committedMonths.has(month.yearMonth)) &&
    (committedShelf.activeFocusMonth ?? null) === (expectedShelf.activeFocusMonth ?? null) &&
    guestMonths.some(month => displaced.has(month) && !committedMonths.has(month))

  if (!completionIds.every(hasCompletion) ||
      !source.savedScriptures.every(({ key }) => {
        const durable = committedScripture.get(key)
        const canonical = expectedScripture.get(key)
        return durable && canonical && durable.savedOn === canonical.savedOn
      }) ||
      !savedIds.every(id => {
        const date = expected.savedChallenges[id]?.savedOn
        return parseLocalCalendarDate(date) && committed.savedChallenges[id]?.savedOn === date
      }) ||
      !awardIds.every(id => matchesEarnedAward(committed.earnedAwards[id], expected.earnedAwards[id])) ||
      !Object.keys(source.inProgressChallenges).every(id => {
        const position = expected.inProgressChallenges[id]
        const durable = committed.inProgressChallenges[id]
        return position
          ? durable?.screenId === position.screenId && durable?.updatedOn === position.updatedOn
          : hasCompletion(id)
      }) ||
      !guestMonths.every(month => committedMonths.has(month) || (shelfConflict && displaced.has(month)))) {
    return 'partial'
  }

  const categories: PreservedCategory[] = []
  if (completionIds.length > 0) categories.push('completions')
  if (source.savedScriptures.length > 0) categories.push('savedScripture')
  if (awardIds.some(id => {
    const guestCard = source.earnedAwards[id].earnedCard
    return guestCard && committed.earnedAwards[id].earnedCard?.cardDocumentId === guestCard.cardDocumentId
  })) categories.push('earnedCards')
  if (resumeIds.length > 0) categories.push('resumableReading')

  const hasOtherActivity = savedIds.length > 0 || guestMonths.some(month => committedMonths.has(month))
  return categories.length || shelfConflict || hasOtherActivity ? { categories, shelfConflict } : 'empty'
}
