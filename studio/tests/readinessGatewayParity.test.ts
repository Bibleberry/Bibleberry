// @ts-nocheck -- Sanity exec runs this Node test file; Studio's browser tsconfig has no Node test types.
/**
 * Anthropic Addresses #369 — Studio readiness / Release Gateway parity.
 *
 * Two independent implementations decide whether a month is valid:
 *   - Studio's read-only readiness inspector (`studio/readiness/evaluateReadiness.ts`), which
 *     editors see, and
 *   - the Release Gateway projection (`src/gateway/monthlyProjection.ts`), which decides what
 *     readers get.
 *
 * This test drives both from the SAME Studio documents (the shared R08A fixtures plus targeted
 * edits) and asserts an explicit outcome table. Its purpose is to catch drift:
 *
 *   1. SAFETY (must always hold): if readiness reports `checksPass`, the gateway serves both the
 *      advance preview and the active month. Otherwise an editor sees green while readers get 404.
 *   2. Every variant's outcome pair is listed in EXPECTED below. Where the two disagree, the
 *      difference is named and justified in INTENDED_DIFFERENCES. Any new disagreement, or any
 *      listed one disappearing, fails the test so it gets a deliberate decision.
 *
 * Studio documents reach the gateway through `toDereferencedMonthly*Doc` (the fixture model of
 * the gateway's GROQ dereference) and `gatewayGroqEligible` below (the model of the GROQ
 * filter: published, `editorialStatus == "scheduled"`, `withdrawn != true`, exact `_id`).
 */
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {evaluate as evaluateGroq, parse as parseGroq} from 'groq-js'
import {
  ALL_R08A_MONTHLY_DOCUMENTS,
  buildChallengeId,
  buildR08aNegativeVariants,
  toDereferencedMonthlyDetailDoc,
  toDereferencedMonthlyPreviewDoc,
  toDereferencedNewsArticleDoc,
  toDereferencedSlottedChallengeDoc,
} from '../../src/gateway/fixtures/r08aMonthlyFixtures'
import {
  computeAdvancePreviewStartDate,
  daysInMonth,
  formatCivilDate,
  parseYearMonth,
} from '../../src/gateway/localRelease.ts'
import {
  evaluateMonthProgress,
  validateAndProjectLibraryMonthSummary,
  validateAndProjectMonthDetail,
  validateAndProjectMonthPreview,
  validateAndProjectNewsArticle,
} from '../../src/gateway/monthlyProjection.ts'
import {validateAndProjectChallenge} from '../../src/gateway/projection.ts'
import * as queries from '../../src/gateway/query.ts'
import {PUBLISHED_CHALLENGE_QUERY} from '../../src/cms/sanity/readPublishedChallenges.ts'
import {
  CARDS_METADATA_QUERY,
  CHALLENGES_METADATA_QUERY,
  inspectMonthlyReadiness,
  MONTH_PUBLICATION_METADATA_QUERY,
  PREVIEW_NEWS_METADATA_QUERY,
} from '../readiness/fetchReadinessData'
import {createReadOnlyTestClient} from './support/readOnlyReadinessClient'

const YEAR_MONTH = '2098-04'
const MONTH_ID = `month-${YEAR_MONTH}`
const PROJECTION_OPTIONS = {sanityProjectId: '80016lrq', sanityDataset: 'staging'}
const TIME_ZONE = 'America/New_York'

type Docs = Record<string, unknown>[]
/** A fixture document that variants edit in place; its shape is the Studio schema, not a TS type. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EditableDoc = Record<string, any>

/** All fixture documents, deep-cloned so a variant can edit freely. */
function baseDocs(): Docs {
  return structuredClone(ALL_R08A_MONTHLY_DOCUMENTS) as Docs
}

function aprilMonth(docs: Docs): EditableDoc {
  return docs.find(d => d._type === 'monthlyPublication' && d.yearMonth === YEAR_MONTH) as EditableDoc
}

function aprilChallenge(docs: Docs, day: number): EditableDoc {
  const id = buildChallengeId(YEAR_MONTH, day)
  return docs.find(d => d._type === 'challenge' && (d._id === id || d._id === `drafts.${id}`)) as EditableDoc
}

/** Model of the gateway GROQ filter on `monthlyPublication` (see src/gateway/query.ts). */
function gatewayGroqEligible(month: EditableDoc | undefined): boolean {
  return Boolean(
    month &&
      month._id === MONTH_ID &&
      month.yearMonth === YEAR_MONTH &&
      (month.publicationStatus ?? month.editorialStatus) === 'scheduled' &&
      month.withdrawn !== true,
  )
}

interface GatewayOutcome {
  readonly preview: string // 'ok' or the projection/GROQ rejection reason
  readonly detail: string
}

function gatewayOutcome(docs: Docs): GatewayOutcome {
  const month = aprilMonth(docs)
  if (!gatewayGroqEligible(month)) {
    return {preview: 'notReturnedByGroq', detail: 'notReturnedByGroq'}
  }

  const parsed = parseYearMonth(YEAR_MONTH)!
  const previewDate = computeAdvancePreviewStartDate(parsed.year, parsed.month)
  const firstDay = formatCivilDate(parsed.year, parsed.month, 1)
  const lastDay = formatCivilDate(parsed.year, parsed.month, daysInMonth(parsed.year, parsed.month))
  const ctx = (authorizedLocalDate: string) => ({authorizedLocalDate, effectiveTimeZone: TIME_ZONE})

  const previewDoc = toDereferencedMonthlyPreviewDoc(YEAR_MONTH, docs as never)
  const preview = validateAndProjectMonthPreview(previewDoc, YEAR_MONTH, ctx(previewDate))

  const detailDoc = toDereferencedMonthlyDetailDoc(YEAR_MONTH, docs as never)
  const detailFirst = validateAndProjectMonthDetail(detailDoc, YEAR_MONTH, ctx(firstDay), PROJECTION_OPTIONS)
  const detailLast = validateAndProjectMonthDetail(detailDoc, YEAR_MONTH, ctx(lastDay), PROJECTION_OPTIONS)
  // Validity must not depend on which day of the month a reader asks.
  assert.equal(detailFirst.ok, detailLast.ok, 'gateway month validity must not change within the month')

  return {
    preview: preview.ok ? 'ok' : preview.reason,
    detail: detailFirst.ok ? 'ok' : detailFirst.reason,
  }
}

// ---------------------------------------------------------------------------
// Variants: each is one realistic editorial state of month-2098-04, expressed as Studio
// documents. Keep them small and named for what an editor would have done.
// ---------------------------------------------------------------------------

const VARIANTS: Record<string, (docs: Docs) => void> = {
  'complete scheduled month': () => {},

  'formal rosterVersion 2 slot withdrawal': docs => {
    const v2 = buildR08aNegativeVariants().formalAmendedV2WithdrawalStudio
    const index = docs.findIndex(d => d._id === MONTH_ID)
    docs[index] = structuredClone(v2)
  },

  // --- month-level editorial state
  'month explicitly held despite legacy schedule': docs => {
    aprilMonth(docs).publicationStatus = 'held'
  },
  'month withdrawn': docs => {
    aprilMonth(docs).withdrawn = true
  },
  'month only exists as a draft': docs => {
    aprilMonth(docs)._id = `drafts.${MONTH_ID}`
  },
  'month uses a non-conforming _id': docs => {
    aprilMonth(docs)._id = `${MONTH_ID}-synthetic`
  },
  'month missing editorial review': docs => {
    delete aprilMonth(docs).editorialReview
    aprilMonth(docs).publicationStatus = 'scheduled'
    delete aprilMonth(docs).editorialStatus
  },
  'month missing title': docs => {
    aprilMonth(docs).title = ''
  },

  // --- introduction
  'no advance preview screens': docs => {
    aprilMonth(docs).introduction.previewScreens = []
  },
  'no welcome screen': docs => {
    delete aprilMonth(docs).introduction.welcomeScreen
  },
  'preview introduction screen has malformed scriptureBlock': docs => {
    aprilMonth(docs).introduction.previewScreens[0].blocks[1] = {
      _key: 'intro-unlicensed-scripture',
      _type: 'scriptureBlock',
      scripture: {
        _type: 'scriptureReference',
        reference: 'Psalm 19:7-11',
        translation: 'ESV',
        textStatus: 'referenceOnly',
        passage: 'Synthetic unlicensed intro passage.',
        practiceStatus: 'notConfigured',
      },
    }
  },
  'welcome screen has unsupported block type': docs => {
    aprilMonth(docs).introduction.welcomeScreen.blocks.push({
      _key: 'welcome-unsupported-block',
      _type: 'reflectionBlock',
      question: 'Not allowed in welcome screen',
      choices: [],
      reviewStatus: 'approved',
    })
  },

  // --- calendar
  'slot date misaligned with its day': docs => {
    aprilMonth(docs).slots[7].date = '2098-04-09'
  },
  'slot left unassigned': docs => {
    delete aprilMonth(docs).slots[9].challenge
  },
  'one slot missing from the calendar': docs => {
    aprilMonth(docs).slots.pop()
  },
  'same Challenge in two slots of the month': docs => {
    const month = aprilMonth(docs)
    month.slots[1].challenge = structuredClone(month.slots[0].challenge)
  },
  'Challenge also scheduled in another published month': docs => {
    const march = docs.find(d => d._id === 'month-2098-03') as EditableDoc
    march.slots[0].challenge = {_type: 'reference', _ref: buildChallengeId(YEAR_MONTH, 4), _weak: true}
  },

  // --- roster finalization
  'roster not finalized': docs => {
    aprilMonth(docs).rosterFinalization.isFinalized = false
  },
  'finalized roster differs from scheduled slots': docs => {
    const rf = aprilMonth(docs).rosterFinalization
    rf.finalizedChallengeIds = rf.finalizedChallengeIds.slice(1)
  },

  // --- Challenges in slots
  'Challenge has no screens': docs => {
    aprilChallenge(docs, 6).screens = []
  },
  'Challenge has an invalid structured block': docs => {
    const ch = aprilChallenge(docs, 6)
    ch.screens[0].blocks.push({_type: 'comparisonBlock'})
  },
  'Challenge marks Scripture reference-only but supplies text': docs => {
    aprilChallenge(docs, 7).primaryScripture = {
      _type: 'scriptureReference',
      reference: 'Psalm 23:1-6',
      translation: 'ESV',
      textStatus: 'referenceOnly',
      passage: 'Synthetic unlicensed passage text.',
      practiceStatus: 'notConfigured',
    }
  },
  'Challenge supplies WEBP passage text without a rights flag': docs => {
    aprilChallenge(docs, 7).primaryScripture = {
      _type: 'scriptureReference',
      reference: 'Psalm 23:1',
      translation: 'WEBP',
      textStatus: 'provided',
      passage: 'Yahweh is my shepherd: I shall lack nothing.',
      practiceStatus: 'notConfigured',
    }
  },
  'Challenge only exists as a draft': docs => {
    const ch = aprilChallenge(docs, 5)
    ch._id = `drafts.${ch._id}`
  },
  'Challenge emergency-withdrawn (immediate, roster unchanged)': docs => {
    aprilChallenge(docs, 18).withdrawn = true
  },
  'Challenge missing title': docs => {
    aprilChallenge(docs, 3).title = ''
  },
  'Challenge missing slug': docs => {
    aprilChallenge(docs, 3).slug = {_type: 'slug', current: ''}
  },
  'Challenge has an unsupported challengeType': docs => {
    aprilChallenge(docs, 3).challengeType = 'devotional'
  },
  'Challenge uses a dot-delimited non-canonical _id': docs => {
    const month = aprilMonth(docs)
    const dotId = 'custom.id.day1'
    aprilChallenge(docs, 1)._id = dotId
    month.slots[0].challenge._ref = dotId
    month.rosterFinalization.finalizedChallengeIds[0] = dotId
    month.discoveries[0].qualifyingChallenges[0]._ref = dotId
  },

  // --- discoveries and Cards
  'discovery qualifies a Challenge outside the month': docs => {
    aprilMonth(docs).discoveries[0].qualifyingChallenges.push({
      _type: 'reference',
      _ref: buildChallengeId('2098-03', 1),
      _weak: true,
    })
  },
  'discovery has invalid discoverySlug token': docs => {
    aprilMonth(docs).discoveries[0].discoverySlug = 'Invalid Slug'
  },
  'discovery duplicates a qualifying Challenge': docs => {
    const q = aprilMonth(docs).discoveries[0].qualifyingChallenges
    q.push(structuredClone(q[0]))
  },
  'discovery contains an unset qualifying Challenge reference': docs => {
    aprilMonth(docs).discoveries[0].qualifyingChallenges.push({_type: 'reference'})
  },

  // --- preview News
  'preview News article missing': docs => {
    const index = docs.findIndex(d => d._id === `news-preview-${YEAR_MONTH}`)
    docs.splice(index, 1)
  },
}

// ---------------------------------------------------------------------------
// Expected outcome table. `readiness` is the inspector's overallStatus; `preview` and `detail`
// are the gateway results: 'ok', the projection's ValidationFailureReason, or
// 'notReturnedByGroq' when the gateway's query filter never returns the month.
// ---------------------------------------------------------------------------

const EXPECTED: Record<string, {readiness: string; preview: string; detail: string}> = {
  'complete scheduled month': {readiness: 'checksPass', preview: 'ok', detail: 'ok'},
  'formal rosterVersion 2 slot withdrawal': {readiness: 'checksPass', preview: 'ok', detail: 'ok'},

  'month withdrawn': {readiness: 'blocked', preview: 'notReturnedByGroq', detail: 'notReturnedByGroq'},
  'month only exists as a draft': {readiness: 'blocked', preview: 'notReturnedByGroq', detail: 'notReturnedByGroq'},
  'month uses a non-conforming _id': {readiness: 'blocked', preview: 'notReturnedByGroq', detail: 'notReturnedByGroq'},
  'month missing editorial review': {readiness: 'checksPass', preview: 'ok', detail: 'ok'},
  'month explicitly held despite legacy schedule': {readiness: 'needsReview', preview: 'notReturnedByGroq', detail: 'notReturnedByGroq'},
  'month missing title': {readiness: 'blocked', preview: 'malformedDocument', detail: 'malformedDocument'},

  'no advance preview screens': {readiness: 'blocked', preview: 'malformedDocument', detail: 'malformedDocument'},
  'no welcome screen': {readiness: 'blocked', preview: 'malformedDocument', detail: 'malformedDocument'},
  'preview introduction screen has malformed scriptureBlock': {readiness: 'blocked', preview: 'malformedDocument', detail: 'malformedDocument'},
  'welcome screen has unsupported block type': {readiness: 'blocked', preview: 'malformedDocument', detail: 'malformedDocument'},

  'slot date misaligned with its day': {readiness: 'blocked', preview: 'invalidCalendarAssignment', detail: 'invalidCalendarAssignment'},
  'slot left unassigned': {readiness: 'blocked', preview: 'invalidCalendarAssignment', detail: 'invalidCalendarAssignment'},
  'one slot missing from the calendar': {readiness: 'blocked', preview: 'invalidCalendarAssignment', detail: 'invalidCalendarAssignment'},
  'same Challenge in two slots of the month': {readiness: 'blocked', preview: 'duplicateSlotAssignment', detail: 'duplicateSlotAssignment'},
  'Challenge also scheduled in another published month': {readiness: 'blocked', preview: 'duplicateSlotAssignment', detail: 'duplicateSlotAssignment'},

  'roster not finalized': {readiness: 'blocked', preview: 'invalidCalendarAssignment', detail: 'invalidCalendarAssignment'},
  'finalized roster differs from scheduled slots': {readiness: 'blocked', preview: 'invalidCalendarAssignment', detail: 'invalidCalendarAssignment'},

  'Challenge has no screens': {readiness: 'blocked', preview: 'invalidScreens', detail: 'invalidScreens'},
  'Challenge has an invalid structured block': {readiness: 'blocked', preview: 'invalidScreens', detail: 'invalidScreens'},
  'Challenge marks Scripture reference-only but supplies text': {readiness: 'blocked', preview: 'invalidScripture', detail: 'invalidScripture'},
  'Challenge supplies WEBP passage text without a rights flag': {readiness: 'checksPass', preview: 'ok', detail: 'ok'},
  'Challenge only exists as a draft': {readiness: 'blocked', preview: 'invalidCalendarAssignment', detail: 'invalidCalendarAssignment'},
  'Challenge emergency-withdrawn (immediate, roster unchanged)': {readiness: 'blocked', preview: 'ok', detail: 'ok'},
  'Challenge missing title': {readiness: 'blocked', preview: 'malformedDocument', detail: 'malformedDocument'},
  'Challenge missing slug': {readiness: 'blocked', preview: 'ok', detail: 'malformedDocument'},
  'Challenge has an unsupported challengeType': {readiness: 'blocked', preview: 'ok', detail: 'malformedDocument'},
  'Challenge uses a dot-delimited non-canonical _id': {readiness: 'blocked', preview: 'draftDocument', detail: 'draftDocument'},

  'discovery qualifies a Challenge outside the month': {readiness: 'blocked', preview: 'ok', detail: 'invalidCalendarAssignment'},
  'discovery has invalid discoverySlug token': {readiness: 'blocked', preview: 'ok', detail: 'malformedDocument'},
  'discovery duplicates a qualifying Challenge': {readiness: 'blocked', preview: 'ok', detail: 'invalidCalendarAssignment'},
  'discovery contains an unset qualifying Challenge reference': {readiness: 'blocked', preview: 'ok', detail: 'invalidCalendarAssignment'},

  'preview News article missing': {readiness: 'blocked', preview: 'ok', detail: 'ok'},
}

/**
 * The only variants where "readiness reports checksPass" and "the gateway serves both the
 * preview and the month" disagree, each with the reason it is intended. Anything not listed
 * here must agree.
 */
const INTENDED_DIFFERENCES: Record<string, string> = {
  'Challenge emergency-withdrawn (immediate, roster unchanged)':
    'Gateway Option 4A: an emergency-withdrawn Challenge is suppressed immediately and the month ' +
    'stays live with that day unavailable. Readiness still blocks so the editor completes the formal ' +
    'rosterVersion 2 amendment. Studio is stricter.',
  'preview News article missing':
    'The preview News article is a separate News surface; month preview and detail routes do not ' +
    'depend on it. Readiness blocks because the monthly launch package is incomplete. Studio is stricter.',
}

interface Row {
  label: string
  readiness: string
  preview: string
  detail: string
  monthPublicationStatus: unknown
  findings: Array<{severity: string; path?: string; message: string}>
}

async function evaluateAll(): Promise<Row[]> {
  const rows: Row[] = []
  for (const [label, apply] of Object.entries(VARIANTS)) {
    const docs = baseDocs()
    apply(docs)
    const gateway = gatewayOutcome(docs)
    const {client} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      cards: docs.filter(d => d._type === 'scriptureCard'),
      news: docs.filter(d => d._type === 'newsArticle'),
    })
    const report = await inspectMonthlyReadiness({
      client,
      dataset: 'staging',
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })
    rows.push({
      label,
      readiness: report.overallStatus,
      ...gateway,
      monthPublicationStatus: aprilMonth(docs)?.publicationStatus ?? aprilMonth(docs)?.editorialStatus,
      findings: report.findings,
    })
  }
  return rows
}

const gatewayServes = (row: Pick<Row, 'preview' | 'detail'>) => row.preview === 'ok' && row.detail === 'ok'

test('every variant matches the recorded readiness/gateway outcome table', async () => {
  const rows = await evaluateAll()
  assert.deepEqual(Object.keys(EXPECTED).sort(), Object.keys(VARIANTS).sort(), 'EXPECTED must list every variant')
  for (const row of rows) {
    assert.deepEqual(
      {readiness: row.readiness, preview: row.preview, detail: row.detail},
      EXPECTED[row.label],
      `outcome changed for "${row.label}"; decide whether Studio or the gateway drifted`,
    )
  }
})

test('readiness checksPass agrees with gateway acceptance except for the listed intended differences', async () => {
  const rows = await evaluateAll()
  const disagreements = rows
    .filter(row => (row.readiness === 'checksPass') !== gatewayServes(row))
    .map(row => row.label)
    .sort()
  assert.deepEqual(
    disagreements,
    Object.keys(INTENDED_DIFFERENCES).sort(),
    'a readiness/gateway disagreement was added or removed; update INTENDED_DIFFERENCES with a reason, or fix the drift',
  )
})

test('SAFETY: a scheduled month that readiness reports as checksPass is always served by the gateway', async () => {
  const rows = await evaluateAll()
  for (const row of rows) {
    if (row.readiness === 'checksPass' && row.monthPublicationStatus === 'scheduled') {
      assert.ok(
        gatewayServes(row),
        `"${row.label}": editors see checksPass but readers get preview=${row.preview}, detail=${row.detail}`,
      )
    }
  }
})

test('every gateway projection rejection of a scheduled month is blocking in readiness', async () => {
  const rows = await evaluateAll()
  for (const row of rows) {
    if (row.monthPublicationStatus !== 'scheduled') continue
    if (row.preview !== 'ok' || row.detail !== 'ok') {
      assert.equal(
        row.readiness,
        'blocked',
        `"${row.label}": gateway rejects (preview=${row.preview}, detail=${row.detail}) but readiness is ${row.readiness}`,
      )
    }
  }
})

test('an explicit hold is visible to the editor', async () => {
  const row = (await evaluateAll()).find(r => r.label === 'month explicitly held despite legacy schedule')!
  assert.equal(row.readiness, 'needsReview')
  assert.ok(
    row.findings.some(
      f => f.path === 'publicationStatus' && f.severity === 'needsReview' && /held/.test(f.message),
    ),
    'readiness must tell the editor the month is held',
  )
})

// ---------------------------------------------------------------------------
// D-1: Linked thematic & full-month Scripture Card parity (via evaluateMonthProgress)
// ---------------------------------------------------------------------------

function makeLinkedCardFixture(
  slug: string,
  cardCategory: 'monthlyThematic' | 'monthlyFull',
  assetId: string,
  overrides: Record<string, unknown> = {},
): EditableDoc {
  return {
    _id: `card-${slug}`,
    _type: 'scriptureCard',
    _rev: 'rev-card-1',
    _updatedAt: '2098-03-15T12:00:00Z',
    title: `Synthetic Card (${slug})`,
    slug: {_type: 'slug', current: slug},
    artwork: {
      _type: 'image',
      asset: {_type: 'reference', _ref: assetId},
    },
    assetRevision: 'v1',
    illustrationAlt: `Synthetic visual artwork description for ${slug}.`,
    accessibleTranscription: `Synthetic accessible biblical text transcription for ${slug} (John 15:1-5).`,
    scriptureCitation: {
      book: 'John',
      reference: 'John 15:1-5',
      translation: 'WEBP',
      usageRightsConfirmed: true,
    },
    rightsAndAttribution: {
      attribution: 'Synthetic QA Fixture (Aaron Waid)',
      rightsStatus: 'Synthetic test asset only',
      usageRightsConfirmed: true,
    },
    cardCategory,
    plannedYearMonth: YEAR_MONTH,
    editorialStatus: 'approved',
    withdrawn: false,
    editorialReview: {
      _type: 'monthlyEditorialReview',
      reviewedBy: 'Aaron Waid (technical synthetic approval)',
      reviewerRole: 'technical_synthetic',
      reviewedAt: '2098-03-15T12:00:00Z',
    },
    ...overrides,
  }
}

function makeSanityImageAsset(
  id: string,
  projectId = PROJECTION_OPTIONS.sanityProjectId,
  dataset = PROJECTION_OPTIONS.sanityDataset,
  overrides: Record<string, unknown> = {},
): EditableDoc {
  const filename = `${id.replace(/^image-/, '').replace(/-([a-z0-9]+)$/i, '.$1')}`
  const path = `images/${projectId}/${dataset}/${filename}`
  return {
    _id: id,
    _type: 'sanity.imageAsset',
    path,
    url: `https://cdn.sanity.io/${path}`,
    ...overrides,
  }
}

function buildLinkedCardMonthFixture() {
  const docs = baseDocs()
  const month = aprilMonth(docs)
  const assetThematicA = makeSanityImageAsset('image-r369alpha01-1200x1600-png')
  const assetThematicB = makeSanityImageAsset('image-r369beta02-1200x1600-png')
  const assetFull = makeSanityImageAsset('image-r369full03-1200x1600-png')

  const cardAlpha = makeLinkedCardFixture(
    'r369-2098-04-motif-alpha',
    'monthlyThematic',
    assetThematicA._id,
  )
  const cardBeta = makeLinkedCardFixture(
    'r369-2098-04-motif-beta',
    'monthlyThematic',
    assetThematicB._id,
  )
  const cardFull = makeLinkedCardFixture(
    'r369-2098-04-full-month',
    'monthlyFull',
    assetFull._id,
  )

  delete month.discoveries[0].reservedCardId
  month.discoveries[0].card = {_type: 'reference', _ref: cardAlpha._id, _weak: true}
  delete month.discoveries[1].reservedCardId
  month.discoveries[1].card = {_type: 'reference', _ref: cardBeta._id, _weak: true}
  delete month.fullMonthCard.reservedCardId
  month.fullMonthCard.card = {_type: 'reference', _ref: cardFull._id, _weak: true}

  return {
    docs,
    cards: [cardAlpha, cardBeta, cardFull] as EditableDoc[],
    assets: [assetThematicA, assetThematicB, assetFull] as EditableDoc[],
  }
}

function dereferenceCardForGateway(
  card: EditableDoc | undefined,
  assets: readonly EditableDoc[],
): Record<string, unknown> | null {
  if (!card) return null
  const ref = card.artwork?.asset?._ref
  const asset = typeof ref === 'string' ? assets.find(a => a._id === ref) : undefined
  return {
    ...card,
    slug: card.slug?.current,
    artwork: asset && typeof asset.url === 'string' ? {url: asset.url} : null,
  }
}

function buildDetailDocWithLinkedCards(
  docs: Docs,
  cards: readonly EditableDoc[],
  assets: readonly EditableDoc[],
): Record<string, unknown> {
  const month = aprilMonth(docs)
  const detailDoc = toDereferencedMonthlyDetailDoc(YEAR_MONTH, docs as never) as EditableDoc
  const cardsById = new Map(cards.map(c => [String(c._id), c]))

  detailDoc.discoveries = month.discoveries.map((disc: EditableDoc) => {
    const rawCardRef = disc.card?._ref ?? null
    const linked = rawCardRef ? cardsById.get(rawCardRef) : undefined
    return {
      _key: disc._key,
      discoverySlug: disc.discoverySlug,
      title: disc.title,
      qualifyingChallengeIds: disc.qualifyingChallenges.map((q: EditableDoc) => q._ref),
      ...(disc.reservedCardId ? {reservedCardId: disc.reservedCardId} : {}),
      rawCardRef,
      card: dereferenceCardForGateway(linked, assets),
    }
  })

  const fullRef = month.fullMonthCard?.card?._ref ?? null
  detailDoc.fullMonthCard = {
    title: month.fullMonthCard?.title,
    ...(month.fullMonthCard?.reservedCardId ? {reservedCardId: month.fullMonthCard.reservedCardId} : {}),
    rawCardRef: fullRef,
    card: dereferenceCardForGateway(fullRef ? cardsById.get(fullRef) : undefined, assets),
  }
  return detailDoc
}

test('D-1: genuinely linked thematic and full-month Cards pass readiness and project earnedCard only once earned', async () => {
  const {docs, cards, assets} = buildLinkedCardMonthFixture()
  const multiBookCitation = {reference: 'John 15:1–5, Romans 12:1–2', translation: 'WEBP'}
  cards[0].scriptureCitation = multiBookCitation
  const {client} = createReadOnlyTestClient({
    months: docs.filter(d => d._type === 'monthlyPublication'),
    challenges: docs.filter(d => d._type === 'challenge'),
    cards,
    news: docs.filter(d => d._type === 'newsArticle'),
    assets,
  })

  const report = await inspectMonthlyReadiness({
    client,
    dataset: 'staging',
    projectId: PROJECTION_OPTIONS.sanityProjectId,
    yearMonth: YEAR_MONTH,
    evaluatedAtIso: '2098-03-01T00:00:00.000Z',
  })
  assert.equal(report.overallStatus, 'checksPass')
  assert.equal(report.discoveryAndCardSummary.linkedCardCount, 3)
  assert.equal(report.discoveryAndCardSummary.publishedReleasedCardCount, 3)
  assert.equal(report.discoveryAndCardSummary.fullMonthCardStatus, 'linkedAndReady')

  const detailDoc = buildDetailDocWithLinkedCards(docs, cards, assets)
  const month = aprilMonth(docs)
  const allCompleted = month.rosterFinalization.finalizedChallengeIds.map((id: string) => `cms:${id}`)

  // Before earning (0 completions on active day 1): unearned Card metadata must remain withheld.
  const unearned = evaluateMonthProgress(
    detailDoc,
    YEAR_MONTH,
    {authorizedLocalDate: '2098-04-01', effectiveTimeZone: TIME_ZONE},
    [],
    PROJECTION_OPTIONS,
  )
  assert.equal(unearned.ok, true)
  if (unearned.ok) {
    for (const entry of unearned.document.discoveries) {
      assert.equal(entry.isEarned, false)
      assert.equal(entry.earnedCard, undefined)
    }
    assert.equal(JSON.stringify(unearned.document).includes('cdn.sanity.io'), false)
  }

  // On final day of month with all 30 Challenges completed: every linked thematic & full-month Card is earned and projected.
  const earned = evaluateMonthProgress(
    detailDoc,
    YEAR_MONTH,
    {authorizedLocalDate: '2098-04-30', effectiveTimeZone: TIME_ZONE},
    allCompleted,
    PROJECTION_OPTIONS,
  )
  assert.equal(earned.ok, true)
  if (earned.ok) {
    assert.equal(earned.document.discoveries.length, 3)
    assert.deepEqual(
      earned.document.discoveries.map(d => d.discoveryId),
      [
        `discovery:${YEAR_MONTH}:motif-alpha`,
        `discovery:${YEAR_MONTH}:motif-beta`,
        `discovery:${YEAR_MONTH}:full-month`,
      ],
    )
    assert.equal(earned.document.discoveries[0].earnedCard?.cardDocumentId, cards[0]._id)
    assert.deepEqual(earned.document.discoveries[0].earnedCard?.scripture, multiBookCitation)
    assert.equal(earned.document.discoveries[1].earnedCard?.scripture.book, cards[1].scriptureCitation.book)
    assert.equal(earned.document.discoveries[1].earnedCard?.cardDocumentId, cards[1]._id)
    assert.equal(earned.document.discoveries[2].earnedCard?.cardDocumentId, cards[2]._id)
  }
})

test('D-1: readiness blocks every linked Card metadata/asset defect that causes Gateway earnedCard omission', async () => {
  type CardMutation = {
    label: string
    targetIndex: 0 | 2 // 0 = thematic discovery Card, 2 = full-month Card
    mutate: (card: EditableDoc, assets: EditableDoc[]) => void
  }

  const cases: CardMutation[] = [
    {label: 'thematic Card empty title', targetIndex: 0, mutate: c => { c.title = '' }},
    {label: 'full-month Card whitespace title', targetIndex: 2, mutate: c => { c.title = '   ' }},
    {label: 'thematic Card mismatched slug', targetIndex: 0, mutate: c => { c.slug = {_type: 'slug', current: 'different-slug'} }},
    {label: 'full-month Card invalid slug token', targetIndex: 2, mutate: c => { c.slug = {_type: 'slug', current: 'Bad Slug!'} }},
    {label: 'thematic Card empty assetRevision', targetIndex: 0, mutate: c => { c.assetRevision = '' }},
    {label: 'full-month Card invalid assetRevision', targetIndex: 2, mutate: c => { c.assetRevision = 'bad revision!' }},
    {label: 'thematic Card missing rightsAndAttribution.attribution', targetIndex: 0, mutate: c => { c.rightsAndAttribution.attribution = '' }},
    {label: 'full-month Card missing rightsAndAttribution.rightsStatus', targetIndex: 2, mutate: c => { c.rightsAndAttribution.rightsStatus = '' }},
    {label: 'thematic Card unconfirmed artwork usageRightsConfirmed', targetIndex: 0, mutate: c => { c.rightsAndAttribution.usageRightsConfirmed = false }},
    {label: 'full-month Card missing scriptureCitation.reference', targetIndex: 2, mutate: c => { c.scriptureCitation.reference = '' }},
    {label: 'thematic Card missing scriptureCitation.translation', targetIndex: 0, mutate: c => { c.scriptureCitation.translation = '' }},
    {
      label: 'thematic Card dangling artwork asset reference',
      targetIndex: 0,
      mutate: (_c, assets) => {
        assets.splice(0, 1)
      },
    },
    {
      label: 'full-month Card artwork asset bound to wrong dataset (production vs staging)',
      targetIndex: 2,
      mutate: (_c, assets) => {
        assets[2].path = 'images/80016lrq/production/r369full03-1200x1600.png'
        assets[2].url = 'https://cdn.sanity.io/images/80016lrq/production/r369full03-1200x1600.png'
      },
    },
    {
      label: 'thematic Card artwork asset bound to wrong project',
      targetIndex: 0,
      mutate: (_c, assets) => {
        assets[0].path = 'images/otherproj/staging/r369alpha01-1200x1600.png'
        assets[0].url = 'https://cdn.sanity.io/images/otherproj/staging/r369alpha01-1200x1600.png'
      },
    },
    {
      label: 'full-month Card artwork references non-image asset type',
      targetIndex: 2,
      mutate: (_c, assets) => {
        assets[2]._type = 'sanity.fileAsset'
        assets[2].path = 'files/80016lrq/staging/r369full03.pdf'
        assets[2].url = 'https://cdn.sanity.io/files/80016lrq/staging/r369full03.pdf'
      },
    },
  ]

  for (const tc of cases) {
    const {docs, cards, assets} = buildLinkedCardMonthFixture()
    tc.mutate(cards[tc.targetIndex], assets)

    const {client} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      cards,
      news: docs.filter(d => d._type === 'newsArticle'),
      assets,
    })

    const report = await inspectMonthlyReadiness({
      client,
      dataset: 'staging',
      projectId: PROJECTION_OPTIONS.sanityProjectId,
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })

    const detailDoc = buildDetailDocWithLinkedCards(docs, cards, assets)
    const allCompleted = aprilMonth(docs).rosterFinalization.finalizedChallengeIds.map(
      (id: string) => `cms:${id}`,
    )
    const progress = evaluateMonthProgress(
      detailDoc,
      YEAR_MONTH,
      {authorizedLocalDate: '2098-04-30', effectiveTimeZone: TIME_ZONE},
      allCompleted,
      PROJECTION_OPTIONS,
    )

    assert.equal(progress.ok, true, `${tc.label}: month detail remains intact`)
    if (progress.ok) {
      const targetEntry = progress.document.discoveries[tc.targetIndex]
      assert.equal(targetEntry.isEarned, true, `${tc.label}: discovery is earned`)
      assert.equal(
        targetEntry.earnedCard,
        undefined,
        `${tc.label}: gateway must fail closed (omit earnedCard)`,
      )
    }

    assert.equal(
      report.overallStatus,
      'blocked',
      `${tc.label}: readiness must block rather than allowing silent earnedCard omission`,
    )
    if (tc.targetIndex === 2) {
      assert.equal(
        report.discoveryAndCardSummary.fullMonthCardStatus,
        'linkedWithIssues',
        `${tc.label}: fullMonthCardStatus must not claim linkedAndReady`,
      )
    }
  }
})

// ---------------------------------------------------------------------------
// D-2: Discovery ordering & stable identity preservation
// ---------------------------------------------------------------------------

test('D-2: valid discoveries preserve exact ordering and stable identities across Studio readiness and Gateway', async () => {
  const docs = baseDocs()
  const {client} = createReadOnlyTestClient({
    months: docs.filter(d => d._type === 'monthlyPublication'),
    challenges: docs.filter(d => d._type === 'challenge'),
    news: docs.filter(d => d._type === 'newsArticle'),
  })
  const report = await inspectMonthlyReadiness({
    client,
    dataset: 'staging',
    yearMonth: YEAR_MONTH,
    evaluatedAtIso: '2098-03-01T00:00:00.000Z',
  })
  assert.equal(report.overallStatus, 'checksPass')
  assert.deepEqual(
    report.discoveries.map(d => d.discoverySlug),
    ['motif-alpha', 'motif-beta'],
  )

  const deref = toDereferencedMonthlyDetailDoc(YEAR_MONTH, docs as never)
  const detail = validateAndProjectMonthDetail(
    deref,
    YEAR_MONTH,
    {authorizedLocalDate: '2098-04-01', effectiveTimeZone: TIME_ZONE},
    PROJECTION_OPTIONS,
  )
  assert.equal(detail.ok, true)
  if (detail.ok) {
    assert.deepEqual(
      detail.document.month.discoveries.map(d => ({id: d.discoveryId, kind: d.kind, hasTitle: d.title !== undefined})),
      [
        {id: `hidden:${YEAR_MONTH}:1`, kind: 'thematic', hasTitle: false},
        {id: `hidden:${YEAR_MONTH}:2`, kind: 'thematic', hasTitle: false},
        {id: `discovery:${YEAR_MONTH}:full-month`, kind: 'fullMonth', hasTitle: true},
      ],
    )
    assert.equal(JSON.stringify(detail.document).includes('motif-alpha'), false)
    assert.equal(JSON.stringify(detail.document).includes('motif-beta'), false)
  }

  const allCompleted = aprilMonth(docs).rosterFinalization.finalizedChallengeIds.map(
    (id: string) => `cms:${id}`,
  )
  const earnedProgress = evaluateMonthProgress(
    deref,
    YEAR_MONTH,
    {authorizedLocalDate: '2098-04-30', effectiveTimeZone: TIME_ZONE},
    allCompleted,
    PROJECTION_OPTIONS,
  )
  assert.equal(earnedProgress.ok, true)
  if (earnedProgress.ok) {
    assert.deepEqual(
      earnedProgress.document.discoveries.map(d => ({id: d.discoveryId, kind: d.kind, isEarned: d.isEarned})),
      [
        {id: `discovery:${YEAR_MONTH}:motif-alpha`, kind: 'thematic', isEarned: true},
        {id: `discovery:${YEAR_MONTH}:motif-beta`, kind: 'thematic', isEarned: true},
        {id: `discovery:${YEAR_MONTH}:full-month`, kind: 'fullMonth', isEarned: true},
      ],
    )
  }
})

// ---------------------------------------------------------------------------
// D-3: Preview News parity (positive + negative cases against validateAndProjectNewsArticle)
// ---------------------------------------------------------------------------

test('D-3: preview News readiness matches actual Gateway validateAndProjectNewsArticle across positive and negative cases', async () => {
  const previewStartDate = computeAdvancePreviewStartDate(2098, 4) // 2098-03-28
  const prePreviewDate = '2098-03-27'

  // Positive control: scheduled month + valid preview News
  {
    const docs = baseDocs()
    const newsDoc = docs.find(d => d._id === `news-preview-${YEAR_MONTH}`) as EditableDoc
    const {client} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      news: docs.filter(d => d._type === 'newsArticle'),
    })
    const report = await inspectMonthlyReadiness({
      client,
      dataset: 'staging',
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })
    assert.equal(report.overallStatus, 'checksPass')

    const derefNews = toDereferencedNewsArticleDoc(newsDoc as never, docs as never)
    const beforeWindow = validateAndProjectNewsArticle(derefNews, prePreviewDate, 'monthlyPreview')
    assert.deepEqual(beforeWindow, {ok: false, reason: 'embargoed'})

    const inWindow = validateAndProjectNewsArticle(derefNews, previewStartDate, 'monthlyPreview')
    assert.equal(inWindow.ok, true)
    if (inWindow.ok) {
      assert.equal(inWindow.document.id, newsDoc.slug.current)
      assert.equal(inWindow.document.documentId, `news-preview-${YEAR_MONTH}`)
      assert.deepEqual(inWindow.document.destination, {kind: 'month', monthId: YEAR_MONTH})
    }
  }

  // Negative News parity cases
  const newsCases: Array<{
    label: string
    expectedReadiness: 'blocked' | 'needsReview'
    expectedGatewayReason: string
    mutate: (news: EditableDoc) => void
  }> = [
    {
      label: 'preview News empty slug',
      expectedReadiness: 'blocked',
      expectedGatewayReason: 'malformedDocument',
      mutate: n => { n.slug = {_type: 'slug', current: ''} },
    },
    {
      label: 'preview News whitespace-only slug',
      expectedReadiness: 'blocked',
      expectedGatewayReason: 'malformedDocument',
      mutate: n => { n.slug = {_type: 'slug', current: '   '} },
    },
    {
      label: 'preview News missing title',
      expectedReadiness: 'blocked',
      expectedGatewayReason: 'malformedDocument',
      mutate: n => { n.title = '' },
    },
    {
      label: 'preview News missing summary',
      expectedReadiness: 'blocked',
      expectedGatewayReason: 'malformedDocument',
      mutate: n => { n.summary = '' },
    },
    {
      label: 'preview News missing body',
      expectedReadiness: 'blocked',
      expectedGatewayReason: 'malformedDocument',
      mutate: n => { delete n.body },
    },
    {
      label: 'preview News publishOnDate precedes advance preview start',
      expectedReadiness: 'blocked',
      expectedGatewayReason: 'embargoed',
      mutate: n => { n.publishOnDate = prePreviewDate },
    },
    {
      label: 'preview News relatedMonth references draft month ID',
      expectedReadiness: 'blocked',
      expectedGatewayReason: 'invalidCalendarAssignment',
      mutate: n => { n.relatedMonth = {_type: 'reference', _ref: `drafts.${MONTH_ID}`, _weak: true} },
    },
    {
      label: 'preview News exists only as draft',
      expectedReadiness: 'needsReview',
      expectedGatewayReason: 'draftDocument',
      mutate: n => { n._id = `drafts.news-preview-${YEAR_MONTH}` },
    },
    {
      label: 'preview News marked withdrawn',
      expectedReadiness: 'needsReview',
      expectedGatewayReason: 'withdrawn',
      mutate: n => { n.withdrawn = true },
    },
  ]

  for (const tc of newsCases) {
    const docs = baseDocs()
    const newsDoc = docs.find(d => d._id === `news-preview-${YEAR_MONTH}`) as EditableDoc
    tc.mutate(newsDoc)

    const {client} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      news: docs.filter(d => d._type === 'newsArticle'),
    })
    const report = await inspectMonthlyReadiness({
      client,
      dataset: 'staging',
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })
    const gw = validateAndProjectNewsArticle(
      toDereferencedNewsArticleDoc(newsDoc as never, docs as never),
      previewStartDate,
      'monthlyPreview',
    )

    assert.equal(report.overallStatus, tc.expectedReadiness, `${tc.label}: readiness mismatch`)
    assert.notEqual(report.overallStatus, 'checksPass', `${tc.label}: must never report checksPass`)
    assert.deepEqual(gw, {ok: false, reason: tc.expectedGatewayReason}, `${tc.label}: gateway mismatch`)
  }
})

// ---------------------------------------------------------------------------
// D-4: Canonical dot-ID rejection across Library/Challenge/Month routes +
//      metadata-only Challenge/Intro block checks + explicit tested content-shape boundary
// ---------------------------------------------------------------------------

test('D-4: canonical dot-ID rejection is consistent across Studio readiness, Month, Library, and Challenge projections', async () => {
  // Positive control: historical month passes Library projection on 2098-05-01 and is embargoed on 2098-04-30
  {
    const docs = baseDocs()
    const detailDoc = toDereferencedMonthlyDetailDoc(YEAR_MONTH, docs as never)
    const activeLib = validateAndProjectLibraryMonthSummary(
      detailDoc,
      {authorizedLocalDate: '2098-04-30', effectiveTimeZone: TIME_ZONE},
      PROJECTION_OPTIONS,
    )
    assert.deepEqual(activeLib, {ok: false, reason: 'embargoed'})

    const historicalLib = validateAndProjectLibraryMonthSummary(
      detailDoc,
      {authorizedLocalDate: '2098-05-01', effectiveTimeZone: TIME_ZONE},
      PROJECTION_OPTIONS,
    )
    assert.equal(historicalLib.ok, true)
  }

  for (const dotId of ['custom.id.day1', `versions.r2.${buildChallengeId(YEAR_MONTH, 1)}`]) {
    const docs = baseDocs()
    const month = aprilMonth(docs)
    const ch = aprilChallenge(docs, 1)
    ch._id = dotId
    month.slots[0].challenge._ref = dotId
    month.rosterFinalization.finalizedChallengeIds[0] = dotId
    month.discoveries[0].qualifyingChallenges[0]._ref = dotId

    const {client} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      news: docs.filter(d => d._type === 'newsArticle'),
    })
    const report = await inspectMonthlyReadiness({
      client,
      dataset: 'staging',
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })
    assert.equal(report.overallStatus, 'blocked', `${dotId}: readiness must block`)

    const previewDoc = toDereferencedMonthlyPreviewDoc(YEAR_MONTH, docs as never)
    const detailDoc = toDereferencedMonthlyDetailDoc(YEAR_MONTH, docs as never)
    const chDoc = toDereferencedSlottedChallengeDoc(dotId, docs as never)

    assert.deepEqual(
      validateAndProjectMonthPreview(previewDoc, YEAR_MONTH, {
        authorizedLocalDate: '2098-03-28',
        effectiveTimeZone: TIME_ZONE,
      }),
      {ok: false, reason: 'draftDocument'},
      `${dotId}: month preview must fail closed`,
    )
    assert.deepEqual(
      validateAndProjectMonthDetail(
        detailDoc,
        YEAR_MONTH,
        {authorizedLocalDate: '2098-04-01', effectiveTimeZone: TIME_ZONE},
        PROJECTION_OPTIONS,
      ),
      {ok: false, reason: 'draftDocument'},
      `${dotId}: month detail must fail closed`,
    )
    assert.deepEqual(
      validateAndProjectLibraryMonthSummary(
        detailDoc,
        {authorizedLocalDate: '2098-05-01', effectiveTimeZone: TIME_ZONE},
        PROJECTION_OPTIONS,
      ),
      {ok: false, reason: 'draftDocument'},
      `${dotId}: library month summary must fail closed`,
    )
    assert.deepEqual(
      validateAndProjectChallenge(chDoc, Date.parse('2098-04-01T12:00:00Z'), '2098-04-01'),
      {ok: false, reason: 'draftDocument'},
      `${dotId}: single Challenge route must fail closed`,
    )
  }
})

test('D-4: metadata-only Challenge block checks match /api/challenges/:slug and document the residual content-shape boundary', async () => {
  // Positive control: Day 02 Challenge is embargoed on 2098-04-01 and served on 2098-04-02
  {
    const docs = baseDocs()
    const id = buildChallengeId(YEAR_MONTH, 2)
    const chDoc = toDereferencedSlottedChallengeDoc(id, docs as never)
    assert.deepEqual(
      validateAndProjectChallenge(chDoc, Date.parse('2098-04-01T12:00:00Z'), '2098-04-01'),
      {ok: false, reason: 'embargoed'},
    )
    const released = validateAndProjectChallenge(chDoc, Date.parse('2098-04-02T12:00:00Z'), '2098-04-02')
    assert.equal(released.ok, true)
  }

  // Metadata-only Challenge block defects caught by readiness without fetching teaching bodies
  const caughtCases: Array<{label: string; mutate: (ch: EditableDoc) => void}> = [
    {
      label: 'Challenge screen with empty blocks array',
      mutate: ch => {
        ch.screens = [{_key: 's1', _type: 'challengeScreen', blocks: []}]
      },
    },
    {
      label: 'Challenge screen missing _key',
      mutate: ch => {
        ch.screens = [{_type: 'challengeScreen', blocks: [{_key: 'b1', _type: 'statementBlock', text: 'Synthetic'}]}]
      },
    },
    {
      label: 'Challenge block with unknown _type',
      mutate: ch => {
        ch.screens[0].blocks.push({_key: 'b-unknown', _type: 'unsupportedCustomBlock'})
      },
    },
    {
      label: 'Challenge screen with malformed scriptureBlock',
      mutate: ch => {
        ch.screens[0].blocks.push({
          _key: 'b-unlicensed-scripture',
          _type: 'scriptureBlock',
          scripture: {
            reference: 'Psalm 23:1',
            translation: 'ESV',
            textStatus: 'referenceOnly',
            passage: 'Synthetic unlicensed passage text.',
            practiceStatus: 'notConfigured',
          },
        })
      },
    },
    {
      label: 'Challenge optionalStudyBlock with malformed nested Scripture',
      mutate: ch => {
        ch.screens[0].blocks.push({
          _key: 'b-opt-study',
          _type: 'optionalStudyBlock',
          title: 'Further study',
          body: [],
          reviewStatus: 'approved',
          scriptures: [
            {
              _key: 'sc-1',
              reference: 'Romans 8:1',
              translation: 'ESV',
              textStatus: 'referenceOnly',
              passage: 'Synthetic unlicensed nested passage.',
              practiceStatus: 'notConfigured',
            },
          ],
        })
      },
    },
  ]

  for (const tc of caughtCases) {
    const docs = baseDocs()
    const id = buildChallengeId(YEAR_MONTH, 2)
    tc.mutate(aprilChallenge(docs, 2))

    const {client} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      news: docs.filter(d => d._type === 'newsArticle'),
    })
    const report = await inspectMonthlyReadiness({
      client,
      dataset: 'staging',
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })
    const gwCh = validateAndProjectChallenge(
      toDereferencedSlottedChallengeDoc(id, docs as never),
      Date.parse('2098-04-02T12:00:00Z'),
      '2098-04-02',
    )

    assert.equal(report.overallStatus, 'blocked', `${tc.label}: readiness must block`)
    assert.deepEqual(gwCh, {ok: false, reason: 'invalidScreens'}, `${tc.label}: gateway Challenge must reject`)
  }

  // Explicit tested residual content-shape boundary:
  // Duplicate screen `_key` within a Challenge cannot be counted in metadata-only GROQ without
  // fetching screen `_key` arrays / full screen structures. Per SCHEMA_VALIDATION_DISCLAIMER,
  // Studio's full editor-form validation and the Gateway runtime fail-closed projection remain
  // authoritative for deep array/key uniqueness and whitespace-only string tokens.
  {
    const docs = baseDocs()
    const id = buildChallengeId(YEAR_MONTH, 2)
    const ch = aprilChallenge(docs, 2)
    ch.screens.push(structuredClone(ch.screens[0])) // exact duplicate `_key`

    const {client} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      news: docs.filter(d => d._type === 'newsArticle'),
    })
    const report = await inspectMonthlyReadiness({
      client,
      dataset: 'staging',
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })
    const gwCh = validateAndProjectChallenge(
      toDereferencedSlottedChallengeDoc(id, docs as never),
      Date.parse('2098-04-02T12:00:00Z'),
      '2098-04-02',
    )

    assert.equal(report.overallStatus, 'checksPass')
    assert.deepEqual(gwCh, {ok: false, reason: 'invalidScreens'})
  }
})

// ---------------------------------------------------------------------------
// Real GROQ-JS verification of exported Studio readiness queries (no content/URL leakage)
// ---------------------------------------------------------------------------

test('exported Studio readiness GROQ queries parse cleanly in groq-js, enforce metadata-only counts/asset binding, and leak zero bodies or URLs', async () => {
  const {docs, cards, assets} = buildLinkedCardMonthFixture()
  const month = aprilMonth(docs)
  const day1 = aprilChallenge(docs, 1)
  const day2 = aprilChallenge(docs, 2)
  day1.screens[0].blocks[0].text = 'PRIVATE_CHALLENGE_MANUSCRIPT_BODY_SHOULD_NOT_LEAK'
  day2.screens = [{_key: 'empty-screen', _type: 'challengeScreen', blocks: []}]

  // Mutate card[1] to point to a production asset while querying staging
  assets[1].path = 'images/80016lrq/production/r369beta02-1200x1600.png'
  assets[1].url = 'https://cdn.sanity.io/images/80016lrq/production/r369beta02-1200x1600.png'

  const datasetDocs = [...docs, ...cards, ...assets]

  const runGroq = async (query: string, params: Record<string, unknown>) => {
    const tree = parseGroq(query)
    return (await evaluateGroq(tree, {dataset: datasetDocs, params})).get()
  }

  const monthRows = (await runGroq(MONTH_PUBLICATION_METADATA_QUERY, {
    baseId: MONTH_ID,
    draftId: `drafts.${MONTH_ID}`,
    yearMonth: YEAR_MONTH,
  })) as EditableDoc[]
  assert.equal(monthRows.length, 1)
  assert.equal(monthRows[0].introduction.previewScreensInvalidBlockCount, 0)
  assert.equal(monthRows[0].introduction.welcomeInvalidBlockCount, 0)

  const chRows = (await runGroq(CHALLENGES_METADATA_QUERY, {
    ids: [day1._id, day2._id],
  })) as EditableDoc[]
  const ch1Meta = chRows.find(r => r._id === day1._id)!
  const ch2Meta = chRows.find(r => r._id === day2._id)!
  assert.equal(ch1Meta.screensMissingKeyCount, 0)
  assert.equal(ch1Meta.screensMissingBlocksCount, 0)
  assert.equal(ch1Meta.invalidBlockCount, 0)
  assert.equal(ch2Meta.screensMissingBlocksCount, 1)

  const cardRows = (await runGroq(CARDS_METADATA_QUERY, {
    ids: cards.map(c => c._id),
    projectId: PROJECTION_OPTIONS.sanityProjectId,
    dataset: PROJECTION_OPTIONS.sanityDataset,
  })) as EditableDoc[]
  assert.equal(cardRows.find(r => r._id === cards[0]._id)?.artworkAssetValid, true)
  assert.equal(cardRows.find(r => r._id === cards[1]._id)?.artworkAssetValid, false)
  assert.equal(cardRows.find(r => r._id === cards[2]._id)?.artworkAssetValid, true)

  const newsRows = (await runGroq(PREVIEW_NEWS_METADATA_QUERY, {
    ids: [`news-preview-${YEAR_MONTH}`],
  })) as EditableDoc[]
  assert.equal(newsRows.length, 1)
  assert.equal(typeof newsRows[0].slug, 'string')
  assert.ok(newsRows[0].slug.length > 0)

  // Verify zero leakage of private manuscript bodies, transcriptions, or Sanity CDN URLs/paths
  const serializedAll = JSON.stringify({monthRows, chRows, cardRows, newsRows})
  assert.equal(serializedAll.includes('PRIVATE_CHALLENGE_MANUSCRIPT_BODY_SHOULD_NOT_LEAK'), false)
  assert.equal(serializedAll.includes('Synthetic accessible biblical text transcription'), false)
  assert.equal(serializedAll.includes('cdn.sanity.io'), false)
  assert.equal(serializedAll.includes('images/80016lrq/'), false)
  assert.equal(serializedAll.includes(month.introduction.welcomeScreen.blocks[0].text), false)
})

// ---------------------------------------------------------------------------
// D-1 Regression: Isolated artwork URL-only defects through REAL GROQ + Gateway
// ---------------------------------------------------------------------------

function createGroqReadOnlyTestClient(datasetDocs: readonly EditableDoc[]) {
  const capturedPayloads: unknown[] = []
  const makeClient = (perspective: string) => {
    const visibleDocs =
      perspective === 'published'
        ? datasetDocs.filter(d => !String(d._id).startsWith('drafts.'))
        : datasetDocs
    return {
      fetch: async <T = unknown>(query: string, params: Record<string, unknown> = {}): Promise<T> => {
        const tree = parseGroq(query)
        const result = await (await evaluateGroq(tree, {dataset: visibleDocs, params})).get()
        capturedPayloads.push(result)
        return result as T
      },
      withConfig: (next?: {perspective?: string}) => makeClient(next?.perspective ?? perspective),
    }
  }
  return {
    client: makeClient('previewDrafts'),
    getSerializedPayloads: () => JSON.stringify(capturedPayloads),
  }
}

test('D-1 regression: isolated artwork URL-only defects (with valid image asset & staging path) fail closed in real GROQ readiness, test client, and Gateway earnedCard projection without URL leakage', async () => {
  // 1. Positive control through real GROQ readiness + Gateway evaluateMonthProgress
  {
    const {docs, cards, assets} = buildLinkedCardMonthFixture()
    const groqHarness = createGroqReadOnlyTestClient([...docs, ...cards, ...assets])
    const report = await inspectMonthlyReadiness({
      client: groqHarness.client,
      dataset: 'staging',
      projectId: PROJECTION_OPTIONS.sanityProjectId,
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })
    assert.equal(report.overallStatus, 'checksPass')
    assert.equal(report.discoveryAndCardSummary.fullMonthCardStatus, 'linkedAndReady')

    const detailDoc = buildDetailDocWithLinkedCards(docs, cards, assets)
    const allCompleted = aprilMonth(docs).rosterFinalization.finalizedChallengeIds.map(
      (id: string) => `cms:${id}`,
    )
    const progress = evaluateMonthProgress(
      detailDoc,
      YEAR_MONTH,
      {authorizedLocalDate: '2098-04-30', effectiveTimeZone: TIME_ZONE},
      allCompleted,
      PROJECTION_OPTIONS,
    )
    assert.equal(progress.ok, true)
    if (progress.ok) {
      assert.equal(progress.document.discoveries[0].earnedCard?.cardDocumentId, cards[0]._id)
      assert.equal(progress.document.discoveries[2].earnedCard?.cardDocumentId, cards[2]._id)
    }

    const rawGroqOut = groqHarness.getSerializedPayloads()
    const reportOut = JSON.stringify(report)
    assert.equal(rawGroqOut.includes('cdn.sanity.io'), false)
    assert.equal(rawGroqOut.includes('images/80016lrq/'), false)
    assert.equal(reportOut.includes('cdn.sanity.io'), false)
    assert.equal(reportOut.includes('images/80016lrq/'), false)
  }

  // 2. Isolated URL-only defects: asset _type, _id, and staging `path` stay completely valid;
  //    ONLY `url` is missing or invalid (plus malformed URL/path filename cases).
  type UrlDefectCase = {
    label: string
    targetIndex: 0 | 2 // 0 = monthlyThematic discovery Card, 2 = monthlyFull Card
    mutateAsset: (asset: EditableDoc) => void
  }

  const urlOnlyCases: UrlDefectCase[] = [
    {
      label: 'thematic Card asset missing url field (valid staging path)',
      targetIndex: 0,
      mutateAsset: a => { delete a.url },
    },
    {
      label: 'full-month Card asset url is null (valid staging path)',
      targetIndex: 2,
      mutateAsset: a => { a.url = null },
    },
    {
      label: 'thematic Card asset url is empty string (valid staging path)',
      targetIndex: 0,
      mutateAsset: a => { a.url = '' },
    },
    {
      label: 'full-month Card asset url is malformed non-URL string (valid staging path)',
      targetIndex: 2,
      mutateAsset: a => { a.url = 'not-a-valid-url' },
    },
    {
      label: 'thematic Card asset url uses non-HTTPS http:// scheme (valid staging path)',
      targetIndex: 0,
      mutateAsset: a => { a.url = `http://cdn.sanity.io/${a.path}` },
    },
    {
      label: 'full-month Card asset url points to external non-Sanity host (valid staging path)',
      targetIndex: 2,
      mutateAsset: a => { a.url = `https://evil.example.com/${a.path}` },
    },
    {
      label: 'thematic Card asset url embeds credentials (valid staging path)',
      targetIndex: 0,
      mutateAsset: a => { a.url = `https://user:pass@cdn.sanity.io/${a.path}` },
    },
    {
      label: 'full-month Card asset url appends query string (valid staging path)',
      targetIndex: 2,
      mutateAsset: a => { a.url = `https://cdn.sanity.io/${a.path}?token=secret-query-1` },
    },
    {
      label: 'thematic Card asset url appends fragment (valid staging path)',
      targetIndex: 0,
      mutateAsset: a => { a.url = `https://cdn.sanity.io/${a.path}#secret-frag-1` },
    },
    {
      label: 'full-month Card asset url points to production dataset while path stays staging',
      targetIndex: 2,
      mutateAsset: a => {
        a.url = 'https://cdn.sanity.io/images/80016lrq/production/r369full03-1200x1600.png'
      },
    },
    {
      label: 'thematic Card asset url points to wrong Sanity project while path stays 80016lrq',
      targetIndex: 0,
      mutateAsset: a => {
        a.url = 'https://cdn.sanity.io/images/otherproj/staging/r369alpha01-1200x1600.png'
      },
    },
    {
      label: 'full-month Card asset url has extra nested path segment (valid staging path)',
      targetIndex: 2,
      mutateAsset: a => {
        a.url = 'https://cdn.sanity.io/images/80016lrq/staging/nested/r369full03-1200x1600.png'
      },
    },
    {
      label: 'thematic Card asset url & path contain dot-dot traversal segment',
      targetIndex: 0,
      mutateAsset: a => {
        a.path = 'images/80016lrq/staging/..'
        a.url = 'https://cdn.sanity.io/images/80016lrq/staging/..'
      },
    },
    {
      label: 'full-month Card asset url & path contain disallowed filename character',
      targetIndex: 2,
      mutateAsset: a => {
        a.path = 'images/80016lrq/staging/bad!file.png'
        a.url = 'https://cdn.sanity.io/images/80016lrq/staging/bad!file.png'
      },
    },
  ]

  for (const tc of urlOnlyCases) {
    const {docs, cards, assets} = buildLinkedCardMonthFixture()
    tc.mutateAsset(assets[tc.targetIndex])

    // Real GROQ-backed readiness evaluation (actual exported CARDS_METADATA_QUERY)
    const groqHarness = createGroqReadOnlyTestClient([...docs, ...cards, ...assets])
    const groqReport = await inspectMonthlyReadiness({
      client: groqHarness.client,
      dataset: 'staging',
      projectId: PROJECTION_OPTIONS.sanityProjectId,
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })

    // In-memory readiness test client must also agree
    const {client: mockClient} = createReadOnlyTestClient({
      months: docs.filter(d => d._type === 'monthlyPublication'),
      challenges: docs.filter(d => d._type === 'challenge'),
      cards,
      news: docs.filter(d => d._type === 'newsArticle'),
      assets,
    })
    const mockReport = await inspectMonthlyReadiness({
      client: mockClient,
      dataset: 'staging',
      projectId: PROJECTION_OPTIONS.sanityProjectId,
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-01T00:00:00.000Z',
    })

    // Actual Gateway earned projection must omit earnedCard (fail closed)
    const detailDoc = buildDetailDocWithLinkedCards(docs, cards, assets)
    const allCompleted = aprilMonth(docs).rosterFinalization.finalizedChallengeIds.map(
      (id: string) => `cms:${id}`,
    )
    const progress = evaluateMonthProgress(
      detailDoc,
      YEAR_MONTH,
      {authorizedLocalDate: '2098-04-30', effectiveTimeZone: TIME_ZONE},
      allCompleted,
      PROJECTION_OPTIONS,
    )
    assert.equal(progress.ok, true, `${tc.label}: month remains intact`)
    if (progress.ok) {
      const targetEntry = progress.document.discoveries[tc.targetIndex]
      assert.equal(targetEntry.isEarned, true, `${tc.label}: discovery is earned`)
      assert.equal(targetEntry.earnedCard, undefined, `${tc.label}: gateway must omit earnedCard`)
    }

    // Both real GROQ readiness and mock client must block (never report checksPass/linkedAndReady)
    assert.equal(groqReport.overallStatus, 'blocked', `${tc.label}: real GROQ readiness must block`)
    assert.equal(mockReport.overallStatus, 'blocked', `${tc.label}: mock client readiness must block`)
    if (tc.targetIndex === 2) {
      assert.equal(
        groqReport.discoveryAndCardSummary.fullMonthCardStatus,
        'linkedWithIssues',
        `${tc.label}: fullMonthCardStatus must not report linkedAndReady`,
      )
      assert.equal(mockReport.discoveryAndCardSummary.fullMonthCardStatus, 'linkedWithIssues')
    }

    // No-URL-leak checks on both raw GROQ responses and rendered report metadata
    const leakedSurface = groqHarness.getSerializedPayloads() + JSON.stringify(groqReport)
    for (const forbidden of [
      'cdn.sanity.io',
      'evil.example.com',
      'user:pass',
      'secret-query-1',
      'secret-frag-1',
      'images/80016lrq/',
    ]) {
      assert.equal(
        leakedSurface.includes(forbidden),
        false,
        `${tc.label}: readiness query/report must never leak "${forbidden}"`,
      )
    }
  }
})

test('field-presence-preserving GROQ queries reject null-only, mixed, and unknown markers while serving positive legacy and sparse v2 months', async () => {
  const makeDataset = () => {
    const source = baseDocs()
    const month = aprilMonth(source)
    const refs = new Set(month.slots.map(slot => slot.challenge._ref))
    const news = source.find(d => d._id === `news-preview-${YEAR_MONTH}`)
    return source.filter(doc => doc === month || refs.has(doc._id) || doc === news)
  }

  const runGroq = async (docs: Docs, query: string, params: Record<string, unknown>) =>
    createGroqReadOnlyTestClient(docs).client
      .withConfig({perspective: 'published'})
      .fetch(query.replace('[0...$fetchLimit]', '[0...24]'), params)

  // 1. Legacy positive control
  {
    const docs = makeDataset()
    const challenge = aprilChallenge(docs, 1)
    const nowUtc = '2098-04-10T12:00:00Z'
    const authorizedLocalDate = '2098-04-10'
    const context = {authorizedLocalDate, effectiveTimeZone: 'UTC'}
    const params = {
      yearMonth: YEAR_MONTH,
      monthDocId: MONTH_ID,
      challengeDocumentId: challenge._id,
      slug: challenge.slug.current,
      authorizedLocalDate,
      nowUtc,
      upperBoundYearMonth: '2098-05',
      fetchLimit: 24,
      category: 'monthlyPreview',
    }
    const ch = await runGroq(docs, queries.CHALLENGE_BY_SLUG_GROQ_QUERY, params)
    assert.ok(validateAndProjectChallenge(ch, Date.parse(nowUtc), authorizedLocalDate).ok)
    const detail = await runGroq(docs, queries.MONTHLY_DETAIL_BY_ID_GROQ_QUERY, params)
    assert.ok(validateAndProjectMonthDetail(detail, YEAR_MONTH, context, PROJECTION_OPTIONS, Date.parse(nowUtc)).ok)
    const preview = await runGroq(docs, queries.MONTHLY_PREVIEW_BY_ID_GROQ_QUERY, params)
    assert.ok(validateAndProjectMonthPreview(preview, YEAR_MONTH, context, Date.parse(nowUtc)).ok)
    const lib = await runGroq(docs, queries.LIBRARY_MONTHS_GROQ_QUERY, params)
    assert.ok(lib.some(m => validateAndProjectLibraryMonthSummary(m, {authorizedLocalDate: '2098-05-01', effectiveTimeZone: 'UTC'}, PROJECTION_OPTIONS, Date.parse('2098-05-01T12:00:00Z')).ok))
    const news = await runGroq(docs, queries.NEWS_ARTICLES_GROQ_QUERY, params)
    assert.ok(news.some(n => validateAndProjectNewsArticle(n, authorizedLocalDate, 'monthlyPreview', Date.parse(nowUtc)).ok))
  }

  // 2. Explicit null-only and unknown markers at month, slot, and Challenge levels must fail closed
  const nullAndUnknownMutations: Array<[string, (docs: Docs) => void]> = [
    ['month releaseContractVersion: null', docs => { aprilMonth(docs).releaseContractVersion = null }],
    ['month availableAt: null', docs => { aprilMonth(docs).availableAt = null }],
    ['month previewAvailableAt: null', docs => { aprilMonth(docs).previewAvailableAt = null }],
    ['month unknown releaseContractVersion: 3', docs => { aprilMonth(docs).releaseContractVersion = 3 }],
    ['slot availableAt: null', docs => { aprilMonth(docs).slots[0].availableAt = null }],
    ['sibling slot[1] availableAt: null denies day 1 across routes', docs => { aprilMonth(docs).slots[1].availableAt = null }],
    ['challenge releasePolicy: null', docs => { aprilChallenge(docs, 1).releasePolicy = null }],
    ['sibling challenge day 2 releasePolicy: null denies day 1 across routes', docs => { aprilChallenge(docs, 2).releasePolicy = null }],
    ['challenge unknown releasePolicy: "other"', docs => { aprilChallenge(docs, 1).releasePolicy = 'other' }],
  ]
  for (const [label, mutate] of nullAndUnknownMutations) {
    const docs = makeDataset()
    mutate(docs)
    const challenge = aprilChallenge(docs, 1)
    const nowUtc = '2098-04-10T12:00:00Z'
    const nowTime = Date.parse(nowUtc)
    const authorizedLocalDate = '2098-04-10'
    const context = {authorizedLocalDate, effectiveTimeZone: 'UTC'}
    const params = {
      yearMonth: YEAR_MONTH,
      monthDocId: MONTH_ID,
      challengeDocumentId: challenge._id,
      slug: challenge.slug.current,
      authorizedLocalDate,
      nowUtc,
      upperBoundYearMonth: '2098-05',
      fetchLimit: 24,
      category: 'monthlyPreview',
    }

    const ch = await runGroq(docs, queries.CHALLENGE_BY_SLUG_GROQ_QUERY, params)
    if (ch !== null) {
      assert.equal(validateAndProjectChallenge(ch, nowTime, authorizedLocalDate).ok, false, `${label}: detail must fail closed`)
    }
    const trusted = await runGroq(docs, queries.TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY, params)
    if (trusted !== null) {
      assert.equal(validateAndProjectChallenge(trusted, nowTime, authorizedLocalDate).ok, false, `${label}: trusted screen must fail closed`)
    }
    const cat = await runGroq(docs, queries.CATALOG_GROQ_QUERY, params)
    assert.equal(
      cat.some(row => row._id === challenge._id && validateAndProjectChallenge(row, nowTime, authorizedLocalDate).ok),
      false,
      `${label}: catalog must fail closed`,
    )
    const detail = await runGroq(docs, queries.MONTHLY_DETAIL_BY_ID_GROQ_QUERY, params)
    assert.equal(validateAndProjectMonthDetail(detail, YEAR_MONTH, context, PROJECTION_OPTIONS, nowTime).ok, false, `${label}: month detail must fail closed`)
    const preview = await runGroq(docs, queries.MONTHLY_PREVIEW_BY_ID_GROQ_QUERY, params)
    assert.equal(validateAndProjectMonthPreview(preview, YEAR_MONTH, context, nowTime).ok, false, `${label}: month preview must fail closed`)
    const prog = evaluateMonthProgress(detail, YEAR_MONTH, context, [], PROJECTION_OPTIONS, nowTime)
    assert.equal(prog.ok, false, `${label}: month progress must fail closed`)
    const lib = await runGroq(docs, queries.LIBRARY_MONTHS_GROQ_QUERY, params)
    assert.equal(
      lib.some(m => validateAndProjectLibraryMonthSummary(m, {authorizedLocalDate: '2098-05-01', effectiveTimeZone: 'UTC'}, PROJECTION_OPTIONS, Date.parse('2098-05-01T12:00:00Z')).ok),
      false,
      `${label}: library must fail closed`,
    )
    const news = await runGroq(docs, queries.NEWS_ARTICLES_GROQ_QUERY, params)
    assert.equal(
      news.some(n => validateAndProjectNewsArticle(n, authorizedLocalDate, 'monthlyPreview', nowTime).ok),
      false,
      `${label}: news must fail closed`,
    )
    const report = await inspectMonthlyReadiness({
      client: createGroqReadOnlyTestClient(docs).client,
      dataset: 'staging',
      projectId: PROJECTION_OPTIONS.sanityProjectId,
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: nowUtc,
    })
    assert.equal(report.overallStatus, 'blocked', `${label}: Studio readiness must block`)
  }

  // 3. Positive sparse v2 delivery + batch boundary + Studio/Gateway parity in real groq-js
  {
    const docs = makeDataset()
    const month = aprilMonth(docs)
    for (let d = 1; d <= 30; d++) {
      aprilChallenge(docs, d).releasePolicy = 'monthly'
    }
    delete month.rosterFinalization
    delete month.discoveries
    delete month.fullMonthCard
    Object.assign(month, {
      releaseContractVersion: 2,
      availableAt: '2098-04-01T14:00:00Z',
      previewAvailableAt: '2098-03-20T14:00:00Z',
      slots: [
        ...month.slots.slice(0, 10),
        {_key: 'day-11', _type: 'monthlyCalendarSlot', dayOfMonth: 11, date: '2098-04-11', slotStatus: 'break'},
        ...month.slots.slice(11, 20),
        ...month.slots.slice(20, 26).map(s => ({...s, availableAt: '2098-04-15T14:00:00Z'})),
      ],
    })

    // Studio readiness passes for valid sparse v2 month (no finalization, no Cards, no full 30-day roster)
    const groqHarness = createGroqReadOnlyTestClient(docs)
    const report = await inspectMonthlyReadiness({
      client: groqHarness.client,
      dataset: 'staging',
      projectId: PROJECTION_OPTIONS.sanityProjectId,
      yearMonth: YEAR_MONTH,
      evaluatedAtIso: '2098-03-19T00:00:00Z',
    })
    assert.equal(report.overallStatus, 'checksPass')
    assert.equal(groqHarness.getSerializedPayloads().includes('Synthetic passage'), false)

    // Before previewAvailableAt -> preview and preview News denied
    const beforePreviewTime = Date.parse('2098-03-20T13:59:59Z')
    const previewDoc = await runGroq(docs, queries.MONTHLY_PREVIEW_BY_ID_GROQ_QUERY, {
      monthDocId: MONTH_ID, yearMonth: YEAR_MONTH,
    })
    assert.equal(
      validateAndProjectMonthPreview(previewDoc, YEAR_MONTH, {authorizedLocalDate: '2098-03-20', effectiveTimeZone: 'UTC'}, beforePreviewTime).ok,
      false,
    )

    // At previewAvailableAt -> preview returns empty slots (no roster leak!)
    const atPreviewTime = Date.parse('2098-03-20T14:00:00Z')
    const previewAt = validateAndProjectMonthPreview(previewDoc, YEAR_MONTH, {authorizedLocalDate: '2098-03-20', effectiveTimeZone: 'UTC'}, atPreviewTime)
    assert.equal(previewAt.ok, true)
    if (previewAt.ok) {
      assert.equal(previewAt.document.releaseContractVersion, 2)
      assert.deepEqual(previewAt.document.month.slots, [])
    }

    // At month availableAt (before batch 2) -> batch 1 (19 Challenges) + break visible; batch 2 (6 Challenges) withheld
    const batch1Time = Date.parse('2098-04-01T14:00:00Z')
    const detailDoc = await runGroq(docs, queries.MONTHLY_DETAIL_BY_ID_GROQ_QUERY, {
      monthDocId: MONTH_ID, yearMonth: YEAR_MONTH,
    })
    const detailB1 = validateAndProjectMonthDetail(
      detailDoc, YEAR_MONTH, {authorizedLocalDate: '2098-04-01', effectiveTimeZone: 'UTC'}, PROJECTION_OPTIONS, batch1Time,
    )
    assert.equal(detailB1.ok, true)
    if (detailB1.ok) {
      assert.equal(detailB1.document.releaseContractVersion, 2)
      assert.equal(detailB1.document.month.rosterVersion, undefined)
      assert.equal(detailB1.document.month.totalChallenges, 19)
      assert.deepEqual(detailB1.document.month.discoveries, [])
      assert.ok(detailB1.document.month.slots.some(s => s.dayOfMonth === 11 && s.availability === 'noChallenge'))
      // Future batch 2 slug/id must not appear anywhere in response
      const day21 = aprilChallenge(docs, 21)
      assert.equal(JSON.stringify(detailB1.document).includes(day21._id), false)
      assert.equal(JSON.stringify(detailB1.document).includes(day21.slug.current), false)
    }

    // Direct Challenge lookup for day 15 (read-ahead on April 1!) succeeds; day 21 (batch 2) is withheld
    const day15 = aprilChallenge(docs, 15)
    const day21 = aprilChallenge(docs, 21)
    const d15Res = await runGroq(docs, queries.CHALLENGE_BY_SLUG_GROQ_QUERY, {
      slug: day15.slug.current, authorizedLocalDate: '2098-04-01', nowUtc: '2098-04-01T14:00:00Z',
    })
    assert.equal(validateAndProjectChallenge(d15Res, batch1Time, '2098-04-01').ok, true)
    const d21Before = await runGroq(docs, queries.CHALLENGE_BY_SLUG_GROQ_QUERY, {
      slug: day21.slug.current, authorizedLocalDate: '2098-04-01', nowUtc: '2098-04-01T14:00:00Z',
    })
    assert.equal(d21Before, null)

    // At batch 2 instant -> all 25 Challenges available!
    const batch2Time = Date.parse('2098-04-15T14:00:00Z')
    const detailB2 = validateAndProjectMonthDetail(
      detailDoc, YEAR_MONTH, {authorizedLocalDate: '2098-04-15', effectiveTimeZone: 'UTC'}, PROJECTION_OPTIONS, batch2Time,
    )
    assert.equal(detailB2.ok, true)
    if (detailB2.ok) {
      assert.equal(detailB2.document.month.totalChallenges, 25)
    }
    const d21At = await runGroq(docs, queries.CHALLENGE_BY_SLUG_GROQ_QUERY, {
      slug: day21.slug.current, authorizedLocalDate: '2098-04-15', nowUtc: '2098-04-15T14:00:00Z',
    })
    assert.equal(validateAndProjectChallenge(d21At, batch2Time, '2098-04-15').ok, true)

    // Unassigned managed Challenge cannot fall back to past releaseAt
    month.slots = month.slots.filter(s => s.challenge?._ref !== day15._id)
    day15.releaseAt = '2098-04-01T00:00:00Z'
    assert.equal(
      await runGroq(docs, queries.CHALLENGE_BY_SLUG_GROQ_QUERY, {
        slug: day15.slug.current, authorizedLocalDate: '2098-04-15', nowUtc: '2098-04-15T14:00:00Z',
      }),
      null,
    )

    // Mixed assigned v2 Challenge with forbidden standalone releaseAt (null, elapsed, future) fails closed in real groq-js & Studio readiness
    for (const forbiddenReleaseAt of [null, '2098-04-01T00:00:00Z', '2098-05-01T00:00:00Z']) {
      const mixedDocs = structuredClone(docs)
      const day1 = aprilChallenge(mixedDocs, 1)
      day1.releaseAt = forbiddenReleaseAt
      const directRaw = await runGroq(mixedDocs, queries.CHALLENGE_BY_SLUG_GROQ_QUERY, {
        slug: day1.slug.current, authorizedLocalDate: '2098-04-15', nowUtc: '2098-04-15T14:00:00Z',
      })
      if (directRaw !== null) {
        assert.equal(validateAndProjectChallenge(directRaw, batch2Time, '2098-04-15').ok, false)
      }
      const catRaw = await runGroq(mixedDocs, queries.CATALOG_GROQ_QUERY, {
        authorizedLocalDate: '2098-04-15', nowUtc: '2098-04-15T14:00:00Z',
      })
      assert.equal(
        catRaw.some(row => row._id === day1._id && validateAndProjectChallenge(row, batch2Time, '2098-04-15').ok),
        false,
      )
      const detailMixed = await runGroq(mixedDocs, queries.MONTHLY_DETAIL_BY_ID_GROQ_QUERY, {
        monthDocId: MONTH_ID, yearMonth: YEAR_MONTH,
      })
      const projMixed = validateAndProjectMonthDetail(
        detailMixed, YEAR_MONTH, {authorizedLocalDate: '2098-04-15', effectiveTimeZone: 'UTC'}, PROJECTION_OPTIONS, batch2Time,
      )
      assert.equal(projMixed.ok, true)
      if (projMixed.ok) {
        assert.equal(projMixed.document.month.slots.find(s => s.dayOfMonth === 1)?.availability, 'unavailable')
      }
      const mixedReport = await inspectMonthlyReadiness({
        client: createGroqReadOnlyTestClient(mixedDocs).client,
        dataset: 'staging',
        projectId: PROJECTION_OPTIONS.sanityProjectId,
        yearMonth: YEAR_MONTH,
        evaluatedAtIso: '2098-04-15T14:00:00Z',
      })
      assert.equal(mixedReport.overallStatus, 'blocked')
    }
  }

  // 4. Public direct-Sanity diagnostic query is withheld in real groq-js (no null-policy bypass or private egress)
  {
    const standaloneDocs = [
      {
        ...aprilChallenge(baseDocs(), 1),
        _id: 'diag-null-policy',
        releasePolicy: null,
        releaseAt: '2026-01-01T00:00:00Z',
        importProvenance: {sourceFilename: 'secret-provenance.md'},
      },
      {
        ...aprilChallenge(baseDocs(), 2),
        _id: 'diag-legacy-standalone',
        releaseAt: '2026-01-01T00:00:00Z',
      },
    ]
    const diagRes = await runGroq(standaloneDocs, PUBLISHED_CHALLENGE_QUERY, {})
    assert.deepEqual(diagRes, [])
  }
})
