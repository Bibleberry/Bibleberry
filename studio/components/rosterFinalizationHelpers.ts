import {stripDraftPrefix} from '../schemaTypes/monthlyHelpers'

export type SlotLike = {
  slotStatus?: unknown
  challenge?: {_ref?: unknown}
}

export type RosterAmendmentSnapshot = {
  _key: string
  _type: 'rosterAmendmentRecord'
  rosterVersion: number
  finalizedChallengeIds: string[]
  supersededAt: string
  reason: string
}

export type RosterFinalizationValue = {
  isFinalized?: unknown
  rosterVersion?: unknown
  finalizedAt?: unknown
  finalizedBy?: unknown
  finalizedChallengeIds?: unknown
  priorRosters?: unknown
}

export type RosterTransitionResult =
  | {readonly kind: 'noop'; readonly reason: 'noScheduledSlots' | 'alreadyMatches' | 'amendmentReasonRequired'}
  | {readonly kind: 'initialFinalization'; readonly nextValue: RosterFinalizationValue}
  | {readonly kind: 'amendment'; readonly nextValue: RosterFinalizationValue}

export function extractScheduledChallengeIds(slots: readonly SlotLike[]): string[] {
  const scheduledIds: string[] = []
  const seen = new Set<string>()
  for (const slot of slots) {
    if (slot?.slotStatus !== 'scheduled') continue
    const ref = typeof slot.challenge?._ref === 'string' ? slot.challenge._ref.trim() : ''
    if (!ref) continue
    const baseId = stripDraftPrefix(ref)
    if (!baseId || seen.has(baseId)) continue
    seen.add(baseId)
    scheduledIds.push(baseId)
  }
  return scheduledIds
}

export function hasCommittedRoster(current: RosterFinalizationValue): boolean {
  const currentIds = Array.isArray(current.finalizedChallengeIds)
    ? current.finalizedChallengeIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : []
  return current.isFinalized === true || currentIds.length > 0
}

export function doesRosterMatchScheduled(
  current: RosterFinalizationValue,
  scheduledIds: readonly string[],
): boolean {
  const currentIds = Array.isArray(current.finalizedChallengeIds)
    ? current.finalizedChallengeIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : []
  const currentSet = new Set(currentIds)
  return (
    current.isFinalized === true
    && typeof current.rosterVersion === 'number'
    && Number.isInteger(current.rosterVersion)
    && current.rosterVersion >= 1
    && currentIds.length === scheduledIds.length
    && currentSet.size === scheduledIds.length
    && scheduledIds.every(id => currentSet.has(id))
  )
}

/**
 * Pure transition for syncing or amending `rosterFinalization` from scheduled slots.
 * - Initial finalization (no prior committed roster): sets v1 + finalizedChallengeIds + finalizedAt.
 * - Already matches committed roster: no-op (never rewrites finalizedAt or version).
 * - Post-finalization slot change: refuses silent overwrite under the same rosterVersion; requires an
 *   explicit non-empty `amendmentReason`, records the superseded roster in `priorRosters`, and
 *   increments `rosterVersion` by 1.
 */
export function computeRosterFinalizationTransition(
  current: RosterFinalizationValue,
  scheduledIds: readonly string[],
  options?: {readonly nowIso?: string; readonly amendmentReason?: string},
): RosterTransitionResult {
  if (scheduledIds.length === 0) {
    return {kind: 'noop', reason: 'noScheduledSlots'}
  }

  if (doesRosterMatchScheduled(current, scheduledIds)) {
    return {kind: 'noop', reason: 'alreadyMatches'}
  }

  const nowIso = options?.nowIso ?? new Date().toISOString()
  const existingIds = Array.isArray(current.finalizedChallengeIds)
    ? current.finalizedChallengeIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : []
  const committed = hasCommittedRoster(current)

  if (!committed) {
    return {
      kind: 'initialFinalization',
      nextValue: {
        ...current,
        isFinalized: true,
        rosterVersion: 1,
        finalizedAt: nowIso,
        finalizedChallengeIds: [...scheduledIds],
        priorRosters: Array.isArray(current.priorRosters) ? current.priorRosters : [],
      },
    }
  }

  const trimmedReason = typeof options?.amendmentReason === 'string' ? options.amendmentReason.trim() : ''
  if (!trimmedReason) {
    return {kind: 'noop', reason: 'amendmentReasonRequired'}
  }

  const priorVersion =
    typeof current.rosterVersion === 'number'
    && Number.isInteger(current.rosterVersion)
    && current.rosterVersion >= 1
      ? current.rosterVersion
      : 1
  const existingPriors = Array.isArray(current.priorRosters) ? current.priorRosters : []
  const snapshot: RosterAmendmentSnapshot = {
    _key: `prior-v${priorVersion}-${existingPriors.length + 1}`,
    _type: 'rosterAmendmentRecord',
    rosterVersion: priorVersion,
    finalizedChallengeIds: existingIds,
    supersededAt: nowIso,
    reason: trimmedReason,
  }

  return {
    kind: 'amendment',
    nextValue: {
      ...current,
      isFinalized: true,
      rosterVersion: priorVersion + 1,
      finalizedAt: nowIso,
      finalizedChallengeIds: [...scheduledIds],
      priorRosters: [...existingPriors, snapshot],
    },
  }
}
