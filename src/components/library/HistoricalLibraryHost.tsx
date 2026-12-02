import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  DEFAULT_LIBRARY_PAGE_SIZE,
  defaultGatewayLibraryMonthIndexProvider,
  MAX_LIBRARY_PAGE_SIZE,
  type LibraryMonthIndexProvider,
} from '../../cms/reader/libraryMonthIndexProvider.ts'
import {
  historicalLibraryReducer,
  initialHistoricalLibraryState,
  isValidYearMonth,
} from './historicalLibraryModel.ts'
import { HistoricalLibraryView } from './HistoricalLibraryView.tsx'

export interface HistoricalLibraryHostProps {
  /** Gateway provider for past months. Defaults to `defaultGatewayLibraryMonthIndexProvider`. */
  readonly provider?: LibraryMonthIndexProvider
  /** Receives only a validated YYYY-MM that the gateway returned in this catalogue. */
  readonly onOpenMonth: (yearMonth: string) => void
  /** Months per page, 1 to MAX_LIBRARY_PAGE_SIZE (24). Default 12. */
  readonly pageSize?: number
  /** Optional IANA reader time zone override. */
  readonly timeZone?: string
}

/**
 * Loads the past-month catalogue through the release gateway (R08-2 / Issue #128).
 *
 * Cancels stale requests, keeps loaded months when a later page fails, and opens only months
 * the gateway returned. On return it replays the reader's previous depth through fresh
 * gateway requests so a withdrawn month is never restored from an old list.
 */
export function HistoricalLibraryHost({
  provider = defaultGatewayLibraryMonthIndexProvider,
  onOpenMonth,
  pageSize = DEFAULT_LIBRARY_PAGE_SIZE,
  timeZone,
}: HistoricalLibraryHostProps) {
  const [state, dispatch] = useReducer(historicalLibraryReducer, initialHistoricalLibraryState)
  const [restorationReady, setRestorationReady] = useState(false)
  const [entry, setEntry] = useState(0)
  const controllerRef = useRef<AbortController | null>(null)
  const browseDepth = useRef(1)
  const loadedDepth = useRef(0)

  const resolvedPageSize = useMemo(() => {
    if (typeof pageSize !== 'number' || Number.isNaN(pageSize) || pageSize < 1) {
      return DEFAULT_LIBRARY_PAGE_SIZE
    }
    return Math.min(Math.floor(pageSize), MAX_LIBRARY_PAGE_SIZE)
  }, [pageSize])

  const fetchMonths = useCallback(
    async (mode: 'initial' | 'more', cursor?: string) => {
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      let action = mode
      let next = cursor
      if (mode === 'initial') loadedDepth.current = 0
      // An explicit Show Earlier Months reads one window. A return replays only as far
      // as the reader previously browsed, following freshly authorized cursors.
      const target = Math.max(browseDepth.current, loadedDepth.current + 1)
      browseDepth.current = target
      try {
        do {
          dispatch({ type: action === 'initial' ? 'START_INITIAL_LOAD' : 'START_LOAD_MORE' })
          const result = await provider.loadHistoricalMonths({
            limit: resolvedPageSize, cursor: next, timeZone, signal: controller.signal,
          })
          if (controller.signal.aborted) return
          if (result.status === 'requestError' || result.status === 'validationError') {
            dispatch({
              type: 'LOAD_FAILURE',
              errorKind: result.status === 'requestError' ? 'request' : 'validation',
              issues: result.status === 'validationError' ? result.issues : undefined,
              message: result.message,
              failedAction: action,
            })
            return
          }
          dispatch({
            type: action === 'initial' ? 'INITIAL_LOAD_SUCCESS' : 'LOAD_MORE_SUCCESS',
            items: result.items,
            page: result.page,
            serverContext: result.serverContext,
          })
          loadedDepth.current += 1
          browseDepth.current = result.page.hasMore
            ? Math.max(browseDepth.current, loadedDepth.current)
            : loadedDepth.current
          next = result.page.nextCursor ?? undefined
          action = 'more'
        } while (next && loadedDepth.current < target)
      } catch (error) {
        if (!controller.signal.aborted) {
          dispatch({
            type: 'LOAD_FAILURE', errorKind: 'request', failedAction: action,
            message: error instanceof Error ? error.message : 'Unable to load past months',
          })
        }
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null
          if (!controller.signal.aborted) setRestorationReady(true)
        }
      }
    },
    [provider, resolvedPageSize, timeZone],
  )

  useEffect(() => {
    function restorePage(event: PageTransitionEvent) {
      if (event.persisted) setEntry(previous => previous + 1)
    }
    window.addEventListener('pageshow', restorePage)
    return () => window.removeEventListener('pageshow', restorePage)
  }, [])

  useLayoutEffect(() => {
    void fetchMonths('initial')
    return () => {
      controllerRef.current?.abort()
      // Hidden by the reader shell (or replaced): clear the list now so a return never shows,
      // or restores focus into, months that have not been reauthorized by the gateway.
      setRestorationReady(false)
      dispatch({ type: 'RESET' })
    }
  }, [fetchMonths, entry])

  function handleLoadMore() {
    if (!controllerRef.current && state.hasMore && state.nextCursor) {
      void fetchMonths('more', state.nextCursor)
    }
  }

  function handleRetry() {
    if (state.failedAction === 'more' && state.nextCursor) void fetchMonths('more', state.nextCursor)
    else void fetchMonths('initial')
  }

  const handleOpenMonth = useCallback(
    (yearMonth: string) => {
      // Open only months the gateway returned, never a guessed target.
      if (isValidYearMonth(yearMonth) && state.items.some(item => item.yearMonth === yearMonth)) {
        onOpenMonth(yearMonth)
      }
    },
    [onOpenMonth, state.items],
  )

  return (
    <div data-library-restoration-ready={restorationReady ? 'true' : 'false'}>
      <HistoricalLibraryView
        state={state}
        onOpenMonth={handleOpenMonth}
        onLoadMore={handleLoadMore}
        onRetry={handleRetry}
      />
    </div>
  )
}
