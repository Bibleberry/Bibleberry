import { SUPPORTED_ACCOUNT_SCHEMA_VERSION } from '../accountSync/types.ts'
import type {
  AccountId,
  DateProvenance,
  ProposedAccountCompletedChallengeRecord,
  ProposedAccountEarnedAwardRecord,
} from '../accountSync/types.ts'
import { buildNotebookCollectionProjection } from '../components/notebook/fieldNotebookModel.ts'
import { projectSavedScripturesFromCandidates } from '../components/savedScripture/savedScriptureCollectionModel.ts'
import { projectShelfViewModel } from '../components/shelf/shelfModel.ts'
import {
  normalizeSavedScriptureInput,
  parseLocalCalendarDate,
  parseMonthlyAwardIdParts,
  parseStoredChallengeId,
} from '../participation/identity.ts'
import { validateEarnedCardSnapshot } from '../participation/awards.ts'
import { emptyReaderParticipationData } from '../participation/model.ts'
import type {
  CanonicalChallengeId,
  ChallengeResumeRecord,
  EarnedScriptureCardSnapshot,
  LastOpenedChallengePointer,
  PublicationYearMonth,
} from '../participation/types.ts'
import { validateShelfState } from '../shelf/validation.ts'

/** A host supplies only reader-released data from its trusted content boundary.
 * Account records, Sanity publication alone, and the device date cannot grant release.
 */
export interface RecoveryReleaseCatalog {
  readonly currentMonth: PublicationYearMonth
  readonly releasedMonths: ReadonlySet<string>
  readonly releasedChallengeTitles: ReadonlyMap<string, string>
  readonly releasedCards: ReadonlyMap<string, EarnedScriptureCardSnapshot>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readProvenance(record: Record<string, unknown>) {
  const dateProvenance: DateProvenance | null =
    record.dateProvenance === 'clientReported' || record.dateProvenance === 'serverVerified'
      ? record.dateProvenance : null
  const clientClaimedOn = parseLocalCalendarDate(record.clientClaimedOn)
  if (!dateProvenance || (record.clientClaimedOn !== undefined && !clientClaimedOn)) return null
  return { dateProvenance, ...(clientClaimedOn ? { clientClaimedOn } : {}) }
}

function projectCompletions(records: Record<string, unknown>, catalog: RecoveryReleaseCatalog) {
  const completions: Record<string, ProposedAccountCompletedChallengeRecord> = {}
  for (const [key, record] of Object.entries(records)) {
    const id = parseStoredChallengeId(key, 'cms')
    if (!id || !catalog.releasedChallengeTitles.has(id) || !isRecord(record)) continue
    const completedOn = parseLocalCalendarDate(record.completedOn)
    const provenance = readProvenance(record)
    if (completedOn && provenance) completions[id] = { completedOn, ...provenance }
  }
  return completions
}

function projectPositions(
  records: Record<string, unknown>,
  completions: Readonly<Record<string, ProposedAccountCompletedChallengeRecord>>,
  catalog: RecoveryReleaseCatalog,
) {
  const positions: Record<string, ChallengeResumeRecord & { readonly unresolvedConflict?: true }> = {}
  for (const [key, record] of Object.entries(records)) {
    const id = parseStoredChallengeId(key, 'cms')
    if (!id || !catalog.releasedChallengeTitles.has(id) || completions[id] || !isRecord(record)) continue
    const updatedOn = parseLocalCalendarDate(record.updatedOn)
    const { screenId, interruptionOrder, unresolvedConflict } = record
    if (!updatedOn || (screenId !== undefined && (typeof screenId !== 'string' || !screenId.trim())) ||
        (interruptionOrder !== undefined && (typeof interruptionOrder !== 'number' ||
          !Number.isSafeInteger(interruptionOrder) || interruptionOrder < 1))) continue
    positions[id] = {
      updatedOn,
      ...(screenId !== undefined ? { screenId } : {}),
      ...(interruptionOrder !== undefined ? { interruptionOrder } : {}),
      // TX1 readback includes this marker even though the shared resume type omits it.
      ...(unresolvedConflict === true ? { unresolvedConflict } : {}),
    }
  }
  return positions
}

function projectLastOpened(
  record: Record<string, unknown> | null,
  catalog: RecoveryReleaseCatalog,
): LastOpenedChallengePointer | null {
  if (!record) return null
  const challengeId = parseStoredChallengeId(record.challengeId, 'cms')
  const openedOn = parseLocalCalendarDate(record.openedOn)
  const resumeDismissedOn = parseLocalCalendarDate(record.resumeDismissedOn)
  if (!challengeId || !catalog.releasedChallengeTitles.has(challengeId) || !openedOn ||
      (record.resumeDismissedOn !== undefined && !resumeDismissedOn)) return null
  return { challengeId, openedOn, ...(resumeDismissedOn ? { resumeDismissedOn } : {}) }
}

function projectCitations(records: readonly unknown[], catalog: RecoveryReleaseCatalog) {
  return projectSavedScripturesFromCandidates(records.filter(record => {
    if (!isRecord(record) || typeof record.reference !== 'string' ||
        !(record.translation === null || typeof record.translation === 'string')) return false
    const source = parseStoredChallengeId(record.sourceChallengeId, 'cms')
    if (record.sourceChallengeId !== undefined && (!source || !catalog.releasedChallengeTitles.has(source))) return false
    const normalized = normalizeSavedScriptureInput({ reference: record.reference, translation: record.translation })
    return normalized !== null && normalized.key === record.key
  }))
}

function projectAwards(records: Record<string, unknown>, catalog: RecoveryReleaseCatalog) {
  const awards: Record<string, ProposedAccountEarnedAwardRecord> = {}
  for (const [key, record] of Object.entries(records)) {
    const identity = parseMonthlyAwardIdParts(key)
    const card = catalog.releasedCards.get(key)
    if (!identity || !card || !catalog.releasedMonths.has(identity.publicationYearMonth) ||
        identity.publicationYearMonth > catalog.currentMonth ||
        card.publicationYearMonth !== identity.publicationYearMonth || !isRecord(record)) continue
    const earnedOn = parseLocalCalendarDate(record.earnedOn)
    const provenance = readProvenance(record)
    if (!earnedOn || !provenance || record.awardId !== identity.awardId ||
        record.kind !== identity.kind || record.publicationYearMonth !== identity.publicationYearMonth ||
        record.discoveryId !== identity.discoveryId || record.cardDocumentId !== card.cardDocumentId ||
        typeof record.cardViewed !== 'boolean' || typeof record.hubAnnouncementAcked !== 'boolean') continue

    // The authorized earned collection is the eligibility authority. The date can remain
    // clientReported after trusted admission. Art comes from the released catalog only.
    const recordedCard = validateEarnedCardSnapshot(record.earnedCard, identity.publicationYearMonth)
    awards[key] = {
      ...identity,
      ...provenance,
      earnedOn,
      cardViewed: record.cardViewed,
      hubAnnouncementAcked: record.hubAnnouncementAcked,
      cardDocumentId: card.cardDocumentId,
      ...(recordedCard?.cardDocumentId === card.cardDocumentId && recordedCard.assetRevision === card.assetRevision
        ? { earnedCard: card } : {}),
    }
  }
  return awards
}

export interface RecoveryBinding {
  readonly accountId: AccountId
  /** Stable for one verified installation, replaced even when reinstalling the same account. */
  readonly installation: object
}

/** Project one authorized readback into detached presentation data. */
export function projectAccountRecovery(
  envelope: unknown,
  binding: RecoveryBinding,
  revision: number,
  catalog: RecoveryReleaseCatalog,
) {
  if (!isRecord(envelope) || envelope.accountId !== binding.accountId ||
      envelope.schemaVersion !== SUPPORTED_ACCOUNT_SCHEMA_VERSION || envelope.namespace !== 'cms' ||
      !Number.isSafeInteger(revision) || revision < 0 || envelope.revision !== revision ||
      !isRecord(envelope.data)) return null

  const { completedChallenges, inProgressChallenges, savedChallenges, savedScriptures,
    lastOpenedChallenge, earnedAwards, shelf } = envelope.data
  if (!isRecord(completedChallenges) || !isRecord(inProgressChallenges) || !isRecord(savedChallenges) ||
      !Array.isArray(savedScriptures) || !(lastOpenedChallenge === null || isRecord(lastOpenedChallenge)) ||
      !isRecord(earnedAwards)) return null

  const shelfValidation = shelf === undefined ? null
    : validateShelfState(shelf, { referenceCurrentMonth: catalog.currentMonth })
  if (shelfValidation && !shelfValidation.valid) return null

  const accountShelf = shelfValidation?.normalizedState
  const visibleMonths = accountShelf?.months.filter(entry => catalog.releasedMonths.has(entry.yearMonth))
  const focus = accountShelf?.activeFocusMonth
  const visibleFocus = focus && (focus > catalog.currentMonth || !catalog.releasedMonths.has(focus))
    ? undefined : focus
  const visibleShelf = accountShelf && visibleMonths ? {
    months: visibleMonths,
    activeFocusMonth: visibleFocus,
    updatedOn: accountShelf.updatedOn,
  } : null

  const completions = projectCompletions(completedChallenges, catalog)
  const awards = projectAwards(earnedAwards, catalog)
  const positions = projectPositions(inProgressChallenges, completions, catalog)
  const completed = Object.entries(completions).map(([id, record]) => ({
    id: id as CanonicalChallengeId,
    title: catalog.releasedChallengeTitles.get(id)!,
    ...record,
  }))
  const notebook = buildNotebookCollectionProjection({
    ...emptyReaderParticipationData(),
    completedChallenges: completions,
    earnedAwards: awards,
  }, {
    referenceYearMonth: catalog.currentMonth,
    publishedYearMonths: catalog.releasedMonths,
  })

  return {
    accountId: binding.accountId,
    installation: binding.installation,
    revision,
    completed,
    awardProvenance: Object.fromEntries(notebook.allEarnedCards.map(card => {
      const { dateProvenance, clientClaimedOn } = awards[card.awardId]
      return [card.awardId, { dateProvenance, clientClaimedOn }]
    })),
    positions,
    lastOpened: projectLastOpened(lastOpenedChallenge, catalog),
    citations: projectCitations(savedScriptures, catalog),
    notebook,
    shelf: visibleShelf ? {
      model: projectShelfViewModel(visibleShelf, catalog.currentMonth),
      filtered: visibleShelf.months.length !== accountShelf?.months.length || visibleFocus !== focus,
      updatedOn: visibleShelf.updatedOn,
    } : null,
  }
}

export type AccountRecoveryProjection = NonNullable<ReturnType<typeof projectAccountRecovery>>
