import {hasChallengeReleasePolicy, isValidMonthlyManagedChallengeMarkers} from '../../src/gateway/monthlyRelease'
import {hasValidChallengeScreens, hasValidCompanionLinks, sanitizeScripture} from '../../src/gateway/projection'
import {daysInMonth, formatCivilDate, parseYearMonth} from '../schemaTypes/monthlyHelpers'

export type DiscoverySlot = {
  _key?: string
  dayOfMonth?: number
  date?: string
  slotStatus?: string
  challenge?: {_ref?: string}
}

export type DiscoveryChallenge = {
  _id: string
  title?: string
  slug?: string
  challengeType?: string
  withdrawn?: boolean | null
  otherMonthIds?: string[]
  screens?: unknown
  companionLinks?: unknown
  primaryScripture?: unknown
}

export type ResolvedDay = {day: number; date: string; title: string; id: string}
export type DayResult = {resolved: ResolvedDay} | {error: string}
export type ChallengeRef = {_key: string; _ref: string; _type: 'reference'; _weak?: boolean}

export function referencesForDiscoveryDays(days: ResolvedDay[], saved: readonly ChallengeRef[]): ChallengeRef[] {
  return days.map(({id}) => saved.find(ref => ref?._ref === id) ?? {
    _key: crypto.randomUUID(),
    _type: 'reference',
    _ref: id,
    _weak: true,
  })
}

export function buildDiscoveryDays(
  yearMonth: string,
  slots: readonly DiscoverySlot[],
  challenges: readonly DiscoveryChallenge[],
  contractVersion: number | undefined,
  finalizedIds: readonly string[],
): DayResult[] {
  const calendar = parseYearMonth(yearMonth)
  if (!calendar) return []
  const {year, month} = calendar
  const byId = new Map(challenges.map(challenge => [challenge._id, challenge]))

  return Array.from({length: daysInMonth(year, month)}, (_, index): DayResult => {
    const day = index + 1
    const date = formatCivilDate(year, month, day)
    const matching = slots.filter(slot => slot?.dayOfMonth === day || slot?.date === date)
    if (matching.length === 0) return {error: `Day ${day} has no calendar slot.`}
    const [slot] = matching
    if (matching.length !== 1 || slot.dayOfMonth !== day || slot.date !== date
      || (contractVersion === 2 && slot._key !== `day-${date.slice(8)}`)) {
      return {error: `Day ${day} has an ambiguous calendar assignment.`}
    }
    if (slot.slotStatus === 'break') return {error: `Day ${day} is a planned break.`}
    if (slot.slotStatus === 'withdrawn') return {error: `Day ${day} has been withdrawn.`}

    const id = slot.challenge?._ref
    if (slot.slotStatus !== 'scheduled' || !id) return {error: `Day ${day} has no assigned Challenge.`}
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) return {error: `Day ${day} has an invalid Challenge reference.`}
    if (slots.filter(other => other?.challenge?._ref === id).length !== 1) {
      return {error: `Day ${day} refers to a Challenge assigned to more than one day.`}
    }
    if (contractVersion == null && !finalizedIds.includes(id)) {
      return {error: `Day ${day} is outside the finalized roster.`}
    }

    const challenge = byId.get(id)
    if (!challenge) return {error: `Day ${day} does not have a published Challenge.`}
    if (challenge.withdrawn === true) return {error: `The Challenge on day ${day} has been withdrawn.`}
    if (challenge.otherMonthIds?.length) {
      return {error: `The Challenge on day ${day} is also assigned to another month.`}
    }
    const releasePolicyValid = contractVersion === 2
      ? isValidMonthlyManagedChallengeMarkers(challenge)
      : contractVersion == null && !hasChallengeReleasePolicy(challenge)
    const title = typeof challenge.title === 'string' ? challenge.title.trim() : ''
    if (!releasePolicyValid || (challenge.withdrawn != null && challenge.withdrawn !== false)
      || !title || !hasValidChallengeScreens(challenge.screens)
      || (contractVersion === 2 && (typeof challenge.slug !== 'string' || !challenge.slug.trim()
        || !['teaching', 'discipline', 'reflection', 'memorization'].includes(challenge.challengeType ?? '')
        || !sanitizeScripture(challenge.primaryScripture) || !hasValidCompanionLinks(challenge.companionLinks)))) {
      return {error: `The Challenge on day ${day} is ineligible for this month.`}
    }
    return {resolved: {day, date, title, id}}
  })
}

export function resolveDiscoveryDays(text: string, calendar: readonly DayResult[]):
  {days: ResolvedDay[]} | {error: string} {
  if (!calendar.length) return {error: 'Set the publication month before choosing days.'}
  if (!text.trim()) return {error: 'Enter at least one qualifying day.'}

  const days: ResolvedDay[] = []
  const seen = new Set<number>()
  for (const entry of text.split(',')) {
    if (!/^\d+$/.test(entry.trim())) return {error: 'Enter whole day numbers separated by commas.'}
    const day = Number(entry.trim())
    if (day < 1 || day > calendar.length) return {error: `Enter days from 1 to ${calendar.length}.`}
    if (seen.has(day)) return {error: `Day ${day} is listed more than once.`}
    seen.add(day)
    const result = calendar[day - 1]
    if ('error' in result) return result
    days.push(result.resolved)
  }
  return {days}
}
