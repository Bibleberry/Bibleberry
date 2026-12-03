import { BookOpen, Bookmark, Library, Settings, type LucideIcon } from 'lucide-react'
import { READER_TABS, type ReaderTab } from '../navigation/index.ts'

const readerTabs: Record<ReaderTab, { readonly label: string; readonly Icon: LucideIcon }> = {
  today: { label: 'Today', Icon: BookOpen },
  library: { label: 'Library', Icon: Library },
  collections: { label: 'Collections', Icon: Bookmark },
  settings: { label: 'Settings', Icon: Settings },
}

export function ReaderNavigation({
  activeTab,
  onSelectTab,
}: {
  activeTab: ReaderTab
  onSelectTab: (tab: ReaderTab) => void
}) {
  return (
    <nav className="r06-primary-nav" aria-label="Primary navigation">
      {READER_TABS.map(tab => {
        const { label, Icon } = readerTabs[tab]
        return (
          <button
            key={tab}
            type="button"
            data-tutorial-target={`tab-${tab}`}
            aria-current={tab === activeTab ? 'page' : undefined}
            onClick={() => onSelectTab(tab)}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
