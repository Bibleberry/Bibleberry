import { useRef } from 'react'
import { ArrowLeft } from 'lucide-react'
import { EarnedCardThumbnail } from './EarnedCardThumbnail.tsx'
import {
  EarnedScriptureCardViewer,
  type EarnedScriptureCardViewerProps,
} from '../cards/EarnedScriptureCardViewer.tsx'
import type {
  NotebookCollectionProjection,
  NotebookEarnedCardItem,
} from './fieldNotebookModel.ts'
import './fieldNotebook.css'

export interface FieldNotebookViewProps {
  readonly projection: NotebookCollectionProjection
  readonly activeCard: NotebookEarnedCardItem | null
  readonly onOpenCard: (item: NotebookEarnedCardItem, triggerElement: HTMLButtonElement) => void
  readonly onCloseCard: () => void
  readonly renderCardScriptureCapture?: EarnedScriptureCardViewerProps['renderScriptureCapture']
  readonly renderCardShare?: EarnedScriptureCardViewerProps['renderShare']
  readonly onExit?: () => void
  readonly exitLabel?: string
}

/**
 * The Field Notebook (R14-7): every earned Scripture Card, filed under its original
 * publication month, newest month first. Months without earned Cards are not shown.
 */
export function FieldNotebookView({
  projection,
  activeCard,
  onOpenCard,
  onCloseCard,
  renderCardScriptureCapture,
  renderCardShare,
  onExit,
  exitLabel = 'Return',
}: FieldNotebookViewProps) {
  const lastCardTriggerRef = useRef<HTMLButtonElement | null>(null)

  const handleTriggerCard = (item: NotebookEarnedCardItem, triggerElement: HTMLButtonElement) => {
    lastCardTriggerRef.current = triggerElement
    onOpenCard(item, triggerElement)
  }

  return (
    <div className="standard-page notebook-page">
      {onExit && (
        <div className="notebook-topbar">
          <button type="button" className="back-link" onClick={onExit}>
            <ArrowLeft size={17} aria-hidden="true" /> {exitLabel}
          </button>
        </div>
      )}

      <header className="notebook-header">
        <h1>Field Notebook</h1>
        <p className="notebook-lifetime__headline">{projection.lifetime.headline}</p>
      </header>

      {projection.monthGroups.length === 0 ? (
        <p className="notebook-empty" role="status">No Scripture Cards yet.</p>
      ) : projection.monthGroups.map(group => (
        <section key={group.yearMonth} aria-labelledby={`notebook-month-${group.yearMonth}`} data-year-month={group.yearMonth}>
          <div className="notebook-cards-header">
            <h2 id={`notebook-month-${group.yearMonth}`}>{group.monthHeading}</h2>
            <span className="notebook-cards-count">
              {group.cards.length} {group.cards.length === 1 ? 'card' : 'cards'}
            </span>
          </div>
          <ul className="notebook-cards-grid">
            {group.cards.map(item => (
              <EarnedCardThumbnail key={item.awardId} item={item} showDates onOpen={handleTriggerCard} />
            ))}
          </ul>
        </section>
      ))}

      {activeCard?.hasCardSnapshot && activeCard.earnedCard && (
        <EarnedScriptureCardViewer
          card={activeCard.earnedCard}
          earnedOn={activeCard.earnedOn}
          kind={activeCard.kind}
          returnFocusRef={lastCardTriggerRef}
          renderScriptureCapture={renderCardScriptureCapture}
          renderShare={renderCardShare}
          onClose={onCloseCard}
        />
      )}
    </div>
  )
}
