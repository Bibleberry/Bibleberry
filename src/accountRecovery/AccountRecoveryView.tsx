import { useRef, useState, useSyncExternalStore } from 'react'
import { EarnedScriptureCardViewer } from '../components/cards/EarnedScriptureCardViewer.tsx'
import { EarnedCardThumbnail } from '../components/notebook/EarnedCardThumbnail.tsx'
import type { NotebookEarnedCardItem } from '../components/notebook/fieldNotebookModel.ts'
import { SavedScriptureCollectionView } from '../components/savedScripture/SavedScriptureCollectionView.tsx'
import { ShelfView } from '../components/shelf/ShelfView.tsx'
import '../components/shelf/shelf.css'
import type { AccountRecoveryProjection } from './projection.ts'
import type { AccountRecoveryReader, RecoveryState } from './reader.ts'
import './accountRecovery.css'

const statusMessages: Record<Exclude<RecoveryState['status'], 'ready'>, string> = {
  unavailable: 'Verified account access is unavailable.',
  idle: 'Account records are ready to read.',
  loading: 'Reading account records…',
  missing: 'No participation records were found for this account.',
  failed: 'Account records could not be loaded safely.',
  cancelled: 'The account read was cancelled.',
}

// The shared Shelf contract requires handlers even when every control is disabled.
function ignoreShelfAction() {}

function RecoveredRecords({ projection }: { readonly projection: AccountRecoveryProjection }) {
  const cardTrigger = useRef<HTMLButtonElement | null>(null)
  const [activeCard, setActiveCard] = useState<NotebookEarnedCardItem | null>(null)
  const { completed, positions, citations, notebook, shelf } = projection

  return (
    <>
      <section aria-labelledby="recovery-challenges">
        <h2 id="recovery-challenges">Challenge progress</h2>
        <p>{notebook.lifetime.headline}</p>
        {completed.length > 0 && (
          <ul aria-label="Completed Challenges">
            {completed.map(record => (
              <li key={record.id}>
                {record.title} · <time dateTime={record.completedOn}>{record.completedOn}</time>
                {' '}({record.dateProvenance === 'serverVerified' ? 'verified date' : 'reader-reported date'})
              </li>
            ))}
          </ul>
        )}
        {Object.keys(positions).length > 0 && (
          <p>Saved reading positions are retained. Resuming a Challenge is unavailable in this view.</p>
        )}
      </section>

      <div className="account-recovery__citations">
        <SavedScriptureCollectionView items={citations} />
      </div>

      <section aria-labelledby="recovery-awards">
        <h2 id="recovery-awards">Earned Scripture Cards</h2>
        {notebook.allEarnedCards.length ? (
          <ul className="notebook-cards-grid" aria-label="Earned Scripture Cards">
            {notebook.allEarnedCards.map(item => (
              <EarnedCardThumbnail
                key={item.awardId}
                item={item}
                showDates
                onOpen={(selected, trigger) => {
                  cardTrigger.current = trigger
                  setActiveCard(selected)
                }}
              />
            ))}
          </ul>
        ) : <p>No earned Cards are available in this view.</p>}
        {activeCard?.earnedCard && (
          <EarnedScriptureCardViewer
            card={activeCard.earnedCard}
            kind={activeCard.kind}
            earnedOn={activeCard.earnedOn}
            returnFocusRef={cardTrigger}
            onClose={() => setActiveCard(null)}
          />
        )}
      </section>

      {shelf ? (
        shelf.filtered && shelf.model.slotCount === 0 ? (
          <section aria-label="Shelf"><p>The account Shelf is unavailable in this view.</p></section>
        ) : (
          <fieldset disabled className="account-recovery__shelf">
            <legend>Read-only Shelf</legend>
            {shelf.filtered && <p>Showing available Shelf records.</p>}
            <ShelfView
              viewModel={shelf.model}
              onOpenMonth={ignoreShelfAction}
              onSetProtection={ignoreShelfAction}
              onPutAway={ignoreShelfAction}
              onSetFocus={ignoreShelfAction}
              onClearFocus={ignoreShelfAction}
            />
          </fieldset>
        )
      ) : (
        <section aria-label="Shelf"><p>No account Shelf state was recorded.</p></section>
      )}
    </>
  )
}

/** Isolated presentation. Only the recovery read port and local browse state are mounted. */
export function AccountRecoveryView({ reader }: { readonly reader: AccountRecoveryReader }) {
  const state = useSyncExternalStore(reader.subscribe, reader.getSnapshot)

  return (
    <div className="account-recovery standard-page">
      <h1>Account recovery</h1>
      <p>Read only. Editing, opening Challenges and Shelf months, and sharing Cards are unavailable.</p>
      {state.status === 'ready'
        ? <RecoveredRecords key={state.presentationKey} projection={state.projection} />
        : <p role="status">{statusMessages[state.status]}</p>}
      {state.status === 'loading' ? (
        <button type="button" className="button button--secondary" onClick={reader.cancel}>Cancel account read</button>
      ) : state.status !== 'unavailable' && (
        <button type="button" className="button button--secondary" onClick={() => { void reader.read() }}>
          {state.status === 'idle' ? 'Read account records' : 'Reload account records'}
        </button>
      )}
    </div>
  )
}
