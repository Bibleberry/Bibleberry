export type ReleaseEligibilityFailureReason =
  | 'invalidTimestamp'
  | 'embargoed'

export type ReleaseEligibilityResult =
  | {
      readonly isEligible: true
      readonly releaseTime: number
      readonly releaseDate: Date
    }
  | {
      readonly isEligible: false
      readonly reason: ReleaseEligibilityFailureReason
      readonly releaseTime?: number
      readonly releaseDate?: Date
    }

export type ReleaseEligibilityChallengeInput = {
  readonly releaseAtUtc?: string | null
  readonly calendarSlot?: {
    readonly publicationDate?: string
  } | null
}

/**
 * Pure release-eligibility evaluator (Track A, A4.1).
 *
 * Verifies a published Challenge has crossed its authored release boundary.
 * Rejects missing or unparseable
 * timestamps, and future-released (embargoed) records.
 */
export function evaluateChallengeReleaseEligibility(
  challenge: ReleaseEligibilityChallengeInput,
  now: Date = new Date(),
): ReleaseEligibilityResult {
  if (!challenge || typeof challenge !== 'object') {
    return { isEligible: false, reason: 'invalidTimestamp' }
  }

  if (
    typeof challenge.releaseAtUtc !== 'string' ||
    challenge.releaseAtUtc.trim().length === 0
  ) {
    return { isEligible: false, reason: 'invalidTimestamp' }
  }

  const releaseTime = Date.parse(challenge.releaseAtUtc)
  if (!Number.isFinite(releaseTime)) {
    return { isEligible: false, reason: 'invalidTimestamp' }
  }

  const nowTime = now.getTime()
  if (!Number.isFinite(nowTime)) {
    return { isEligible: false, reason: 'invalidTimestamp' }
  }

  const releaseDate = new Date(releaseTime)

  if (releaseTime > nowTime) {
    return {
      isEligible: false,
      reason: 'embargoed',
      releaseTime,
      releaseDate,
    }
  }

  return {
    isEligible: true,
    releaseTime,
    releaseDate,
  }
}
