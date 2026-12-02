import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import type { DeliveryContractAdapter } from '../../scripts/contentImport/deliveryAdapter.ts'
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
