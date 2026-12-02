import { validateEarnedCardSnapshot } from '../../participation/awards.ts'
import {
  parseCardDocumentId,
  parseLocalCalendarDate,
  parseMonthlyAwardIdParts,
  parsePublicationYearMonth,
} from '../../participation/identity.ts'
import { distinctCompletedChallengeCount } from '../../participation/model.ts'
import type {
  CanonicalAwardId,
  EarnedAwardRecord,
  EarnedScriptureCardSnapshot,
  LocalCalendarDate,
  MonthlyAwardKind,
  PublicationYearMonth,
  ReaderParticipationData,
} from '../../participation/types.ts'

/**
 * Pure, platform-neutral domain and projection model for the Field Notebook
 * earned-only collection (R14-7 / Issue #115).
 *
 * Architectural guarantees:
 * - Zero browser (`window`, `localStorage`), network (`fetch`), or React dependencies.
 * - Earned-only authority: reads `ReaderParticipationData.earnedAwards` and never
 *   fabricates unearned cards, gray placeholders, or unpublished month metadata.
 * - Preserves `publicationYearMonth` and `earnedOn` distinctly so late-earned
 *   historical awards remain filed under their original publication month.
 * - Never modifies `cardViewed`, `hubAnnouncementAcked`, or `earnedOn`.
 */

export interface NotebookEarnedCardItem {
  readonly awardId: CanonicalAwardId
  readonly kind: MonthlyAwardKind
  readonly kindLabel: string
  readonly publicationYearMonth: PublicationYearMonth
  readonly publicationYear: number
  readonly publicationMonth: number
  readonly publicationMonthHeading: string
  readonly discoveryId: string
  readonly earnedOn: LocalCalendarDate
  readonly earnedDateLabel: string
  readonly cardViewed: boolean
  readonly hubAnnouncementAcked: boolean
  readonly cardDocumentId?: string
  readonly title: string
  readonly hasCardSnapshot: boolean
  readonly earnedCard?: EarnedScriptureCardSnapshot
  readonly theologicalThemes: readonly string[]
  readonly scriptureBook?: string
  readonly scriptureReference?: string
  readonly scriptureTranslation?: string
}

export interface NotebookMonthGroup {
  readonly yearMonth: PublicationYearMonth
  readonly monthHeading: string
  readonly cards: readonly NotebookEarnedCardItem[]
}

export interface NotebookLifetimeDisplay {
  readonly distinctCompletedChallenges: number
  readonly earnedCardCount: number
  readonly unviewedCardCount: number
  readonly headline: string
}

export interface NotebookCollectionProjection {
  readonly allEarnedCards: readonly NotebookEarnedCardItem[]
  readonly itemsByAwardId: Readonly<Record<string, NotebookEarnedCardItem>>
  /** Publication months that hold at least one earned Card, newest month first. */
  readonly monthGroups: readonly NotebookMonthGroup[]
  readonly lifetime: NotebookLifetimeDisplay
}

const MONTH_HEADING_FORMATTER = new Intl.DateTimeFormat('en', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const EARNED_DATE_FORMATTER = new Intl.DateTimeFormat('en', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

export function getNotebookKindLabel(kind: MonthlyAwardKind): string {
  return kind === 'fullMonth' ? 'Full-Month Scripture Card' : 'Thematic Scripture Card'
}

export function formatPublicationMonthHeading(yearMonth: string): string {
  const valid = parsePublicationYearMonth(yearMonth)
  if (!valid) return yearMonth
  const year = Number(valid.slice(0, 4))
  const month = Number(valid.slice(5, 7))
  return MONTH_HEADING_FORMATTER.format(new Date(Date.UTC(year, month - 1, 15)))
}

export function formatNotebookEarnedDate(earnedOn: LocalCalendarDate): string {
  const valid = parseLocalCalendarDate(earnedOn)
  if (!valid) return String(earnedOn)
  const year = Number(valid.slice(0, 4))
  const month = Number(valid.slice(5, 7))
  const day = Number(valid.slice(8, 10))
  return EARNED_DATE_FORMATTER.format(new Date(Date.UTC(year, month - 1, day)))
}

function validateAndProjectAwardRecord(
  recordKey: string,
  record: unknown,
): NotebookEarnedCardItem | null {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) {
    return null
  }

  const candidate = record as Partial<EarnedAwardRecord>
  const parsedKey = parseMonthlyAwardIdParts(recordKey)
  if (!parsedKey) return null

  if (
    candidate.awardId !== parsedKey.awardId
    || candidate.kind !== parsedKey.kind
    || candidate.publicationYearMonth !== parsedKey.publicationYearMonth
    || candidate.discoveryId !== parsedKey.discoveryId
  ) {
    return null
  }

  const earnedOn = parseLocalCalendarDate(candidate.earnedOn)
  if (!earnedOn) return null

  if (
    typeof candidate.cardViewed !== 'boolean'
    || typeof candidate.hubAnnouncementAcked !== 'boolean'
  ) {
    return null
  }

  const validatedDocId =
    candidate.cardDocumentId !== undefined
      ? parseCardDocumentId(candidate.cardDocumentId) ?? undefined
      : undefined

  // If a stored cardDocumentId is present but malformed, reject the snapshot while preserving
  // the earned award identity if needed; if present and mismatched against snapshot, reject snapshot.
  const candidateSnapshot =
    candidate.earnedCard !== undefined
      ? validateEarnedCardSnapshot(candidate.earnedCard, parsedKey.publicationYearMonth)
      : null

  const docIdMatchesSnapshot =
    candidateSnapshot !== null
    && (candidate.cardDocumentId === undefined
      || (validatedDocId !== undefined && validatedDocId === candidateSnapshot.cardDocumentId))

  const validatedCard = docIdMatchesSnapshot ? candidateSnapshot : undefined
  const kindLabel = getNotebookKindLabel(parsedKey.kind)
  const publicationYear = Number(parsedKey.publicationYearMonth.slice(0, 4))
  const publicationMonth = Number(parsedKey.publicationYearMonth.slice(5, 7))

  return Object.freeze({
    awardId: parsedKey.awardId,
    kind: parsedKey.kind,
    kindLabel,
    publicationYearMonth: parsedKey.publicationYearMonth,
    publicationYear,
    publicationMonth,
    publicationMonthHeading: formatPublicationMonthHeading(parsedKey.publicationYearMonth),
    discoveryId: parsedKey.discoveryId,
    earnedOn,
    earnedDateLabel: formatNotebookEarnedDate(earnedOn),
    cardViewed: candidate.cardViewed,
    hubAnnouncementAcked: candidate.hubAnnouncementAcked,
    ...(validatedCard
      ? { cardDocumentId: validatedCard.cardDocumentId }
      : validatedDocId
        ? { cardDocumentId: validatedDocId }
        : {}),
    title: validatedCard ? validatedCard.title : kindLabel,
    hasCardSnapshot: validatedCard !== undefined,
    ...(validatedCard ? { earnedCard: validatedCard } : {}),
    theologicalThemes: validatedCard?.theologicalThemes ?? Object.freeze([]),
    ...(validatedCard
      ? {
          scriptureBook: validatedCard.scripture.book,
          scriptureReference: validatedCard.scripture.reference,
          scriptureTranslation: validatedCard.scripture.translation,
        }
      : {}),
  })
}

export function projectValidatedEarnedAwards(
  data: ReaderParticipationData,
): readonly NotebookEarnedCardItem[] {
  if (!data || typeof data !== 'object' || !data.earnedAwards || typeof data.earnedAwards !== 'object') {
    return Object.freeze([])
  }

  const items: NotebookEarnedCardItem[] = []
  const seen = new Set<string>()

  for (const [key, record] of Object.entries(data.earnedAwards)) {
    const projected = validateAndProjectAwardRecord(key, record)
    if (!projected || seen.has(projected.awardId)) {
      continue
    }
    seen.add(projected.awardId)
    items.push(projected)
  }

  // All Earned Cards ordering: newest-earned-first, stable canonical awardId ascending tie-breaker
  items.sort((left, right) => {
    if (left.earnedOn !== right.earnedOn) {
      return right.earnedOn.localeCompare(left.earnedOn)
    }
    return left.awardId.localeCompare(right.awardId)
  })

  return Object.freeze(items)
}

/** Groups earned Cards under their original publication month, newest month first. */
export function groupNotebookCardsByMonth(
  cards: readonly NotebookEarnedCardItem[],
): readonly NotebookMonthGroup[] {
  const byMonth = new Map<PublicationYearMonth, NotebookEarnedCardItem[]>()
  for (const card of cards) {
    const group = byMonth.get(card.publicationYearMonth)
    if (group) group.push(card)
    else byMonth.set(card.publicationYearMonth, [card])
  }
  return Object.freeze(
    [...byMonth.entries()]
      .sort(([left], [right]) => right.localeCompare(left))
      .map(([yearMonth, monthCards]) => Object.freeze({
        yearMonth,
        monthHeading: formatPublicationMonthHeading(yearMonth),
        // Within a month: thematic Cards first, then the full-month Card, in earned order.
        cards: Object.freeze([...monthCards].sort((left, right) =>
          (left.kind === right.kind ? 0 : left.kind === 'thematic' ? -1 : 1)
          || left.earnedOn.localeCompare(right.earnedOn)
          || left.awardId.localeCompare(right.awardId))),
      })),
  )
}

export function buildNotebookLifetimeDisplay(
  data: ReaderParticipationData,
  earnedCards: readonly NotebookEarnedCardItem[],
): NotebookLifetimeDisplay {
  const distinctCompletedChallenges = distinctCompletedChallengeCount(data)
  const earnedCardCount = earnedCards.length
  const unviewedCardCount = earnedCards.reduce(
    (sum, card) => sum + (card.cardViewed ? 0 : 1),
    0,
  )

  const challengeNoun = distinctCompletedChallenges === 1 ? 'Challenge' : 'Challenges'
  const headline = `${distinctCompletedChallenges} ${challengeNoun} Completed`

  return Object.freeze({
    distinctCompletedChallenges,
    earnedCardCount,
    unviewedCardCount,
    headline,
  })
}

export function buildNotebookCollectionProjection(
  data: ReaderParticipationData,
): NotebookCollectionProjection {
  const allEarnedCards = projectValidatedEarnedAwards(data)
  const itemsByAwardId: Record<string, NotebookEarnedCardItem> = {}
  for (const item of allEarnedCards) {
    itemsByAwardId[item.awardId] = item
  }

  return Object.freeze({
    allEarnedCards,
    itemsByAwardId: Object.freeze(itemsByAwardId),
    monthGroups: groupNotebookCardsByMonth(allEarnedCards),
    lifetime: buildNotebookLifetimeDisplay(data, allEarnedCards),
  })
}
