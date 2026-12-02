import { isValidCivilDate } from '../../src/gateway/localRelease.ts'
import {
  validateAndProjectMonthDetail,
  validateAndProjectMonthPreview,
  validateAndProjectNewsArticle,
} from '../../src/gateway/monthlyProjection.ts'
import { isReleasedCard, isScheduledMonth } from '../../src/gateway/publicationIntent.ts'
import { isPlainObject, validateAndProjectChallenge } from '../../src/gateway/projection.ts'
import type { GatewayServerContext } from '../../src/gateway/types.ts'
import { stripDraftPrefix } from './contract.ts'
import type { InspectedDocument } from './documents.ts'

export type PublicationIntentStatus =
  | 'draft'
  | 'withdrawn'
  | 'held'
  | 'scheduled'
  | 'released'
  | 'published'

export interface DeliveryEvaluationClock {
  readonly authorizedLocalDate: string
  readonly nowIso?: string
}

export interface DocumentDeliveryAssessment {
  readonly id: string
  readonly type: InspectedDocument['type']
  readonly publicationIntent: PublicationIntentStatus
  readonly preparedValid: true
  readonly currentlyReleased: boolean | 'not-evaluated'
  readonly releasePhase?: 'advancePreview' | 'active' | 'historical' | 'released' | 'unreleased'
  readonly releaseReason?: string
}

export interface TrancheDeliveryAssessment {
  readonly contractId: string
  readonly supportsVersion2Monthly: boolean
  readonly evaluationDate: string | null
  readonly documents: readonly DocumentDeliveryAssessment[]
  readonly importReady: false
}

/**
 * Explicit target-adapter boundary so a future accepted #515 version 2 monthly
 * delivery adapter can be plugged in without rewriting package validation or planning.
 */
export interface DeliveryContractAdapter {
  readonly contractId: string
  readonly supportsVersion2Monthly: boolean
  evaluateTranche(
    documents: ReadonlyMap<string, InspectedDocument>,
    target: { readonly projectId: string; readonly dataset: string },
    clock?: DeliveryEvaluationClock,
  ): TrancheDeliveryAssessment
}

const IMAGE_ASSET_REF_PATTERN = /^image-([0-9a-f]{40})-([1-9][0-9]*x[1-9][0-9]*)-png$/

function slugString(value: unknown): string | undefined {
  return isPlainObject(value) && typeof value.current === 'string' ? value.current : undefined
}

function refString(value: unknown): string | undefined {
  return isPlainObject(value) && typeof value._ref === 'string' ? value._ref : undefined
}

function projectImageUrl(
  rawImage: unknown,
  target: { readonly projectId: string; readonly dataset: string },
): string | undefined {
  if (!isPlainObject(rawImage)) return undefined
  const ref = refString(rawImage.asset)
  if (!ref) return undefined
  const match = IMAGE_ASSET_REF_PATTERN.exec(ref)
  if (!match) return undefined
  return `https://cdn.sanity.io/images/${target.projectId}/${target.dataset}/${match[1]}-${match[2]}.png`
}

function projectCoverImage(
  rawCover: unknown,
  target: { readonly projectId: string; readonly dataset: string },
): { url: string; alt: string } | undefined {
  if (!isPlainObject(rawCover)) return undefined
  const url = projectImageUrl(rawCover, target)
  const alt = typeof rawCover.alt === 'string' ? rawCover.alt : ''
  if (!url) return undefined
  return { url, alt }
}

export function derivePublicationIntent(document: InspectedDocument): PublicationIntentStatus {
  if (document.id.startsWith('drafts.')) return 'draft'
  if (document.raw.withdrawn === true) return 'withdrawn'
  if (document.type === 'monthlyPublication') {
    return isScheduledMonth(document.raw) ? 'scheduled' : 'held'
  }
  if (document.type === 'scriptureCard') {
    return isReleasedCard(document.raw) ? 'released' : 'held'
  }
  return 'published'
}

function projectChallengeForGateway(
  document: InspectedDocument,
  documents: ReadonlyMap<string, InspectedDocument>,
): Record<string, unknown> {
  const { raw } = document
  const baseId = stripDraftPrefix(document.id)
  const seriesRef = refString(raw.series)
  const seriesDoc = seriesRef ? documents.get(seriesRef) : undefined
  const publishedSeries = seriesDoc && !seriesDoc.id.startsWith('drafts.') && seriesDoc.type === 'challengeSeries'
    ? {
        _id: seriesDoc.id,
        title: seriesDoc.raw.title,
        slug: slugString(seriesDoc.raw.slug),
      }
    : undefined

  const monthlyAssignments: Record<string, unknown>[] = []
  for (const candidate of documents.values()) {
    if (candidate.type !== 'monthlyPublication' || candidate.id.startsWith('drafts.')) continue
    const rawSlots = Array.isArray(candidate.raw.slots) ? candidate.raw.slots : []
    const matchingSlots = rawSlots
      .filter(slot => isPlainObject(slot) && refString(slot.challenge) === baseId)
      .map(slot => {
        const record = slot as Record<string, unknown>
        return {
          _key: record._key,
          dayOfMonth: record.dayOfMonth,
          date: record.date,
          slotStatus: record.slotStatus,
          challengeRef: baseId,
        }
      })
    if (matchingSlots.length > 0) {
      monthlyAssignments.push({
        _id: candidate.id,
        yearMonth: candidate.raw.yearMonth,
        year: candidate.raw.year,
        month: candidate.raw.month,
        title: candidate.raw.title,
        publicationStatus: candidate.raw.publicationStatus,
        withdrawn: candidate.raw.withdrawn,
        slots: matchingSlots,
      })
    }
  }

  return {
    ...raw,
    slug: slugString(raw.slug),
    ...(seriesRef ? { seriesRef } : {}),
    ...(publishedSeries ? { series: publishedSeries } : {}),
    monthlyAssignments,
  }
}

function projectCardForGateway(
  document: InspectedDocument,
  target: { readonly projectId: string; readonly dataset: string },
): Record<string, unknown> {
  const { raw } = document
  const artworkUrl = projectImageUrl(raw.artwork, target)
  return {
    ...raw,
    slug: slugString(raw.slug),
    artwork: artworkUrl ? { url: artworkUrl } : undefined,
  }
}

function projectMonthForGateway(
  document: InspectedDocument,
  documents: ReadonlyMap<string, InspectedDocument>,
  target: { readonly projectId: string; readonly dataset: string },
): Record<string, unknown> {
  const { raw } = document
  const rawSlots = Array.isArray(raw.slots) ? raw.slots : []

  const challengeMonthMap = new Map<string, string[]>()
  for (const candidate of documents.values()) {
    if (candidate.type !== 'monthlyPublication' || candidate.id.startsWith('drafts.')) continue
    const slots = Array.isArray(candidate.raw.slots) ? candidate.raw.slots : []
    for (const slot of slots) {
      if (!isPlainObject(slot)) continue
      const cRef = refString(slot.challenge)
      if (!cRef) continue
      const existing = challengeMonthMap.get(cRef) ?? []
      if (!existing.includes(candidate.id)) existing.push(candidate.id)
      challengeMonthMap.set(cRef, existing)
    }
  }

  const projectedSlots = rawSlots.map(slot => {
    if (!isPlainObject(slot)) return slot
    const challengeRef = refString(slot.challenge)
    const challengeDoc = challengeRef ? documents.get(challengeRef) : undefined
    const publishedChallenge = challengeDoc && !challengeDoc.id.startsWith('drafts.') && challengeDoc.type === 'challenge'
      ? {
          ...challengeDoc.raw,
          slug: slugString(challengeDoc.raw.slug),
          assignedMonthIds: challengeMonthMap.get(challengeRef!) ?? [],
        }
      : undefined
    return {
      ...slot,
      ...(challengeRef ? { rawChallengeRef: challengeRef } : {}),
      challenge: publishedChallenge,
    }
  })

  const projectCardContainer = (container: Record<string, unknown>) => {
    const rawCardRef = refString(container.card)
    const cardDoc = rawCardRef ? documents.get(rawCardRef) : undefined
    const publishedCard = cardDoc && !cardDoc.id.startsWith('drafts.') && cardDoc.type === 'scriptureCard'
      ? projectCardForGateway(cardDoc, target)
      : undefined
    return {
      ...container,
      ...(rawCardRef ? { rawCardRef } : {}),
      ...(rawCardRef ? { card: publishedCard } : {}),
    }
  }

  const projectedDiscoveries = Array.isArray(raw.discoveries)
    ? raw.discoveries.map(item => isPlainObject(item) ? projectCardContainer(item) : item)
    : undefined

  const projectedFullMonthCard = isPlainObject(raw.fullMonthCard)
    ? projectCardContainer(raw.fullMonthCard)
    : undefined

  const coverImage = projectCoverImage(raw.coverImage, target)
  return {
    ...raw,
    ...(coverImage ? { coverImage } : {}),
    slots: projectedSlots,
    ...(projectedDiscoveries ? { discoveries: projectedDiscoveries } : {}),
    ...(projectedFullMonthCard ? { fullMonthCard: projectedFullMonthCard } : {}),
  }
}

function projectNewsForGateway(
  document: InspectedDocument,
  documents: ReadonlyMap<string, InspectedDocument>,
  target: { readonly projectId: string; readonly dataset: string },
): Record<string, unknown> {
  const { raw } = document
  const relatedMonthRef = refString(raw.relatedMonth)
  const monthDoc = relatedMonthRef ? documents.get(relatedMonthRef) : undefined
  const publishedMonth = monthDoc && !monthDoc.id.startsWith('drafts.') && monthDoc.type === 'monthlyPublication'
    ? {
        _id: monthDoc.id,
        yearMonth: monthDoc.raw.yearMonth,
        year: monthDoc.raw.year,
        month: monthDoc.raw.month,
        publicationStatus: monthDoc.raw.publicationStatus,
        withdrawn: monthDoc.raw.withdrawn,
      }
    : undefined
  const coverImage = projectCoverImage(raw.coverImage, target)
  return {
    ...raw,
    slug: slugString(raw.slug),
    ...(coverImage ? { coverImage } : {}),
    ...(relatedMonthRef ? { relatedMonth: publishedMonth } : {}),
  }
}

function evaluateScriptureCardLegacy(document: InspectedDocument): {
  currentlyReleased: boolean
  releasePhase: 'released' | 'unreleased'
  releaseReason?: string
} {
  if (document.id.startsWith('drafts.')) {
    return { currentlyReleased: false, releasePhase: 'unreleased', releaseReason: 'draftDocument' }
  }
  if (document.raw.withdrawn === true) {
    return { currentlyReleased: false, releasePhase: 'unreleased', releaseReason: 'withdrawn' }
  }
  if (!isReleasedCard(document.raw)) {
    return { currentlyReleased: false, releasePhase: 'unreleased', releaseReason: 'embargoed' }
  }
  const rights = isPlainObject(document.raw.rightsAndAttribution) ? document.raw.rightsAndAttribution : undefined
  if (rights?.usageRightsConfirmed !== true) {
    return { currentlyReleased: false, releasePhase: 'unreleased', releaseReason: 'unconfirmedArtworkRights' }
  }
  const citation = isPlainObject(document.raw.scriptureCitation) ? document.raw.scriptureCitation : undefined
  const translation = typeof citation?.translation === 'string' ? citation.translation.trim() : ''
  if (translation.toLowerCase() !== 'not configured' && citation?.usageRightsConfirmed !== true) {
    return { currentlyReleased: false, releasePhase: 'unreleased', releaseReason: 'unlicensedScripture' }
  }
  return { currentlyReleased: true, releasePhase: 'released' }
}

/**
 * Isolated read-only adapter that delegates delivery eligibility checks to the
 * currently accepted legacy gateway validators (#520 / #522).
 */
export const legacyDeliveryAdapter: DeliveryContractAdapter = {
  contractId: 'legacy-v1',
  supportsVersion2Monthly: false,

  evaluateTranche(documents, target, clock): TrancheDeliveryAssessment {
    const validClock = clock && isValidCivilDate(clock.authorizedLocalDate) ? clock : undefined
    const evaluationDate = validClock?.authorizedLocalDate ?? null
    const nowIso = validClock?.nowIso ?? (evaluationDate ? `${evaluationDate}T12:00:00Z` : undefined)
    const nowTime = nowIso ? Date.parse(nowIso) : Number.NaN
    const serverContext: GatewayServerContext | undefined = evaluationDate
      ? {
          authorizedLocalDate: evaluationDate,
          effectiveTimeZone: 'UTC',
        }
      : undefined

    const assessed: DocumentDeliveryAssessment[] = [...documents.keys()].sort().map(baseId => {
      const document = documents.get(baseId)!
      const publicationIntent = derivePublicationIntent(document)
      if (!evaluationDate || !serverContext) {
        return {
          id: document.id,
          type: document.type,
          publicationIntent,
          preparedValid: true,
          currentlyReleased: 'not-evaluated',
        }
      }

      if (document.type === 'challengeSeries') {
        return {
          id: document.id,
          type: document.type,
          publicationIntent,
          preparedValid: true,
          currentlyReleased: false,
          releasePhase: 'unreleased',
          releaseReason: 'not-standalone-deliverable',
        }
      }

      if (document.type === 'challenge') {
        const projected = projectChallengeForGateway(document, documents)
        const result = validateAndProjectChallenge(projected, nowTime, evaluationDate)
        return {
          id: document.id,
          type: document.type,
          publicationIntent,
          preparedValid: true,
          currentlyReleased: result.ok,
          releasePhase: result.ok ? 'released' : 'unreleased',
          ...(result.ok ? {} : { releaseReason: result.reason }),
        }
      }

      if (document.type === 'newsArticle') {
        const projected = projectNewsForGateway(document, documents, target)
        const result = validateAndProjectNewsArticle(projected, evaluationDate)
        return {
          id: document.id,
          type: document.type,
          publicationIntent,
          preparedValid: true,
          currentlyReleased: result.ok,
          releasePhase: result.ok ? 'released' : 'unreleased',
          ...(result.ok ? {} : { releaseReason: result.reason }),
        }
      }

      if (document.type === 'scriptureCard') {
        const result = evaluateScriptureCardLegacy(document)
        return {
          id: document.id,
          type: document.type,
          publicationIntent,
          preparedValid: true,
          ...result,
        }
      }

      const yearMonth = typeof document.raw.yearMonth === 'string' ? document.raw.yearMonth : ''
      const projected = projectMonthForGateway(document, documents, target)
      const detail = validateAndProjectMonthDetail(projected, yearMonth, serverContext, {
        sanityProjectId: target.projectId,
        sanityDataset: target.dataset,
      })
      if (detail.ok) {
        return {
          id: document.id,
          type: document.type,
          publicationIntent,
          preparedValid: true,
          currentlyReleased: true,
          releasePhase: detail.document.month.phase,
        }
      }
      const preview = validateAndProjectMonthPreview(projected, yearMonth, serverContext)
      if (preview.ok) {
        return {
          id: document.id,
          type: document.type,
          publicationIntent,
          preparedValid: true,
          currentlyReleased: true,
          releasePhase: 'advancePreview',
        }
      }
      return {
        id: document.id,
        type: document.type,
        publicationIntent,
        preparedValid: true,
        currentlyReleased: false,
        releasePhase: 'unreleased',
        releaseReason: detail.reason,
      }
    })

    return {
      contractId: this.contractId,
      supportsVersion2Monthly: this.supportsVersion2Monthly,
      evaluationDate,
      documents: assessed,
      importReady: false,
    }
  },
}
