import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { defaultGuestParticipationStore } from '../../participation/defaultGuestStore.ts'
import { acknowledgeNotebookEntry, type ReaderParticipationStore } from '../../participation/store.ts'
import type { CanonicalAwardId } from '../../participation/types.ts'
import { useReaderParticipation } from '../../participation/useReaderParticipation.ts'
import { CommittedEarnedCardShare } from '../cardSharing/CommittedEarnedCardShare.tsx'
import { SaveScriptureControl } from '../scriptureCapture/SaveScriptureControl.tsx'
import { FieldNotebookView } from './FieldNotebookView.tsx'
import {
  buildNotebookCollectionProjection,
  type NotebookEarnedCardItem,
} from './fieldNotebookModel.ts'

export interface FieldNotebookHostProps {
  readonly store?: ReaderParticipationStore
  readonly showEarnedCardSharing?: boolean
  readonly onExit?: () => void
  readonly exitLabel?: string
}

/**
 * Store-injected container for the Field Notebook earned-only collection (R14-7).
 *
 * Connects `ReaderParticipationStore` (real local guest store or synthetic test store)
 * to `FieldNotebookView`, dispatches `markEarnedCardViewed` exclusively when opening
 * an individual valid Card in `EarnedScriptureCardViewer`, and never touches
 * `hubAnnouncementAcked`, `earnedOn`, or network endpoints.
 */
export function FieldNotebookHost({
  store = defaultGuestParticipationStore,
  showEarnedCardSharing = false,
  onExit,
  exitLabel = 'Return',
}: FieldNotebookHostProps) {
  const participationSnapshot = useReaderParticipation(store)

  const [activeAwardId, setActiveAwardId] = useState<CanonicalAwardId | null>(null)

  // The R06 shell retains this host inside Activity, which reconnects effects
  // when the Notebook becomes visible again. Award updates within a visit
  // leave this effect alone.
  useEffect(() => {
    if (participationSnapshot.status === 'ready') {
      void acknowledgeNotebookEntry(store)
    }
  }, [store, participationSnapshot.status])

  const projection = useMemo(
    () => buildNotebookCollectionProjection(participationSnapshot.committedData),
    [participationSnapshot.committedData],
  )

  const handleOpenCard = useCallback(
    (item: NotebookEarnedCardItem) => {
      if (!item.hasCardSnapshot || !item.earnedCard) return
      setActiveAwardId(item.awardId)
      if (!item.cardViewed) {
        void store
          .dispatch({
            type: 'markEarnedCardViewed',
            awardId: item.awardId,
          })
          .catch(() => {
            // Viewer stays open even if persistence fails transiently
          })
      }
    },
    [store],
  )

  const handleCloseCard = useCallback(() => {
    setActiveAwardId(null)
  }, [])

  const loading = participationSnapshot.status === 'hydrating'
  const unavailable = participationSnapshot.health !== 'ok'
    && projection.allEarnedCards.length === 0
    && projection.lifetime.distinctCompletedChallenges === 0
  if (loading || unavailable) {
    return (
      <div className="standard-page notebook-page">
        {onExit && (
          <div className="notebook-topbar">
            <button type="button" className="back-link" onClick={onExit}>
              <ArrowLeft size={17} aria-hidden="true" /> {exitLabel}
            </button>
          </div>
        )}
        <h1>Field Notebook</h1>
        <p role="status">{loading ? 'Loading Field Notebook…' : 'Your Field Notebook is unavailable right now.'}</p>
      </div>
    )
  }

  const activeCard =
    activeAwardId !== null ? projection.itemsByAwardId[activeAwardId] ?? null : null

  return (
    <FieldNotebookView
      projection={projection}
      activeCard={activeCard}
      onOpenCard={handleOpenCard}
      onCloseCard={handleCloseCard}
      renderCardShare={showEarnedCardSharing && activeAwardId ? card => (
        <CommittedEarnedCardShare awardId={activeAwardId} card={card} store={store} />
      ) : undefined}
      renderCardScriptureCapture={scripture => (
        <SaveScriptureControl
          reference={scripture.reference}
          translation={scripture.translation}
          store={store}
        />
      )}
      onExit={onExit}
      exitLabel={exitLabel}
    />
  )
}
