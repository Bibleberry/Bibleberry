import { validateEarnedCardSnapshot } from '../../participation/awards.ts'
import type { ReaderParticipationStore } from '../../participation/store.ts'
import type { CanonicalAwardId, EarnedScriptureCardSnapshot } from '../../participation/types.ts'
import { useReaderParticipation } from '../../participation/useReaderParticipation.ts'
import { EarnedCardShareControl } from './EarnedCardShareControl.tsx'

interface CommittedEarnedCardShareProps {
  readonly awardId: CanonicalAwardId
  readonly card: EarnedScriptureCardSnapshot
  readonly store: ReaderParticipationStore
}

/** Connects a validated full Card view to the host's committed guest participation data. */
export function CommittedEarnedCardShare({ awardId, card, store }: CommittedEarnedCardShareProps) {
  const { status, committedData } = useReaderParticipation(store)
  const award = committedData.earnedAwards[awardId]
  const storedCard = validateEarnedCardSnapshot(award?.earnedCard, card.publicationYearMonth)

  if (
    status !== 'ready'
    || !award
    || !storedCard
    || (award.cardDocumentId && award.cardDocumentId !== storedCard.cardDocumentId)
    || JSON.stringify(storedCard) !== JSON.stringify(card)
  ) {
    return null
  }

  return (
    <EarnedCardShareControl
      key={awardId}
      award={award}
      participationData={committedData}
      isCurrent={() => {
        const current = store.getSnapshot()
        const currentAward = current.committedData.earnedAwards[awardId]
        return current.status === 'ready'
          && currentAward?.earnedOn === award.earnedOn
          && currentAward.cardDocumentId === award.cardDocumentId
          && currentAward.discoveryId === award.discoveryId
          && currentAward.kind === award.kind
          && JSON.stringify(currentAward.earnedCard) === JSON.stringify(award.earnedCard)
      }}
    />
  )
}
