import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Download, Share2 } from 'lucide-react'
import {
  createCardSharingService,
  type CardShareOutcome,
  type CardSharingService,
} from '../../cardSharing/index.ts'
import type { EarnedAwardRecord, ReaderParticipationData } from '../../participation/types.ts'
import { formatShareOutcomeMessage } from './earnedCardShareControlModel.ts'
import './earnedCardShareControl.css'

export interface EarnedCardShareControlProps {
  readonly award: EarnedAwardRecord
  readonly participationData: ReaderParticipationData
  readonly shareService?: CardSharingService
  readonly isCurrent?: () => boolean
  readonly onShareComplete?: (outcome: CardShareOutcome) => void
  readonly className?: string
}

const defaultShareService = createCardSharingService()

export function EarnedCardShareControl({
  award,
  participationData,
  shareService = defaultShareService,
  isCurrent = () => true,
  onShareComplete,
  className,
}: EarnedCardShareControlProps) {
  const [isSharing, setIsSharing] = useState(false)
  const [lastOutcome, setLastOutcome] = useState<CardShareOutcome | null>(null)
  const [copiedText, setCopiedText] = useState(false)
  const sharePending = useRef(false)
  const activeView = useRef<AbortSignal | null>(null)
  const shareButtonRef = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    const lifetime = new AbortController()
    activeView.current = lifetime.signal
    return () => lifetime.abort()
  }, [])

  const statusId = useId()
  const ineligibleId = useId()

  const eligibility = useMemo(
    () => shareService.evaluateEligibility({ award, participationData }),
    [shareService, award, participationData],
  )

  const cardTitle = eligibility.eligible
    ? eligibility.card.title
    : award.earnedCard?.title ?? 'Scripture Card'

  const outcomePresentation = useMemo(
    () => (lastOutcome ? formatShareOutcomeMessage(lastOutcome) : null),
    [lastOutcome],
  )

  const continueShare = lastOutcome?.status === 'awaiting-activation' ? lastOutcome.continueShare : undefined
  const download = lastOutcome?.status === 'awaiting-activation' || lastOutcome?.status === 'failed'
    ? lastOutcome.download
    : undefined

  async function runAction(action: () => Promise<CardShareOutcome>) {
    const view = activeView.current
    if (!view || view.aborted || sharePending.current || !eligibility.eligible) return
    sharePending.current = true
    setIsSharing(true)
    setLastOutcome(null)
    setCopiedText(false)
    try {
      const outcome = await action()
      if (view.aborted) return
      setLastOutcome(outcome)
      if (outcome.status !== 'awaiting-activation') onShareComplete?.(outcome)
    } finally {
      sharePending.current = false
      setIsSharing(false)
    }
  }

  function startShare() {
    const view = activeView.current
    void runAction(continueShare ?? (() => shareService.shareEarnedCard(
      { award, participationData },
      () => view?.aborted === false && isCurrent(),
    )))
  }

  async function handleCopyText(shareText: string) {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return
    }
    try {
      await navigator.clipboard.writeText(shareText)
      setCopiedText(true)
    } catch {
      setCopiedText(false)
    }
  }

  const canCopyText =
    eligibility.eligible && lastOutcome?.status === 'downloaded'
    && typeof navigator !== 'undefined'
    && typeof navigator.clipboard?.writeText === 'function'

  return (
    <div
      className={
        className
          ? `earned-card-share-control ${className}`
          : 'earned-card-share-control'
      }
    >
      <div className="earned-card-share-control__actions">
        <button
          ref={shareButtonRef}
          type="button"
          className="button button--secondary button--small earned-card-share-control__button"
          disabled={!eligibility.eligible}
          aria-disabled={isSharing || undefined}
          aria-busy={isSharing || undefined}
          aria-label={continueShare ? `Share prepared card: ${cardTitle}` : `Share ${cardTitle}`}
          aria-describedby={!eligibility.eligible ? ineligibleId : isSharing || outcomePresentation ? statusId : undefined}
          onClick={startShare}
        >
          <Share2 size={16} aria-hidden="true" />
          <span>{isSharing ? 'Preparing card…' : continueShare ? 'Share prepared card' : 'Share card'}</span>
        </button>

        {eligibility.eligible && download && (
          <button
            type="button"
            className="button button--secondary button--small earned-card-share-control__button"
            onClick={() => {
              shareButtonRef.current?.focus()
              void runAction(download)
            }}
          >
            <Download size={16} aria-hidden="true" />
            <span>Download card</span>
          </button>
        )}

        {canCopyText && outcomePresentation?.shareText && (
          <button
            type="button"
            className="button button--secondary button--small earned-card-share-control__copy"
            onClick={() => {
              void handleCopyText(outcomePresentation.shareText!)
            }}
          >
            {copiedText ? (
              <>
                <Check size={16} aria-hidden="true" />
                <span>Text copied</span>
              </>
            ) : (
              <>
                <Copy size={16} aria-hidden="true" />
                <span>Copy card text</span>
              </>
            )}
          </button>
        )}
      </div>

      {!eligibility.eligible && (
        <p id={ineligibleId} className="earned-card-share-control__reason">
          {eligibility.message}
        </p>
      )}

      {eligibility.eligible && isSharing && (
        <p id={statusId} role="status" className="earned-card-share-control__status">
          Preparing card for sharing…
        </p>
      )}

      {eligibility.eligible && outcomePresentation && (
        <p
          id={statusId}
          role={outcomePresentation.role}
          aria-live={outcomePresentation.role === 'alert' ? 'assertive' : 'polite'}
          className={
            outcomePresentation.role === 'alert'
              ? 'earned-card-share-control__status earned-card-share-control__status--error'
              : 'earned-card-share-control__status'
          }
        >
          {outcomePresentation.message}
        </p>
      )}
    </div>
  )
}
