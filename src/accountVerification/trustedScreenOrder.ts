import { mapPublishedChallenge } from '../cms/sanity/mapChallenge.ts'
import { isPlainObject, validateAndProjectChallenge } from '../gateway/projection.ts'
import { TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY } from '../gateway/query.ts'
import { parseStoredChallengeId } from '../participation/identity.ts'
import type { CanonicalChallengeId } from '../participation/types.ts'
import { createPublishedSanityReader, type PublishedSanityReaderConfig } from './publishedSanityReader.ts'
import { createBoundedSanityFetch } from './runOnce.ts'
import { universalReleasedThroughDate } from './serverCivilDates.ts'

type ReleasedScreenOrder =
  | {
      readonly status: 'found'
      readonly challengeId: CanonicalChallengeId
      readonly revision: string
      readonly screenIds: readonly string[]
    }
  | { readonly status: 'notFound' | 'unavailable' }

// A concrete screen needs a revision obtained with that position through a trusted server path.
type RevisionBoundPosition = { readonly screenId: string; readonly contentRevision: string }
  | { readonly screenId?: undefined }

type ScreenOrderDecision =
  | { readonly status: 'sameScreen' }
  | { readonly status: 'resolved'; readonly furthest: 'account' | 'guest' }
  | {
      readonly status: 'unresolved'
      readonly reason: 'screenOrderUnavailable' | 'staleOrMissingRevision' | 'unknownScreenId'
    }

/**
 * Private, read-only provider. The trusted process supplies configuration and clock. Callers can
 * look up a canonical Challenge, but cannot supply a time zone, revision, source data or order
 * for the lookup. No public Gateway route uses this provider.
 */
export function createTrustedScreenOrderReader(
  config: PublishedSanityReaderConfig & { readonly now: () => Date },
) {
  const sanity = createPublishedSanityReader({
    ...config,
    fetchImpl: createBoundedSanityFetch(config.fetchImpl, {
      projectId: config.projectId,
      timeoutMs: 8000,
    }),
  })

  async function readReleasedScreenOrder(rawChallengeId: unknown): Promise<ReleasedScreenOrder> {
    const challengeId = parseStoredChallengeId(rawChallengeId, 'cms')
    if (!challengeId) return { status: 'notFound' }
    const documentId = challengeId.slice('cms:'.length)
    const now = config.now()
    if (!Number.isFinite(now.getTime())) return { status: 'unavailable' }
    const releasedThrough = universalReleasedThroughDate(now)
    const result = await sanity.read(TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY, {
      challengeDocumentId: documentId,
      authorizedLocalDate: releasedThrough,
      nowUtc: now.toISOString(),
    })
    if (result.status !== 'found') return result

    const raw = result.document
    if (!isPlainObject(raw) || raw._id !== documentId || raw._type !== 'challenge'
      || !Array.isArray(raw.monthlyAssignments)) {
      return { status: 'unavailable' }
    }
    // The trusted query projects the whole declared roster for each assigned month so
    // date collisions, duplicates, and release markers are validated consistently with Gateway.
    for (const assignment of raw.monthlyAssignments) {
      if (!isPlainObject(assignment) || !Array.isArray(assignment.slots)) {
        return { status: 'unavailable' }
      }
      const matchingSlots = assignment.slots.filter(
        slot => isPlainObject(slot) && (slot.challengeRef === documentId || slot.rawChallengeRef === documentId),
      )
      if (matchingSlots.length !== 1) {
        return { status: 'unavailable' }
      }
    }

    const released = validateAndProjectChallenge(raw, now.getTime(), releasedThrough)
    if (!released.ok) return { status: 'notFound' }
    const mapped = mapPublishedChallenge(released.document)
    if (!mapped.ok) return { status: 'unavailable' }
    const screenIds = mapped.challenge.screens.map(({ id }) => id)
    // Keep the same opaque IDs the reader persists. Reject IDs outside TX1's storage bounds.
    if (screenIds.some(id => id.trim() !== id || [...id].length > 128)) {
      return { status: 'unavailable' }
    }

    return Object.freeze({
      status: 'found',
      challengeId,
      revision: result.revision,
      screenIds: Object.freeze(screenIds),
    })
  }

  /**
   * Orders an uncompleted pair already bound by the server to one account and Challenge.
   * The transaction still owns completion, dates, revision locking and writes. Pass only fresh,
   * independently admitted positions here. Original TX1 unresolved items are evidence.
   */
  async function compareFreshPositions(
    challengeId: CanonicalChallengeId,
    account: RevisionBoundPosition,
    guest: RevisionBoundPosition,
  ): Promise<ScreenOrderDecision> {
    if (account.screenId === guest.screenId) return { status: 'sameScreen' }

    const order = await readReleasedScreenOrder(challengeId)
    if (order.status !== 'found') return { status: 'unresolved', reason: 'screenOrderUnavailable' }
    if ((account.screenId !== undefined && account.contentRevision !== order.revision)
      || (guest.screenId !== undefined && guest.contentRevision !== order.revision)) {
      return { status: 'unresolved', reason: 'staleOrMissingRevision' }
    }

    const accountIndex = account.screenId === undefined ? -1 : order.screenIds.indexOf(account.screenId)
    const guestIndex = guest.screenId === undefined ? -1 : order.screenIds.indexOf(guest.screenId)
    if ((account.screenId !== undefined && accountIndex < 0) || (guest.screenId !== undefined && guestIndex < 0)) {
      return { status: 'unresolved', reason: 'unknownScreenId' }
    }
    return { status: 'resolved', furthest: accountIndex > guestIndex ? 'account' : 'guest' }
  }

  return { readReleasedScreenOrder, compareFreshPositions }
}
