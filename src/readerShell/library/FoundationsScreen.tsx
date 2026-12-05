import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import {
  defaultFoundationsProvider,
  type FoundationsProvider,
  type FoundationsResult,
} from '../../cms/reader/foundationsProvider.ts'
import {
  defaultFoundationProgressStorage,
  resolveResumableFoundation,
  type FoundationProgressStorage,
} from './foundationProgress.ts'
import './libraryDestination.css'

export interface FoundationsScreenProps {
  readonly onBack: () => void
  readonly onOpenReading: (slug: string, expectedDocumentId: string) => void
  readonly provider?: FoundationsProvider
  readonly progressStorage?: FoundationProgressStorage
}

export function FoundationsScreen({
  onBack,
  onOpenReading,
  provider = defaultFoundationsProvider,
  progressStorage = defaultFoundationProgressStorage,
}: FoundationsScreenProps) {
  const [result, setResult] = useState<FoundationsResult | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setResult(null)
    setAttempt(value => value + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    provider.loadFoundations({ signal: controller.signal }).then(next => {
      if (active) setResult(next)
    }).catch(error => {
      if (!active || (error instanceof DOMException && error.name === 'AbortError')) return
      setResult({
        status: 'requestError',
        message: error instanceof Error ? error.message : 'Unable to load Foundations',
      })
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [provider, attempt])

  const progress = useMemo(() => progressStorage.load(), [progressStorage, result])
  const resume = result?.status === 'ready'
    ? resolveResumableFoundation(result.readings, progress)
    : undefined
  const primary = result?.status === 'ready'
    ? result.readings.find(reading => reading.slug === resume?.slug) ?? result.readings[0]
    : undefined

  return (
    <div className="r06-landing r06-library-destination r06-foundations" data-testid="foundations-screen">
      <div>
        <button type="button" className="button button--secondary" onClick={onBack}>
          <ArrowLeft size={17} aria-hidden="true" /> Back to Library
        </button>
      </div>
      <h1>Foundations</h1>
      {!result && <p role="status">Loading Foundations…</p>}
      {result?.status === 'empty' && (
        <p role="status" className="r06-library-destination__empty">Foundations readings will appear here.</p>
      )}
      {(result?.status === 'requestError' || result?.status === 'validationError') && (
        <div className="error-panel" role="alert">
          <h2>Unable to load Foundations</h2>
          <p>{result.message}</p>
          <button type="button" className="button button--secondary" onClick={retry}>
            <RotateCcw size={16} aria-hidden="true" /> Try Again
          </button>
        </div>
      )}
      {result?.status === 'ready' && primary && (
        <div className="r06-foundations__primary">
          <button
            type="button"
            className="button button--primary"
            data-testid="foundations-primary-reading-action"
            onClick={() => onOpenReading(primary.slug, primary._id)}
          >
            {resume ? 'Resume Reading' : 'Begin with the First Reading'}
          </button>
        </div>
      )}
      {result?.status === 'ready' && (
        <ol className="r06-foundations__readings" aria-label="Foundations readings">
          {result.readings.map(reading => (
            <li key={reading._id}>
              <button
                type="button"
                className="library-destination-btn"
                onClick={() => onOpenReading(reading.slug, reading._id)}
                data-testid={`foundation-reading-${reading.slug}`}
              >
                <span className="library-destination-btn__label">
                  <strong>{reading.title}</strong>
                  {reading.summary && <span>{reading.summary}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
