import { ChevronRight } from 'lucide-react'
import type { LibraryMonthSummary } from '../../cms/reader/libraryMonthIndexProvider.ts'
import { formatPublicationMonthHeading } from './historicalLibraryModel.ts'

export interface HistoricalLibraryCardProps {
  readonly item: LibraryMonthSummary
  readonly onOpenMonth: (yearMonth: string) => void
}

export function HistoricalLibraryCard({ item, onOpenMonth }: HistoricalLibraryCardProps) {
  const monthHeading = formatPublicationMonthHeading(item.yearMonth, item.year, item.month)

  return (
    <button
      type="button"
      className="library-card"
      data-year-month={item.yearMonth}
      data-library-focus={`month:${item.yearMonth}`}
      aria-label={`${monthHeading}: ${item.title}`}
      onClick={() => onOpenMonth(item.yearMonth)}
    >
      <span className="library-card__body">
        <span className="library-card__month-eyebrow">{monthHeading}</span>
        <span className="library-card__title">{item.title}</span>
      </span>
      <ChevronRight size={18} className="library-card__chevron" aria-hidden="true" />
    </button>
  )
}
