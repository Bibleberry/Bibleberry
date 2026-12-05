import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { SaveScriptureControl } from '../../components/scriptureCapture/SaveScriptureControl.tsx'
import { OrdinaryChallengeHost } from '../../components/challenge/OrdinaryChallengeHost.tsx'
import {
  defaultFoundationsProvider,
  type FoundationsProvider,
  type FoundationReadingResult,
} from '../../cms/reader/foundationsProvider.ts'
import {
  defaultFoundationProgressStorage,
  type FoundationProgressStorage,
} from './foundationProgress.ts'

export interface FoundationReadingHostProps {
  readonly slug: string
  readonly expectedDocumentId: string
  readonly onExit: () => void
  readonly onFinish: () => void
  readonly provider?: FoundationsProvider
  readonly progressStorage?: FoundationProgressStorage
}

export function FoundationReadingHost({
  slug,
  expectedDocumentId,
  onExit,
  onFinish,
  provider = defaultFoundationsProvider,
  progressStorage = defaultFoundationProgressStorage,
}: FoundationReadingHostProps) {
  const [result, setResult] = useState<FoundationReadingResult | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [screenId, setScreenId] = useState<string | undefined>()
  const [completed, setCompleted] = useState(false)
  const [storageError, setStorageError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    provider.loadReading(slug, { signal: controller.signal }).then(next => {
      if (!active) return
      setResult(next)
      if (next.status === 'ready') {
        if (next.reading.documentId !== expectedDocumentId) {
          setResult({ status: 'notFound' })
          return
        }
        const progress = progressStorage.load()[next.reading.documentId]
        setScreenId(progress?.completed ? undefined : progress?.screenId)
        setCompleted(progress?.completed ?? false)
        if (!progress) {
          const firstScreenId = next.reading.screens[0]?.id
          const saved = progressStorage.save(next.reading.documentId, {
            documentId: next.reading.documentId,
            slug: next.reading.id,
            ...(firstScreenId ? { screenId: firstScreenId } : {}),
            completed: false,
            updatedAt: new Date().toISOString(),
          })
          setStorageError(!saved)
        }
      }
    }).catch(error => {
      if (!active || (error instanceof DOMException && error.name === 'AbortError')) return
      setResult({
        status: 'requestError',
        message: error instanceof Error ? error.message : 'Unable to load Foundation Reading',
      })
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [provider, progressStorage, slug, expectedDocumentId, attempt])

  const reading = result?.status === 'ready' ? result.reading : undefined
  const persist = useMemo(() => (nextScreenId: string | undefined, nextCompleted: boolean) => {
    if (!reading) return false
    const saved = progressStorage.save(reading.documentId, {
      documentId: reading.documentId,
      slug: reading.id,
      ...(nextScreenId ? { screenId: nextScreenId } : {}),
      completed: nextCompleted,
      updatedAt: new Date().toISOString(),
    })
    setStorageError(!saved)
    return saved
  }, [progressStorage, reading])

  if (!result) {
    return (
      <div className="standard-page challenge-reader-page" role="status">
        <button type="button" className="back-link" onClick={onExit}><ArrowLeft size={17} /> Exit</button>
        <p>Loading Foundation Reading…</p>
      </div>
    )
  }
  if (result.status === 'requestError' || result.status === 'validationError') {
    return (
      <div className="standard-page challenge-reader-page">
        <button type="button" className="back-link" onClick={onExit}><ArrowLeft size={17} /> Exit</button>
        <div className="error-panel" role="alert">
          <h1>Unable to load Foundation Reading</h1>
          <p>{result.message}</p>
          <button type="button" className="button button--secondary" onClick={() => {
            setResult(null)
            setAttempt(value => value + 1)
          }}>
            <RotateCcw size={16} /> Try Again
          </button>
        </div>
      </div>
    )
  }
  if (!reading) {
    return (
      <div className="standard-page challenge-reader-page">
        <button type="button" className="back-link" onClick={onExit}><ArrowLeft size={17} /> Exit</button>
        <div className="empty-state">
          <h1>Foundation Reading unavailable</h1>
          <p>This reading is not currently available.</p>
        </div>
      </div>
    )
  }

  return (
    <OrdinaryChallengeHost
      challengeKey={reading.documentId}
      challenge={reading}
      onExit={onExit}
      exitLabel="Exit"
      returnOnFinish
      showSaveChallenge={false}
      labels={{
        progress: 'Foundation Reading screen position',
        navigation: 'Foundation Reading screen navigation',
        startChallenge: 'Begin Reading',
        completionMessage: 'You completed this Foundation Reading. Optional content remains available to revisit.',
      }}
      banner={storageError ? (
        <div className="error-panel" role="alert">
          <p>
            Reading progress could not be saved to this device. Resume and completion are not
            durable until the action succeeds; you can try it again.
          </p>
        </div>
      ) : undefined}
      renderScriptureSave={scripture => (
        <SaveScriptureControl
          reference={scripture.reference}
          translation={scripture.translation}
          compact
        />
      )}
      onFinishReread={onFinish}
      viewState={{
        screenId,
        isSaved: false,
        isCompleted: completed,
        isInProgress: Boolean(screenId),
        isScriptureSaved: () => false,
      }}
      actions={{
        onScreenChange: next => {
          if (!reading.screens.some(screen => screen.id === next)) return
          setScreenId(next)
          persist(next, completed)
        },
        onToggleSaveChallenge: () => undefined,
        onToggleSaveScripture: () => undefined,
        onStartProgress: () => {
          const first = reading.screens[0]?.id
          setScreenId(first)
          persist(first, false)
        },
        onStartFromBeginning: () => {
          const first = reading.screens[0]?.id
          setScreenId(first)
          if (!completed) persist(first, false)
        },
        onComplete: () => {
          if (persist(screenId ?? reading.screens.at(-1)?.id, true)) {
            setCompleted(true)
            onFinish()
            return true
          }
          return false
        },
      }}
    />
  )
}
