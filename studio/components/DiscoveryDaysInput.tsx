import {useEffect, useState} from 'react'
import {set, useDocumentStore, useFormValue, type ArrayOfObjectsInputProps} from 'sanity'
import {
  assignedChallengesQuery,
  buildDiscoveryDays,
  referencesForDiscoveryDays,
  type ChallengeRef,
  type DiscoveryChallenge,
  type DiscoverySlot,
  type ResolvedDay,
} from './discoveryDays'
import {DiscoveryDaysEditor} from './DiscoveryDaysEditor'

type Props = Pick<ArrayOfObjectsInputProps, 'readOnly' | 'elementProps' | 'onChange'> & {value?: unknown}

export function DiscoveryDaysInput(props: Props) {
  const store = useDocumentStore()
  const yearMonth = (useFormValue(['yearMonth']) as string | undefined) ?? ''
  const slotValue = useFormValue(['slots'])
  const slots: DiscoverySlot[] = Array.isArray(slotValue) ? slotValue : []
  const releaseVersion = useFormValue(['releaseContractVersion'])
  const availableAt = useFormValue(['availableAt'])
  const finalized = useFormValue(['rosterFinalization', 'isFinalized']) === true
  const finalizedValue = useFormValue(['rosterFinalization', 'finalizedChallengeIds'])
  const finalizedIds: string[] = finalized && Array.isArray(finalizedValue) ? finalizedValue : []
  const idsKey = JSON.stringify([...new Set(slots.flatMap(slot => typeof slot?.challenge?._ref === 'string' ? [slot.challenge._ref] : []))].sort())
  const [data, setData] = useState<{key: string; challenges?: DiscoveryChallenge[]}>()
  const key = `${yearMonth}:${idsKey}`

  useEffect(() => {
    const ids = JSON.parse(idsKey) as string[]
    if (!ids.length) return
    const subscription = store.listenQuery(
      assignedChallengesQuery,
      {ids, monthId: `month-${yearMonth}`},
      {apiVersion: '2026-11-01', perspective: 'published'},
    ).subscribe({
      next: (challenges: DiscoveryChallenge[]) => setData({key, challenges}),
      error: () => setData({key}),
    })
    return () => subscription.unsubscribe()
  }, [store, idsKey, key, yearMonth])

  const challenges = idsKey === '[]' ? [] : data?.key === key ? data.challenges : undefined
  const calendar = challenges && buildDiscoveryDays(yearMonth, slots, challenges, releaseVersion, finalizedIds, availableAt)
  const saved: ChallengeRef[] = Array.isArray(props.value) ? props.value : []

  function apply(days: ResolvedDay[]) {
    if (days.length === saved.length && days.every((day, index) => day.id === saved[index]?._ref)) return
    props.onChange(set(referencesForDiscoveryDays(days, saved)))
  }

  return (
    <DiscoveryDaysEditor
      calendar={calendar}
      savedIds={saved.map(ref => ref?._ref)}
      readOnly={props.readOnly}
      loadFailed={data?.key === key && !data.challenges}
      elementProps={props.elementProps}
      onApply={apply}
    />
  )
}
