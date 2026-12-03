import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, RotateCcw } from 'lucide-react'
import {
  defaultGatewayMonthProvider,
  detectReaderTimeZone,
  resolveReaderTimeZone,
  type MonthDetailResult,
  type MonthGatewayProvider,
} from '../../cms/reader/monthProvider.ts'
import { persistGatewayMonthProgressAwards } from '../../cms/reader/monthAwardReconciliation.ts'
import {
  extractCompletedCmsChallengeIdsForMonth,
  formatCivilDateHeading,
  formatYearMonthHeading,
} from '../../components/month/monthScreenModel.ts'
import { selectEarnedAwardsForMonth } from '../../participation/awards.ts'
import { defaultGuestParticipationStore } from '../../participation/defaultGuestStore.ts'
import type { ReaderParticipationStore } from '../../participation/store.ts'
import type { CanonicalAwardId } from '../../participation/types.ts'
import { useHubCardAnnouncements } from '../../components/announcements/useHubCardAnnouncements.ts'
import { useReaderParticipation } from '../../participation/useReaderParticipation.ts'
import {
  deriveTodayPrimaryAction,
  type OpenChallengeIntent,
  type OpenMonthIntent,
  type TodayChallengeEntry,
  type TodayExploreReason,
  type TodayMonthSource,
} from './primaryActionModel.ts'
import { TodayCardAnnouncementView } from './TodayCardAnnouncement.tsx'
import { loadAuthorizedTodayMonth, type LoadAuthorizedTodayMonthOptions } from './todayMonthLoader.ts'

export interface TodayHostProps {
  readonly onOpenChallenge: (intent: OpenChallengeIntent) => void
  readonly onOpenMonth: (intent: OpenMonthIntent) => void
  readonly onOpenNews?: () => void
  /** Opens the focused gallery for exactly the award IDs one Today announcement presented. */
  readonly onViewDiscoveries?: (awardIds: readonly CanonicalAwardId[]) => boolean
  readonly monthProvider?: MonthGatewayProvider
  readonly participationStore?: ReaderParticipationStore
  readonly timeZone?: string
  readonly bootstrapYearMonth?: string
  readonly getNow?: () => Date
}

const LOADING_TODAY_MONTH: TodayMonthSource = { status: 'loading' }

type TodayMonthLoad = {
  readonly options: LoadAuthorizedTodayMonthOptions
  readonly reloadNonce: number
}

interface FetchedTodayMonthData {
  readonly load: TodayMonthLoad
  readonly result: MonthDetailResult
}

function primaryChallengeCtaLabel(entry: TodayChallengeEntry): string {
  switch (entry) {
    case 'readAgain':
      return 'Read Again'
    case 'resume':
      return 'Resume Today’s Reading'
    case 'start':
      return 'Open Today’s Reading'
  }
}

function primaryChallengeStatusLabel(entry: TodayChallengeEntry, isCompleted: boolean): string {
  if (isCompleted || entry === 'readAgain') return 'Completed'
  if (entry === 'resume') return 'In Progress'
  return 'Available Today'
}

function exploreReasonCopy(reason: TodayExploreReason): string {
  switch (reason) {
    case 'notYetReleased':
      return 'Today’s reading has not been released yet.'
    case 'withdrawn':
    case 'noChallengeScheduled':
    case 'invalidSlot':
    case 'ambiguousSlot':
      return 'There is no reading for today.'
  }
}

/**
 * Opal Lantern (Issue #307): Gateway-authorized Today host for R06.
 *
 * Loads the current Month via `loadAuthorizedTodayMonth` and projects today's teaching and the
 * Current Month link through `deriveTodayPrimaryAction`. Never fabricates progress or calendars.
 */
export function TodayHost({
  onOpenChallenge,
  onOpenMonth,
  onOpenNews,
  onViewDiscoveries,
  monthProvider = defaultGatewayMonthProvider,
  participationStore = defaultGuestParticipationStore,
  timeZone,
  bootstrapYearMonth,
  getNow,
}: TodayHostProps) {
  const participationSnapshot = useReaderParticipation(participationStore)
  // The setting is gone from More; new readers get announcements, and an earlier
  // explicit opt-out stored on this device is still honored (and never rewritten).
  const announcementController = useHubCardAnnouncements({
    store: participationStore,
    isHubActive: true,
    awardSource: 'committed',
  })
  const todayHeadingRef = useRef<HTMLHeadingElement>(null)

  const effectiveTimeZone = useMemo(
    () => resolveReaderTimeZone(timeZone ?? detectReaderTimeZone()),
    [timeZone],
  )

  const [reloadNonce, setReloadNonce] = useState(0)
  const monthLoad = useMemo<TodayMonthLoad>(() => ({
    options: { monthProvider, timeZone: effectiveTimeZone, bootstrapYearMonth, getNow },
    reloadNonce,
  }), [monthProvider, effectiveTimeZone, bootstrapYearMonth, getNow, reloadNonce])
  const [fetchedMonth, setFetchedMonth] = useState<FetchedTodayMonthData | null>(null)

  const retryCurrentMonth = useCallback(() => {
    setReloadNonce(prev => prev + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    void loadAuthorizedTodayMonth({ ...monthLoad.options, signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return
        setFetchedMonth({ load: monthLoad, result })
      })
      .catch((err: unknown) => {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return
        }
        setFetchedMonth({
          load: monthLoad,
          result: {
            status: 'requestError',
            message: err instanceof Error ? err.message : 'Unable to load current month',
            source: 'gateway',
          },
        })
      })

    return () => {
      controller.abort()
    }
  }, [monthLoad])

  const authorizedLoad = fetchedMonth?.load === monthLoad ? fetchedMonth : null
  const currentMonth = authorizedLoad?.result ?? LOADING_TODAY_MONTH
  const participationData =
    participationSnapshot.status === 'ready' && participationSnapshot.health === 'ok'
      ? participationSnapshot.data
      : null

  const { context, primary, currentMonthLink } = useMemo(
    () => deriveTodayPrimaryAction({ currentMonth, participationData }),
    [currentMonth, participationData],
  )

  const loadedMonthDetail = currentMonth.status === 'ready' ? currentMonth.month : null
  const completedInCurrentMonthKey = useMemo(() => {
    if (!loadedMonthDetail || !participationData || loadedMonthDetail.discoveries.length === 0) {
      return ''
    }
    const existingEarnedCount = selectEarnedAwardsForMonth(
      participationData,
      loadedMonthDetail.monthId,
    ).length
    if (existingEarnedCount >= loadedMonthDetail.discoveries.length) {
      return ''
    }
    return extractCompletedCmsChallengeIdsForMonth(participationData, loadedMonthDetail.slots).join('|')
  }, [loadedMonthDetail, participationData])

  // Retroactively recognize already-completed qualifying Challenges when Cards are later
  // configured on the current month, without sending extra requests when no completions exist.
  useEffect(() => {
    if (!loadedMonthDetail || !completedInCurrentMonthKey) return
    const controller = new AbortController()
    const ids = completedInCurrentMonthKey.split('|')
    void monthProvider
      .loadMonthProgress(loadedMonthDetail.monthId, ids, {
        signal: controller.signal,
        timeZone: effectiveTimeZone,
      })
      .then(result => {
        if (controller.signal.aborted) return
        return persistGatewayMonthProgressAwards(
          participationStore,
          result,
          loadedMonthDetail.monthId,
        )
      })
      .catch(() => {
        // Best-effort retroactive recognition; Today remains usable if progress refresh fails.
      })
    return () => {
      controller.abort()
    }
  }, [
    completedInCurrentMonthKey,
    effectiveTimeZone,
    loadedMonthDetail,
    monthProvider,
    participationStore,
  ])

  const monthHeading = context ? formatYearMonthHeading(context.yearMonth) : null
  const participationUnavailable =
    primary.status === 'loading' &&
    participationSnapshot.status === 'ready' &&
    participationSnapshot.health !== 'ok'

  return (
    <div className="r06-landing r06-today" data-testid="r06-today-landing">
      <header className="r06-today__header">
        <p
          className="eyebrow r06-today__date-slot"
          data-testid={context ? 'r06-today-authorized-date' : undefined}
          aria-hidden={context ? undefined : true}
        >
          {context ? (
            <time dateTime={context.authorizedLocalDate}>{formatCivilDateHeading(context.authorizedLocalDate)}</time>
          ) : null}
        </p>
        <h1 ref={todayHeadingRef} tabIndex={-1}>Today</h1>
      </header>

      <section
        className="r06-today__primary"
        data-today-primary-loading={primary.status === 'loading' && !participationUnavailable ? 'true' : undefined}
        aria-labelledby="r06-today-primary-heading"
        data-testid="today-primary-teaching"
        data-primary-status={participationUnavailable ? 'persistenceUnavailable' : primary.status}
      >
        {participationUnavailable && (
          <div className="r06-today__state" role="alert">
            <p className="eyebrow">Current Teaching</p>
            <h2 id="r06-today-primary-heading" className="r06-today__title">
              Your reading progress is unavailable
            </h2>
            <p className="r06-today__meta">
              Your progress cannot be read or saved on this device right now. Your existing reading data has not been changed.
            </p>
          </div>
        )}

        {primary.status === 'loading' && !participationUnavailable && (
          <div className="r06-today__state" role="status" aria-live="polite">
            <h2 id="r06-today-primary-heading" className="r06-today__title">
              Loading today’s teaching…
            </h2>
          </div>
        )}

        {primary.status === 'challenge' && (
          <>
            <div className="r06-today__eyebrow-row">
              <p className="eyebrow">
                Today’s Teaching{monthHeading ? ` · ${monthHeading}` : ''}
              </p>
              <span
                className={`r06-today__status-pill r06-today__status-pill--${primary.challenge.participation}`}
                data-testid="today-primary-status"
              >
                {primary.isCompleted && <CheckCircle2 size={14} aria-hidden="true" />}
                <span>{primaryChallengeStatusLabel(primary.action.entry, primary.isCompleted)}</span>
              </span>
            </div>
            <h2 id="r06-today-primary-heading" className="r06-today__title">
              {primary.challenge.title}
            </h2>
            <p className="r06-today__meta">
              {context ? `${context.monthTitle} · ` : ''}Day {primary.challenge.dayOfMonth}
            </p>
            <div className="r06-actions">
              <button
                type="button"
                className="button button--primary"
                data-testid="today-primary-cta"
                data-entry={primary.action.entry}
                onClick={() => onOpenChallenge(primary.action)}
              >
                <span>{primaryChallengeCtaLabel(primary.action.entry)}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </>
        )}

        {primary.status === 'exploreMonth' && (
          <>
            <p className="eyebrow">
              Current Teaching{monthHeading ? ` · ${monthHeading}` : ''}
            </p>
            <h2 id="r06-today-primary-heading" className="r06-today__title">
              Today’s teaching is not currently available
            </h2>
            <p className="r06-today__meta">{exploreReasonCopy(primary.reason)}</p>
            <div className="r06-actions">
              <button
                type="button"
                className="button button--primary"
                data-testid="today-primary-cta"
                onClick={() => onOpenMonth(primary.action)}
              >
                <span>Explore This Month</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </>
        )}

        {primary.status === 'unavailable' && (
          <div className="r06-today__state" role="status" aria-live="polite">
            <p className="eyebrow">Current Teaching</p>
            <h2 id="r06-today-primary-heading" className="r06-today__title">
              Today’s teaching is unavailable
            </h2>
            <p className="r06-today__meta">
              There is no teaching for today.
            </p>
          </div>
        )}

        {primary.status === 'error' && (
          <div className="r06-today__state" role="alert">
            <p className="eyebrow">Current Teaching</p>
            <h2 id="r06-today-primary-heading" className="r06-today__title">
              Unable to load today’s teaching
            </h2>
            <p className="r06-today__meta">
              {primary.reason === 'validationError'
                ? 'Please try again in a moment.'
                : 'Check your connection and try again.'}
            </p>
            <div className="r06-actions">
              <button
                type="button"
                className="button button--secondary"
                data-testid="today-retry-cta"
                onClick={retryCurrentMonth}
              >
                <RotateCcw size={16} aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Coastal Osprey: subordinate to today's teaching and shown only on Today. */}
      <div className="r06-today__announcement-slot">
        <TodayCardAnnouncementView
          controller={announcementController}
          onViewDiscoveries={onViewDiscoveries}
          returnFocusRef={todayHeadingRef}
        />
      </div>

      {onOpenNews && (
        <div className="r06-actions">
          <button type="button" className="button button--secondary" onClick={onOpenNews}>Ministry News</button>
        </div>
      )}

      {currentMonthLink && context && (
        <section
          className="r06-today__current-month"
          aria-label="Current publication month"
        >
          <button
            type="button"
            className="r06-today__month-link"
            data-testid="today-current-month-link"
            data-year-month={currentMonthLink.yearMonth}
            onClick={() => onOpenMonth(currentMonthLink)}
          >
            <span className="r06-today__month-link-body">
              <span className="eyebrow">Current Month</span>
              <span className="r06-today__month-link-title">
                {monthHeading} — {context.monthTitle}
              </span>
            </span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </section>
      )}
    </div>
  )
}
