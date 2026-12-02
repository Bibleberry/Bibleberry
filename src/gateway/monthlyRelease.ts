import { isValidCivilDate, parseYearMonth } from './localRelease.ts'

type Publication = Record<string, unknown>
type MonthlyReleaseContract = 'legacy' | 'v2' | 'invalid'

function isRecord(value: unknown): value is Publication {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasMarkerField(record: Publication, evidenceKey: string, field: string): boolean {
  if (Object.hasOwn(record, field)) return true
  const evidence = record[evidenceKey]
  return isRecord(evidence) && Object.hasOwn(evidence, field)
}

function readMarkerField(record: Publication, evidenceKey: string, field: string): unknown {
  if (Object.hasOwn(record, field)) return record[field]
  const evidence = record[evidenceKey]
  if (isRecord(evidence) && Object.hasOwn(evidence, field)) return evidence[field]
  return undefined
}

/**
 * Classifies a month document as `legacy`, `v2`, or `invalid`.
 * Raw records and field-presence-preserving private GROQ projections (`releaseEvidence`,
 * `slotReleaseEvidence`, `challengeReleaseEvidence`) preserve explicit `null` markers so
 * null-only or mixed documents are never silently classified as legacy.
 */
export function monthlyReleaseContract(month: Publication): MonthlyReleaseContract {
  if (hasMarkerField(month, 'releaseEvidence', 'releaseContractVersion')) {
    return readMarkerField(month, 'releaseEvidence', 'releaseContractVersion') === 2 ? 'v2' : 'invalid'
  }
  if (
    month.hasVersionedMonthlyRelease === true
    || hasMarkerField(month, 'releaseEvidence', 'availableAt')
    || hasMarkerField(month, 'releaseEvidence', 'previewAvailableAt')
  ) {
    return 'invalid'
  }
  if (Array.isArray(month.slots) && month.slots.some(slot =>
    isRecord(slot) && (
      slot.slotStatus === 'break'
      || hasMarkerField(slot, 'slotReleaseEvidence', 'availableAt')
      || (isRecord(slot.challenge) && hasChallengeReleasePolicy(slot.challenge))
    ),
  )) {
    return 'invalid'
  }
  return 'legacy'
}

/** Managed Challenges (including explicit null or unknown policy markers) cannot enter legacy paths. */
export function hasChallengeReleasePolicy(challenge: object): boolean {
  return hasMarkerField(challenge as Publication, 'challengeReleaseEvidence', 'releasePolicy')
}

export function readChallengeReleasePolicy(challenge: object): unknown {
  return readMarkerField(challenge as Publication, 'challengeReleaseEvidence', 'releasePolicy')
}

export function isMonthlyManagedChallenge(challenge: object): boolean {
  return readChallengeReleasePolicy(challenge) === 'monthly'
}

/**
 * Detects whether a Challenge stores a standalone `releaseAt` field (including explicit `null`).
 * When a field-presence-preserving `challengeReleaseEvidence` object is present, inspect it
 * exclusively so top-level GROQ `releaseAt` null synthesis on absent fields does not false-positive.
 */
export function hasChallengeStandaloneReleaseAt(challenge: object): boolean {
  const record = challenge as Publication
  const evidence = record.challengeReleaseEvidence
  if (isRecord(evidence)) {
    return Object.hasOwn(evidence, 'releaseAt')
  }
  return Object.hasOwn(record, 'releaseAt')
}

/**
 * Shared managed-Challenge marker check for v2 monthly delivery:
 * requires `releasePolicy === 'monthly'` and forbids any stored standalone `releaseAt`.
 */
export function isValidMonthlyManagedChallengeMarkers(challenge: object): boolean {
  return isMonthlyManagedChallenge(challenge) && !hasChallengeStandaloneReleaseAt(challenge)
}

/** An exact UTC instant with millisecond precision at most. Reject calendar normalization. */
export function parseMonthlyReleaseInstant(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,3}))?Z$/.exec(value)
  if (!match) return undefined
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return undefined
  const normalized = `${match[1]}.${(match[2] ?? '').padEnd(3, '0')}Z`
  return new Date(time).toISOString() === normalized ? time : undefined
}

export type MonthlyReleaseSlot =
  | { readonly date: string; readonly dayOfMonth: number; readonly status: 'break' }
  | {
      readonly date: string
      readonly dayOfMonth: number
      readonly status: 'withdrawn'
      readonly challengeId?: string
    }
  | {
      readonly date: string
      readonly dayOfMonth: number
      readonly status: 'scheduled'
      readonly challengeId: string
      readonly availableAt: number
    }

type InvalidMonthlySchedule = {
  readonly ok: false
  readonly reason: 'invalidMonth' | 'invalidSchedule' | 'invalidSlot' | 'duplicateSlot'
  readonly slotIndex?: number
}

type MonthlySchedule = {
  readonly ok: true
  readonly availableAt: number
  readonly previewAvailableAt?: number
  readonly slots: readonly MonthlyReleaseSlot[]
}

/**
 * Validates the complete declared roster, using the raw reference before dereferencing.
 * The published Challenge's existence, technical eligibility and assignment across months
 * still need to be verified by the caller.
 */
export function validateMonthlySchedule(month: Publication): MonthlySchedule | InvalidMonthlySchedule {
  const yearMonth = month.yearMonth
  const calendar = typeof yearMonth === 'string' ? parseYearMonth(yearMonth) : null
  if (monthlyReleaseContract(month) !== 'v2' || !calendar || month._id !== `month-${yearMonth}`
    || month.year !== calendar.year || month.month !== calendar.month) {
    return { ok: false, reason: 'invalidMonth' }
  }

  const availableAt = parseMonthlyReleaseInstant(readMarkerField(month, 'releaseEvidence', 'availableAt'))
  const hasPreview = hasMarkerField(month, 'releaseEvidence', 'previewAvailableAt')
  const previewAvailableAt = hasPreview
    ? parseMonthlyReleaseInstant(readMarkerField(month, 'releaseEvidence', 'previewAvailableAt'))
    : undefined
  if (availableAt === undefined || (hasPreview && (previewAvailableAt === undefined || previewAvailableAt > availableAt))) {
    return { ok: false, reason: 'invalidSchedule' }
  }

  const slots: MonthlyReleaseSlot[] = []
  const dates = new Set<string>()
  const challengeIds = new Set<string>()
  const hasExplicitSlots = Object.hasOwn(month, 'slots')
  const rawSlots = hasExplicitSlots ? month.slots : []
  if (!Array.isArray(rawSlots)) return { ok: false, reason: 'invalidSlot' }

  for (const [slotIndex, slot] of rawSlots.entries()) {
    if (!isRecord(slot) || !isValidCivilDate(slot.date) || slot.date.slice(0, 7) !== yearMonth
      || slot._key !== `day-${slot.date.slice(8)}` || slot.dayOfMonth !== Number(slot.date.slice(8))) {
      return { ok: false, reason: 'invalidSlot', slotIndex }
    }
    const slotEvidence = isRecord(slot.slotReleaseEvidence) ? slot.slotReleaseEvidence : undefined
    const hasReference = slotEvidence
      ? Object.hasOwn(slotEvidence, 'challenge')
      : Object.hasOwn(slot, 'rawChallengeRef')
        || Object.hasOwn(slot, 'challengeRef')
        || Object.hasOwn(slot, 'challenge')
    const reference = Object.hasOwn(slot, 'rawChallengeRef') && slot.rawChallengeRef !== null
      ? slot.rawChallengeRef
      : Object.hasOwn(slot, 'challengeRef') && slot.challengeRef !== null
        ? slot.challengeRef
        : isRecord(slot.challenge) && typeof slot.challenge._ref === 'string'
          ? slot.challenge._ref
          : slotEvidence && isRecord(slotEvidence.challenge)
            ? slotEvidence.challenge._ref
            : Object.hasOwn(slot, 'rawChallengeRef')
              ? slot.rawChallengeRef
              : undefined
    const hasOverride = hasMarkerField(slot, 'slotReleaseEvidence', 'availableAt')

    if (hasReference && (typeof reference !== 'string' || !/^[A-Za-z0-9_-]+$/.test(reference))) {
      return { ok: false, reason: 'invalidSlot', slotIndex }
    }
    const challengeId = typeof reference === 'string' ? reference : undefined
    if (dates.has(slot.date) || (challengeId !== undefined && challengeIds.has(challengeId))) {
      return { ok: false, reason: 'duplicateSlot', slotIndex }
    }
    dates.add(slot.date)
    if (challengeId !== undefined) challengeIds.add(challengeId)
    const date = slot.date
    const dayOfMonth = Number(date.slice(8))

    switch (slot.slotStatus) {
      case 'break':
        if (hasReference || hasOverride) return { ok: false, reason: 'invalidSlot', slotIndex }
        slots.push({ date, dayOfMonth, status: 'break' })
        break
      case 'withdrawn': {
        const hasReason = Object.hasOwn(slot, 'withdrawalReason')
          ? typeof slot.withdrawalReason === 'string' && slot.withdrawalReason.trim().length > 0
          : slot.hasWithdrawalReason === true
        if (hasOverride || !hasReason) {
          return { ok: false, reason: 'invalidSlot', slotIndex }
        }
        slots.push({ date, dayOfMonth, status: 'withdrawn', ...(challengeId && { challengeId }) })
        break
      }
      case 'scheduled': {
        const slotAvailableAt = hasOverride
          ? parseMonthlyReleaseInstant(readMarkerField(slot, 'slotReleaseEvidence', 'availableAt'))
          : availableAt
        if (!challengeId || slotAvailableAt === undefined || slotAvailableAt < availableAt) {
          return { ok: false, reason: 'invalidSlot', slotIndex }
        }
        slots.push({ date, dayOfMonth, status: 'scheduled', challengeId, availableAt: slotAvailableAt })
        break
      }
      default:
        return { ok: false, reason: 'invalidSlot', slotIndex }
    }
  }

  slots.sort((a, b) => a.dayOfMonth - b.dayOfMonth)
  return {
    ok: true,
    availableAt,
    ...(previewAvailableAt === undefined ? {} : { previewAvailableAt }),
    slots,
  }
}
