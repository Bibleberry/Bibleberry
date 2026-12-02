import { NewsReaderHost } from '../../components/news/NewsReaderHost.tsx'
import type { ReaderProfileStore } from '../../readerProfile/store.ts'
import { AppearanceControl } from '../appearance/AppearanceControl.tsx'

interface MoreLandingProps {
  readonly profileStore: ReaderProfileStore
  readonly onOpenFeatured: (documentId: string) => void
  readonly onOpenNews: () => void
  readonly onOpenAbout: () => void
  readonly onOpenAccountProgress: () => void
  readonly onReplayIntroduction: () => void
  readonly onReplayTutorial?: () => void
}

export function MoreLanding({
  profileStore,
  onOpenFeatured,
  onOpenNews,
  onOpenAbout,
  onOpenAccountProgress,
  onReplayIntroduction,
  onReplayTutorial,
}: MoreLandingProps) {
  return (
    <div className="r06-landing r06-more">
      <h1>More</h1>
      <NewsReaderHost onOpenFeatured={onOpenFeatured} />
      <ul className="r06-more__entries">
        <li><button type="button" className="button button--secondary" onClick={onOpenNews}>Ministry News</button></li>
        <li>
          <button
            type="button"
            className="button button--secondary"
            data-testid="more-account-progress-button"
            onClick={onOpenAccountProgress}
          >
            Account &amp; Progress
          </button>
        </li>
        <li><button type="button" className="button button--secondary" onClick={onOpenAbout}>About Bibleberry</button></li>
        <li>
          <button type="button" className="button button--secondary" onClick={onReplayIntroduction}>Review Introduction</button>
        </li>
        <li>
          <button
            type="button"
            className="button button--secondary"
            data-testid="more-app-tutorial-button"
            onClick={onReplayTutorial}
            disabled={!onReplayTutorial}
          >
            App Tutorial
          </button>
        </li>
        <li><AppearanceControl store={profileStore} /></li>
      </ul>
    </div>
  )
}
