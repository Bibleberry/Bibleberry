// @ts-nocheck -- Sanity exec runs this Node test file; Studio's browser tsconfig has no Node test types.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {validateDocument, validateDocumentWithWorkspace} from '@sanity/validation'
import {createSchema} from 'sanity'
import {createStructureBuilder} from 'sanity/structure'
import workspaces, {filterDeterministicNewDocumentOptions} from '../sanity.config'
import {
  GENERAL_NEWS_TEMPLATE_ID,
  initialValueTemplates,
  MONTHLY_PREVIEW_NEWS_TEMPLATE_ID,
  MONTHLY_PUBLICATION_TEMPLATE_ID,
} from '../initialValues/templates'
import {schemaTypes} from '../schemaTypes/index'
import {buildMonthlySlots, computeAdvancePreviewStartDate, daysInMonth} from '../schemaTypes/monthlyHelpers'
import {structure} from '../structure'
import {parseDeterministicMonthTarget, resolveDeterministicMonthChild} from '../structureHelpers'
import {computeRosterFinalizationTransition} from '../components/rosterFinalizationHelpers'

type ValidationOptions = Parameters<typeof validateDocument>[0]
type ValidationDocument = ValidationOptions['document']
type ValidationClient = Extract<ValidationOptions, {client: unknown}>['client']

const schema = createSchema({name: 'monthly-test', types: schemaTypes})

const noNetworkClient = {
  fetch: async () => [],
  getDataUrl: () => { throw new Error('Unexpected Sanity network request') },
  request: async () => { throw new Error('Unexpected Sanity network request') },
  observable: {fetch: () => { throw new Error('Unexpected Sanity network fetch') }},
  withConfig() { return this },
} as unknown as ValidationClient

const throwingClient = {
  fetch: async () => { throw new Error('Simulated network failure') },
  getDataUrl: () => { throw new Error('Unexpected Sanity network request') },
  request: async () => { throw new Error('Unexpected Sanity network request') },
  observable: {fetch: () => { throw new Error('Unexpected Sanity network fetch') }},
  withConfig() { return this },
} as unknown as ValidationClient

type MockChallengeState = {
  _id: string
  withdrawn?: boolean
  screens?: unknown
}

function createMockClient({
  publishedChallenges = [],
  draftChallenges = [],
  publishedCards = [],
  publishedSelf = null,
  otherMonths = [],
  draftOtherMonths = [],
  initialPerspective = 'previewDrafts',
  onFetch,
}: {
  publishedChallenges?: MockChallengeState[]
  draftChallenges?: MockChallengeState[]
  publishedCards?: Record<string, unknown>[]
  publishedSelf?: Record<string, unknown> | null
  otherMonths?: {_id: string; yearMonth?: string; challengeRefs?: string[]}[]
  draftOtherMonths?: {_id: string; yearMonth?: string; challengeRefs?: string[]}[]
  initialPerspective?: string
  onFetch?: (info: {perspective: string; query: string}) => void
} = {}): ValidationClient {
  function makeClientWithPerspective(perspective: string): ValidationClient {
    return {
      fetch: async (query: string, params?: Record<string, unknown>) => {
        onFetch?.({perspective, query})
        if (query.includes('_type == "monthlyPublication"') && query.includes('_id == $selfBaseId')) {
          return publishedSelf
        }
        if (query.includes('_type == "monthlyPublication"')) {
          const baseId = typeof params?.baseId === 'string' ? params.baseId : ''
          const draftId = typeof params?.draftId === 'string' ? params.draftId : ''
          const pool = perspective === 'published'
            ? otherMonths
            : [...otherMonths, ...draftOtherMonths]
          return pool.filter(m => m._id !== baseId && m._id !== draftId)
        }
        if (query.includes('_type == "scriptureCard"')) {
          const ids = Array.isArray(params?.cardIds)
            ? (params.cardIds as string[])
            : Array.isArray(params?.ids)
              ? (params.ids as string[])
              : []
          return publishedCards.filter(c => typeof c._id === 'string' && ids.includes(c._id))
        }
        if (query.includes('_type == "challenge"')) {
          const ids = Array.isArray(params?.ids) ? (params.ids as string[]) : []
          if (perspective === 'published') {
            return publishedChallenges.filter(c => ids.includes(c._id))
          }
          // In non-published perspective (e.g. previewDrafts), drafts overlay/supplement published docs
          const byId = new Map<string, MockChallengeState>()
          for (const pub of publishedChallenges) byId.set(pub._id, pub)
          for (const draft of draftChallenges) {
            const baseId = draft._id.replace(/^drafts\./, '')
            byId.set(baseId, {...draft, _id: baseId})
          }
          return [...byId.values()].filter(c => ids.includes(c._id))
        }
        return []
      },
      getDataUrl: () => { throw new Error('Unexpected Sanity network request') },
      request: async () => { throw new Error('Unexpected Sanity network request') },
      observable: {fetch: () => { throw new Error('Unexpected Sanity network fetch') }},
      withConfig(nextConfig?: {perspective?: string}) {
        const nextPerspective = nextConfig?.perspective ?? perspective
        return makeClientWithPerspective(nextPerspective)
      },
    } as unknown as ValidationClient
  }

  return makeClientWithPerspective(initialPerspective)
}

function makeIntroScreen(key: string, label: string, heading: string, ctaLabel?: string) {
  return {
    _key: key,
    _type: 'introductionScreen',
    screenLabel: label,
    heading,
    ...(ctaLabel ? {ctaLabel} : {}),
    blocks: [
      {
        _key: `${key}-b1`,
        _type: 'statementBlock',
        text: `Substantive teaching content for ${heading}.`,
      },
    ],
  }
}

function makeChallengeId(yearMonth: string, day: number): string {
  return `berrymark-challenge-${yearMonth}-day-${String(day).padStart(2, '0')}`
}

function makePopulatedScheduledMonth(year: number, month: number, overrides: Record<string, unknown> = {}) {
  const yearMonth = `${year}-${String(month).padStart(2, '0')}`
  const count = daysInMonth(year, month)
  const slots = buildMonthlySlots(year, month).map((slot, index) => ({
    ...slot,
    challenge: {
      _type: 'reference',
      _ref: makeChallengeId(yearMonth, index + 1),
      _weak: true,
    },
  }))
  const finalizedIds = slots.map(s => s.challenge._ref)
  const publishedChallenges: MockChallengeState[] = finalizedIds.map(_id => ({
    _id,
    withdrawn: false,
    screens: [{_key: 'encounter', _type: 'challengeScreen', blocks: [{_key: 'teaching', _type: 'statementBlock', text: 'Synthetic teaching screen.'}]}],
  }))

  const doc = {
    _id: `month-${yearMonth}`,
    _type: 'monthlyPublication',
    _rev: 'rev-1',
    _createdAt: '2026-11-10T10:00:00Z',
    _updatedAt: '2026-11-10T10:00:00Z',
    yearMonth,
    year,
    month,
    title: `Monthly Theme ${yearMonth}`,
    subtitle: 'Substantive devotional teaching across the full calendar month.',
    publicationStatus: 'scheduled',
    withdrawn: false,
    introduction: {
      _type: 'monthlyIntroduction',
      previewScreens: [
        makeIntroScreen('intro-1', 'Preview', 'Encounter the Theme'),
      ],
      welcomeScreen: makeIntroScreen('welcome', 'Welcome', `Welcome to ${yearMonth}`, 'Open Month'),
    },
    slots,
    rosterFinalization: {
      _type: 'rosterFinalization',
      isFinalized: true,
      rosterVersion: 1,
      finalizedAt: '2026-11-10T10:05:00Z',
      finalizedBy: 'Aaron Waid',
      finalizedChallengeIds: finalizedIds,
      priorRosters: [],
    },
    discoveries: [
      {
        _key: 'theme-one',
        _type: 'monthlyDiscovery',
        discoverySlug: 'theme-one',
        title: 'First Biblical Motif',
        qualifyingChallenges: [
          {_type: 'reference', _ref: finalizedIds[0], _weak: true},
          {_type: 'reference', _ref: finalizedIds[Math.min(2, count - 1)], _weak: true},
        ],
        reservedCardId: `card-${yearMonth}-theme-one`,
      },
    ],
    fullMonthCard: {
      title: `Complete ${yearMonth}`,
      reservedCardId: `card-${yearMonth}-full-month`,
    },
    ...overrides,
  } as ValidationDocument

  return {doc, publishedChallenges, finalizedIds}
}

function markerPaths(result: Awaited<ReturnType<typeof validateDocument>>) {
  return result.markers.map(m => m.path.join('.'))
}

// =========================================================================
// 1. Month lengths (28, 29 leap, 30, 31) and deterministic _id / slots
// =========================================================================

test('accepts 28, 29 (leap Feb), 30, and 31 day finalized months when remote Challenges pass', async () => {
  const cases = [
    [2027, 2, 28], // Non-leap Feb
    [2098, 2, 28], // Century non-leap Feb
    [2028, 2, 29], // Leap Feb
    [2096, 2, 29], // Leap Feb
    [2027, 4, 30], // 30-day April
    [2027, 3, 31], // 31-day March
  ] as const

  for (const [year, month, expectedDays] of cases) {
    const {doc, publishedChallenges} = makePopulatedScheduledMonth(year, month)
    assert.equal(doc.slots.length, expectedDays)
    const result = await validateDocument({
      document: doc,
      schema,
      client: createMockClient({publishedChallenges}),
      getDocumentExists: async () => true,
    })
    assert.deepEqual(result.markers, [], `Expected valid ${year}-${month} (${expectedDays} days)`)
  }
})

test('rejects non-deterministic month _id, draft/mismatch _id, and year/month disagreement', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2098, 3)
  const client = createMockClient({publishedChallenges})

  const nonConformingId = {...structuredClone(doc), _id: 'month-2098-03-synthetic'}
  const res1 = await validateDocument({document: nonConformingId, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(res1).includes('_id'))

  const mismatchedMonthId = {...structuredClone(doc), _id: 'month-2098-04'}
  const res2 = await validateDocument({document: mismatchedMonthId, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(res2).includes('_id'))

  // Draft prefix matching month-YYYY-MM is allowed
  const draftId = {...structuredClone(doc), _id: 'drafts.month-2098-03'}
  const res3 = await validateDocument({document: draftId, schema, client, getDocumentExists: async () => true})
  assert.deepEqual(res3.markers, [])

  const wrongYear = {...structuredClone(doc), year: 2099}
  const res4 = await validateDocument({document: wrongYear, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(res4).includes('year'))
})

test('rejects missing, extra, out-of-order, wrong-key, and misaligned civil date slots', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2027, 2)
  const client = createMockClient({publishedChallenges})

  // Missing a day (27 instead of 28)
  const missingSlot = structuredClone(doc)
  missingSlot.slots.pop()
  const resMissing = await validateDocument({document: missingSlot, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resMissing).includes('slots'))

  // Extra day (29 for non-leap Feb 2027)
  const extraSlot = structuredClone(doc)
  extraSlot.slots.push({
    _key: 'day-29',
    _type: 'monthlyCalendarSlot',
    dayOfMonth: 29,
    date: '2027-02-29',
    slotStatus: 'scheduled',
  })
  const resExtra = await validateDocument({document: extraSlot, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resExtra).includes('slots'))

  // Out of order dayOfMonth / misaligned date / wrong _key
  const badOrder = structuredClone(doc)
  badOrder.slots[0]._key = 'day-99'
  badOrder.slots[1].dayOfMonth = 3
  badOrder.slots[2].date = '2027-02-15'
  const resBad = await validateDocument({document: badOrder, schema, client, getDocumentExists: async () => true})
  const paths = markerPaths(resBad)
  assert.ok(paths.includes('slots.0._key'))
  assert.ok(paths.includes('slots.1.dayOfMonth'))
  assert.ok(paths.includes('slots.2.date'))
})

// =========================================================================
// 2. Duplicate Challenge assignments (intra-month & cross-month)
// =========================================================================

test('rejects duplicate Challenge assignments within a month and across months', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2027, 4)

  // Intra-month duplicate
  const dupDoc = structuredClone(doc)
  dupDoc.slots[5].challenge = {_type: 'reference', _ref: doc.slots[0].challenge._ref, _weak: true}
  const intraRes = await validateDocument({
    document: dupDoc,
    schema,
    client: createMockClient({publishedChallenges}),
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(intraRes).includes('slots.5.challenge'))

  // Cross-month duplicate detected via async client query
  const crossRes = await validateDocument({
    document: doc,
    schema,
    client: createMockClient({
      publishedChallenges,
      otherMonths: [
        {
          _id: 'month-2027-03',
          yearMonth: '2027-03',
          challengeRefs: [doc.slots[0].challenge._ref],
        },
      ],
    }),
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(crossRes).includes('slots.0.challenge'))
})

// =========================================================================
// 3. Roster Finalization v1 vs Emergency Amendment v2+ (Option 4A) & V-DISC-SUBSET
// =========================================================================

test('blocks initial roster v1 with withdrawn slots or mismatched finalizedChallengeIds', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2027, 4)
  const client = createMockClient({publishedChallenges})

  // Pre-withdrawn slot in v1
  const withdrawnV1 = structuredClone(doc)
  withdrawnV1.slots[10].slotStatus = 'withdrawn'
  withdrawnV1.slots[10].withdrawalReason = 'Cannot withdraw in v1'
  const resWithdrawnV1 = await validateDocument({document: withdrawnV1, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resWithdrawnV1).includes('slots.10.slotStatus'))

  // Mismatched finalizedChallengeIds (missing an ID)
  const missingFromRoster = structuredClone(doc)
  missingFromRoster.rosterFinalization.finalizedChallengeIds.pop()
  const resRosterMismatch = await validateDocument({document: missingFromRoster, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resRosterMismatch).includes('rosterFinalization.finalizedChallengeIds'))

  // Draft prefix inside finalizedChallengeIds
  const draftInRoster = structuredClone(doc)
  draftInRoster.rosterFinalization.finalizedChallengeIds[0] = `drafts.${draftInRoster.rosterFinalization.finalizedChallengeIds[0]}`
  const resDraftRoster = await validateDocument({document: draftInRoster, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resDraftRoster).includes('rosterFinalization.finalizedChallengeIds'))

  // Non-canonical dot-delimited Challenge ID (e.g., versions.* or custom.id.*) rejected in slot, roster, and discovery
  const dotId = 'custom.id.day1'
  const dotDoc = structuredClone(doc)
  dotDoc.slots[0].challenge._ref = dotId
  dotDoc.rosterFinalization.finalizedChallengeIds[0] = dotId
  dotDoc.discoveries[0].qualifyingChallenges[0]._ref = dotId
  const dotClient = createMockClient({
    publishedChallenges: [
      {...publishedChallenges[0], _id: dotId},
      ...publishedChallenges.slice(1),
    ],
  })
  const resDot = await validateDocument({document: dotDoc, schema, client: dotClient, getDocumentExists: async () => true})
  assert.ok(markerPaths(resDot).includes('slots.0.challenge'))
  assert.ok(markerPaths(resDot).includes('rosterFinalization.finalizedChallengeIds'))
  assert.ok(markerPaths(resDot).includes('discoveries.0.qualifyingChallenges'))
})

test('allows emergency slot withdrawal in v2+ with priorRosters & withdrawalReason while enforcing active roster equality & V-DISC-SUBSET', async () => {
  const {doc, publishedChallenges, finalizedIds} = makePopulatedScheduledMonth(2027, 4)
  const withdrawnId = finalizedIds[17] // Day 18
  const remainingIds = finalizedIds.filter(id => id !== withdrawnId)
  const client = createMockClient({
    publishedChallenges: publishedChallenges.filter(c => c._id !== withdrawnId),
  })

  // Valid v2 amendment preserving Day 18 date cell as withdrawn
  const validV2 = structuredClone(doc)
  validV2.slots[17].slotStatus = 'withdrawn'
  validV2.slots[17].withdrawalReason = 'Emergency editorial withdrawal of day 18 pending correction.'
  validV2.rosterFinalization = {
    _type: 'rosterFinalization',
    isFinalized: true,
    rosterVersion: 2,
    finalizedAt: '2027-04-19T12:00:00Z',
    finalizedBy: 'Aaron Waid',
    finalizedChallengeIds: remainingIds,
    priorRosters: [
      {
        _key: 'v1',
        _type: 'rosterAmendmentRecord',
        rosterVersion: 1,
        finalizedChallengeIds: finalizedIds,
        supersededAt: '2027-04-19T12:00:00Z',
        reason: 'Emergency withdrawal of day 18 Challenge.',
      },
    ],
  }

  const resValidV2 = await validateDocument({document: validV2, schema, client, getDocumentExists: async () => true})
  assert.deepEqual(resValidV2.markers, [])

  // V2 missing priorRosters -> rejected
  const missingPrior = structuredClone(validV2)
  missingPrior.rosterFinalization.priorRosters = []
  const resNoPrior = await validateDocument({document: missingPrior, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resNoPrior).includes('rosterFinalization.priorRosters'))

  // V2 missing withdrawalReason -> rejected
  const noReason = structuredClone(validV2)
  delete noReason.slots[17].withdrawalReason
  const resNoReason = await validateDocument({document: noReason, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resNoReason).includes('slots.17.withdrawalReason'))

  // V-DISC-SUBSET violation: discovery references withdrawn Challenge -> rejected
  const discSubViolation = structuredClone(validV2)
  discSubViolation.discoveries[0].qualifyingChallenges.push({
    _type: 'reference',
    _ref: withdrawnId,
    _weak: true,
  })
  const resDiscSub = await validateDocument({document: discSubViolation, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resDiscSub).includes('discoveries.0.qualifyingChallenges'))

  // V-DISC-SUBSET violation: discovery references external Challenge outside roster -> rejected
  const externalViolation = structuredClone(validV2)
  externalViolation.discoveries[0].qualifyingChallenges.push({
    _type: 'reference',
    _ref: 'berrymark-challenge-not-in-this-month',
    _weak: true,
  })
  const resExternal = await validateDocument({document: externalViolation, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resExternal).includes('discoveries.0.qualifyingChallenges'))
})

// =========================================================================
// 4. Preview/Welcome gates, limitless intro screens, reviewer roles, coverImage alt
// =========================================================================

test('enforces previewScreens and welcomeScreen gates at scheduling while allowing unlimited screen counts', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2027, 4)
  const client = createMockClient({publishedChallenges})

  // Missing previewScreens when scheduled -> rejected
  const noPreview = structuredClone(doc)
  noPreview.introduction.previewScreens = []
  const resNoPreview = await validateDocument({document: noPreview, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resNoPreview).includes('introduction.previewScreens'))

  // Missing welcomeScreen when scheduled -> rejected
  const noWelcome = structuredClone(doc)
  delete noWelcome.introduction.welcomeScreen
  const resNoWelcome = await validateDocument({document: noWelcome, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resNoWelcome).includes('introduction.welcomeScreen'))

  // Many preview screens (e.g., 6 screens with multiple blocks) -> allowed with zero artificial limits!
  const richIntro = structuredClone(doc)
  richIntro.introduction.previewScreens = Array.from({length: 6}, (_, idx) =>
    makeIntroScreen(`intro-${idx + 1}`, `Part ${idx + 1}`, `Substantive Theme Screen ${idx + 1}`),
  )
  const resRichIntro = await validateDocument({document: richIntro, schema, client, getDocumentExists: async () => true})
  assert.deepEqual(resRichIntro.markers, [])
})

test('enforces coverImage alt text on monthlyPublication', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2027, 4)
  const client = createMockClient({publishedChallenges})

  // Cover image without alt -> rejected; with alt -> accepted
  const noAlt = structuredClone(doc)
  noAlt.coverImage = {_type: 'image', asset: {_type: 'reference', _ref: 'image-abc-100x100-png'}}
  const resNoAlt = await validateDocument({document: noAlt, schema, client, getDocumentExists: async () => true})
  assert.ok(markerPaths(resNoAlt).includes('coverImage.alt'))

  const withAlt = structuredClone(doc)
  withAlt.coverImage = {
    _type: 'image',
    asset: {_type: 'reference', _ref: 'image-abc-100x100-png'},
    alt: 'Olive branch watercolor illustration',
  }
  const resWithAlt = await validateDocument({document: withAlt, schema, client, getDocumentExists: async () => true})
  assert.deepEqual(resWithAlt.markers, [])
})

// =========================================================================
// 5. Async fail-closed boundary vs non-blocking draft month creation
// =========================================================================

test('fails closed for scheduled month when remote references cannot be verified or fail screen or withdrawal checks', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2027, 4)

  // Offline / stub client returning [] cannot validate a scheduled month
  const resOfflineScheduled = await validateDocument({
    document: doc,
    schema,
    client: noNetworkClient,
    getDocumentExists: async () => true,
  })
  assert.ok(resOfflineScheduled.markers.length > 0)

  // Throwing client fails closed for scheduled month
  const resThrow = await validateDocument({
    document: doc,
    schema,
    client: throwingClient,
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(resThrow).includes('rosterFinalization'))

  // Referenced Challenge missing screens -> fails closed
  const missingScreensChallenges = structuredClone(publishedChallenges)
  missingScreensChallenges[0].screens = undefined
  const resMissingScreens = await validateDocument({
    document: doc,
    schema,
    client: createMockClient({publishedChallenges: missingScreensChallenges}),
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(resMissingScreens).includes('slots.0.challenge'))

  // Referenced Challenge has malformed blocks -> fails closed
  const malformedBlockChallenges = structuredClone(publishedChallenges)
  malformedBlockChallenges[1].screens = [{_key: 's', _type: 'challengeScreen', blocks: []}]
  const resBlocks = await validateDocument({
    document: doc,
    schema,
    client: createMockClient({publishedChallenges: malformedBlockChallenges}),
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(resBlocks).includes('slots.1.challenge'))

  // Referenced Challenge is withdrawn -> fails closed
  const withdrawnChallenge = structuredClone(publishedChallenges)
  withdrawnChallenge[2].withdrawn = true
  const resWithdrawnChallenge = await validateDocument({
    document: doc,
    schema,
    client: createMockClient({publishedChallenges: withdrawnChallenge}),
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(resWithdrawnChallenge).includes('slots.2.challenge'))
})

test('draft monthlyPublication succeeds offline without published Challenges or complete Welcome screen (no circular deadlock)', async () => {
  const draftMonth = {
    _id: 'drafts.month-2027-05',
    _type: 'monthlyPublication',
    yearMonth: '2027-05',
    year: 2027,
    month: 5,
    title: 'May Draft Theme',
    publicationStatus: 'held',
    withdrawn: false,
    slots: buildMonthlySlots(2027, 5).map((slot, index) =>
      index === 0
        ? {...slot, challenge: {_type: 'reference', _ref: 'berrymark-challenge-draft-only', _weak: true}}
        : slot,
    ),
    rosterFinalization: {
      _type: 'rosterFinalization',
      isFinalized: false,
      rosterVersion: 1,
      finalizedChallengeIds: [],
      priorRosters: [],
    },
    discoveries: [],
  } as ValidationDocument

  const resDraft = await validateDocument({
    document: draftMonth,
    schema,
    client: noNetworkClient,
    getDocumentExists: async () => false,
  })
  assert.deepEqual(resDraft.markers, [])
})

// =========================================================================
// 6. newsArticle monthlyPreview & Feb 27 vs preceding 28 preview date rule
// =========================================================================

test('newsArticle enforces monthlyPreview identity, Feb 27 vs preceding 28 dates, and coverImage alt', async () => {
  const baseNews = {
    _type: 'newsArticle',
    slug: {_type: 'slug', current: 'march-2027-preview'},
    category: 'monthlyPreview',
    title: 'Coming in March 2027: Abiding in the Vine',
    summary: 'Preview next month daily Scripture studies.',
    body: [
      {
        _key: 'b1',
        _type: 'block',
        style: 'normal',
        markDefs: [],
        children: [{_key: 's1', _type: 'span', marks: [], text: 'March begins with John 15.'}],
      },
    ],
    withdrawn: false,
  }

  const validPreviewCases = [
    ['2027-03', '2027-02-27'], // March after 28-day Feb -> Feb 27
    ['2028-03', '2028-02-27'], // March after 29-day leap Feb -> Feb 27
    ['2027-04', '2027-03-28'], // April -> March 28
    ['2027-01', '2026-12-28'], // January -> Dec 28 preceding year
  ] as const

  for (const [ym, minDate] of validPreviewCases) {
    assert.equal(
      computeAdvancePreviewStartDate(Number(ym.slice(0, 4)), Number(ym.slice(5, 7))),
      minDate,
    )
    const doc = {
      ...structuredClone(baseNews),
      _id: `news-preview-${ym}`,
      publishOnDate: minDate,
      relatedMonth: {_type: 'reference', _ref: `month-${ym}`, _weak: true},
    } as ValidationDocument
    const res = await validateDocument({document: doc, schema, client: noNetworkClient, getDocumentExists: async () => true})
    assert.deepEqual(res.markers, [], `Expected valid preview news for ${ym} on ${minDate}`)
  }

  // Premature preview date (Feb 26 for March 2027) -> rejected
  const prematureMarch = {
    ...structuredClone(baseNews),
    _id: 'news-preview-2027-03',
    publishOnDate: '2027-02-26',
    relatedMonth: {_type: 'reference', _ref: 'month-2027-03', _weak: true},
  } as ValidationDocument
  const resPremature = await validateDocument({document: prematureMarch, schema, client: noNetworkClient, getDocumentExists: async () => true})
  assert.ok(markerPaths(resPremature).includes('publishOnDate'))

  // Premature preview date (March 27 for April 2027) -> rejected
  const prematureApril = {
    ...structuredClone(baseNews),
    _id: 'news-preview-2027-04',
    publishOnDate: '2027-03-27',
    relatedMonth: {_type: 'reference', _ref: 'month-2027-04', _weak: true},
  } as ValidationDocument
  const resPrematureApr = await validateDocument({document: prematureApril, schema, client: noNetworkClient, getDocumentExists: async () => true})
  assert.ok(markerPaths(resPrematureApr).includes('publishOnDate'))

  // Mismatched _id against relatedMonth -> rejected
  const wrongNewsId = {
    ...structuredClone(baseNews),
    _id: 'news-preview-2027-04',
    publishOnDate: '2027-02-27',
    relatedMonth: {_type: 'reference', _ref: 'month-2027-03', _weak: true},
  } as ValidationDocument
  const resWrongId = await validateDocument({document: wrongNewsId, schema, client: noNetworkClient, getDocumentExists: async () => true})
  assert.ok(markerPaths(resWrongId).includes('_id'))

  // Cover image missing alt -> rejected
  const noAltNews = {
    ...structuredClone(baseNews),
    _id: 'news-preview-2027-03',
    publishOnDate: '2027-02-27',
    relatedMonth: {_type: 'reference', _ref: 'month-2027-03', _weak: true},
    coverImage: {_type: 'image', asset: {_type: 'reference', _ref: 'image-news-1'}},
  } as ValidationDocument
  const resNoAlt = await validateDocument({document: noAltNews, schema, client: noNetworkClient, getDocumentExists: async () => true})
  assert.ok(markerPaths(resNoAlt).includes('coverImage.alt'))

  // Invalid non-leap civil date (2027-02-29) -> rejected
  const badCivilDateNews = {
    ...structuredClone(baseNews),
    _id: 'news-preview-2027-03',
    publishOnDate: '2027-02-29',
    relatedMonth: {_type: 'reference', _ref: 'month-2027-03', _weak: true},
  } as ValidationDocument
  const resBadDate = await validateDocument({document: badCivilDateNews, schema, client: noNetworkClient, getDocumentExists: async () => true})
  assert.ok(markerPaths(resBadDate).includes('publishOnDate'))

  // General ministryUpdate newsArticle (non-monthlyPreview) -> accepted without relatedMonth
  const generalNews = {
    ...structuredClone(baseNews),
    _id: 'news-autumn-welcome',
    category: 'ministryUpdate',
    publishOnDate: '2027-09-15',
  } as ValidationDocument
  const resGeneral = await validateDocument({document: generalNews, schema, client: noNetworkClient, getDocumentExists: async () => true})
  assert.deepEqual(resGeneral.markers, [])
})

// =========================================================================
// 7. Legacy standalone & monthly series-less Challenge compatibility + labels
// =========================================================================

test('accepts standalone legacy Challenge without calendarSlot and monthly Challenge without series, sequence, or releaseAt', async () => {
  const sharedFields = {
    _rev: 'rev-1',
    _createdAt: '2026-11-10T10:00:00Z',
    _updatedAt: '2026-11-10T10:00:00Z',
    challengeType: 'teaching',
    primaryScripture: {
      _type: 'scriptureReference',
      reference: 'John 15:1',
      translation: 'WEBP',
      textStatus: 'referenceOnly',
      usageRightsConfirmed: false,
      practiceStatus: 'notConfigured',
    },
    screens: [
      {
        _key: 's1',
        _type: 'challengeScreen',
        heading: 'Screen 1',
        blocks: [{_key: 'b1', _type: 'statementBlock', text: 'Teaching body.'}],
      },
    ],
  }

  // Legacy Challenge (with series, sequence, releaseAt, and NO calendarSlot)
  const legacyChallenge = {
    ...sharedFields,
    _id: 'r05-3b-challenge-a-released',
    _type: 'challenge',
    title: 'Legacy Challenge',
    slug: {_type: 'slug', current: 'legacy-challenge'},
    series: {_type: 'reference', _ref: 'r05-series', _weak: true},
    sequence: 1,
    releaseAt: '2026-11-01T08:00:00Z',
  } as ValidationDocument
  const legacyRes = await validateDocument({
    document: legacyChallenge,
    schema,
    client: noNetworkClient,
    getDocumentExists: async () => true,
  })
  assert.deepEqual(legacyRes.markers, [])

  // Monthly Challenge (NO series, NO sequence, NO releaseAt, valid independent publish)
  const monthlyChallenge = {
    ...sharedFields,
    _id: 'berrymark-challenge-the-true-vine',
    _type: 'challenge',
    title: 'The True Vine',
    slug: {_type: 'slug', current: 'the-true-vine'},
    withdrawn: false,
    keywords: ['abiding', 'john-15'],
    supersedesChallengeIds: ['old-challenge-the-true-vine'],
  } as ValidationDocument
  const monthlyRes = await validateDocument({
    document: monthlyChallenge,
    schema,
    client: noNetworkClient,
    getDocumentExists: async () => true,
  })
  assert.deepEqual(monthlyRes.markers, [])

  // Invalid supersedesChallengeIds (with drafts. prefix) -> rejected
  const invalidSupersede = {
    ...monthlyChallenge,
    supersedesChallengeIds: ['drafts.old-challenge'],
  } as ValidationDocument
  const resInvalidSup = await validateDocument({
    document: invalidSupersede,
    schema,
    client: noNetworkClient,
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(resInvalidSup).includes('supersedesChallengeIds'))
})

test('historical Challenge approval fields are hidden and read-only', () => {
  const reviewType = schema.get('editorialReview')
  if (!reviewType || !('fields' in reviewType)) assert.fail('editorialReview type missing')
  const fieldNames = reviewType.fields.map(f => f.name)
  assert.deepEqual(fieldNames, [
    'sourceTitle',
    'sourceRevision',
    'adaptationReviewed',
    'reviewedBy',
    'reviewedAt',
    'reviewNotes',
  ])
  const adaptationField = reviewType.fields.find(f => f.name === 'adaptationReviewed')
  assert.equal(adaptationField?.type.hidden, true)
  assert.equal(adaptationField?.type.readOnly, true)
})

// =========================================================================
// 8. Studio workspaces (production and staging only) and initial templates
// =========================================================================

test('Studio configures separate production and staging workspaces and monthly templates', () => {
  assert.ok(Array.isArray(workspaces))
  const datasets = workspaces.map(w => w.dataset)
  assert.deepEqual(datasets, ['production', 'staging'])
  assert.deepEqual(workspaces.map(w => w.basePath), ['/production', '/staging'])
  assert.equal(datasets.includes('berrymark-development'), false)

  const monthTemplate = initialValueTemplates.find(t => t.id === MONTHLY_PUBLICATION_TEMPLATE_ID)
  assert.ok(monthTemplate && typeof monthTemplate.value === 'function')
  const feb2028 = monthTemplate.value({yearMonth: '2028-02'})
  assert.equal(feb2028.slots.length, 29)
  assert.equal(feb2028.slots[28].date, '2028-02-29')

  const newsTemplate = initialValueTemplates.find(t => t.id === MONTHLY_PREVIEW_NEWS_TEMPLATE_ID)
  assert.ok(newsTemplate && typeof newsTemplate.value === 'function')
  const marchNews = newsTemplate.value({yearMonth: '2027-03'})
  assert.equal(marchNews.publishOnDate, '2027-02-27')
})

// =========================================================================
// 9. Published-only perspective enforcement at approval/scheduling gate
// =========================================================================

test('authoritative approval/scheduling gate explicitly sets perspective: "published" and rejects draft-only and draft-overlay Challenges', async () => {
  const {doc, publishedChallenges} = makePopulatedScheduledMonth(2027, 4)

  // 9a. Verify every remote fetch on gated month explicitly switches client to perspective: 'published'
  const observedFetches: {perspective: string; query: string}[] = []
  const trackedClient = createMockClient({
    publishedChallenges,
    initialPerspective: 'previewDrafts',
    onFetch: info => observedFetches.push(info),
  })
  const okRes = await validateDocument({
    document: doc,
    schema,
    client: trackedClient,
    getDocumentExists: async () => true,
  })
  assert.deepEqual(okRes.markers, [])
  assert.equal(observedFetches.length, 2)
  assert.ok(
    observedFetches.every(f => f.perspective === 'published'),
    `Expected all authoritative fetches in published perspective; saw ${JSON.stringify(observedFetches)}`,
  )

  // 9b. Draft-only Challenge (present in previewDrafts, absent from published) -> FAILS CLOSED
  const draftOnlyId = doc.slots[0].challenge._ref
  const draftOnlyClient = createMockClient({
    publishedChallenges: publishedChallenges.filter(c => c._id !== draftOnlyId),
    draftChallenges: [
      {_id: `drafts.${draftOnlyId}`, withdrawn: false, screens: [{_key: 'encounter', _type: 'challengeScreen', blocks: [{_key: 'teaching', _type: 'statementBlock', text: 'Synthetic teaching screen.'}]}]},
    ],
    initialPerspective: 'previewDrafts',
  })
  const draftOnlyRes = await validateDocument({
    document: doc,
    schema,
    client: draftOnlyClient,
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(draftOnlyRes).includes('slots.0.challenge'))

  // 9c. Draft-overlay Challenge: published version has invalid screens while draft overlay is valid -> FAILS CLOSED
  const overlayId = doc.slots[3].challenge._ref
  const publishedInvalid = publishedChallenges.map(c =>
    c._id === overlayId ? {...c, screens: []} : c,
  )
  const draftOverlayClient = createMockClient({
    publishedChallenges: publishedInvalid,
    draftChallenges: [
      {_id: `drafts.${overlayId}`, withdrawn: false, screens: [{_key: 'encounter', _type: 'challengeScreen', blocks: [{_key: 'teaching', _type: 'statementBlock', text: 'Synthetic teaching screen.'}]}]},
    ],
    initialPerspective: 'previewDrafts',
  })
  const overlayRes = await validateDocument({
    document: doc,
    schema,
    client: draftOverlayClient,
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(overlayRes).includes('slots.3.challenge'))

  // 9d. Client failing to provide a valid published-perspective client -> fails closed
  const brokenPublishedClient = {
    fetch: async () => publishedChallenges,
    getDataUrl: () => { throw new Error('Unexpected') },
    request: async () => { throw new Error('Unexpected') },
    observable: {fetch: () => { throw new Error('Unexpected') }},
    withConfig(cfg?: {perspective?: string}) {
      if (cfg?.perspective === 'published') return {}
      return this
    },
  } as unknown as ValidationClient
  const resBrokenPublished = await validateDocument({
    document: doc,
    schema,
    client: brokenPublishedClient,
    getDocumentExists: async () => true,
  })
  assert.ok(markerPaths(resBrokenPublished).includes('rosterFinalization'))
})

// =========================================================================
// 10. Deterministic Studio Structure & Document Creation / Reopen Flow
// =========================================================================

test('Studio Structure deterministically creates/opens month-YYYY-MM and news-preview-YYYY-MM without random IDs while preserving general news', async () => {
  const testTemplates = initialValueTemplates
  const mockSource = {
    name: 'staging',
    projectId: '80016lrq',
    dataset: 'staging',
    schema,
    templates: testTemplates,
    getClient: () => noNetworkClient,
    currentUser: null,
    authenticated: true,
    document: {
      unstable_fieldActions: [],
      actions: () => [],
      badges: () => [],
      resolveNewDocumentOptions: (creationContext: {type: string; schemaType?: string}) =>
        filterDeterministicNewDocumentOptions(
          testTemplates
            .filter(t => !creationContext.schemaType || t.schemaType === creationContext.schemaType)
            .map(t => ({
              id: t.id,
              templateId: t.id,
              title: t.title,
              schemaType: t.schemaType,
              parameters: t.parameters,
            })),
          creationContext,
        ),
    },
    i18n: {t: (key: string) => key},
    __internal: {
      staticInitialValueTemplateItems: testTemplates.map(t => ({
        id: t.id,
        templateId: t.id,
        title: t.title,
        schemaType: t.schemaType,
        parameters: t.parameters,
      })),
    },
  } as unknown as Parameters<typeof createStructureBuilder>[0]['source']

  const S = createStructureBuilder({
    source: mockSource,
    perspectiveStack: ['drafts'],
  })

  type SerializedStructureNode = {
    id?: string
    type?: string
    items?: SerializedStructureNode[]
    initialValueTemplates?: {templateId: string}[]
    options?: {
      id?: string
      type?: string
      template?: string
      templateParameters?: Record<string, unknown>
    }
    child?:
      | SerializedStructureNode
      | ((id: string, ctx: {parent: unknown; index: number; splitIndex: number}) => unknown)
    serialize?: () => SerializedStructureNode
  }

  const resolveChild = async (
    node: SerializedStructureNode | undefined,
    id: string,
    parent: unknown,
    index = 0,
  ): Promise<SerializedStructureNode | undefined> => {
    if (!node?.child) return undefined
    const resolved = (
      typeof node.child === 'function'
        ? await node.child(id, {parent, index, splitIndex: 0})
        : node.child
    ) as SerializedStructureNode | undefined
    return resolved && typeof resolved.serialize === 'function'
      ? resolved.serialize()
      : resolved
  }

  const rootList = structure(S, {} as Parameters<typeof structure>[1]).serialize() as SerializedStructureNode
  const rootItems = rootList.items ?? []
  const itemIds = rootItems.map(item => item.id)
  assert.ok(itemIds.includes('monthly-publications-workspace'))
  assert.ok(itemIds.includes('ministry-news'))
  assert.ok(itemIds.includes('november-2-pilot'))

  // 10a. Existing monthly publications list disables generic '+' creation
  const monthlyRootItem = rootItems.find(i => i.id === 'monthly-publications-workspace')
  assert.ok(monthlyRootItem && monthlyRootItem.type === 'listItem')
  const monthlyMenu = await resolveChild(monthlyRootItem, 'monthly-publications-workspace', rootList, 0)
  const monthlyMenuItems = monthlyMenu?.items ?? []
  const existingItem = monthlyMenuItems.find(i => i.id === 'existing-monthly-publications')
  assert.ok(existingItem)
  const existingList = await resolveChild(existingItem, 'existing-monthly-publications', monthlyMenu, 0)
  assert.deepEqual(existingList?.initialValueTemplates, [])

  // 10b. Year -> Month tree creates/opens exact month-2027-03 and news-preview-2027-03 with parameters
  const year2027Item = monthlyMenuItems.find(i => i.id === 'months-year-2027')
  assert.ok(year2027Item)
  const year2027List = await resolveChild(year2027Item, 'months-year-2027', monthlyMenu, 3)
  const marchItem = (year2027List?.items ?? []).find(i => i.id === 'month-entry-2027-03')
  assert.ok(marchItem)
  const marchActions = await resolveChild(marchItem, 'month-entry-2027-03', year2027List, 2)
  const marchActionItems = marchActions?.items ?? []

  const openMonthAction = marchActionItems.find(i => i.id === 'open-month-2027-03')
  assert.ok(openMonthAction)
  const monthDocPane = await resolveChild(openMonthAction, 'open-month-2027-03', marchActions, 0)
  assert.equal(monthDocPane?.type, 'document')
  assert.equal(monthDocPane?.options?.id, 'month-2027-03')
  assert.equal(monthDocPane?.options?.type, 'monthlyPublication')
  assert.equal(monthDocPane?.options?.template, MONTHLY_PUBLICATION_TEMPLATE_ID)
  assert.deepEqual(monthDocPane?.options?.templateParameters, {yearMonth: '2027-03'})

  const openNewsAction = marchActionItems.find(i => i.id === 'open-preview-news-2027-03')
  assert.ok(openNewsAction)
  const newsDocPane = await resolveChild(openNewsAction, 'open-preview-news-2027-03', marchActions, 1)
  assert.equal(newsDocPane?.type, 'document')
  assert.equal(newsDocPane?.options?.id, 'news-preview-2027-03')
  assert.equal(newsDocPane?.options?.type, 'newsArticle')
  assert.equal(newsDocPane?.options?.template, MONTHLY_PREVIEW_NEWS_TEMPLATE_ID)
  assert.deepEqual(newsDocPane?.options?.templateParameters, {yearMonth: '2027-03'})

  // 10c. Custom YYYY-MM opener pane resolves any future month (e.g. leap Feb 2096-02) cleanly and initializes valid draft
  const openerItem = monthlyMenuItems.find(i => i.id === 'open-create-custom-month')
  assert.ok(openerItem)
  const openerPane = await resolveChild(openerItem, 'open-create-custom-month', monthlyMenu, 1)
  assert.equal(openerPane?.type, 'component')
  assert.equal(typeof openerPane?.child, 'function')

  const feb2096Node = await resolveChild(openerPane, 'month-2096-02', openerPane, 0)
  assert.equal(feb2096Node?.options?.id, 'month-2096-02')
  assert.equal(feb2096Node?.options?.template, MONTHLY_PUBLICATION_TEMPLATE_ID)
  assert.deepEqual(feb2096Node?.options?.templateParameters, {yearMonth: '2096-02'})

  const monthTemplate = initialValueTemplates.find(t => t.id === feb2096Node?.options?.template)
  assert.ok(monthTemplate && typeof monthTemplate.value === 'function')
  const initializedDraft = {
    _id: `drafts.${feb2096Node?.options?.id}`,
    title: 'Leap February 2096 Synthetic Theme',
    ...monthTemplate.value(feb2096Node?.options?.templateParameters as {yearMonth?: string}),
  } as ValidationDocument
  assert.equal(initializedDraft.slots.length, 29)
  assert.equal(initializedDraft.slots[28].date, '2096-02-29')
  const draftValidation = await validateDocument({
    document: initializedDraft,
    schema,
    client: noNetworkClient,
    getDocumentExists: async () => false,
  })
  assert.deepEqual(draftValidation.markers, [])

  // Invoking the route again produces the exact same documentId (no duplicate creation)
  const feb2096Again = resolveDeterministicMonthChild(S, 'month-2096-02').serialize()
  assert.equal(feb2096Again.options.id, 'month-2096-02')

  // Custom opener pane also resolves news-preview-2096-02 cleanly
  const feb2096NewsNode = await resolveChild(openerPane, 'news-preview-2096-02', openerPane, 0)
  assert.equal(feb2096NewsNode?.options?.id, 'news-preview-2096-02')
  assert.equal(feb2096NewsNode?.options?.template, MONTHLY_PREVIEW_NEWS_TEMPLATE_ID)
  assert.deepEqual(feb2096NewsNode?.options?.templateParameters, {yearMonth: '2096-02'})

  // Reject invalid childIds and malformed YYYY-MM input
  assert.throws(() => resolveDeterministicMonthChild(S, 'random-uuid-1234'))
  assert.equal(parseDeterministicMonthTarget('2027-13').ok, false)

  // 10d. Ministry news preserves general news authoring and global newDocumentOptions excludes random monthly creation
  const ministryNewsItem = rootItems.find(i => i.id === 'ministry-news')
  assert.ok(ministryNewsItem)
  const ministryNewsList = await resolveChild(ministryNewsItem, 'ministry-news', rootList, 3)
  assert.deepEqual(
    ministryNewsList?.initialValueTemplates?.map(t => t.templateId),
    [GENERAL_NEWS_TEMPLATE_ID],
  )

  const filteredNewOptions = filterDeterministicNewDocumentOptions(
    [
      {id: 'challenge', templateId: 'challenge', title: 'Challenge'},
      {id: 'challengeSeries', templateId: 'challengeSeries', title: 'Series'},
      {id: 'monthlyPublication', templateId: 'monthlyPublication', title: 'Monthly publication'},
      {id: MONTHLY_PUBLICATION_TEMPLATE_ID, templateId: MONTHLY_PUBLICATION_TEMPLATE_ID, title: 'Month'},
      {id: MONTHLY_PREVIEW_NEWS_TEMPLATE_ID, templateId: MONTHLY_PREVIEW_NEWS_TEMPLATE_ID, title: 'Preview News'},
      {id: GENERAL_NEWS_TEMPLATE_ID, templateId: GENERAL_NEWS_TEMPLATE_ID, title: 'General News'},
    ] as Parameters<typeof filterDeterministicNewDocumentOptions>[0],
    {} as Parameters<typeof filterDeterministicNewDocumentOptions>[1],
  )
  assert.deepEqual(
    filteredNewOptions.map(o => o.templateId),
    ['challenge', 'challengeSeries', GENERAL_NEWS_TEMPLATE_ID],
  )
})

test('Studio validates positive sparse v2 monthly authoring and rejects null/mixed/standalone-fallback markers', async () => {
  const {doc: baseMonth, publishedChallenges} = makePopulatedScheduledMonth(2098, 4)
  // Build a valid 25-Challenge sparse v2 month with internal & trailing breaks and a later batch,
  // without rosterFinalization, discoveries, or fullMonthCard.
  const sparseSlots = [
    ...baseMonth.slots.slice(0, 10),
    {_key: 'day-11', _type: 'monthlyCalendarSlot', dayOfMonth: 11, date: '2098-04-11', slotStatus: 'break'},
    ...baseMonth.slots.slice(11, 20),
    ...baseMonth.slots.slice(20, 26).map(s => ({...s, availableAt: '2098-04-15T12:00:00Z'})),
    {_key: 'day-27', _type: 'monthlyCalendarSlot', dayOfMonth: 27, date: '2098-04-27', slotStatus: 'break'},
  ]
  const v2Month = {
    _id: baseMonth._id,
    _type: 'monthlyPublication',
    yearMonth: baseMonth.yearMonth,
    year: baseMonth.year,
    month: baseMonth.month,
    title: baseMonth.title,
    publicationStatus: 'scheduled',
    withdrawn: false,
    releaseContractVersion: 2,
    availableAt: '2098-04-01T12:00:00Z',
    previewAvailableAt: '2098-03-25T12:00:00Z',
    introduction: baseMonth.introduction,
    slots: sparseSlots,
  }
  const v2Remote = publishedChallenges.map(c => ({...c, releasePolicy: 'monthly'}))
  const v2Client = createMockClient({publishedChallenges: v2Remote})

  const validMarkers = await validateDocumentWithWorkspace({
    document: v2Month,
    workspace: {schema, getClient: () => v2Client},
    getDocumentExists: async () => true,
  })
  assert.deepEqual(validMarkers.filter(m => m.level === 'error'), [])

  // Explicit null / unknown / mixed markers must fail closed
  const invalidCases: Array<[Record<string, unknown>, RegExp]> = [
    [{...baseMonth, releaseContractVersion: null}, /Invalid or mixed monthly release contract/],
    [{...baseMonth, availableAt: null}, /Invalid or mixed monthly release contract/],
    [{...baseMonth, releaseContractVersion: 3, availableAt: '2098-04-01T12:00:00Z'}, /Invalid or mixed monthly release contract/],
    [
      {
        _id: 'synthetic-v2-challenge-bad-null',
        _type: 'challenge',
        title: 'Bad Null Policy',
        slug: {_type: 'slug', current: 'bad-null-policy'},
        challengeType: 'teaching',
        primaryScripture: v2Remote[0].primaryScripture,
        screens: v2Remote[0].screens,
        releasePolicy: null,
      },
      /releasePolicy must be "monthly"/,
    ],
    [
      {
        _id: 'synthetic-v2-challenge-standalone-fallback',
        _type: 'challenge',
        title: 'Managed With ReleaseAt',
        slug: {_type: 'slug', current: 'managed-with-releaseat'},
        challengeType: 'teaching',
        primaryScripture: v2Remote[0].primaryScripture,
        screens: v2Remote[0].screens,
        releasePolicy: 'monthly',
        releaseAt: '2098-04-01T00:00:00Z',
      },
      /cannot store a standalone releaseAt/,
    ],
  ]
  for (const [document, expected] of invalidCases) {
    const markers = await validateDocumentWithWorkspace({
      document,
      workspace: {schema, getClient: () => v2Client},
      getDocumentExists: async () => true,
    })
    assert.ok(
      markers.some(marker => marker.level === 'error' && expected.test(marker.message)),
      JSON.stringify(markers),
    )
  }

  // v2 Discoveries & Scripture Cards: thematic works without rosterFinalization; fullMonthCard requires finalized roster.
  const scheduledIds = sparseSlots
    .filter(s => s.slotStatus === 'scheduled' && 'challenge' in s && s.challenge?._ref)
    .map(s => (s as {challenge: {_ref: string}}).challenge._ref)
  const makeRemoteCard = (id: string, cardCategory: 'monthlyThematic' | 'monthlyFull', overrides: Record<string, unknown> = {}) => ({
    _id: id,
    cardCategory,
    plannedYearMonth: '2098-04',
    publicationStatus: 'released',
    withdrawn: false,
    hasArtwork: true,
    illustrationAlt: 'Synthetic alt',
    accessibleTranscription: 'Synthetic transcription',
    artworkRightsConfirmed: true,
    translation: 'WEBP',
    ...overrides,
  })
  const thematicCard = makeRemoteCard('card-2098-04-alpha', 'monthlyThematic')
  const heldCard = makeRemoteCard('card-2098-04-held', 'monthlyThematic', {publicationStatus: 'held'})
  const fullCard = makeRemoteCard('card-2098-04-full', 'monthlyFull')
  const cardClient = createMockClient({
    publishedChallenges: v2Remote,
    publishedCards: [thematicCard, heldCard, fullCard],
  })

  // Thematic discovery + released Card succeeds on v2 without rosterFinalization
  const v2WithThematic = {
    ...v2Month,
    discoveries: [
      {
        _key: 'alpha',
        _type: 'monthlyDiscovery',
        discoverySlug: 'alpha-study',
        title: 'Alpha Study',
        qualifyingChallenges: [{_key: 'q1', _type: 'reference', _ref: scheduledIds[0]}],
        card: {_type: 'reference', _ref: thematicCard._id},
      },
    ],
  }
  const thematicMarkers = await validateDocumentWithWorkspace({
    document: v2WithThematic,
    workspace: {schema, getClient: () => cardClient},
    getDocumentExists: async () => true,
  })
  assert.deepEqual(thematicMarkers.filter(m => m.level === 'error'), [])

  // fullMonthCard without rosterFinalization fails with clear guidance
  const v2UnfinalizedFull = {
    ...v2WithThematic,
    fullMonthCard: {
      title: 'Complete April',
      card: {_type: 'reference', _ref: fullCard._id},
    },
  }
  const unfinalizedMarkers = await validateDocumentWithWorkspace({
    document: v2UnfinalizedFull,
    workspace: {schema, getClient: () => cardClient},
    getDocumentExists: async () => true,
  })
  assert.ok(
    unfinalizedMarkers.some(m => m.level === 'error' && /full-month Scripture Card requires a finalized roster/i.test(m.message)),
    JSON.stringify(unfinalizedMarkers),
  )

  // fullMonthCard WITH matching rosterFinalization passes cleanly
  const v2FinalizedFull = {
    ...v2UnfinalizedFull,
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 1,
      finalizedChallengeIds: scheduledIds,
    },
  }
  const finalizedMarkers = await validateDocumentWithWorkspace({
    document: v2FinalizedFull,
    workspace: {schema, getClient: () => cardClient},
    getDocumentExists: async () => true,
  })
  assert.deepEqual(finalizedMarkers.filter(m => m.level === 'error'), [])

  // Held Card or qualifying ref outside scheduled slots fails Studio validation
  const v2BadDiscovery = {
    ...v2Month,
    discoveries: [
      {
        _key: 'bad',
        _type: 'monthlyDiscovery',
        discoverySlug: 'bad-study',
        title: 'Bad Study',
        qualifyingChallenges: [{_key: 'q1', _type: 'reference', _ref: 'challenge-not-in-month'}],
        card: {_type: 'reference', _ref: heldCard._id},
      },
    ],
  }
  const badDiscMarkers = await validateDocumentWithWorkspace({
    document: v2BadDiscovery,
    workspace: {schema, getClient: () => cardClient},
    getDocumentExists: async () => true,
  })
  assert.ok(badDiscMarkers.some(m => m.level === 'error' && /not in a scheduled calendar slot/i.test(m.message)))
  assert.ok(badDiscMarkers.some(m => m.level === 'error' && /does not have explicit release intent/i.test(m.message)))

  // RosterFinalizationInput transition rules: initial v1, repeat no-op, refuse silent rewrite, allow explicit amendment
  const initTransition = computeRosterFinalizationTransition({}, scheduledIds, {
    nowIso: '2098-04-01T12:00:00.000Z',
  })
  assert.equal(initTransition.kind, 'initialFinalization')
  assert.equal(initTransition.nextValue.isFinalized, true)
  assert.equal(initTransition.nextValue.rosterVersion, 1)
  assert.deepEqual(initTransition.nextValue.finalizedChallengeIds, scheduledIds)
  assert.equal(initTransition.nextValue.finalizedAt, '2098-04-01T12:00:00.000Z')

  // Repeating sync on matching roster is a pure no-op (never rewrites finalizedAt)
  const repeatTransition = computeRosterFinalizationTransition(initTransition.nextValue, scheduledIds, {
    nowIso: '2098-04-02T12:00:00.000Z',
  })
  assert.deepEqual(repeatTransition, {kind: 'noop', reason: 'alreadyMatches'})

  // Post-finalization slot change refuses silent overwrite without explicit amendment reason
  const reducedIds = scheduledIds.slice(0, -1)
  const blockedRewrite = computeRosterFinalizationTransition(initTransition.nextValue, reducedIds, {
    nowIso: '2098-04-03T12:00:00.000Z',
  })
  assert.deepEqual(blockedRewrite, {kind: 'noop', reason: 'amendmentReasonRequired'})

  // Explicit amendment increments rosterVersion and preserves prior v1 snapshot in priorRosters
  const amendedTransition = computeRosterFinalizationTransition(initTransition.nextValue, reducedIds, {
    nowIso: '2098-04-03T12:00:00.000Z',
    amendmentReason: 'Emergency slot withdrawal',
  })
  assert.equal(amendedTransition.kind, 'amendment')
  assert.equal(amendedTransition.nextValue.rosterVersion, 2)
  assert.deepEqual(amendedTransition.nextValue.finalizedChallengeIds, reducedIds)
  const priors = amendedTransition.nextValue.priorRosters as Array<Record<string, unknown>>
  assert.equal(priors.length, 1)
  assert.equal(priors[0]._type, 'rosterAmendmentRecord')
  assert.equal(priors[0].rosterVersion, 1)
  assert.deepEqual(priors[0].finalizedChallengeIds, scheduledIds)
  assert.equal(priors[0].reason, 'Emergency slot withdrawal')

  // Studio validation blocks silent rewrite of a previously published v1 finalized roster
  const publishedClientWithV1 = createMockClient({
    publishedChallenges: v2Remote,
    publishedCards: [thematicCard, heldCard, fullCard],
    publishedSelf: {
      rosterFinalization: initTransition.nextValue,
    },
  })
  const lastScheduledId = scheduledIds[scheduledIds.length - 1]
  const slotsWithLastWithdrawn = sparseSlots.map(slot =>
    slot.slotStatus === 'scheduled' && 'challenge' in slot && slot.challenge?._ref === lastScheduledId
      ? {
          _key: slot._key,
          _type: 'monthlySlot',
          dayOfMonth: slot.dayOfMonth,
          date: slot.date,
          slotStatus: 'withdrawn',
          withdrawalReason: 'Emergency withdrawal',
        }
      : slot,
  )
  const silentRewriteDoc = {
    ...v2FinalizedFull,
    slots: slotsWithLastWithdrawn,
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 1,
      finalizedAt: '2098-04-03T12:00:00.000Z',
      finalizedChallengeIds: reducedIds,
    },
  }
  const silentRewriteMarkers = await validateDocumentWithWorkspace({
    document: silentRewriteDoc,
    workspace: {schema, getClient: () => publishedClientWithV1},
    getDocumentExists: async () => true,
  })
  assert.ok(
    silentRewriteMarkers.some(m => m.level === 'error' && /cannot contain withdrawn slots/i.test(m.message)),
    JSON.stringify(silentRewriteMarkers),
  )
  assert.ok(
    silentRewriteMarkers.some(m => m.level === 'error' && /Cannot modify or unfinalize published roster commitment v1/i.test(m.message)),
    JSON.stringify(silentRewriteMarkers),
  )

  // Amended v2 without priorRosters fails; amended v2 WITH priorRosters from transition helper passes!
  const missingPriorV2Doc = {
    ...silentRewriteDoc,
    rosterFinalization: {
      isFinalized: true,
      rosterVersion: 2,
      finalizedAt: '2098-04-03T12:00:00.000Z',
      finalizedChallengeIds: reducedIds,
      priorRosters: [],
    },
  }
  const missingPriorMarkers = await validateDocumentWithWorkspace({
    document: missingPriorV2Doc,
    workspace: {schema, getClient: () => publishedClientWithV1},
    getDocumentExists: async () => true,
  })
  assert.ok(
    missingPriorMarkers.some(m => m.level === 'error' && /requires at least 1 prior roster snapshot/i.test(m.message)),
    JSON.stringify(missingPriorMarkers),
  )

  const validAmendedDoc = {
    ...silentRewriteDoc,
    rosterFinalization: amendedTransition.nextValue,
  }
  const validAmendedMarkers = await validateDocumentWithWorkspace({
    document: validAmendedDoc,
    workspace: {schema, getClient: () => publishedClientWithV1},
    getDocumentExists: async () => true,
  })
  assert.deepEqual(validAmendedMarkers.filter(m => m.level === 'error'), [])
})
