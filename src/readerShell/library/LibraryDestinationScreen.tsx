import './libraryDestination.css'

export interface LibraryDestinationScreenProps {
  readonly destination: 'foundations' | 'resources'
  readonly onBack: () => void
}

const content = {
  foundations: { title: 'Foundations', empty: 'Foundations readings will appear here.' },
  resources: { title: 'Resources', empty: 'Podcasts and other ministry resources will appear here.' },
} as const

/**
 * Foundations and Resources destinations reached from Library. Neither has published
 * content yet, so each shows a plain empty state and never invents material.
 */
export function LibraryDestinationScreen({ destination, onBack }: LibraryDestinationScreenProps) {
  const { title, empty } = content[destination]
  return (
    <div className="r06-landing r06-library-destination" data-testid={`${destination}-screen`}>
      <div>
        <button
          type="button"
          className="button button--secondary"
          data-testid={`${destination}-back`}
          onClick={onBack}
        >
          Back to Library
        </button>
      </div>
      <h1>{title}</h1>
      <p role="status" className="r06-library-destination__empty">{empty}</p>
    </div>
  )
}
