import { BookOpen, ChevronRight, Headphones, Newspaper } from 'lucide-react'
import { HistoricalLibraryHost } from '../../components/library/HistoricalLibraryHost.tsx'
import type { LibraryMonthIndexProvider } from '../../cms/reader/libraryMonthIndexProvider.ts'
import '../../components/library/library.css'

export interface LibraryLandingProps {
  readonly onOpenFoundations: () => void
  readonly onOpenResources: () => void
  readonly onOpenNews: () => void
  readonly onOpenMonth: (yearMonth: string) => void
  readonly libraryProvider?: LibraryMonthIndexProvider
}

const destinations = [
  { id: 'foundations', label: 'Foundations', Icon: BookOpen },
  { id: 'resources', label: 'Resources', Icon: Headphones },
  { id: 'news', label: 'Ministry News', Icon: Newspaper },
] as const

/**
 * The Library tab: Foundations, Resources, Ministry News, and the available past months, newest first.
 */
export function LibraryLanding({
  onOpenFoundations,
  onOpenResources,
  onOpenNews,
  onOpenMonth,
  libraryProvider,
}: LibraryLandingProps) {
  const open = { foundations: onOpenFoundations, resources: onOpenResources, news: onOpenNews }
  return (
    <div className="library-page" data-testid="library-landing">
      <h1>Library</h1>
      <ul className="library-destinations" aria-label="Library destinations">
        {destinations.map(({ id, label, Icon }) => (
          <li key={id}>
            <button
              type="button"
              className="library-destination-btn"
              data-testid={`library-destination-${id}`}
              data-library-focus={id}
              onClick={open[id]}
            >
              <span className="library-destination-btn__icon" aria-hidden="true"><Icon size={18} /></span>
              <span className="library-destination-btn__label">{label}</span>
              <ChevronRight size={18} className="library-destination-btn__chevron" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <HistoricalLibraryHost provider={libraryProvider} onOpenMonth={onOpenMonth} />
    </div>
  )
}
