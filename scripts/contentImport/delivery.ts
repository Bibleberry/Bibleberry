import { validateAndProjectMonthDetail, validateAndProjectMonthPreview, validateAndProjectNewsArticle } from '../../src/gateway/monthlyProjection.ts'
import { monthlyReleaseContract, validateMonthlySchedule } from '../../src/gateway/monthlyRelease.ts'
import {
  isPlainObject,
  validateAndProjectChallenge,
  validateAndProjectFoundationReading,
} from '../../src/gateway/projection.ts'
import type { GatewayServerContext } from '../../src/gateway/types.ts'
import { LOCAL_ASSET_PATTERN } from './documents.ts'
import type { PackageDocument } from './documents.ts'
import type { LoadedPackage } from './package.ts'

/**
 * Delivery preview: runs the package through the gateway's own projection code, shaped the way
 * the gateway's GROQ queries shape published documents, to show what a reader will receive.
 * It is a preview of this package in isolation; documents already in staging are not included.
 */

export interface SlotPreview {
  readonly date: string
  readonly status: 'available' | 'unavailable' | 'break' | 'withdrawn'
  readonly challengeId?: string
  readonly availableAt?: string
  readonly reason?: string
}

export interface MonthPreview {
  readonly id: string
  readonly title: string
  readonly contract: 'v2' | 'legacy' | 'invalid'
  readonly publicationStatus: string
  readonly previewOpensAt?: string
  readonly opensAt?: string
  readonly fullyReleasedAt?: string
  /** Reader view once every scheduled slot has opened. */
  readonly afterRelease: { readonly ok: boolean; readonly reason?: string; readonly slots: readonly SlotPreview[] }
  /** Reader view at the evaluation instant. */
  readonly now: { readonly ok: boolean; readonly reason?: string; readonly phase?: string; readonly available: number }
  readonly preview?: { readonly ok: boolean; readonly reason?: string }
  readonly notes: readonly string[]
}

export interface DeliveryPreview {
  readonly evaluatedAt: string
  readonly months: readonly MonthPreview[]
  readonly standaloneChallenges: readonly { id: string; ok: boolean; reason?: string }[]
  readonly foundations: readonly { id: string; ok: boolean; reason?: string }[]
  readonly news: readonly { id: string; publishOnDate: string; ok: boolean; reason?: string }[]
  readonly problems: readonly string[]
}

const imageExtension: Record<string, string> = { png: 'png', jpg: 'jpg', jpeg: 'jpg', webp: 'webp' }

function slugOf(raw: Record<string, unknown>): unknown {
  return isPlainObject(raw.slug) ? raw.slug.current : raw.slug
}

function refOf(value: unknown): string | undefined {
  return isPlainObject(value) && typeof value._ref === 'string' ? value._ref : undefined
}

function iso(time: number): string {
  return new Date(time).toISOString()
}

function context(time: number): GatewayServerContext {
  return { authorizedLocalDate: iso(time).slice(0, 10), effectiveTimeZone: 'UTC' }
}

export function previewDelivery(pkg: LoadedPackage, target: { projectId: string; dataset: string }, now: number): DeliveryPreview {
  const published = new Map<string, PackageDocument>()
  for (const document of pkg.documents) if (!document.id.startsWith('drafts.')) published.set(document.baseId, document)
  const months = [...published.values()].filter(document => document.type === 'monthlyPublication')
  const problems: string[] = []

  const assetUrl = (value: unknown): string | undefined => {
    if (!isPlainObject(value)) return undefined
    const local = typeof value._sanityAsset === 'string' ? LOCAL_ASSET_PATTERN.exec(value._sanityAsset) : null
    const asset = local ? pkg.assets.get(local[1]) : undefined
    if (asset) {
      const extension = imageExtension[local![1].split('.').pop()!.toLowerCase()]
      return `https://cdn.sanity.io/images/${target.projectId}/${target.dataset}/${asset.sha1}-1x1.${extension}`
    }
    const match = /^image-([0-9a-f]+)-(\d+x\d+)-(\w+)$/.exec(refOf(value.asset) ?? '')
    return match ? `https://cdn.sanity.io/images/${target.projectId}/${target.dataset}/${match[1]}-${match[2]}.${match[3]}` : undefined
  }
  const cover = (value: unknown) => {
    const url = assetUrl(value)
    return url && isPlainObject(value) ? { url, alt: value.alt } : undefined
  }

  const assignmentsFor = (challengeId: string) => months
    .filter(month => Array.isArray(month.raw.slots) && month.raw.slots.some(slot => isPlainObject(slot) && refOf(slot.challenge) === challengeId))
    .map(month => ({ ...month.raw, _id: month.baseId }))

  const projectChallenge = (document: PackageDocument) => {
    const seriesId = refOf(document.raw.series)
    const series = seriesId ? published.get(seriesId) : undefined
    return {
      ...document.raw,
      slug: slugOf(document.raw),
      ...(seriesId ? { seriesRef: seriesId } : {}),
      ...(series ? { series: { _id: series.baseId, title: series.raw.title, slug: slugOf(series.raw) } } : {}),
      monthlyAssignments: assignmentsFor(document.baseId),
    }
  }

  const projectCard = (container: unknown) => {
    if (!isPlainObject(container)) return container
    const cardId = refOf(container.card)
    const card = cardId ? published.get(cardId) : undefined
    return {
      ...container,
      ...(cardId ? { rawCardRef: cardId } : {}),
      ...(cardId ? { card: card ? { ...card.raw, slug: slugOf(card.raw), artwork: { url: assetUrl(card.raw.artwork) } } : null } : {}),
    }
  }

  const projectMonth = (document: PackageDocument) => ({
    ...document.raw,
    _id: document.baseId,
    coverImage: cover(document.raw.coverImage),
    slots: Array.isArray(document.raw.slots) ? document.raw.slots.map(slot => {
      if (!isPlainObject(slot)) return slot
      const challengeId = refOf(slot.challenge)
      const challenge = challengeId ? published.get(challengeId) : undefined
      if (!challengeId) return slot
      return {
        ...slot,
        rawChallengeRef: challengeId,
        challenge: challenge
          ? { ...challenge.raw, slug: slugOf(challenge.raw), assignedMonthIds: assignmentsFor(challenge.baseId).map(month => month._id) }
          : null,
      }
    }) : [],
    ...(Array.isArray(document.raw.discoveries) ? { discoveries: document.raw.discoveries.map(projectCard) } : {}),
    ...(isPlainObject(document.raw.fullMonthCard) ? { fullMonthCard: projectCard(document.raw.fullMonthCard) } : {}),
  })

  const monthPreviews: MonthPreview[] = months.map(month => {
    const yearMonth = String(month.raw.yearMonth)
    const projected = projectMonth(month)
    const contract = monthlyReleaseContract(month.raw)
    const notes: string[] = []
    const scheduledSlots: { date: string; challengeId: string; availableAt?: number }[] = []
    let opensAt: number | undefined
    let previewOpensAt: number | undefined

    if (contract === 'v2') {
      const schedule = validateMonthlySchedule({ ...month.raw, _id: month.baseId })
      if (!schedule.ok) {
        notes.push(`version 2 schedule is invalid (${schedule.reason}${schedule.slotIndex === undefined ? '' : ` at slots[${schedule.slotIndex}]`}); `
          + 'slot keys must be day-DD, dates unique and inside the month, slot availableAt not before the month availableAt')
      } else {
        opensAt = schedule.availableAt
        previewOpensAt = schedule.previewAvailableAt
        for (const slot of schedule.slots) {
          if (slot.status === 'scheduled') scheduledSlots.push({ date: slot.date, challengeId: slot.challengeId, availableAt: slot.availableAt })
        }
      }
      if (Array.isArray(month.raw.discoveries) && month.raw.discoveries.length) {
        notes.push('Thematic Discoveries deliver anonymously until earned once their linked Scripture Cards are released; teaching remains independent of Card availability')
      }
      if (isPlainObject(month.raw.fullMonthCard) && refOf(month.raw.fullMonthCard.card)) {
        const finalized = isPlainObject(month.raw.rosterFinalization) && month.raw.rosterFinalization.isFinalized === true
        if (!finalized) {
          notes.push('fullMonthCard is linked, but rosterFinalization.isFinalized is not true; full-month awards stay withheld until the month roster is finalized')
        }
      }
    } else if (contract === 'legacy') {
      notes.push('legacy month: every civil day needs a slot, the roster must be finalized and each Challenge opens on its own date. Prefer releaseContractVersion: 2')
      for (const slot of Array.isArray(month.raw.slots) ? month.raw.slots : []) {
        if (isPlainObject(slot) && slot.slotStatus === 'scheduled' && refOf(slot.challenge)) {
          scheduledSlots.push({ date: String(slot.date), challengeId: refOf(slot.challenge)! })
        }
      }
      opensAt = Date.parse(`${yearMonth}-01T12:00:00Z`)
    }
    if (month.raw.publicationStatus !== 'scheduled') notes.push('publicationStatus is "held": nothing in this month is delivered until it is "scheduled"')

    const fullyReleasedAt = scheduledSlots.reduce<number | undefined>((latest, slot) => {
      const time = slot.availableAt ?? Date.parse(`${slot.date}T12:00:00Z`)
      return latest === undefined || time > latest ? time : latest
    }, opensAt)

    const evaluate = (time: number) => validateAndProjectMonthDetail(projected, yearMonth, context(time), { sanityProjectId: target.projectId, sanityDataset: target.dataset }, time)
    let afterRelease: MonthPreview['afterRelease'] = { ok: false, reason: 'no schedule', slots: [] }
    if (fullyReleasedAt !== undefined) {
      const result = evaluate(fullyReleasedAt)
      const slots: SlotPreview[] = []
      if (result.ok) {
        for (const slot of result.document.month.slots) {
          const scheduled = scheduledSlots.find(entry => entry.date === slot.date)
          let status: SlotPreview['status'] = slot.availability === 'available' ? 'available'
            : slot.availability === 'noChallenge' ? 'break'
              : scheduled ? 'unavailable' : 'withdrawn'
          let reason: string | undefined
          if (scheduled) {
            // The month lists the Challenge; the reader then opens it through /api/challenges/:slug.
            const challenge = published.get(scheduled.challengeId)
            const detail = challenge ? validateAndProjectChallenge(projectChallenge(challenge), fullyReleasedAt, scheduled.date) : undefined
            if (!challenge) reason = 'Challenge is not in this package (or is only a draft)'
            else if (detail && !detail.ok) reason = detail.reason
            else if (status === 'unavailable') reason = 'not deliverable'
            if (reason) status = 'unavailable'
          }
          slots.push({
            date: slot.date, status,
            ...(scheduled ? { challengeId: scheduled.challengeId } : {}),
            ...(scheduled?.availableAt !== undefined ? { availableAt: iso(scheduled.availableAt) } : {}),
            ...(reason ? { reason } : {}),
          })
        }
      }
      afterRelease = { ok: result.ok, ...(result.ok ? {} : { reason: result.reason }), slots }
      if (result.ok) {
        const missing = scheduledSlots.filter(entry => !slots.some(slot => slot.date === entry.date && slot.status === 'available'))
        for (const entry of missing) {
          const slot = slots.find(item => item.date === entry.date)
          problems.push(`${month.baseId} ${entry.date}: ${entry.challengeId} will not be delivered (${slot?.reason ?? 'unknown'})`)
        }
      } else if (month.raw.publicationStatus === 'scheduled') {
        problems.push(`${month.baseId}: month will not be delivered (${result.reason})`)
      }
    }

    const current = evaluate(now)
    const preview = previewOpensAt !== undefined
      ? validateAndProjectMonthPreview(projected, yearMonth, context(previewOpensAt), previewOpensAt)
      : undefined
    if (preview && !preview.ok && month.raw.publicationStatus === 'scheduled') {
      problems.push(`${month.baseId}: advance preview will not be delivered (${preview.reason})`)
    }

    return {
      id: month.baseId,
      title: String(month.raw.title ?? ''),
      contract,
      publicationStatus: String(month.raw.publicationStatus ?? 'held'),
      ...(previewOpensAt !== undefined ? { previewOpensAt: iso(previewOpensAt) } : {}),
      ...(opensAt !== undefined ? { opensAt: iso(opensAt) } : {}),
      ...(fullyReleasedAt !== undefined ? { fullyReleasedAt: iso(fullyReleasedAt) } : {}),
      afterRelease,
      now: current.ok
        ? { ok: true, phase: current.document.month.phase, available: current.document.month.slots.filter(slot => slot.availability === 'available').length }
        : { ok: false, reason: current.reason, available: 0 },
      ...(preview ? { preview: preview.ok ? { ok: true } : { ok: false, reason: preview.reason } } : {}),
      notes,
    }
  })

  const assigned = new Set(months.flatMap(month => Array.isArray(month.raw.slots)
    ? month.raw.slots.map(slot => refOf(isPlainObject(slot) ? slot.challenge : undefined)).filter(Boolean)
    : []))
  const standaloneChallenges = [...published.values()]
    .filter(document => document.type === 'challenge' && !assigned.has(document.baseId))
    .map(document => {
      if (document.raw.releasePolicy === 'monthly') {
        problems.push(`${document.baseId}: releasePolicy "monthly" but the Challenge is not in any month of this package`)
      }
      const result = validateAndProjectChallenge(projectChallenge(document), now, context(now).authorizedLocalDate)
      return { id: document.baseId, ok: result.ok, ...(result.ok ? {} : { reason: result.reason }) }
    })

  const news = [...published.values()].filter(document => document.type === 'newsArticle').map(document => {
    const relatedId = refOf(document.raw.relatedMonth)
    const related = relatedId ? published.get(relatedId) : undefined
    const projected = {
      ...document.raw,
      slug: slugOf(document.raw),
      coverImage: cover(document.raw.coverImage),
      ...(relatedId ? { relatedMonth: related ? projectMonth(related) : null } : {}),
    }
    const publishOnDate = String(document.raw.publishOnDate)
    const time = Math.max(Date.parse(`${publishOnDate}T23:59:59Z`), now)
    const result = validateAndProjectNewsArticle(projected, iso(time).slice(0, 10), undefined, time)
    if (!result.ok) problems.push(`${document.baseId}: News will not be delivered on or after ${publishOnDate} (${result.reason})`)
    return { id: document.baseId, publishOnDate, ok: result.ok, ...(result.ok ? {} : { reason: result.reason }) }
  })

  const foundations = [...published.values()]
    .filter(document => document.type === 'foundationReading')
    .map(document => {
      const result = validateAndProjectFoundationReading({
        ...document.raw,
        slug: slugOf(document.raw),
        companionLinks: document.raw.companionLinks ?? [],
      })
      const intentionallyUnavailable =
        document.raw.publicationStatus === 'held' || document.raw.withdrawn === true
      if (!result.ok && !intentionallyUnavailable) {
        problems.push(`${document.baseId}: Foundation Reading will not be delivered (${result.reason})`)
      }
      return {
        id: document.baseId,
        ok: result.ok,
        ...(result.ok ? {} : {
          reason: intentionallyUnavailable
            ? (document.raw.withdrawn === true ? 'withdrawn' : 'held')
            : result.reason,
        }),
      }
    })

  return { evaluatedAt: iso(now), months: monthPreviews, standaloneChallenges, foundations, news, problems }
}
