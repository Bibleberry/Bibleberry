import { isValidCivilDate, parseYearMonth } from './localRelease.ts'

type Publication = Record<string, unknown>
type MonthlyReleaseContract = 'legacy' | 'v2' | 'invalid'

function isRecord(value: unknown): value is Publication {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Raw records must preserve field presence, including an explicitly null discriminator. */
export function monthlyReleaseContract(month: Publication): MonthlyReleaseContract {
  if (Object.hasOwn(month, 'releaseContractVersion')) {
    return month.releaseContractVersion === 2 ? 'v2' : 'invalid'
  }
  if (month.hasVersionedMonthlyRelease === true || Object.hasOwn(month, 'availableAt') || Object.hasOwn(month, 'previewAvailableAt')) {
    return 'invalid'
  }
  if (Array.isArray(month.slots) && month.slots.some(slot =>
    isRecord(slot) && (slot.slotStatus === 'break' || Object.hasOwn(slot, 'availableAt')
      || (isRecord(slot.challenge) && hasChallengeReleasePolicy(slot.challenge))),
  )) {
    return 'invalid'
  }
  return 'legacy'
}

/** Managed Challenges cannot enter the legacy serving or award path. */
export function hasChallengeReleasePolicy(challenge: object): boolean {
  return Object.hasOwn(challenge, 'releasePolicy')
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

  const availableAt = parseMonthlyReleaseInstant(month.availableAt)
  const hasPreview = Object.hasOwn(month, 'previewAvailableAt')
  const previewAvailableAt = hasPreview ? parseMonthlyReleaseInstant(month.previewAvailableAt) : undefined
  if (availableAt === undefined || (hasPreview && (previewAvailableAt === undefined || previewAvailableAt > availableAt))) {
    return { ok: false, reason: 'invalidSchedule' }
  }

  const slots: MonthlyReleaseSlot[] = []
  const dates = new Set<string>()
  const challengeIds = new Set<string>()
  const rawSlots = Object.hasOwn(month, 'slots') ? month.slots : []
  if (!Array.isArray(rawSlots)) return { ok: false, reason: 'invalidSlot' }

  for (const [slotIndex, slot] of rawSlots.entries()) {
    if (!isRecord(slot) || !isValidCivilDate(slot.date) || slot.date.slice(0, 7) !== yearMonth
      || slot._key !== `day-${slot.date.slice(8)}` || slot.dayOfMonth !== Number(slot.date.slice(8))) {
      return { ok: false, reason: 'invalidSlot', slotIndex }
    }
    const hasReference = Object.hasOwn(slot, 'rawChallengeRef') || Object.hasOwn(slot, 'challenge')
    const reference = Object.hasOwn(slot, 'rawChallengeRef')
      ? slot.rawChallengeRef
      : isRecord(slot.challenge) ? slot.challenge._ref : undefined
    const hasOverride = Object.hasOwn(slot, 'availableAt')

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
      case 'withdrawn':
        if (hasOverride || typeof slot.withdrawalReason !== 'string' || !slot.withdrawalReason.trim()) {
          return { ok: false, reason: 'invalidSlot', slotIndex }
        }
        slots.push({ date, dayOfMonth, status: 'withdrawn', ...(challengeId && { challengeId }) })
        break
      case 'scheduled': {
        const slotAvailableAt = hasOverride ? parseMonthlyReleaseInstant(slot.availableAt) : availableAt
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
