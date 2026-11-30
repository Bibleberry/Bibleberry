import type {
  AccountTransportCommitResult,
  AuthorizedAccountTransport,
  GuestReconciliationInput,
  ProposedAccountParticipationEnvelope,
} from '../../src/accountSync/index.ts'
import {
  createEmptyAccountEnvelope,
  createMockAuthorizedAccountTransport,
  parseAccountId,
} from '../../src/accountSync/index.ts'
import { createAccountSessionController, createMockAuthProvider } from '../../src/accountAuth/index.ts'
import type { CommittedMergeEvidence } from '../../src/accountFeedback/verifiedMerge.ts'
import { parseLocalCalendarDate, parsePublicationYearMonth } from '../../src/participation/identity.ts'

export const accountA = parseAccountId('550e8400-e29b-41d4-a716-446655440000')!
export const accountB = parseAccountId('550e8400-e29b-41d4-a716-446655440001')!
export const completedId = 'cms:lunar-completed'
export const resumeId = 'cms:lunar-resumed'
export const day = parseLocalCalendarDate('2026-10-18')!
export const guestMonth = parsePublicationYearMonth('2026-10')!
const accountMonth = parsePublicationYearMonth('2026-09')!
const awardId = 'card:monthly:2026-10:full-month'

export function makeGuest({ empty = false, withShelf = false, malformed = false } = {}): GuestReconciliationInput {
  return {
    envelope: {
      schemaVersion: 2,
      data: {
        completedChallenges: empty ? {} : { [completedId]: { completedOn: day } },
        inProgressChallenges: empty ? {} : { [resumeId]: { screenId: 'lunar-page', updatedOn: day } },
        savedChallenges: {},
        savedScriptures: empty ? [] : [malformed ? { reference: '' } : { reference: 'John 15:5', translation: 'WEBP', savedOn: day }],
        lastOpenedChallenge: null,
        earnedAwards: empty ? {} : {
          [awardId]: {
            awardId,
            kind: 'fullMonth',
            publicationYearMonth: guestMonth,
            discoveryId: 'discovery:2026-10:full-month',
            earnedOn: day,
            hubAnnouncementAcked: false,
            cardViewed: false,
            earnedCard: {
              cardDocumentId: 'card-2026-10-full-month',
              title: 'Synthetic Card',
              publicationYearMonth: guestMonth,
              imageUrl: 'https://cdn.sanity.io/images/test/test/lunar-card.png',
              assetRevision: 'lunar-card-r1',
              illustrationAlt: 'Synthetic botanical ink illustration',
              accessibleTranscription: 'Synthetic artwork caption',
              scripture: { book: 'John', reference: 'John 15:5', translation: 'WEBP' },
              attribution: 'Synthetic test illustration',
              rightsStatus: 'synthetic',
              shareEligible: false,
            },
          },
        },
      },
    },
    ...(withShelf ? { shelf: { months: [{ yearMonth: guestMonth, admissionKind: 'readerSelected' }] } } : {}),
  }
}

export function makeController({
  accountId = accountA,
  guest = makeGuest(),
  shelf = 'none',
  initialEnvelope,
}: {
  accountId?: typeof accountA
  guest?: GuestReconciliationInput
  shelf?: 'none' | 'conflict' | 'same' | 'empty'
  initialEnvelope?: ProposedAccountParticipationEnvelope
} = {}) {
  const base = createEmptyAccountEnvelope({ accountId, namespace: 'cms' })
  const existing = shelf === 'none' ? undefined : {
    ...base,
    data: {
      ...base.data,
      shelf: {
        months: shelf === 'empty'
          ? []
          : [{ yearMonth: shelf === 'same' ? guestMonth : accountMonth, admissionKind: 'readerSelected' as const }],
        activeFocusMonth: shelf === 'conflict' ? accountMonth : null,
      },
    },
  }
  const transport = createMockAuthorizedAccountTransport()
  if (initialEnvelope || existing) transport.seedAccount((initialEnvelope ?? existing)!)
  let evidence: CommittedMergeEvidence | undefined
  let failCommit = false
  let modifyCommit = (result: AccountTransportCommitResult) => result
  let clearCalls = 0
  const observedTransport: AuthorizedAccountTransport = {
    getAccount: (...args) => transport.getAccount(...args),
    async commitAccount(...args) {
      if (failCommit) return { status: 'networkError', retryable: true, message: 'Synthetic network loss' }
      const result = modifyCommit(await transport.commitAccount(...args))
      if (result.status === 'committed' || result.status === 'alreadyCommittedDuplicate') {
        evidence = { guest, committedEnvelope: result.committedEnvelope }
      }
      return result
    },
  }
  const controller = createAccountSessionController(createMockAuthProvider({ accountId }), {
    guest: {
      getSnapshot: () => guest,
      clearGuestStorage: () => { clearCalls++; return true },
    },
    transport: observedTransport,
    defaultSyncOptions: { idempotencyKey: 'synthetic-attempt', maxRetries: 1 },
  })

  return {
    controller,
    getEvidence: () => evidence,
    failCommit: (fail: boolean) => { failCommit = fail },
    modifyCommit: (modify: typeof modifyCommit) => { modifyCommit = modify },
    get clearCalls() { return clearCalls },
    get commitCount() { return transport.commitCount },
  }
}
