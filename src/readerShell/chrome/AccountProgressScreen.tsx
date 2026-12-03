import { defaultGuestParticipationStore } from '../../participation/defaultGuestStore.ts'
import { distinctCompletedChallengeCount } from '../../participation/model.ts'
import type { ReaderParticipationStore } from '../../participation/store.ts'
import { useReaderParticipation } from '../../participation/useReaderParticipation.ts'

export interface AccountProgressScreenProps {
  readonly onBack: () => void
  readonly backLabel?: string
  readonly participationStore?: ReaderParticipationStore
}

/**
 * Arctic Sextant (Issue #327): always-reachable Settings → Account & Progress destination.
 * Truthfully discloses device-local guest storage and guest-only alpha boundaries without
 * fabricating hosted sign-in, cloud restore, or server-side Card verification.
 */
export function AccountProgressScreen({
  onBack,
  backLabel = 'Back to Settings',
  participationStore = defaultGuestParticipationStore,
}: AccountProgressScreenProps) {
  const participationSnapshot = useReaderParticipation(participationStore)

  const participationReady = participationSnapshot.status === 'ready'
  const participationReadable =
    participationReady &&
    (participationSnapshot.health === 'ok' || participationSnapshot.health === 'writeFailed')
  const participationHasPending =
    participationReady &&
    (participationSnapshot.hasPendingWrites || participationSnapshot.health === 'writeFailed')
  const distinctCompletedCount = participationReadable
    ? distinctCompletedChallengeCount(participationSnapshot.committedData)
    : null
  const earnedCardsCount = participationReadable
    ? Object.keys(participationSnapshot.committedData.earnedAwards).length
    : null
  const savedScriptureCount = participationReadable
    ? participationSnapshot.committedData.savedScriptures.length
    : null
  return (
    <div className="r06-landing r06-account-progress" data-testid="account-progress-screen">
      <div className="r06-account-progress__back">
        <button
          type="button"
          className="button button--secondary"
          data-testid="account-progress-back"
          onClick={onBack}
        >
          {backLabel}
        </button>
      </div>

      <header className="r06-account-progress__header">
        <p className="eyebrow">Guest Mode · Device-Local Only</p>
        <h1>Account &amp; Progress</h1>
      </header>

      <section
        className="r06-account-progress__card"
        aria-labelledby="account-status-heading"
        data-testid="account-status-card"
      >
        <h2 id="account-status-heading" className="r06-account-progress__title">
          Guest participation is stored on this device
        </h2>
        <p className="r06-account-progress__body">
          Your reading progress, earned Scripture Cards, and saved passages are stored only on this
          device or browser. Clearing browser or app data, uninstalling, or switching devices can
          permanently erase your local guest records.
        </p>
        <p className="r06-account-progress__body">
          Hosted sign-in, account creation, cloud backup, and cross-device sync are not enabled in
          this guest-only alpha.
        </p>
      </section>

      <section
        className="r06-account-progress__card"
        aria-labelledby="account-summary-heading"
        data-testid="account-local-summary"
      >
        <p className="eyebrow">Local Participation Summary</p>
        <h2 id="account-summary-heading" className="r06-account-progress__title">
          Saved on this device
        </h2>
        {!participationReady && <p role="status">Loading local progress…</p>}
        {participationReady && !participationReadable && (
          <p className="r06-account-progress__alert" role="alert">
            Your local participation records could not be read safely on this device. Your stored
            data has not been overwritten.
          </p>
        )}
        {participationReadable && (
          <>
            <dl className="r06-account-progress__summary">
              <div>
                <dt>Distinct Challenges finished</dt>
                <dd data-testid="account-summary-completed">{distinctCompletedCount}</dd>
              </div>
              <div>
                <dt>Earned Scripture Cards</dt>
                <dd data-testid="account-summary-cards">{earnedCardsCount}</dd>
              </div>
              <div>
                <dt>Saved Scripture</dt>
                <dd data-testid="account-summary-scripture">{savedScriptureCount}</dd>
              </div>
            </dl>
            {participationHasPending && (
              <p
                className="r06-account-progress__note"
                role={participationSnapshot.health === 'writeFailed' ? 'alert' : 'status'}
                data-testid="account-summary-pending-note"
              >
                Some recent changes are still waiting to be saved on this device and are not
                included in the saved counts above.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  )
}
