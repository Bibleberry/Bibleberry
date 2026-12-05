import type { BrowserContext, Page, Route } from '@playwright/test'
import {
  RESTRICTED_MANUSCRIPT_SENTINEL,
  SYNTHETIC_CARD_SVG,
  buildChallengeFixture,
  buildCurrentMonthProgressPayload,
  buildDefaultCurrentMonthPayload,
  buildDefaultHistoricalMonthPayload,
  buildHistoricalMonthProgressPayload,
  buildMonthPayload,
  buildNewsPayload,
  buildUnauthorizedChallengeFixture,
  challenge,
  currentMonthId,
  currentMonthMultiScreenChallenge,
  currentMonthMultiScreenSlug,
  currentThematicCardImageUrl,
  currentThematicEarnedCard,
  currentThematicDiscovery,
  currentFullMonthDiscovery,
  monthId,
  monthTitle,
  currentMonthTitle,
  serverContext,
  teachingSlug,
  todayChallenge,
  todaySlug,
  unreleasedFutureSlug,
  type SyntheticServerContext,
} from '../fixtures/m1aGatewayFixtures.ts'

/**
 * Saffron Pavilion (Issue #328): one stateful, **synthetic** release-gateway double for the
 * continuous G09 journey. Responses reuse the WP-09a gateway-shaped builders in
 * `../fixtures/m1aGatewayFixtures.ts`; those builders are validated against the production
 * gateway providers by `tests/readerShell/m1aGatewayFixtures.test.ts`.
 *
 * This is not Sanity or Cloudflare evidence. No request leaves the browser: unmatched
 * `https://` requests are aborted and unmatched `/api/*` requests get a neutral 404.
 *
 * The double can advance its authorized local date from November 15 to December 2, 2026,
 * so one browser profile crosses a real monthly rollover (G02/G03) on gateway time.
 */

export const decemberMonthId = '2026-12'
export const decemberTitle = 'December test publication'
export const decemberDay = 2
export const decemberSlug = 'december-challenge-2'
export const decemberDocumentId = 'december-reading-2'

export const decemberContext: SyntheticServerContext = Object.freeze({
  authorizedLocalDate: '2026-12-02',
  effectiveTimeZone: 'America/New_York',
})

export const decemberChallenge = buildChallengeFixture({
  yearMonth: decemberMonthId,
  dayOfMonth: decemberDay,
  documentId: decemberDocumentId,
  slug: decemberSlug,
  title: 'Authorized December teaching',
  seriesId: 'december-series',
  seriesTitle: 'December series',
  scriptureReference: 'Isaiah 9:6',
  releaseAt: '2026-12-02T00:00:00Z',
  reviewedAt: '2026-11-25T12:00:00Z',
  screenKeyPrefix: 'dec-step',
  screenHeadingPrefix: 'December screen',
  bodyText: 'Synthetic December teaching body.',
  screenCount: 2,
})

/** A released slug the gateway later withdraws (authorized, then 404 on revisit). */
export const withdrawnSlug = 'november-challenge-13'
export const withdrawnChallenge = buildChallengeFixture({
  yearMonth: currentMonthId,
  dayOfMonth: 13,
  documentId: 'november-reading-13',
  slug: withdrawnSlug,
  title: 'November Challenge 13',
  seriesId: 'november-series',
  seriesTitle: 'November series',
  scriptureReference: 'Psalm 23:1',
  releaseAt: '2026-11-13T00:00:00Z',
  reviewedAt: '2026-11-01T12:00:00Z',
  screenKeyPrefix: 'nov13-step',
  screenHeadingPrefix: 'November Day 13 screen',
  bodyText: 'Synthetic November Day 13 teaching body.',
  screenCount: 2,
})

/** Gateway-shaped 200 response for a Challenge whose editorial eligibility is not reviewed. */
export const unauthorizedSlug = 'november-challenge-12'
export const unauthorizedChallenge = buildUnauthorizedChallengeFixture({
  slug: unauthorizedSlug,
  documentId: 'november-reading-12',
  dayOfMonth: 12,
})

export { RESTRICTED_MANUSCRIPT_SENTINEL, unreleasedFutureSlug }

function decemberMonthPayload() {
  return buildMonthPayload({
    yearMonth: decemberMonthId,
    year: 2026,
    month: 12,
    daysInMonth: 31,
    phase: 'active',
    title: decemberTitle,
    context: decemberContext,
    discoveries: [],
    slotOverride(dayOfMonth, date) {
      if (dayOfMonth === decemberDay) {
        return {
          dayOfMonth,
          date,
          availability: 'available',
          title: decemberChallenge.title,
          slug: decemberSlug,
          challengeId: `cms:${decemberDocumentId}`,
          challengeType: 'teaching',
        }
      }
      if (dayOfMonth < decemberDay) {
        return {
          dayOfMonth,
          date,
          availability: 'available',
          title: `December Challenge ${dayOfMonth}`,
          slug: `december-challenge-${dayOfMonth}`,
          challengeId: `cms:december-reading-${dayOfMonth}`,
          challengeType: 'teaching',
        }
      }
      return { dayOfMonth, date, availability: 'comingSoon', title: `Upcoming December Challenge ${dayOfMonth}` }
    },
  })
}

/** After rollover the gateway serves November as a historical month on December time. */
function novemberAsHistorical() {
  const current = buildDefaultCurrentMonthPayload(decemberContext)
  return {
    ...current,
    month: {
      ...current.month,
      phase: 'historical' as const,
      // Every November slot is released once the month has ended.
      slots: current.month.slots.map(slot =>
        slot.availability === 'comingSoon'
          ? {
              dayOfMonth: slot.dayOfMonth,
              date: slot.date,
              availability: 'available',
              title: `November Challenge ${slot.dayOfMonth}`,
              slug: `november-challenge-${slot.dayOfMonth}`,
              challengeId: `cms:november-reading-${slot.dayOfMonth}`,
              challengeType: 'teaching',
            }
          : slot,
      ),
    },
  }
}

export interface GatewayCall {
  readonly method: string
  readonly path: string
  readonly status: number
}

export class SyntheticGateway {
  phase: 'november' | 'december' = 'november'
  thematicCard: typeof currentThematicEarnedCard | null = currentThematicEarnedCard
  readonly withdrawn = new Set<string>()
  failNextProgress = 0
  readonly calls: GatewayCall[] = []

  get context() {
    return this.phase === 'november' ? serverContext : decemberContext
  }

  async install(target: Page | BrowserContext) {
    await target.route('https://**', route => route.abort())
    await target.route(currentThematicCardImageUrl, route =>
      route.fulfill({ status: 200, contentType: 'image/svg+xml', body: SYNTHETIC_CARD_SVG }),
    )
    await target.route('**/api/**', route => this.handle(route))
  }

  private async reply(route: Route, status: number, json: unknown) {
    const request = route.request()
    this.calls.push({ method: request.method(), path: new URL(request.url()).pathname, status })
    await route.fulfill({ status, json })
  }

  private challengeFor(slug: string) {
    if (this.withdrawn.has(slug)) return undefined
    const released: Record<string, unknown> = {
      [teachingSlug]: challenge,
      [todaySlug]: todayChallenge,
      [currentMonthMultiScreenSlug]: currentMonthMultiScreenChallenge,
      [withdrawnSlug]: withdrawnChallenge,
      [unauthorizedSlug]: unauthorizedChallenge,
    }
    if (this.phase === 'december') released[decemberSlug] = decemberChallenge
    return released[slug]
  }

  private monthFor(yearMonth: string) {
    if (yearMonth === monthId) return buildDefaultHistoricalMonthPayload(this.context)
    if (yearMonth === currentMonthId) {
      return this.phase === 'november' ? buildDefaultCurrentMonthPayload(serverContext) : novemberAsHistorical()
    }
    if (yearMonth === decemberMonthId && this.phase === 'december') return decemberMonthPayload()
    return undefined
  }

  private async handle(route: Route) {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const notFound = { ok: false, error: 'Not found' }

    if (path === '/api/challenges') {
      return this.reply(route, 200, {
        ok: true,
        challenges: [challenge, todayChallenge, currentMonthMultiScreenChallenge].filter(
          item => !this.withdrawn.has(item.slug),
        ),
      })
    }
    const challengeMatch = /^\/api\/challenges\/([^/]+)$/.exec(path)
    if (challengeMatch) {
      const found = this.challengeFor(decodeURIComponent(challengeMatch[1]))
      return found ? this.reply(route, 200, { ok: true, challenge: found }) : this.reply(route, 404, notFound)
    }
    const progressMatch = /^\/api\/months\/(\d{4}-\d{2})\/progress$/.exec(path)
    if (progressMatch && request.method() === 'POST') {
      if (this.failNextProgress > 0) {
        this.failNextProgress -= 1
        return this.reply(route, 503, { ok: false, error: 'Temporarily unavailable' })
      }
      const ids = (request.postDataJSON()?.completedChallengeIds ?? []) as string[]
      if (progressMatch[1] === currentMonthId) {
        return this.reply(route, 200, buildCurrentMonthProgressPayload(ids, this.context, this.thematicCard))
      }
      if (progressMatch[1] === monthId) {
        return this.reply(route, 200, buildHistoricalMonthProgressPayload(ids, this.context))
      }
      if (progressMatch[1] === decemberMonthId && this.phase === 'december') {
        // December publishes no discoveries in this fixture, so progress carries counts only.
        const unique = Array.from(new Set(ids))
        return this.reply(route, 200, {
          ok: true,
          serverContext: this.context,
          monthId: decemberMonthId,
          rosterVersion: 1,
          completedInMonthCount: unique.length,
          totalChallenges: decemberDay,
          thematicEarnedCount: 0,
          thematicTotalCount: 0,
          discoveries: [],
        })
      }
      return this.reply(route, 404, notFound)
    }
    const monthMatch = /^\/api\/months\/(\d{4}-\d{2})$/.exec(path)
    if (monthMatch) {
      const month = this.monthFor(monthMatch[1])
      return month ? this.reply(route, 200, month) : this.reply(route, 404, notFound)
    }
    if (/^\/api\/months\/\d{4}-\d{2}\/preview$/.test(path)) return this.reply(route, 404, notFound)
    if (path === '/api/library/months') {
      const items = [{ yearMonth: monthId, year: 2026, month: 10, title: monthTitle }]
      if (this.phase === 'december') {
        items.unshift({ yearMonth: currentMonthId, year: 2026, month: 11, title: currentMonthTitle })
      }
      return this.reply(route, 200, {
        ok: true,
        serverContext: this.context,
        items,
        page: { limit: 12, hasMore: false, nextCursor: null },
      })
    }
    if (path === '/api/foundations') {
      return this.reply(route, 200, {
        ok: true,
        serverContext: this.context,
        readings: [],
      })
    }
    if (path === '/api/news') {
      return this.reply(route, 200, buildNewsPayload(url.searchParams.get('category'), this.context))
    }
    return this.reply(route, 404, notFound)
  }
}

export { currentThematicDiscovery, currentFullMonthDiscovery }
