import type { ReaderProfileStore } from '../../readerProfile/store.ts'
import { AppearanceControl } from '../appearance/AppearanceControl.tsx'

interface SettingsLandingProps {
  readonly profileStore: ReaderProfileStore
  readonly onOpenAbout: () => void
  readonly onOpenAccountProgress: () => void
  readonly onReplayIntroduction: () => void
  readonly onReplayTutorial?: () => void
}

/** The Settings tab: account, appearance, application information and guidance replay. */
export function SettingsLanding({
  profileStore,
  onOpenAbout,
  onOpenAccountProgress,
  onReplayIntroduction,
  onReplayTutorial,
}: SettingsLandingProps) {
  return (
    <div className="r06-landing r06-settings">
      <h1>Settings</h1>
      <ul className="r06-settings__entries">
        <li>
          <button
            type="button"
            className="button button--secondary"
            data-testid="settings-account-progress-button"
            onClick={onOpenAccountProgress}
          >
            Account &amp; Progress
          </button>
        </li>
        <li><AppearanceControl store={profileStore} /></li>
        <li><button type="button" className="button button--secondary" onClick={onOpenAbout}>About Bibleberry</button></li>
        <li>
          <button type="button" className="button button--secondary" onClick={onReplayIntroduction}>Review Introduction</button>
        </li>
        <li>
          <button
            type="button"
            className="button button--secondary"
            data-testid="settings-app-tutorial-button"
            onClick={onReplayTutorial}
            disabled={!onReplayTutorial}
          >
            App Tutorial
          </button>
        </li>
      </ul>
    </div>
  )
}
