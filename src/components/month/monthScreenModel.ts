import type {
  EarnedDiscoveryProof,
  MonthDiscoverySummary,
  MonthGatewayChallengeType,
  MonthProgressData,
  MonthSlot,
  MonthSlotPreview,
} from '../../cms/reader/monthProvider.ts'
import {
  formatCanonicalChallengeId,
  parseCanonicalMonthlyDiscoveryId,
  parsePublicationYearMonth,
  parseStoredChallengeId,
} from '../../participation/identity.ts'
import {
  combineGatewayProgressWithStoredAwards,
  selectEarnedAward,
  selectEarnedAwardsForMonth,
  validateEarnedCardSnapshot,
} from '../../participation/awards.ts'
import { emptyReaderParticipationData } from '../../participation/model.ts'
import { selectChallengeParticipationView } from '../../participation/model.ts'
import type {
  CanonicalAwardId,
  CanonicalChallengeId,
  EarnedAwardRecord,
  EarnedScriptureCardSnapshot,
  LocalCalendarDate,
  ReaderParticipationData,
} from '../../participation/types.ts'

function toCanonicalCmsChallengeId(raw: string): CanonicalChallengeId | null {
  return parseStoredChallengeId(raw, 'cms') ?? formatCanonicalChallengeId('cms', raw)
}

/**
 * Pure, storage-free calendar, slot-state, and discovery presentation helpers
 * for the provisional R08A-6 Month Screen.
 */

export const MAX_MONTH_PROGRESS_IDS = 500
export const WEEKDAY_SHORT_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

export type MonthSlotStatus =
  | 'completed'
  | 'continue'
  | 'inProgress'
  | 'available'
  | 'comingSoon'
  | 'noChallenge'
  | 'unavailable'

export interface MonthSlotPresentation {
  readonly dayOfMonth: number
  readonly date: string
  readonly weekdayIndex: number // 0 = Mon .. 6 = Sun
  readonly weekdayLabel: string
  readonly status: MonthSlotStatus
  readonly statusLabel: string
  readonly interactive: boolean
  readonly title?: string
  readonly slug?: string
  readonly challengeId?: string
  readonly challengeType?: MonthGatewayChallengeType
  readonly completedOn?: LocalCalendarDate
  readonly previouslyCompleted?: boolean
}

export interface MonthCalendarCell {
  readonly weekdayIndex: number
  readonly dayOfMonth: number | null
  readonly slot: MonthSlotPresentation | null
}

export interface MonthCalendarWeek {
  readonly weekNumber: number
  readonly label: string
  readonly startDay: number
  readonly endDay: number
  readonly slots: readonly MonthSlotPresentation[]
  readonly cells: readonly MonthCalendarCell[]
}

export interface MonthDiscoveryPresentation {
  readonly discoveryId: string
  readonly kind: 'thematic' | 'fullMonth'
  /** Present for earned discoveries and the full-month goal; omitted for anonymous unearned thematic discoveries. */
  readonly title?: string
  readonly achievedCount: number
  readonly targetCount: number
  readonly isEarned: boolean
  readonly hasStoredAward: boolean
  readonly hasCardDisplay: boolean
  readonly awardId?: CanonicalAwardId
  readonly earnedOn?: LocalCalendarDate
  readonly cardViewed?: boolean
  readonly earnedCard?: EarnedScriptureCardSnapshot
}

export interface ResolvedDurableDiscoveryAward {
  readonly awardRecord: EarnedAwardRecord
  readonly validatedCard: EarnedScriptureCardSnapshot | null
}

export interface MonthCompletionSummary {
  readonly completedCount: number
  readonly totalChallenges: number
  readonly label: string
}

const YEAR_MONTH_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])$/

export function isValidYearMonth(value: string): boolean {
  return YEAR_MONTH_PATTERN.test(value.trim())
}

/** Returns 0 = Monday .. 6 = Sunday for a civil date without local timezone shifts. */
export function getMondayBasedWeekdayIndex(year: number, month: number, day: number): number {
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return (jsDay + 6) % 7
}

export function formatYearMonthHeading(yearMonth: string): string {
  if (!isValidYearMonth(yearMonth)) return yearMonth
  const year = Number(yearMonth.slice(0, 4))
  const month = Number(yearMonth.slice(5, 7))
  return new Intl.DateTimeFormat('en', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 15)))
}

export function formatShortMonthName(yearMonth: string): string {
  if (!isValidYearMonth(yearMonth)) return yearMonth
  const year = Number(yearMonth.slice(0, 4))
  const month = Number(yearMonth.slice(5, 7))
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 15)))
}

const CIVIL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Formats a civil `YYYY-MM-DD` date as `Wednesday | December 2, 2026` without
 * shifting it through the device time zone. Returns the input unchanged if invalid.
 */
export function formatCivilDateHeading(civilDate: string): string {
  const match = CIVIL_DATE_PATTERN.exec(civilDate)
  if (!match) return civilDate
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (date.toISOString().slice(0, 10) !== civilDate) return civilDate
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(date)
  const calendar = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
  return `${weekday} | ${calendar}`
}

export function formatCivilYearMonthFromDate(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
}

/**
 * Extracts canonical `cms:` completed Challenge IDs from `ReaderParticipationData`
 * for `POST /api/months/:yearMonth/progress`.
 *
 * When `slots` is supplied, intersects with the month's active `available` Challenge IDs
 * so multi-year readers with >500 lifetime completions never exceed the 500-ID gateway limit.
 */
export function extractCompletedCmsChallengeIdsForMonth(
  data: ReaderParticipationData,
  slots?: readonly (MonthSlot | MonthSlotPreview)[],
): string[] {
  let allowedIds: Set<CanonicalChallengeId> | null = null
  if (slots) {
    allowedIds = new Set<CanonicalChallengeId>()
    for (const slot of slots) {
      if (slot.availability === 'available') {
        const canonicalId = toCanonicalCmsChallengeId(slot.challengeId)
        if (canonicalId) allowedIds.add(canonicalId)
      }
    }
  }

  const result: string[] = []
  for (const id of Object.keys(data.completedChallenges)) {
    const canonical = parseStoredChallengeId(id, 'cms')
    if (!canonical) continue
    if (allowedIds && !allowedIds.has(canonical)) continue
    result.push(canonical)
    if (result.length >= MAX_MONTH_PROGRESS_IDS) break
  }
  return result
}

function resolvePriorityContinueChallengeId(
  slots: readonly (MonthSlot | MonthSlotPreview)[],
  data: ReaderParticipationData,
): CanonicalChallengeId | undefined {
  const inProgressIds: { challengeId: CanonicalChallengeId; updatedOn: string; dayOfMonth: number }[] = []

  for (const slot of slots) {
    if (slot.availability !== 'available') continue
    const canonicalId = toCanonicalCmsChallengeId(slot.challengeId)
    if (!canonicalId) continue
    const view = selectChallengeParticipationView(data, canonicalId)
    if (view.isInProgress && !view.isCompleted) {
      const updatedOn = data.inProgressChallenges[canonicalId]?.updatedOn ?? ''
      inProgressIds.push({
        challengeId: canonicalId,
        updatedOn,
        dayOfMonth: slot.dayOfMonth,
      })
    }
  }

  if (inProgressIds.length === 0) return undefined

  const lastOpenedId = data.lastOpenedChallenge?.challengeId
  if (lastOpenedId && inProgressIds.some(entry => entry.challengeId === lastOpenedId)) {
    return lastOpenedId
  }

  inProgressIds.sort((a, b) => {
    if (a.updatedOn !== b.updatedOn) return b.updatedOn.localeCompare(a.updatedOn)
    return b.dayOfMonth - a.dayOfMonth
  })
  return inProgressIds[0]?.challengeId
}

export function deriveMonthSlotPresentations(
  year: number,
  month: number,
  slots: readonly (MonthSlot | MonthSlotPreview)[],
  participationData?: ReaderParticipationData,
): MonthSlotPresentation[] {
  const continueChallengeId = participationData
    ? resolvePriorityContinueChallengeId(slots, participationData)
    : undefined

  return slots.map(slot => {
    const weekdayIndex = getMondayBasedWeekdayIndex(year, month, slot.dayOfMonth)
    const weekdayLabel = WEEKDAY_SHORT_LABELS[weekdayIndex]

    if (slot.availability === 'comingSoon') {
      return {
        dayOfMonth: slot.dayOfMonth,
        date: slot.date,
        weekdayIndex,
        weekdayLabel,
        status: 'comingSoon',
        statusLabel: 'Coming Soon',
        interactive: false,
        title: slot.title,
      }
    }

    if (slot.availability === 'noChallenge') {
      return {
        dayOfMonth: slot.dayOfMonth,
        date: slot.date,
        weekdayIndex,
        weekdayLabel,
        status: 'noChallenge',
        statusLabel: 'No Challenge',
        interactive: false,
      }
    }

    if (slot.availability === 'unavailable') {
      const formerId = 'formerChallengeId' in slot ? slot.formerChallengeId : undefined
      const previouslyCompleted = Boolean(
        formerId && participationData && Object.hasOwn(participationData.completedChallenges, formerId),
      )
      return {
        dayOfMonth: slot.dayOfMonth,
        date: slot.date,
        weekdayIndex,
        weekdayLabel,
        status: 'unavailable',
        statusLabel: 'Unavailable',
        interactive: false,
        ...(previouslyCompleted ? { previouslyCompleted: true } : {}),
      }
    }

    const canonicalId = toCanonicalCmsChallengeId(slot.challengeId)
    const view =
      participationData && canonicalId
        ? selectChallengeParticipationView(participationData, canonicalId)
        : null

    if (view?.isCompleted) {
      return {
        dayOfMonth: slot.dayOfMonth,
        date: slot.date,
        weekdayIndex,
        weekdayLabel,
        status: 'completed',
        statusLabel: 'Completed',
        interactive: true,
        title: slot.title,
        slug: slot.slug,
        challengeId: slot.challengeId,
        challengeType: slot.challengeType,
        ...(view.completedOn ? { completedOn: view.completedOn } : {}),
      }
    }

    if (view?.isInProgress) {
      const isContinue = canonicalId !== null && canonicalId === continueChallengeId
      return {
        dayOfMonth: slot.dayOfMonth,
        date: slot.date,
        weekdayIndex,
        weekdayLabel,
        status: isContinue ? 'continue' : 'inProgress',
        statusLabel: isContinue ? 'Continue' : 'In progress',
        interactive: true,
        title: slot.title,
        slug: slot.slug,
        challengeId: slot.challengeId,
        challengeType: slot.challengeType,
      }
    }

    return {
      dayOfMonth: slot.dayOfMonth,
      date: slot.date,
      weekdayIndex,
      weekdayLabel,
      status: 'available',
      statusLabel: 'Available',
      interactive: true,
      title: slot.title,
      slug: slot.slug,
      challengeId: slot.challengeId,
      challengeType: slot.challengeType,
    }
  })
}

/**
 * Groups civil-day slots into Monday–Sunday calendar weeks (preserving partial first
 * and last weeks with padded leading/trailing grid cells).
 */
export function groupMonthSlotsByWeek(
  yearMonth: string,
  presentations: readonly MonthSlotPresentation[],
): MonthCalendarWeek[] {
  if (presentations.length === 0) return []

  const shortMonth = formatShortMonthName(yearMonth)
  const weeks: MonthCalendarWeek[] = []
  let currentWeekSlots: MonthSlotPresentation[] = []

  const flushWeek = () => {
    if (currentWeekSlots.length === 0) return
    const first = currentWeekSlots[0]
    const last = currentWeekSlots[currentWeekSlots.length - 1]
    const cells: MonthCalendarCell[] = Array.from({ length: 7 }, (_, weekdayIndex) => {
      const match = currentWeekSlots.find(slot => slot.weekdayIndex === weekdayIndex) ?? null
      return {
        weekdayIndex,
        dayOfMonth: match ? match.dayOfMonth : null,
        slot: match,
      }
    })
    const label =
      first.dayOfMonth === last.dayOfMonth
        ? `${shortMonth} ${first.dayOfMonth}`
        : `${shortMonth} ${first.dayOfMonth}–${last.dayOfMonth}`

    weeks.push({
      weekNumber: weeks.length + 1,
      label,
      startDay: first.dayOfMonth,
      endDay: last.dayOfMonth,
      slots: currentWeekSlots,
      cells,
    })
    currentWeekSlots = []
  }

  const year = isValidYearMonth(yearMonth) ? Number(yearMonth.slice(0, 4)) : 2000
  const month = isValidYearMonth(yearMonth) ? Number(yearMonth.slice(5, 7)) : 1
  const firstDayWeekdayIndex = getMondayBasedWeekdayIndex(year, month, 1)
  let currentCalendarWeekIndex: number | null = null

  for (const slot of presentations) {
    const calendarWeekIndex = Math.floor((slot.dayOfMonth - 1 + firstDayWeekdayIndex) / 7)
    if (currentWeekSlots.length > 0 && currentCalendarWeekIndex !== calendarWeekIndex) {
      flushWeek()
    }
    currentCalendarWeekIndex = calendarWeekIndex
    currentWeekSlots.push(slot)
  }
  flushWeek()

  return weeks
}

/**
 * Resolves a durable `ReaderParticipationStore` award record and validates its stored
 * `EarnedScriptureCardSnapshot` against canonical discovery/month identity.
 * Returns `null` if no durable award exists or if month/discovery/card identity mismatches.
 */
export function resolveDurableDiscoveryAward(
  participationData: ReaderParticipationData | undefined,
  discoveryId: string,
  kind: 'thematic' | 'fullMonth',
  expectedMonthId: string,
): ResolvedDurableDiscoveryAward | null {
  const normalizedMonth = parsePublicationYearMonth(expectedMonthId)
  const parsedDiscovery = parseCanonicalMonthlyDiscoveryId(discoveryId)
  if (
    !participationData
    || !normalizedMonth
    || !parsedDiscovery
    || parsedDiscovery.publicationYearMonth !== normalizedMonth
    || parsedDiscovery.kind !== kind
  ) {
    return null
  }

  const candidate = selectEarnedAward(participationData, parsedDiscovery.awardId)
  if (
    !candidate
    || candidate.awardId !== parsedDiscovery.awardId
    || candidate.publicationYearMonth !== normalizedMonth
    || candidate.discoveryId !== parsedDiscovery.discoveryId
    || candidate.kind !== parsedDiscovery.kind
  ) {
    return null
  }

  let validatedCard: EarnedScriptureCardSnapshot | null = null
  if (candidate.earnedCard) {
    const snapshot = validateEarnedCardSnapshot(candidate.earnedCard, normalizedMonth)
    if (snapshot && (!candidate.cardDocumentId || candidate.cardDocumentId === snapshot.cardDocumentId)) {
      validatedCard = snapshot
    }
  }

  return {
    awardRecord: candidate,
    validatedCard,
  }
}

/**
 * Builds optional prior-earn proofs for thematic awards already durably stored for this month,
 * allowing `POST /api/months/:yearMonth/progress` to correlate an amended Discovery without
 * inventing positional mappings or creating an unearned slug oracle.
 */
export function extractEarnedDiscoveryProofsForMonth(
  participationData: ReaderParticipationData | null | undefined,
  expectedMonthId: string,
): EarnedDiscoveryProof[] {
  const normalizedMonth = parsePublicationYearMonth(expectedMonthId)
  if (!normalizedMonth || !participationData) return []
  const awards = selectEarnedAwardsForMonth(participationData, normalizedMonth)
  const proofs: EarnedDiscoveryProof[] = []
  for (const award of awards) {
    if (award.kind !== 'thematic') continue
    const durable = resolveDurableDiscoveryAward(
      participationData,
      award.discoveryId,
      'thematic',
      normalizedMonth,
    )
    if (!durable?.validatedCard || !award.cardDocumentId) continue
    proofs.push({
      discoveryId: award.discoveryId,
      cardDocumentId: award.cardDocumentId,
      imageUrl: durable.validatedCard.imageUrl,
    })
  }
  return proofs
}

/**
 * Thematic awards durably stored for the month whose Discovery the current gateway progress does
 * not identify (progress absent, or the reader's earned proof could not be correlated, e.g.
 * after an artwork revision, an award stored before its Card snapshot existed, or a retired
 * Discovery). Their place among the anonymous goals cannot be proven, so they must never be
 * matched by count or position.
 */
function selectUncorrelatedStoredThematicAwards(
  progress: MonthProgressData | null,
  normalizedMonth: string,
  participationData: ReaderParticipationData,
): EarnedAwardRecord[] {
  const representedIds = new Set((progress?.discoveries ?? []).map(d => d.discoveryId))
  return selectEarnedAwardsForMonth(participationData, normalizedMonth).filter(
    a => a.kind === 'thematic' && !representedIds.has(a.discoveryId),
  )
}

/**
 * Returns true when remaining anonymous thematic goals cannot be safely attributed because the
 * reader holds stored thematic awards for this month that are not correlated with the gateway's
 * Discoveries: gateway progress is unavailable (`progress === null`), or the progress is present
 * but an earned proof could not be matched. Durable earned Cards are always preserved; the
 * uncorrelated remaining goals are withheld instead of guessed or duplicated.
 */
export function hasUncorrelatedOfflineDiscoveries(
  summaries: readonly MonthDiscoverySummary[],
  progress: MonthProgressData | null,
  expectedMonthId: string,
  participationData?: ReaderParticipationData | null,
): boolean {
  const normalizedExpectedMonth = parsePublicationYearMonth(expectedMonthId)
  if (!normalizedExpectedMonth || !participationData) return false
  const validProgress = progress && progress.monthId === normalizedExpectedMonth ? progress : null
  const uncorrelated = selectUncorrelatedStoredThematicAwards(
    validProgress,
    normalizedExpectedMonth,
    participationData,
  )
  if (uncorrelated.length === 0) return false
  if (validProgress) {
    const storedIds = new Set(
      selectEarnedAwardsForMonth(participationData, normalizedExpectedMonth).map(a => a.discoveryId),
    )
    return validProgress.discoveries.some(
      d => d.kind === 'thematic' && !d.isEarned && !storedIds.has(d.discoveryId),
    )
  }
  return summaries.some(s => s.kind === 'thematic')
}

/**
 * Resolves Monthly Discoveries for an active or historical month, placing thematic
 * goals first and the full-month completion goal strictly LAST.
 * Unearned thematic discoveries stay anonymous (no title or descriptive slug).
 * Never invents qualifying mappings, exposes unearned Card details, or treats
 * un-admitted provisional gateway progress as a viewable stored Card.
 */
export function resolveMonthDiscoveryPresentations(
  summaries: readonly MonthDiscoverySummary[],
  progress: MonthProgressData | null,
  expectedMonthId: string,
  participationData?: ReaderParticipationData,
): MonthDiscoveryPresentation[] {
  const normalizedExpectedMonth = parsePublicationYearMonth(expectedMonthId)
  const validProgress =
    progress && normalizedExpectedMonth && progress.monthId === normalizedExpectedMonth
      ? progress
      : null
  const safeParticipation = participationData ?? emptyReaderParticipationData()
  const storedMonthAwards = normalizedExpectedMonth
    ? selectEarnedAwardsForMonth(safeParticipation, normalizedExpectedMonth)
    : []

  const buildFromDurable = (
    award: EarnedAwardRecord,
    fallbackTarget = 1,
  ): MonthDiscoveryPresentation | null => {
    const durable = resolveDurableDiscoveryAward(
      participationData,
      award.discoveryId,
      award.kind,
      expectedMonthId,
    )
    if (!durable) return null
    const hasCardDisplay = durable.validatedCard !== null
    const title =
      durable.validatedCard?.title
      ?? (award.kind === 'fullMonth'
        ? `Complete ${formatYearMonthHeading(award.publicationYearMonth)}`
        : 'Monthly Discovery')
    return {
      discoveryId: award.discoveryId,
      kind: award.kind,
      title,
      achievedCount: fallbackTarget,
      targetCount: fallbackTarget,
      isEarned: true,
      hasStoredAward: true,
      hasCardDisplay,
      awardId: durable.awardRecord.awardId,
      earnedOn: durable.awardRecord.earnedOn,
      cardViewed: durable.awardRecord.cardViewed,
      ...(hasCardDisplay && durable.validatedCard ? { earnedCard: durable.validatedCard } : {}),
    }
  }

  const combined: MonthDiscoveryPresentation[] = []
  const representedDiscoveryIds = new Set<string>()

  if (validProgress) {
    const combinedEntries = combineGatewayProgressWithStoredAwards(
      {
        monthId: normalizedExpectedMonth ?? expectedMonthId,
        discoveries: validProgress.discoveries,
      },
      safeParticipation,
    )

    // When a stored thematic award cannot be correlated with any gateway Discovery, every remaining
    // anonymous thematic goal could be that same goal; withhold them rather than duplicate or guess.
    const withholdAnonymousThematic = normalizedExpectedMonth
      ? selectUncorrelatedStoredThematicAwards(validProgress, normalizedExpectedMonth, safeParticipation).length > 0
      : false

    validProgress.discoveries.forEach((prog, index) => {
      if (
        withholdAnonymousThematic
        && prog.kind === 'thematic'
        && !prog.isEarned
        && !storedMonthAwards.some(a => a.discoveryId === prog.discoveryId)
      ) {
        return
      }
      const combinedEntry = combinedEntries[index]
      const durable = resolveDurableDiscoveryAward(
        participationData,
        prog.discoveryId,
        prog.kind,
        expectedMonthId,
      )
      const hasStoredAward = durable !== null
      const hasCardDisplay = durable !== null && durable.validatedCard !== null
      const isEarned = combinedEntry?.effectiveEarned ?? false
      const title =
        prog.kind === 'fullMonth' || isEarned
          ? (prog.title ?? combinedEntry?.title ?? durable?.validatedCard?.title)
          : undefined

      representedDiscoveryIds.add(prog.discoveryId)
      combined.push({
        discoveryId: prog.discoveryId,
        kind: prog.kind,
        ...(title ? { title } : {}),
        achievedCount: prog.achievedCount,
        targetCount: prog.targetCount,
        isEarned,
        hasStoredAward,
        hasCardDisplay,
        ...(durable
          ? {
              awardId: durable.awardRecord.awardId,
              earnedOn: durable.awardRecord.earnedOn,
              cardViewed: durable.awardRecord.cardViewed,
            }
          : {}),
        ...(hasCardDisplay && durable?.validatedCard
          ? { earnedCard: durable.validatedCard }
          : {}),
      })
    })

    // Preserve any durably earned awards for this month that are not represented as earned
    // in the current gateway progress payload (e.g., after a later editorial amendment or removal).
    for (const storedAward of storedMonthAwards) {
      if (representedDiscoveryIds.has(storedAward.discoveryId)) continue
      const preserved = buildFromDurable(storedAward)
      if (preserved) {
        representedDiscoveryIds.add(preserved.discoveryId)
        combined.push(preserved)
      }
    }
  } else {
    const storedThematic = storedMonthAwards.filter(a => a.kind === 'thematic')
    for (const award of storedThematic) {
      const item = buildFromDurable(award)
      if (item) {
        representedDiscoveryIds.add(item.discoveryId)
        combined.push(item)
      }
    }

    // Without gateway progress, anonymous thematic summaries cannot be safely correlated
    // with stored thematic awards by position or count (doing so would misreport target counts
    // when a non-first rule was earned or hide a new goal behind a retired earned award).
    // Only render anonymous thematic summaries offline when the reader has zero stored thematic
    // awards for this month; otherwise preserve all stored awards and surface an explicit
    // unavailable notice for remaining progress.
    if (storedThematic.length === 0) {
      const thematicSummaries = summaries.filter(s => s.kind === 'thematic')
      for (const summary of thematicSummaries) {
        combined.push({
          discoveryId: summary.discoveryId,
          kind: 'thematic',
          achievedCount: 0,
          targetCount: summary.targetCount,
          isEarned: false,
          hasStoredAward: false,
          hasCardDisplay: false,
        })
      }
    }

    const fullMonthSummary = summaries.find(s => s.kind === 'fullMonth')
    if (fullMonthSummary) {
      const durable = resolveDurableDiscoveryAward(
        participationData,
        fullMonthSummary.discoveryId,
        'fullMonth',
        expectedMonthId,
      )
      const hasStoredAward = durable !== null
      const hasCardDisplay = durable !== null && durable.validatedCard !== null
      representedDiscoveryIds.add(fullMonthSummary.discoveryId)
      combined.push({
        discoveryId: fullMonthSummary.discoveryId,
        kind: 'fullMonth',
        ...(fullMonthSummary.title ? { title: fullMonthSummary.title } : {}),
        achievedCount: hasStoredAward ? fullMonthSummary.targetCount : 0,
        targetCount: fullMonthSummary.targetCount,
        isEarned: hasStoredAward,
        hasStoredAward,
        hasCardDisplay,
        ...(durable
          ? {
              awardId: durable.awardRecord.awardId,
              earnedOn: durable.awardRecord.earnedOn,
              cardViewed: durable.awardRecord.cardViewed,
            }
          : {}),
        ...(hasCardDisplay && durable?.validatedCard
          ? { earnedCard: durable.validatedCard }
          : {}),
      })
    } else {
      const storedFull = storedMonthAwards.find(a => a.kind === 'fullMonth')
      if (storedFull && !representedDiscoveryIds.has(storedFull.discoveryId)) {
        const preserved = buildFromDurable(storedFull)
        if (preserved) combined.push(preserved)
      }
    }
  }

  const thematic = combined.filter(d => d.kind === 'thematic')
  const fullMonth = combined.filter(d => d.kind === 'fullMonth')
  return [...thematic, ...fullMonth]
}

export function deriveMonthCompletionSummary(
  totalChallenges: number,
  slots: readonly MonthSlotPresentation[],
  progress: MonthProgressData | null,
  expectedMonthId: string,
): MonthCompletionSummary {
  const localCompletedCount = slots.filter(
    slot => slot.status === 'completed' || slot.previouslyCompleted === true,
  ).length
  const validProgress = progress && progress.monthId === expectedMonthId ? progress : null
  const completedCount = validProgress ? validProgress.completedInMonthCount : localCompletedCount
  const total = validProgress ? validProgress.totalChallenges : totalChallenges
  return {
    completedCount,
    totalChallenges: total,
    label: `${completedCount} of ${total} Challenges`,
  }
}
