import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import type { DeliveryContractAdapter } from '../../scripts/contentImport/deliveryAdapter.ts'
import { legacyDeliveryAdapter } from '../../scripts/contentImport/deliveryAdapter.ts'
import { sha256 } from '../../scripts/contentImport/packageFiles.ts'
import { planImport } from '../../scripts/contentImport/plan.ts'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==', 'base64')
const assetId = `image-${createHash('sha1').update(png).digest('hex')}-1x1-png`
const ref = (_ref: string, weak = true) => ({ _type: 'reference', _ref, ...(weak ? { _weak: true } : {}) })
const slug = (current: string) => ({ _type: 'slug', current })

async function buildTranche(
  t: TestContext,
  override?: {
    month?: Record<string, unknown>
    challenge?: Record<string, unknown>
    news?: Record<string, unknown>
    card?: Record<string, unknown>
    draftMode?: boolean
  },
) {
  const dir = await mkdtemp(join(tmpdir(), 'quartz-delivery-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const prefix = override?.draftMode ? 'drafts.' : ''
  const monthId = `${prefix}month-2026-12`
  const challengeId = `${prefix}qa-tranche-challenge`
  const newsId = `${prefix}news-preview-2026-12`
  const cardId = `${prefix}card-qa-tranche-card`

  const records: Record<string, unknown>[] = [
    {
      _id: newsId,
      _type: 'newsArticle',
      title: 'Synthetic QA preview',
      slug: slug('qa-tranche-preview'),
      summary: 'Synthetic preview summary.',
      category: 'monthlyPreview',
      publishOnDate: '2026-11-28',
      body: [{
        _key: 'p1',
        _type: 'block',
        style: 'normal',
        markDefs: [],
        children: [{ _key: 's1', _type: 'span', text: 'Synthetic preview text.', marks: [] }],
      }],
      coverImage: { _type: 'image', asset: ref(assetId), alt: 'Synthetic cover pixel' },
      relatedMonth: ref('month-2026-12'),
      ...override?.news,
    },
    {
      _id: challengeId,
      _type: 'challenge',
      title: 'Synthetic QA Challenge',
      slug: slug('qa-tranche-challenge'),
      challengeType: 'teaching',
      primaryScripture: {
        _type: 'scriptureReference',
        reference: 'Psalm 19:1',
        translation: 'Not configured',
        textStatus: 'referenceOnly',
        practiceStatus: 'notConfigured',
      },
      screens: [{
        _key: 'screen-1',
        _type: 'challengeScreen',
        blocks: [{ _key: 'stmt-1', _type: 'statementBlock', text: 'Synthetic teaching.', label: 'Synthetic QA' }],
      }],
      ...override?.challenge,
    },
    {
      _id: cardId,
      _type: 'scriptureCard',
      title: 'Synthetic QA Card',
      slug: slug('qa-tranche-card'),
      artwork: { _type: 'image', asset: ref(assetId) },
      assetRevision: 'v1',
      illustrationAlt: 'Minimal geometric placeholder illustration',
      accessibleTranscription: 'Psalm 19:1 synthetic transcription text',
      scriptureCitation: {
        book: 'Psalms',
        reference: 'Psalm 19:1',
        translation: 'Not configured',
      },
      rightsAndAttribution: {
        attribution: 'Synthetic QA',
        rightsStatus: 'Test fixture',
        usageRightsConfirmed: true,
      },
      cardCategory: 'monthlyThematic',
      plannedYearMonth: '2026-12',
      publicationStatus: 'released',
      ...override?.card,
    },
    {
      _id: monthId,
      _type: 'monthlyPublication',
      yearMonth: '2026-12',
      year: 2026,
      month: 12,
      title: 'Synthetic December 2026',
      publicationStatus: 'scheduled',
      previewNews: ref('news-preview-2026-12'),
      slots: [{
        _key: 'day-01',
        _type: 'monthlyCalendarSlot',
        date: '2026-12-01',
        dayOfMonth: 1,
        slotStatus: 'scheduled',
        challenge: ref('qa-tranche-challenge'),
      }],
      ...override?.month,
    },
  ]

  const payloadBytes = Buffer.from(JSON.stringify(records))
  const manifest = {
    version: 1,
    target: { projectId: '80016lrq', dataset: 'staging' },
    packageId: 'quartz-delivery-qa',
    provenance: { testOnly: true, source: 'Generated offline parity fixture' },
    payload: { path: 'payload.json', format: 'json', sha256: sha256(payloadBytes) },
    documents: [
      { id: newsId, type: 'newsArticle', intendedMonth: '2026-12', slotDates: [], references: ['month-2026-12'] },
      { id: challengeId, type: 'challenge', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [] },
      { id: cardId, type: 'scriptureCard', intendedMonth: '2026-12', slotDates: [], references: [] },
      { id: monthId, type: 'monthlyPublication', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: ['qa-tranche-challenge', 'news-preview-2026-12'] },
    ],
    assets: [{
      id: assetId,
      path: 'pixel.png',
      sha256: sha256(png),
      rights: { attribution: 'Test fixture', basis: 'Synthetic pixel', scope: 'private-staging-test' },
    }],
    conflictPolicy: 'create-only',
    cleanup: { owner: 'test-operator', documentIds: [newsId, challengeId, cardId, monthId], assets: 'retain' },
  }

  await writeFile(join(dir, 'pixel.png'), png)
  await writeFile(join(dir, 'payload.json'), payloadBytes)
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return dir
}

test('positive technically valid current payload distinguishes preparation, legacy release, and importReady:false without forced full-month filler', async t => {
  const dir = await buildTranche(t)
  const result = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T12:00:00Z' },
  })
  assert.equal(result.packageValidation, 'passed', JSON.stringify(result.issues))
  if (result.packageValidation !== 'passed') return
  assert.equal(result.importReady, false)
  assert.equal(result.deliveryAssessment.contractId, 'legacy-v1')
  assert.equal(result.deliveryAssessment.evaluationDate, '2026-12-01')

  const byId = new Map(result.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(byId.get('qa-tranche-challenge')?.currentlyReleased, true)
  assert.equal(byId.get('news-preview-2026-12')?.currentlyReleased, true)
  assert.equal(byId.get('card-qa-tranche-card')?.currentlyReleased, true)
  // Sparse month is valid preparation without forced 31-day filler, but not yet legacy-deliverable.
  assert.equal(byId.get('month-2026-12')?.preparedValid, true)
  assert.equal(byId.get('month-2026-12')?.publicationIntent, 'scheduled')
  assert.equal(byId.get('month-2026-12')?.currentlyReleased, false)
  assert.equal(byId.get('month-2026-12')?.releaseReason, 'invalidCalendarAssignment')
})

test('negative draft, held, withdrawn and embargoed tranches remain valid preparation but are denied by legacy delivery', async t => {
  // 1. Draft tranche
  const draftDir = await buildTranche(t, { draftMode: true })
  const draftPlan = await planImport(draftDir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T12:00:00Z' },
  })
  assert.equal(draftPlan.packageValidation, 'passed', JSON.stringify(draftPlan.issues))
  if (draftPlan.packageValidation !== 'passed') return
  for (const doc of draftPlan.deliveryAssessment.documents) {
    assert.equal(doc.publicationIntent, 'draft')
    assert.equal(doc.currentlyReleased, false)
  }

  // 2. Held month and held card
  const heldDir = await buildTranche(t, {
    month: { publicationStatus: 'held' },
    card: { publicationStatus: 'held' },
  })
  const heldPlan = await planImport(heldDir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T12:00:00Z' },
  })
  assert.equal(heldPlan.packageValidation, 'passed', JSON.stringify(heldPlan.issues))
  if (heldPlan.packageValidation !== 'passed') return
  for (const doc of heldPlan.deliveryAssessment.documents) {
    assert.equal(doc.currentlyReleased, false)
    assert.equal(doc.releaseReason, 'embargoed')
  }

  // 3. Withdrawn challenge, news, and card
  const withdrawnDir = await buildTranche(t, {
    challenge: { withdrawn: true },
    news: { withdrawn: true },
    card: { withdrawn: true },
  })
  const withdrawnPlan = await planImport(withdrawnDir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T12:00:00Z' },
  })
  assert.equal(withdrawnPlan.packageValidation, 'passed', JSON.stringify(withdrawnPlan.issues))
  if (withdrawnPlan.packageValidation !== 'passed') return
  const byId = new Map(withdrawnPlan.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(byId.get('qa-tranche-challenge')?.releaseReason, 'withdrawn')
  assert.equal(byId.get('news-preview-2026-12')?.releaseReason, 'withdrawn')
  assert.equal(byId.get('card-qa-tranche-card')?.releaseReason, 'withdrawn')

  // 4. Embargoed clock (before preview start 2026-11-28 and before slot 2026-12-01)
  const validDir = await buildTranche(t)
  const embargoedPlan = await planImport(validDir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-11-27', nowIso: '2026-11-27T12:00:00Z' },
  })
  assert.equal(embargoedPlan.packageValidation, 'passed')
  if (embargoedPlan.packageValidation !== 'passed') return
  const embargoedById = new Map(embargoedPlan.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(embargoedById.get('qa-tranche-challenge')?.releaseReason, 'embargoed')
  assert.equal(embargoedById.get('news-preview-2026-12')?.releaseReason, 'embargoed')
})

test('rejects malformed #520 Portable Text, invalid challengeType, duplicate card alt/transcription, fake #514 rights, legacy editorialStatus and speculative #515 v2 fields', async t => {
  // Missing markDefs/marks in News Portable Text (#520 parity)
  const badNewsDir = await buildTranche(t, {
    news: {
      publishOnDate: '2026-11-20', // precedes 2026-11-28 advance preview start
      body: [{
        _key: 'p1',
        _type: 'block',
        style: 'normal',
        children: [{ _key: 's1', _type: 'span', text: 'Missing marks and markDefs.' }],
      }],
    },
  })
  const badNews = await planImport(badNewsDir)
  assert.equal(badNews.packageValidation, 'failed')
  assert.ok(badNews.issues.some(issue => issue.path.startsWith('documents[0].body')))
  assert.ok(badNews.issues.some(issue => issue.path === 'documents[0].publishOnDate'))

  // Embedded WEBP passage / fake rights while #514 is pending + invalid challengeType
  const badScriptureDir = await buildTranche(t, {
    challenge: {
      challengeType: 'invalid-type',
      primaryScripture: {
        _type: 'scriptureReference',
        reference: 'Psalm 19:1',
        translation: 'WEBP',
        textStatus: 'provided',
        passage: 'Unverified passage text',
        usageRightsConfirmed: true,
        practiceStatus: 'notConfigured',
      },
    },
    card: {
      illustrationAlt: 'Same text',
      accessibleTranscription: 'same text',
      scriptureCitation: {
        book: 'Psalms',
        reference: 'Psalm 19:1',
        translation: 'WEBP',
        usageRightsConfirmed: true,
      },
    },
  })
  const badScripture = await planImport(badScriptureDir)
  assert.equal(badScripture.packageValidation, 'failed')
  assert.ok(badScripture.issues.some(issue => issue.path === 'documents[1].challengeType'))
  assert.ok(badScripture.issues.some(issue => issue.path.startsWith('documents[1].primaryScripture')))
  assert.ok(badScripture.issues.some(issue => issue.path === 'documents[2].accessibleTranscription'))
  assert.ok(badScripture.issues.some(issue => issue.path === 'documents[2].scriptureCitation.usageRightsConfirmed'))

  // Speculative #515 v2 fields and legacy editorialStatus
  const v2Dir = await buildTranche(t, {
    month: {
      releaseContractVersion: 2,
      availableAt: '2026-12-01T05:00:00Z',
      editorialStatus: 'scheduled',
    },
    challenge: {
      releasePolicy: 'monthly',
    },
  })
  const v2Result = await planImport(v2Dir)
  assert.equal(v2Result.packageValidation, 'failed')
  assert.ok(v2Result.issues.some(issue => issue.path === 'documents[1].releasePolicy'))
  assert.ok(v2Result.issues.some(issue => issue.path === 'documents[3].editorialStatus'))
  assert.ok(v2Result.issues.some(issue => issue.message.includes('version 2 fields are not active')))
})

test('preserves an explicit target adapter boundary so a future #515 adapter can be plugged in', async t => {
  const dir = await buildTranche(t)
  const futureStubAdapter: DeliveryContractAdapter = {
    contractId: 'future-v2-stub',
    supportsVersion2Monthly: true,
    evaluateTranche: documents => ({
      contractId: 'future-v2-stub',
      supportsVersion2Monthly: true,
      evaluationDate: null,
      documents: [...documents.values()].map(doc => ({
        id: doc.id,
        type: doc.type,
        publicationIntent: 'published',
        preparedValid: true,
        currentlyReleased: 'not-evaluated',
      })),
      importReady: false,
    }),
  }
  const result = await planImport(dir, {}, { deliveryAdapter: futureStubAdapter })
  assert.equal(result.packageValidation, 'passed')
  assert.equal(result.deliveryContract, 'future-v2-stub')
  assert.equal(result.importReady, false)
})

async function buildV2Tranche(
  t: TestContext,
  override?: {
    month?: Record<string, unknown>
    challenge1?: Record<string, unknown>
    challenge2?: Record<string, unknown>
    withdrawnChallenge?: Record<string, unknown>
    news?: Record<string, unknown>
    extraRecords?: Record<string, unknown>[]
    extraManifestDocs?: Array<{
      id: string
      type: 'challengeSeries' | 'challenge' | 'monthlyPublication' | 'scriptureCard' | 'newsArticle'
      intendedMonth: string | null
      slotDates: string[]
      references: string[]
    }>
    draftMode?: boolean
    manifestOverrides?: Record<string, unknown>
  },
) {
  const dir = await mkdtemp(join(tmpdir(), 'quartz-v2-delivery-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const prefix = override?.draftMode ? 'drafts.' : ''
  const monthId = `${prefix}month-2026-12`
  const ch1Id = `${prefix}qa-v2-ch-01`
  const ch2Id = `${prefix}qa-v2-ch-15`
  const chWithdrawnId = `${prefix}qa-v2-ch-20`
  const newsId = `${prefix}news-preview-2026-12`

  const makeV2Challenge = (id: string, slugVal: string, extra?: Record<string, unknown>) => ({
    _id: id,
    _type: 'challenge',
    title: `Synthetic v2 Challenge ${slugVal}`,
    slug: slug(slugVal),
    challengeType: 'teaching',
    releasePolicy: 'monthly',
    primaryScripture: {
      _type: 'scriptureReference',
      reference: 'Psalm 19:1',
      translation: 'Not configured',
      textStatus: 'referenceOnly',
      practiceStatus: 'notConfigured',
    },
    screens: [{
      _key: 'screen-1',
      _type: 'challengeScreen',
      blocks: [{ _key: 'stmt-1', _type: 'statementBlock', text: 'Synthetic v2 teaching.', label: 'Synthetic QA' }],
    }],
    ...extra,
  })

  const records: Record<string, unknown>[] = [
    {
      _id: newsId,
      _type: 'newsArticle',
      title: 'Synthetic v2 preview news',
      slug: slug('qa-v2-preview-news'),
      summary: 'Synthetic v2 preview summary.',
      category: 'monthlyPreview',
      publishOnDate: '2026-11-20',
      body: [{
        _key: 'p1',
        _type: 'block',
        style: 'normal',
        markDefs: [],
        children: [{ _key: 's1', _type: 'span', text: 'Synthetic v2 preview body.', marks: [] }],
      }],
      coverImage: { _type: 'image', asset: ref(assetId), alt: 'Synthetic cover pixel' },
      relatedMonth: ref('month-2026-12'),
      ...override?.news,
    },
    makeV2Challenge(ch1Id, 'qa-v2-ch-01', override?.challenge1),
    makeV2Challenge(ch2Id, 'qa-v2-ch-15', override?.challenge2),
    makeV2Challenge(chWithdrawnId, 'qa-v2-ch-20', { withdrawn: true, ...override?.withdrawnChallenge }),
    {
      _id: monthId,
      _type: 'monthlyPublication',
      yearMonth: '2026-12',
      year: 2026,
      month: 12,
      title: 'Synthetic v2 December 2026',
      releaseContractVersion: 2,
      previewAvailableAt: '2026-11-20T12:00:00Z',
      availableAt: '2026-12-01T05:00:00Z',
      publicationStatus: 'scheduled',
      previewNews: ref('news-preview-2026-12'),
      introduction: {
        _type: 'monthlyIntroduction',
        previewScreens: [{
          _key: 'preview-1',
          _type: 'introductionScreen',
          heading: 'Synthetic Preview',
          blocks: [{ _key: 'p-stmt', _type: 'statementBlock', text: 'Synthetic preview intro.' }],
        }],
        welcomeScreen: {
          _key: 'welcome-1',
          _type: 'introductionScreen',
          heading: 'Synthetic Welcome',
          blocks: [{ _key: 'w-stmt', _type: 'statementBlock', text: 'Synthetic welcome intro.' }],
        },
      },
      slots: [
        {
          _key: 'day-01',
          _type: 'monthlyCalendarSlot',
          date: '2026-12-01',
          dayOfMonth: 1,
          slotStatus: 'scheduled',
          challenge: ref('qa-v2-ch-01'),
        },
        {
          _key: 'day-02',
          _type: 'monthlyCalendarSlot',
          date: '2026-12-02',
          dayOfMonth: 2,
          slotStatus: 'break',
        },
        {
          _key: 'day-15',
          _type: 'monthlyCalendarSlot',
          date: '2026-12-15',
          dayOfMonth: 15,
          slotStatus: 'scheduled',
          challenge: ref('qa-v2-ch-15'),
          availableAt: '2026-12-15T05:00:00Z',
        },
        {
          _key: 'day-20',
          _type: 'monthlyCalendarSlot',
          date: '2026-12-20',
          dayOfMonth: 20,
          slotStatus: 'withdrawn',
          challenge: ref('qa-v2-ch-20'),
          withdrawalReason: 'Synthetic editorial withdrawal',
        },
      ],
      ...override?.month,
    },
    ...(override?.extraRecords ?? []),
  ]

  const manifestDocs = [
    { id: newsId, type: 'newsArticle' as const, intendedMonth: '2026-12', slotDates: [], references: ['month-2026-12'] },
    { id: ch1Id, type: 'challenge' as const, intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [] },
    { id: ch2Id, type: 'challenge' as const, intendedMonth: '2026-12', slotDates: ['2026-12-15'], references: [] },
    { id: chWithdrawnId, type: 'challenge' as const, intendedMonth: '2026-12', slotDates: ['2026-12-20'], references: [] },
    {
      id: monthId,
      type: 'monthlyPublication' as const,
      intendedMonth: '2026-12',
      slotDates: ['2026-12-01', '2026-12-02', '2026-12-15', '2026-12-20'],
      references: ['qa-v2-ch-01', 'qa-v2-ch-15', 'qa-v2-ch-20', 'news-preview-2026-12'],
    },
    ...(override?.extraManifestDocs ?? []),
  ]

  const payloadBytes = Buffer.from(JSON.stringify(records))
  const manifest = {
    version: 2,
    target: { projectId: '80016lrq', dataset: 'staging' },
    packageId: 'quartz-v2-delivery-qa',
    provenance: { testOnly: true, source: 'Generated offline v2 delivery fixture' },
    payload: { path: 'payload.json', format: 'json', sha256: sha256(payloadBytes) },
    documents: manifestDocs,
    assets: [{
      id: assetId,
      path: 'pixel.png',
      sha256: sha256(png),
      rights: { attribution: 'Test fixture', basis: 'Synthetic pixel', scope: 'private-staging-test' },
    }],
    conflictPolicy: 'create-only',
    cleanup: { owner: 'test-operator', documentIds: manifestDocs.map(doc => doc.id), assets: 'retain' },
    ...override?.manifestOverrides,
  }

  await writeFile(join(dir, 'pixel.png'), png)
  await writeFile(join(dir, 'payload.json'), payloadBytes)
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return dir
}

test('v2 sparse month verifies intentional breaks, withdrawals, exact UTC preview/batch release boundaries, linked News, and zero phantom awards', async t => {
  const dir = await buildV2Tranche(t)

  // 1ms before previewAvailableAt -> everything embargoed
  const beforePreview = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-11-20', nowIso: '2026-11-20T11:59:59.999Z' },
  })
  assert.equal(beforePreview.packageValidation, 'passed', JSON.stringify(beforePreview.issues))
  if (beforePreview.packageValidation !== 'passed') return
  assert.equal(beforePreview.contractVersion, 2)
  assert.equal(beforePreview.deliveryContract, 'v2-monthly-delivery')
  assert.equal(beforePreview.importReady, false)
  assert.equal(beforePreview.sourceProof.status, 'not-required')
  assert.equal(beforePreview.sourceProof.held, false)
  const bpMap = new Map(beforePreview.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(bpMap.get('month-2026-12')?.currentlyReleased, false)
  assert.equal(bpMap.get('month-2026-12')?.releaseReason, 'embargoed')
  assert.equal(bpMap.get('news-preview-2026-12')?.currentlyReleased, false)
  assert.equal(bpMap.get('news-preview-2026-12')?.releaseReason, 'embargoed')
  assert.equal(bpMap.get('qa-v2-ch-01')?.currentlyReleased, false)

  // Exact previewAvailableAt -> month advancePreview and linked News released; Challenges still embargoed
  const atPreview = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-11-20', nowIso: '2026-11-20T12:00:00.000Z' },
  })
  assert.equal(atPreview.packageValidation, 'passed')
  if (atPreview.packageValidation !== 'passed') return
  const apMap = new Map(atPreview.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(apMap.get('month-2026-12')?.currentlyReleased, true)
  assert.equal(apMap.get('month-2026-12')?.releasePhase, 'advancePreview')
  assert.equal(apMap.get('month-2026-12')?.releaseContractVersion, 2)
  assert.equal(apMap.get('month-2026-12')?.awardSurfaceCount, 0)
  assert.equal(apMap.get('news-preview-2026-12')?.currentlyReleased, true)
  assert.equal(apMap.get('qa-v2-ch-01')?.currentlyReleased, false)
  assert.equal(apMap.get('qa-v2-ch-01')?.releaseReason, 'embargoed')

  // 1ms before month availableAt -> still advancePreview, batch 1 still embargoed
  const beforeMonth = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T04:59:59.999Z' },
  })
  assert.equal(beforeMonth.packageValidation, 'passed')
  if (beforeMonth.packageValidation !== 'passed') return
  const bmMap = new Map(beforeMonth.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(bmMap.get('month-2026-12')?.releasePhase, 'advancePreview')
  assert.equal(bmMap.get('qa-v2-ch-01')?.currentlyReleased, false)

  // Exact month availableAt -> active with batch 1 only (1 released slot), batch 2 embargoed, withdrawn suppressed, 0 phantom awards
  const atBatch1 = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T05:00:00.000Z' },
  })
  assert.equal(atBatch1.packageValidation, 'passed')
  if (atBatch1.packageValidation !== 'passed') return
  const b1Map = new Map(atBatch1.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(b1Map.get('month-2026-12')?.currentlyReleased, true)
  assert.equal(b1Map.get('month-2026-12')?.releasePhase, 'active')
  assert.equal(b1Map.get('month-2026-12')?.releasedSlotCount, 1)
  assert.equal(b1Map.get('month-2026-12')?.awardSurfaceCount, 0)
  assert.equal(b1Map.get('qa-v2-ch-01')?.currentlyReleased, true)
  assert.equal(b1Map.get('qa-v2-ch-15')?.currentlyReleased, false)
  assert.equal(b1Map.get('qa-v2-ch-15')?.releaseReason, 'embargoed')
  assert.equal(b1Map.get('qa-v2-ch-20')?.currentlyReleased, false)
  assert.equal(b1Map.get('qa-v2-ch-20')?.releaseReason, 'withdrawn')

  // 1ms before batch 2 -> batch 2 still embargoed
  const beforeBatch2 = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-15', nowIso: '2026-12-15T04:59:59.999Z' },
  })
  assert.equal(beforeBatch2.packageValidation, 'passed')
  if (beforeBatch2.packageValidation !== 'passed') return
  const bb2Map = new Map(beforeBatch2.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(bb2Map.get('qa-v2-ch-15')?.currentlyReleased, false)
  assert.equal(bb2Map.get('month-2026-12')?.releasedSlotCount, 1)

  // Exact batch 2 instant -> batch 2 released (2 released slots), still 0 phantom awards
  const atBatch2 = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-15', nowIso: '2026-12-15T05:00:00.000Z' },
  })
  assert.equal(atBatch2.packageValidation, 'passed')
  if (atBatch2.packageValidation !== 'passed') return
  const b2Map = new Map(atBatch2.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(b2Map.get('qa-v2-ch-15')?.currentlyReleased, true)
  assert.equal(b2Map.get('month-2026-12')?.releasedSlotCount, 2)
  assert.equal(b2Map.get('month-2026-12')?.awardSurfaceCount, 0)
})

test('v2 adapter maintains real legacy-v2 parity, denies standalone fallback on monthly-managed Challenges, and distinguishes draft/held preparation', async t => {
  const parityDir = await buildV2Tranche(t, {
    extraRecords: [
      {
        _id: 'qa-legacy-ch-01',
        _type: 'challenge',
        title: 'Synthetic Legacy Challenge',
        slug: slug('qa-legacy-ch-01'),
        challengeType: 'teaching',
        primaryScripture: {
          _type: 'scriptureReference',
          reference: 'Psalm 23:1',
          translation: 'Not configured',
          textStatus: 'referenceOnly',
          practiceStatus: 'notConfigured',
        },
        screens: [{
          _key: 'screen-1',
          _type: 'challengeScreen',
          blocks: [{ _key: 'stmt-1', _type: 'statementBlock', text: 'Synthetic legacy teaching.' }],
        }],
      },
      {
        _id: 'month-2026-11',
        _type: 'monthlyPublication',
        yearMonth: '2026-11',
        year: 2026,
        month: 11,
        title: 'Synthetic Legacy November 2026',
        publicationStatus: 'scheduled',
        slots: [{
          _key: 'day-01',
          _type: 'monthlyCalendarSlot',
          date: '2026-11-01',
          dayOfMonth: 1,
          slotStatus: 'scheduled',
          challenge: ref('qa-legacy-ch-01'),
        }],
      },
      {
        _id: 'qa-v2-unslotted-monthly',
        _type: 'challenge',
        title: 'Synthetic Unslotted Monthly Managed Challenge',
        slug: slug('qa-v2-unslotted-monthly'),
        challengeType: 'reflection',
        releasePolicy: 'monthly',
        primaryScripture: {
          _type: 'scriptureReference',
          reference: 'Psalm 19:1',
          translation: 'Not configured',
          textStatus: 'referenceOnly',
          practiceStatus: 'notConfigured',
        },
        screens: [{
          _key: 'screen-1',
          _type: 'challengeScreen',
          blocks: [{ _key: 'stmt-1', _type: 'statementBlock', text: 'Synthetic monthly-managed reflection.' }],
        }],
      },
      {
        _id: 'qa-legacy-standalone',
        _type: 'challenge',
        title: 'Synthetic Standalone Legacy Challenge',
        slug: slug('qa-legacy-standalone'),
        challengeType: 'discipline',
        releaseAt: '2026-12-01T05:00:00Z',
        primaryScripture: {
          _type: 'scriptureReference',
          reference: 'Psalm 19:1',
          translation: 'Not configured',
          textStatus: 'referenceOnly',
          practiceStatus: 'notConfigured',
        },
        screens: [{
          _key: 'screen-1',
          _type: 'challengeScreen',
          blocks: [{ _key: 'stmt-1', _type: 'statementBlock', text: 'Synthetic standalone teaching.' }],
        }],
      },
    ],
    extraManifestDocs: [
      { id: 'qa-legacy-ch-01', type: 'challenge', intendedMonth: '2026-11', slotDates: ['2026-11-01'], references: [] },
      { id: 'month-2026-11', type: 'monthlyPublication', intendedMonth: '2026-11', slotDates: ['2026-11-01'], references: ['qa-legacy-ch-01'] },
      { id: 'qa-v2-unslotted-monthly', type: 'challenge', intendedMonth: null, slotDates: [], references: [] },
      { id: 'qa-legacy-standalone', type: 'challenge', intendedMonth: null, slotDates: [], references: [] },
    ],
  })

  const parity = await planImport(parityDir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T05:00:00.000Z' },
  })
  assert.equal(parity.packageValidation, 'passed', JSON.stringify(parity.issues))
  if (parity.packageValidation !== 'passed') return
  const byId = new Map(parity.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(byId.get('qa-legacy-ch-01')?.currentlyReleased, true)
  assert.equal(byId.get('qa-v2-ch-01')?.currentlyReleased, true)
  assert.equal(byId.get('qa-legacy-standalone')?.currentlyReleased, true)
  // Unslotted monthly-managed Challenge never falls back to standalone release
  assert.equal(byId.get('qa-v2-unslotted-monthly')?.preparedValid, true)
  assert.equal(byId.get('qa-v2-unslotted-monthly')?.currentlyReleased, false)
  assert.equal(byId.get('qa-v2-unslotted-monthly')?.releaseReason, 'invalidCalendarAssignment')

  // Draft v2 tranche & held v2 month remain valid preparation but are not released
  const draftDir = await buildV2Tranche(t, { draftMode: true })
  const draftRes = await planImport(draftDir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T05:00:00.000Z' },
  })
  assert.equal(draftRes.packageValidation, 'passed', JSON.stringify(draftRes.issues))
  if (draftRes.packageValidation !== 'passed') return
  for (const doc of draftRes.deliveryAssessment.documents) {
    assert.equal(doc.publicationIntent, 'draft')
    assert.equal(doc.currentlyReleased, false)
  }

  const heldDir = await buildV2Tranche(t, { month: { publicationStatus: 'held' } })
  const heldRes = await planImport(heldDir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T05:00:00.000Z' },
  })
  assert.equal(heldRes.packageValidation, 'passed', JSON.stringify(heldRes.issues))
  if (heldRes.packageValidation !== 'passed') return
  const heldMap = new Map(heldRes.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(heldMap.get('month-2026-12')?.publicationIntent, 'held')
  assert.equal(heldMap.get('month-2026-12')?.currentlyReleased, false)
  assert.equal(heldMap.get('qa-v2-ch-01')?.currentlyReleased, false)
  assert.equal(heldMap.get('qa-v2-ch-01')?.releaseReason, 'embargoed')
})

test('denies explicit null/unknown/mixed markers, standalone fallback on monthly-managed Challenges, cross-month membership, phantom v2 awards, and legacy adapter on v2 package', async t => {
  // 1. Explicit null/unknown markers + standalone releaseAt on monthly-managed Challenge
  const badMarkersDir = await buildV2Tranche(t, {
    month: { releaseContractVersion: null },
    challenge1: { releasePolicy: 'monthly', releaseAt: '2026-12-01T05:00:00Z' },
    challenge2: { releasePolicy: null },
  })
  const badMarkers = await planImport(badMarkersDir)
  assert.equal(badMarkers.packageValidation, 'failed')
  assert.ok(badMarkers.issues.some(issue => issue.path.includes('releaseContractVersion') || issue.message.includes('mixed monthly release contract')))
  assert.ok(badMarkers.issues.some(issue => issue.path === 'documents[1].releaseAt'))
  assert.ok(badMarkers.issues.some(issue => issue.path === 'documents[2].releasePolicy'))

  // 2. Mixed legacy month carrying v2 break slot and availableAt
  const mixedMonthDir = await buildV2Tranche(t, {
    month: {
      releaseContractVersion: undefined,
      availableAt: '2026-12-01T05:00:00Z',
    },
  })
  const mixedMonth = await planImport(mixedMonthDir)
  assert.equal(mixedMonth.packageValidation, 'failed')
  assert.ok(mixedMonth.issues.some(issue => issue.message.includes('mixed monthly release contract')))

  // 3. Phantom v2 awards (discoveries / fullMonthCard) + break slot carrying challenge
  const phantomDir = await buildV2Tranche(t, {
    month: {
      discoveries: [{
        _key: 'disc-1',
        _type: 'monthlyDiscovery',
        discoverySlug: 'qa-phantom-disc',
        title: 'Phantom discovery',
        qualifyingChallenges: [ref('qa-v2-ch-01')],
      }],
      fullMonthCard: { title: 'Phantom full month card' },
    },
  })
  const phantom = await planImport(phantomDir)
  assert.equal(phantom.packageValidation, 'failed')
  assert.ok(phantom.issues.some(issue => issue.path === 'documents[4].discoveries'))
  assert.ok(phantom.issues.some(issue => issue.path === 'documents[4].fullMonthCard'))

  // 4. Cross-month membership (qa-v2-ch-01 assigned to both 2026-11 and 2026-12)
  const crossMonthDir = await buildV2Tranche(t, {
    extraRecords: [{
      _id: 'month-2026-11',
      _type: 'monthlyPublication',
      yearMonth: '2026-11',
      year: 2026,
      month: 11,
      title: 'Synthetic Cross Month November 2026',
      releaseContractVersion: 2,
      availableAt: '2026-11-01T05:00:00Z',
      publicationStatus: 'scheduled',
      slots: [{
        _key: 'day-01',
        _type: 'monthlyCalendarSlot',
        date: '2026-11-01',
        dayOfMonth: 1,
        slotStatus: 'scheduled',
        challenge: ref('qa-v2-ch-01'),
      }],
    }],
    extraManifestDocs: [{
      id: 'month-2026-11',
      type: 'monthlyPublication',
      intendedMonth: '2026-11',
      slotDates: ['2026-11-01'],
      references: ['qa-v2-ch-01'],
    }],
  })
  const crossMonth = await planImport(crossMonthDir)
  assert.equal(crossMonth.packageValidation, 'failed')
  assert.ok(crossMonth.issues.some(issue => issue.path === 'manifest.documents[1].slotDates'))

  // 5. Legacy-v1 adapter rejected for a version 2 package
  const validV2Dir = await buildV2Tranche(t)
  const wrongAdapter = await planImport(validV2Dir, {}, { deliveryAdapter: legacyDeliveryAdapter })
  assert.equal(wrongAdapter.packageValidation, 'failed')
  assert.ok(wrongAdapter.issues.some(issue => issue.path === 'deliveryAdapter'))
})
