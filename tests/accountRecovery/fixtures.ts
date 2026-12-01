import type { VerifiedAuthSession } from '../../src/accountAuth/types.ts'
import type { ProposedAccountParticipationEnvelope } from '../../src/accountSync/types.ts'
import { parseAccountId } from '../../src/accountSync/reconcile.ts'
import type { RecoveryReleaseCatalog } from '../../src/accountRecovery/projection.ts'
import { validateEarnedCardSnapshot } from '../../src/participation/awards.ts'
import {
  formatCanonicalChallengeId,
  normalizeSavedScriptureInput,
  parseLocalCalendarDate,
  parseMonthlyAwardIdParts,
  parsePublicationYearMonth,
} from '../../src/participation/identity.ts'
import { emptyReaderParticipationData } from '../../src/participation/model.ts'
import {
  currentMonthId,
  currentThematicAwardId,
  currentThematicEarnedCard,
  currentMonthMultiScreenDocumentId,
  documentId,
  monthId,
  todayDocumentId,
  unreleasedFutureDocumentId,
} from '../readerShell/fixtures/m1aGatewayFixtures.ts'

export const accountA = parseAccountId('11111111-1111-4111-8111-111111111111')!
export const accountB = parseAccountId('22222222-2222-4222-8222-222222222222')!
export const accountC = parseAccountId('33333333-3333-4333-8333-333333333333')!
export const completionId = formatCanonicalChallengeId('cms', documentId)!
export const positionId = formatCanonicalChallengeId('cms', currentMonthMultiScreenDocumentId)!
export const completionBId = formatCanonicalChallengeId('cms', todayDocumentId)!
export const embargoedId = formatCanonicalChallengeId('cms', unreleasedFutureDocumentId)!
export const completionATitle = 'October Challenge A'
export const completionBTitle = 'November Challenge B'
export const card = validateEarnedCardSnapshot(currentThematicEarnedCard, parsePublicationYearMonth(currentMonthId)!)!
export const award = {
  ...parseMonthlyAwardIdParts(currentThematicAwardId)!,
  earnedOn: parseLocalCalendarDate('2026-11-15')!,
  dateProvenance: 'clientReported',
  clientClaimedOn: parseLocalCalendarDate('2026-11-14')!,
  hubAnnouncementAcked: false,
  cardViewed: false,
  cardDocumentId: card.cardDocumentId,
  earnedCard: card,
} as const

export const catalog: RecoveryReleaseCatalog = {
  currentMonth: parsePublicationYearMonth(currentMonthId)!,
  releasedMonths: new Set([currentMonthId, monthId, '2026-08', '2026-09']),
  releasedChallengeTitles: new Map([
    [completionId, completionATitle],
    [positionId, 'Interrupted Challenge'],
    [completionBId, completionBTitle],
  ]),
  releasedCards: new Map([[award.awardId, card]]),
}

export function verifiedSession(accountId = accountA, expiresAt?: number): VerifiedAuthSession {
  return {
    accountId,
    method: 'emailOtp',
    verificationSource: 'serverVerified',
    token: accountId === accountA ? 'fixture-a' : 'fixture-other',
    expiresAt,
  }
}

export function citation(reference: string, sourceChallengeId?: typeof completionId) {
  return {
    ...normalizeSavedScriptureInput({ reference, translation: 'WEB', sourceChallengeId })!,
    savedOn: parseLocalCalendarDate('2026-11-15')!,
  }
}

export function accountEnvelope(accountId = accountA, revision = 4) {
  const isA = accountId === accountA
  const completion = isA ? completionId : completionBId
  const retainedPosition = {
    updatedOn: parseLocalCalendarDate('2026-11-14')!,
    screenId: 'unknown-opaque-key',
    unresolvedConflict: true,
  }
  return {
    accountId,
    namespace: 'cms',
    schemaVersion: 1,
    revision,
    data: {
      ...emptyReaderParticipationData(),
      completedChallenges: {
        [completion]: {
          completedOn: parseLocalCalendarDate('2026-11-15')!,
          dateProvenance: 'clientReported',
          clientClaimedOn: parseLocalCalendarDate('2026-11-14')!,
        },
      },
      inProgressChallenges: isA ? { [positionId]: retainedPosition } : {},
      lastOpenedChallenge: isA ? { challengeId: positionId, openedOn: parseLocalCalendarDate('2026-11-14')! } : null,
      savedScriptures: [citation(isA ? 'John 3:16' : 'Romans 8:1', completion)],
      earnedAwards: isA ? { [award.awardId]: award } : {},
      shelf: isA ? {
        months: [
          { yearMonth: parsePublicationYearMonth('2026-08')!, admissionKind: 'readerSelected', isProtected: true },
          { yearMonth: parsePublicationYearMonth(monthId)!, admissionKind: 'autoAdmitted', isProtected: false },
        ],
        activeFocusMonth: parsePublicationYearMonth('2026-09')!,
        updatedOn: parseLocalCalendarDate('2026-11-05')!,
      } : { months: [] },
    },
  } satisfies ProposedAccountParticipationEnvelope
}
