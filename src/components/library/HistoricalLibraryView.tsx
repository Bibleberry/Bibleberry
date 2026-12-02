import { AlertCircle, RefreshCw } from 'lucide-react'
import { HistoricalLibraryCard } from './HistoricalLibraryCard.tsx'
import type { HistoricalLibraryState } from './historicalLibraryModel.ts'

export interface HistoricalLibraryViewProps {
  readonly state: HistoricalLibraryState
  readonly onOpenMonth: (yearMonth: string) => void
  readonly onLoadMore: () => void
  readonly onRetry: () => void
  readonly headingId?: string
}

/**
 * The Library's list of past monthly publications, newest first.
 *
 * An empty catalogue is an ordinary state. A failed or unverifiable delivery is an alert
 * with a retry, so the two never look alike.
 */
export function HistoricalLibraryView({
  state,
  onOpenMonth,
  onLoadMore,
  onRetry,
  headingId = 'library-months-heading',
}: HistoricalLibraryViewProps) {
  const { status, items, hasMore } = state
  const hasItems = items.length > 0
  const loadingInitial = status === 'loading-initial' || status === 'idle'
  const loadingMore = status === 'loading-more'
  const failed = status === 'request-error' || status === 'validation-error'

  return (
    <section className="library-catalogue" aria-labelledby={headingId}>
      <h2 id={headingId} className="library-catalogue__title">Past Months</h2>

      {loadingInitial && (
        <p className="library-catalogue__status" role="status">Loading past months…</p>
      )}

      {failed && (
        <div className="library-catalogue__error" role="alert" data-library-error={state.errorKind ?? undefined}>
          <AlertCircle size={18} aria-hidden="true" />
          <p>{hasItems ? 'Earlier months could not be loaded.' : 'Past months could not be loaded.'}</p>
          <button type="button" className="button button--secondary" data-library-focus="retry" onClick={onRetry}>
            <RefreshCw size={16} aria-hidden="true" />
            <span>Try Again</span>
          </button>
        </div>
      )}

      {status === 'empty' && (
        <p className="library-catalogue__status" data-testid="library-empty">No past months yet.</p>
      )}

      {hasItems && (
        <ul className="library-list" aria-label="Past months">
          {items.map(item => (
            <li key={item.yearMonth} className="library-list__item">
              <HistoricalLibraryCard item={item} onOpenMonth={onOpenMonth} />
            </li>
          ))}
        </ul>
      )}

      {hasMore && !loadingInitial && !(failed && state.failedAction === 'more') && (
        <button
          type="button"
          className="button button--secondary library-load-more-btn"
          data-library-focus="more"
          onClick={onLoadMore}
          disabled={loadingMore}
          aria-busy={loadingMore}
        >
          {loadingMore ? 'Loading earlier months…' : 'Show Earlier Months'}
        </button>
      )}
    </section>
  )
}
