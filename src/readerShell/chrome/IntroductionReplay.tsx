import { useEffect, useState } from 'react'
import { ReplayableOnboarding } from '../../components/onboardingReplay/ReplayableOnboarding.tsx'
import { createPlatformReaderProfileStore } from '../../readerProfile/platformStore.ts'
import type { ReaderProfileStore } from '../../readerProfile/store.ts'

/** Review Introduction from Settings. */
export function IntroductionReplay({
  onBack,
  store: injectedStore,
}: {
  readonly onBack: () => void
  readonly store?: ReaderProfileStore
}) {
  const [fallbackStore] = useState(() => injectedStore ?? createPlatformReaderProfileStore())
  const store = injectedStore ?? fallbackStore
  const [reminderTime, setReminderTime] = useState<string>()

  useEffect(() => {
    let active = true
    void store.load().then(({ profile }) => {
      if (active) setReminderTime(profile.reminder.time)
    })
    return () => { active = false }
  }, [store])

  if (!reminderTime) return <main><p role="status">Opening the introduction…</p></main>

  return (
    <ReplayableOnboarding
      mode="replay"
      origin={{ label: 'Settings' }}
      initialReminderTime={reminderTime}
      onReturnToOrigin={onBack}
      onSaveReplayReminder={async time => (await store.setReminder({ enabled: true, time })).ok}
    />
  )
}
