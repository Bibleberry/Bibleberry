import {useEffect, useState} from 'react'
import {set, useDocumentStore, useFormValue, type ArrayOfObjectsInputProps} from 'sanity'
import {
  CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ,
  CHALLENGE_SCREENS_PROJECTION_GROQ,
  COMPANION_LINKS_PROJECTION_GROQ,
} from '../../src/gateway/query'
import {buildDiscoveryDays, referencesForDiscoveryDays, type ChallengeRef, type DiscoveryChallenge, type DiscoverySlot, type ResolvedDay} from './discoveryDays'
import {DiscoveryDaysEditor} from './DiscoveryDaysEditor'

const assignedChallengesQuery = `*[_type == "challenge" && _id in $ids]{
  _id, title, "slug": slug.current, challengeType, withdrawn,
  primaryScripture{reference, translation, textStatus, passage, practiceStatus},
  ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ},
  ${CHALLENGE_SCREENS_PROJECTION_GROQ},
  ${COMPANION_LINKS_PROJECTION_GROQ},
  "otherMonthIds": *[_type == "monthlyPublication" && _id != $monthId
    && ^._id in slots[].challenge._ref]._id
}`

export function DiscoveryDaysInput(props: ArrayOfObjectsInputProps<ChallengeRef>) {
  const store = useDocumentStore()
  const yearMonth = (useFormValue(['yearMonth']) as string | undefined) ?? ''
  const slotValue = useFormValue(['slots'])
  const slots: DiscoverySlot[] = Array.isArray(slotValue) ? slotValue : []
  const releaseVersion = useFormValue(['releaseContractVersion']) as number | undefined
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
  const calendar = challenges && buildDiscoveryDays(yearMonth, slots, challenges, releaseVersion, finalizedIds)
  const saved = props.value ?? []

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
