import { useEffect } from 'react'
import type { ReaderProfileStore } from '../../readerProfile/store.ts'
import type { ContrastMode } from '../../readerProfile/types.ts'
import { useReaderProfile } from '../../readerProfile/useReaderProfile.ts'

/** Applies the reader's Light, Dark or System appearance to the document. System is the default. */
export function useAppliedTheme(store: ReaderProfileStore) {
  const profile = useReaderProfile(store)
  const mode: ContrastMode = profile.status === 'ready' ? profile.profile.contrastMode : 'system'

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = mode === 'dark' || (mode === 'system' && Boolean(query?.matches))
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    }
    apply()
    if (mode !== 'system' || !query) return
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [mode])
}
