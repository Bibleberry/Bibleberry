import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { planImport } from '../../scripts/contentImport/plan.ts'
import { sha256 } from '../../scripts/contentImport/packageFiles.ts'
import { computePlanDigest } from '../../scripts/contentImport/serviceLifecycle.ts'
import { PINNED_WEBP_SOURCE_METADATA } from '../../scripts/contentImport/sourceProof.ts'
import type { ScriptureSourceProofVerifier } from '../../scripts/contentImport/sourceProof.ts'

// One 8-bit grayscale pixel generated with Python's zlib and chunk CRCs.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==', 'base64')
const pngAssetId = (bytes: Buffer) => `image-${createHash('sha1').update(bytes).digest('hex')}-1x1-png`
const reference = (_ref: string) => ({ _type: 'reference', _ref, _weak: true })
const slug = (current: string) => ({ _type: 'slug', current })
const publication = 'month-2026-12'
const challenge = 'qa-quartz-challenge'
const news = 'news-preview-2026-12'

async function makePackage(t: TestContext, format = 'json', assetBytes = png) {
  const dir = await mkdtemp(join(tmpdir(), 'quartz-plan-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const assetId = pngAssetId(assetBytes)
  const records = [
    {
      _id: news, _type: 'newsArticle', title: 'Synthetic QA preview', slug: slug('qa-quartz-preview'),
      summary: 'Generated test material.', category: 'monthlyPreview', publishOnDate: '2026-11-28',
      body: [{
        _key: 'paragraph', _type: 'block', style: 'normal', markDefs: [],
        children: [{ _key: 'span', _type: 'span', text: 'Synthetic check.', marks: [] }],
      }],
      coverImage: { _type: 'image', asset: reference(assetId), alt: 'Single pixel' },
      relatedMonth: reference(publication),
    },
    {
      _id: challenge, _type: 'challenge', title: 'Synthetic QA Challenge', slug: slug(challenge),
      challengeType: 'teaching',
      primaryScripture: {
        _type: 'scriptureReference', reference: 'Psalm 19:1', translation: 'Not configured',
        textStatus: 'referenceOnly', practiceStatus: 'notConfigured',
      },
      screens: [{
        _key: 'intro', _type: 'challengeScreen',
        blocks: [{ _key: 'quote', _type: 'statementBlock', text: 'Synthetic check.', label: 'Synthetic QA' }],
      }],
    },
    {
      _id: publication, _type: 'monthlyPublication', yearMonth: '2026-12', title: 'Synthetic QA Month',
      publicationStatus: 'scheduled',
      previewNews: reference(news),
      slots: [{
        _key: 'day-one', _type: 'monthlyCalendarSlot', date: '2026-12-01', dayOfMonth: 1,
        slotStatus: 'scheduled', challenge: reference(challenge),
      }],
    },
  ]
  const manifest = {
    version: 1,
    target: { projectId: '80016lrq', dataset: 'staging' },
    packageId: 'quartz-qa',
    provenance: { testOnly: true, source: 'Generated offline test fixture' },
    payload: { path: 'content.data', format, sha256: '' },
    documents: [
      { id: news, type: 'newsArticle', intendedMonth: '2026-12', slotDates: [], references: [publication] },
      { id: challenge, type: 'challenge', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [] },
      { id: publication, type: 'monthlyPublication', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [challenge, news] },
    ],
    assets: [{
      id: assetId, path: 'pixel.png', sha256: sha256(assetBytes),
      rights: { attribution: 'Test fixture', basis: 'Synthetic pixel for tests', scope: 'private-staging-test' },
    }],
    conflictPolicy: 'create-only',
    cleanup: { owner: 'test-operator', documentIds: [news, challenge, publication], assets: 'retain' },
  }
  await writeFile(join(dir, 'pixel.png'), assetBytes)
  async function write() {
    const bytes = Buffer.from(format === 'ndjson'
      ? records.map(record => JSON.stringify(record)).join('\r\n')
      : JSON.stringify(records))
    manifest.payload.sha256 = sha256(bytes)
    await writeFile(join(dir, manifest.payload.path), bytes)
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  }
  await write()
  return { dir, records, manifest, write }
}

test('plans one closed, source-independent tranche reproducibly as JSON and NDJSON', async t => {
  for (const format of ['json', 'ndjson']) {
    const { dir } = await makePackage(t, format)
    const first = await planImport(dir)
    assert.equal(first.packageValidation, 'passed', JSON.stringify(first.issues))
    if (first.packageValidation !== 'passed') return
    assert.deepEqual(await planImport(dir), first)
    assert.equal(first.importReady, false)
    assert.equal(first.servicePreflight, 'not-run')
    assert.equal(first.delivery, 'not-run')
    assert.equal(first.deliveryContract, 'legacy-v1')
    assert.ok(first.pendingLiveInterface.includes('SanityRawStagingTransport'))
    assert.deepEqual(first.pendingValidation, [
      'pinned-WEBP (#514)',
      'asset-legal-rights-and-pixel-decoding',
      'live-staging-authorization-and-service-adapter',
    ])
    assert.equal(first.deliveryAssessment.evaluationDate, null)
    assert.ok(first.deliveryAssessment.documents.every(entry => entry.preparedValid && entry.currentlyReleased === 'not-evaluated'))
    assert.deepEqual(first.plan.documents.map(entry => entry.id), [publication, news, challenge])
    assert.deepEqual(first.plan.documents[1].assets, [pngAssetId(png)])
    assert.deepEqual(first.plan.documents[2].conflictIds, [challenge, `drafts.${challenge}`])
    assert.equal(first.plan.cleanup.assets, 'retain')
    assert.ok(!JSON.stringify(first).includes('Generated test material.'))
  }
})

test('reports malformed News, duplicate keys, wrong reference type and inaccurate ownership by path', async t => {
  const { dir, records, manifest, write } = await makePackage(t)
  records[0].body = []
  records[0].relatedMonth = reference(challenge)
  records[1].screens![0].blocks.push({ ...records[1].screens![0].blocks[0] })
  records[2].slots![0].dayOfMonth = 2
  manifest.cleanup.documentIds.pop()
  await write()
  const result = await planImport(dir)
  assert.equal(result.packageValidation, 'failed')
  assert.ok(!('plan' in result))
  const paths = result.issues.map(issue => issue.path)
  for (const path of [
    'documents[0].body', 'documents[0].relatedMonth._ref', 'documents[1].screens[0].blocks[1]._key',
    'documents[2].slots[0].date', 'manifest.cleanup.documentIds', 'manifest.documents[0].references',
  ]) assert.ok(paths.includes(path), path)
})

test('rejects reserved identities and draft/published pairs, including weak dangling references', async t => {
  const { dir, records, manifest, write } = await makePackage(t)
  records.push({ ...records[1], _id: `drafts.${challenge}` })
  records[0].relatedMonth = reference('month-2027-01')
  records[1].slug = slug('r05-3b-challenge-a-released')
  manifest.documents[1].intendedMonth = '2027-01'
  await write()
  const result = await planImport(dir)
  assert.equal(result.packageValidation, 'failed')
  assert.ok(result.issues.some(issue => issue.message.includes('draft/published pair')))
  assert.ok(result.issues.some(issue => issue.path === 'documents[0].relatedMonth._ref' && issue.message.includes('does not resolve')))
  assert.ok(result.issues.some(issue => issue.path === 'documents[1].slug.current' && issue.message.includes('reserved')))
  assert.ok(result.issues.some(issue => issue.path === 'manifest.documents[1].intendedMonth'))
})

test('checks payload and asset digests, asset identity and inventory rights independently', async t => {
  const { dir, manifest, records, write } = await makePackage(t)
  await writeFile(join(dir, 'content.data'), '[]')
  assert.equal((await planImport(dir)).issues[0].path, 'manifest.payload.sha256')
  manifest.assets[0].sha256 = '0'.repeat(64)
  manifest.assets[0].id = `image-${'0'.repeat(40)}-1x1-png`
  records[0].coverImage!.asset = reference(manifest.assets[0].id)
  await write()
  const result = await planImport(dir)
  assert.deepEqual(result.issues.map(issue => issue.path), ['manifest.assets[0].sha256', 'manifest.assets[0].id'])
  manifest.assets[0].rights.basis = ' '
  await write()
  assert.equal((await planImport(dir)).issues[0].path, 'manifest.assets[0].rights.basis')
})

const idatOffset = 33
const iendOffset = png.length - 12
const badCrc = Buffer.from(png)
badCrc[iendOffset - 1] ^= 1
const badLength = Buffer.from(png)
badLength.writeUInt32BE(0x7fffffff, idatOffset)
const noIdat = Buffer.concat([png.subarray(0, idatOffset), png.subarray(iendOffset)])
const secondHeader = Buffer.concat([png.subarray(0, idatOffset), png.subarray(8)])
const trailingBytes = Buffer.concat([png, Buffer.from([0])])
const splitIdat = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAABElEQVR4nGP4TRdsqgAAAAZJREFUDwABAQEAYcWXBgAAAABJRU5ErkJggg==', 'base64')
const textChunk = Buffer.from('0000001274455874436f6d6d656e74007465737420706978656c62cd8ba6', 'hex')
const separatedIdat = Buffer.concat([splitIdat.subarray(0, 49), textChunk, splitIdat.subarray(49)])

test('accepts consecutive IDAT chunks', async t => {
  const { dir } = await makePackage(t, 'json', splitIdat)
  const result = await planImport(dir)
  assert.equal(result.packageValidation, 'passed', JSON.stringify(result.issues))
})

for (const [name, bytes] of Object.entries({
  'an incorrect IDAT CRC': badCrc,
  'an IDAT length beyond the file': badLength,
  'missing IDAT': noIdat,
  'a second IHDR': secondHeader,
  'nonconsecutive IDAT chunks': separatedIdat,
  'trailing bytes after IEND': trailingBytes,
})) {
  test(`rejects PNG framing for ${name} with matching digest, ID and document reference`, async t => {
    const { dir } = await makePackage(t, 'json', bytes)
    const result = await planImport(dir)
    assert.equal(result.packageValidation, 'failed')
    assert.equal(result.importReady, false)
    assert.ok(!('plan' in result))
    assert.deepEqual(result.issues, [{ path: 'manifest.assets[0].path', message: 'invalid PNG chunk framing' }])
  })
}

test('fails closed on production or unsupported action without echoing supplied values', async t => {
  const { dir, manifest, write } = await makePackage(t)
  assert.equal((await planImport(dir, { SANITY_DATASET: 'production' })).issues[0].path, 'target')
  manifest.target.dataset = 'production'
  await write()
  assert.equal((await planImport(dir)).issues[0].path, 'manifest.target.dataset')

  const run = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/contentImport/cli.ts', '--apply', dir], { encoding: 'utf8' })
  assert.equal(run.status, 2)
  assert.doesNotMatch(run.stderr, new RegExp(dir))
  assert.equal(run.stdout, '')
})

test('the CLI emits the same result by default and with explicit dry-run', async t => {
  const { dir } = await makePackage(t)
  const base = ['--experimental-strip-types', 'scripts/contentImport/cli.ts']
  const env = { ...process.env, SANITY_PROJECT_ID: '80016lrq', SANITY_DATASET: 'staging', SANITY_WRITE_TOKEN: 'sentinel-do-not-print' }
  const run = spawnSync(process.execPath, [...base, dir], { env, encoding: 'utf8' })
  const dryRun = spawnSync(process.execPath, [...base, '--dry-run', dir], { env, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(dryRun.status, 0, dryRun.stderr)
  assert.equal(run.stdout, dryRun.stdout)
  assert.deepEqual(JSON.parse(run.stdout), await planImport(dir))
  assert.doesNotMatch(run.stdout + run.stderr, /sentinel-do-not-print/)
})

async function makeV2EmbeddedWebpPackage(
  t: TestContext,
  override?: {
    manifestScriptureSource?: unknown
    challengeScripture?: Record<string, unknown>
    cardCitation?: Record<string, unknown>
    includeScriptureSource?: boolean
  },
) {
  const dir = await mkdtemp(join(tmpdir(), 'quartz-v2-webp-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const assetId = pngAssetId(png)
  const cardId = 'card-qa-webp-card'
  const records = [
    {
      _id: challenge,
      _type: 'challenge',
      title: 'Synthetic v2 WEBP Challenge',
      slug: slug(challenge),
      challengeType: 'teaching',
      releasePolicy: 'monthly',
      primaryScripture: {
        _type: 'scriptureReference',
        reference: 'Psalm 19:1',
        translation: 'WEBP',
        textStatus: 'provided',
        passage: 'Synthetic placeholder passage awaiting canonical #514 verifier.',
        usageRightsConfirmed: true,
        practiceStatus: 'notConfigured',
        ...override?.challengeScripture,
      },
      screens: [{
        _key: 'intro',
        _type: 'challengeScreen',
        blocks: [{ _key: 'quote', _type: 'statementBlock', text: 'Synthetic check.', label: 'Synthetic QA' }],
      }],
    },
    {
      _id: cardId,
      _type: 'scriptureCard',
      title: 'Synthetic WEBP Card',
      slug: slug('qa-webp-card'),
      artwork: { _type: 'image', asset: reference(assetId) },
      assetRevision: 'v1',
      illustrationAlt: 'Synthetic geometric placeholder illustration',
      accessibleTranscription: 'Psalm 19:1 synthetic transcription awaiting canonical #514 verifier.',
      scriptureCitation: {
        book: 'Psalms',
        reference: 'Psalm 19:1',
        translation: 'WEBP',
        usageRightsConfirmed: true,
        ...override?.cardCitation,
      },
      rightsAndAttribution: {
        attribution: 'Synthetic QA',
        rightsStatus: 'Test fixture',
        usageRightsConfirmed: true,
      },
      cardCategory: 'monthlyThematic',
      plannedYearMonth: '2026-12',
      publicationStatus: 'released',
    },
    {
      _id: publication,
      _type: 'monthlyPublication',
      yearMonth: '2026-12',
      year: 2026,
      month: 12,
      title: 'Synthetic v2 WEBP Month',
      releaseContractVersion: 2,
      availableAt: '2026-12-01T05:00:00Z',
      publicationStatus: 'scheduled',
      introduction: {
        _type: 'monthlyIntroduction',
        previewScreens: [{
          _key: 'preview-1',
          _type: 'introductionScreen',
          blocks: [{ _key: 'p-stmt', _type: 'statementBlock', text: 'Synthetic preview.' }],
        }],
        welcomeScreen: {
          _key: 'welcome-1',
          _type: 'introductionScreen',
          blocks: [{ _key: 'w-stmt', _type: 'statementBlock', text: 'Synthetic welcome.' }],
        },
      },
      slots: [{
        _key: 'day-01',
        _type: 'monthlyCalendarSlot',
        date: '2026-12-01',
        dayOfMonth: 1,
        slotStatus: 'scheduled',
        challenge: reference(challenge),
      }],
    },
  ]

  const payloadBytes = Buffer.from(JSON.stringify(records))
  const manifest: Record<string, unknown> = {
    version: 2,
    target: { projectId: '80016lrq', dataset: 'staging' },
    packageId: 'quartz-v2-webp-qa',
    provenance: { testOnly: true, source: 'Generated offline v2 WEBP fixture' },
    payload: { path: 'payload.json', format: 'json', sha256: sha256(payloadBytes) },
    documents: [
      { id: challenge, type: 'challenge', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [] },
      { id: cardId, type: 'scriptureCard', intendedMonth: '2026-12', slotDates: [], references: [] },
      { id: publication, type: 'monthlyPublication', intendedMonth: '2026-12', slotDates: ['2026-12-01'], references: [challenge] },
    ],
    assets: [{
      id: assetId,
      path: 'pixel.png',
      sha256: sha256(png),
      rights: { attribution: 'Test fixture', basis: 'Synthetic pixel', scope: 'private-staging-test' },
    }],
    conflictPolicy: 'create-only',
    cleanup: { owner: 'test-operator', documentIds: [challenge, cardId, publication], assets: 'retain' },
  }
  if (override?.includeScriptureSource !== false) {
    manifest.scriptureSource = override?.manifestScriptureSource ?? {
      translation: 'WEBP',
      editionId: 'engwebp',
      artifactFormat: 'usfm-zip',
      artifactSha256: PINNED_WEBP_SOURCE_METADATA.artifacts['usfm-zip'].sha256,
      sourceDate: PINNED_WEBP_SOURCE_METADATA.sourceDate,
    }
  }

  await writeFile(join(dir, 'pixel.png'), png)
  await writeFile(join(dir, 'payload.json'), payloadBytes)
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return { dir, records, manifest }
}

test('embedded WEBP/Card v2 inputs stay held pending #514 canonical verifier and never pass from label, hash, or test-double alone', async t => {
  const { dir } = await makeV2EmbeddedWebpPackage(t)

  // 1. Without verifier -> held & pending, delivery holds embedded WEBP docs
  const withoutVerifier = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T05:00:00Z' },
  })
  assert.equal(withoutVerifier.packageValidation, 'passed', JSON.stringify(withoutVerifier.issues))
  if (withoutVerifier.packageValidation !== 'passed') return
  assert.equal(withoutVerifier.sourceProof.status, 'pending-canonical-verifier')
  assert.equal(withoutVerifier.sourceProof.pinnedTextValidation, 'pending')
  assert.equal(withoutVerifier.sourceProof.held, true)
  assert.equal(withoutVerifier.sourceProof.canonicalVerifierAvailable, false)
  assert.equal(withoutVerifier.sourceProof.embeddedWebpItemCount, 2)
  assert.equal(withoutVerifier.importReady, false)
  const byId = new Map(withoutVerifier.deliveryAssessment.documents.map(doc => [doc.id, doc]))
  assert.equal(byId.get(challenge)?.currentlyReleased, false)
  assert.equal(byId.get(challenge)?.releaseReason, 'pendingSourceProof')
  assert.equal(byId.get('card-qa-webp-card')?.currentlyReleased, false)
  assert.equal(byId.get('card-qa-webp-card')?.releaseReason, 'pendingSourceProof')
  assert.equal(byId.get(publication)?.currentlyReleased, false)
  assert.equal(byId.get(publication)?.releaseReason, 'pendingSourceProof')

  // 2. Test-double returning 'verified' CANNOT certify pinned text validation passed
  let observedCount = 0
  const approvingDouble: ScriptureSourceProofVerifier = {
    verifierId: 'test-double-approver',
    authority: 'test-double',
    editionId: 'engwebp',
    pinnedArtifactSha256: PINNED_WEBP_SOURCE_METADATA.artifacts['usfm-zip'].sha256,
    verifyEmbeddedScripture({ items }) {
      observedCount = items.length
      return items.map(item => ({ documentId: item.documentId, path: item.path, status: 'verified' }))
    },
  }
  const withDouble = await planImport(dir, {}, {
    evaluationClock: { authorizedLocalDate: '2026-12-01', nowIso: '2026-12-01T05:00:00Z' },
    sourceProofVerifier: approvingDouble,
  })
  assert.equal(observedCount, 2)
  assert.equal(withDouble.packageValidation, 'passed')
  if (withDouble.packageValidation !== 'passed') return
  assert.equal(withDouble.sourceProof.status, 'pending-canonical-verifier')
  assert.equal(withDouble.sourceProof.pinnedTextValidation, 'pending')
  assert.equal(withDouble.sourceProof.held, true)
  assert.ok(withDouble.sourceProof.holdReasons.some(reason => reason.includes('test-double-cannot-certify-pinned-webp')))

  // Plan digest binds source-proof state (verifierId differs -> digest differs)
  assert.notEqual(computePlanDigest(withoutVerifier), computePlanDigest(withDouble))

  // 3. Verifier reporting mismatch fails package validation by path
  const mismatchDouble: ScriptureSourceProofVerifier = {
    verifierId: 'test-double-mismatch',
    authority: 'test-double',
    editionId: 'engwebp',
    pinnedArtifactSha256: PINNED_WEBP_SOURCE_METADATA.artifacts['usfm-zip'].sha256,
    verifyEmbeddedScripture({ items }) {
      return items.map((item, idx) => ({
        documentId: item.documentId,
        path: item.path,
        status: idx === 0 ? 'mismatch' : 'verified',
        reason: idx === 0 ? 'verbatim text mismatch against pinned engwebp' : undefined,
      }))
    },
  }
  const mismatch = await planImport(dir, {}, { sourceProofVerifier: mismatchDouble })
  assert.equal(mismatch.packageValidation, 'failed')
  assert.ok(mismatch.issues.some(issue => issue.message.includes('verbatim text mismatch')))
})

test('rejects missing/wrong engwebp source pin, non-WEBP embedded text, and dishonest WEBP Card rights in v2', async t => {
  // Missing scriptureSource manifest pin
  const missingPin = await makeV2EmbeddedWebpPackage(t, { includeScriptureSource: false })
  const resMissing = await planImport(missingPin.dir)
  assert.equal(resMissing.packageValidation, 'failed')
  assert.ok(resMissing.issues.some(issue => issue.path === 'manifest.scriptureSource'))

  // Wrong artifact digest pin
  const wrongDigest = await makeV2EmbeddedWebpPackage(t, {
    manifestScriptureSource: {
      translation: 'WEBP',
      editionId: 'engwebp',
      artifactFormat: 'usfm-zip',
      artifactSha256: '0'.repeat(64),
    },
  })
  const resDigest = await planImport(wrongDigest.dir)
  assert.equal(resDigest.packageValidation, 'failed')
  assert.ok(resDigest.issues.some(issue => issue.path === 'manifest.scriptureSource.artifactSha256'))

  // Wrong edition (eng-web Yahweh edition)
  const wrongEdition = await makeV2EmbeddedWebpPackage(t, {
    manifestScriptureSource: {
      translation: 'WEBP',
      editionId: 'eng-web',
      artifactFormat: 'usfm-zip',
      artifactSha256: PINNED_WEBP_SOURCE_METADATA.artifacts['usfm-zip'].sha256,
    },
  })
  const resEdition = await planImport(wrongEdition.dir)
  assert.equal(resEdition.packageValidation, 'failed')

  // Non-WEBP embedded text and WEBP card with usageRightsConfirmed: false
  const badRights = await makeV2EmbeddedWebpPackage(t, {
    challengeScripture: { translation: 'ESV' },
    cardCitation: { usageRightsConfirmed: false },
  })
  const resRights = await planImport(badRights.dir)
  assert.equal(resRights.packageValidation, 'failed')
  assert.ok(resRights.issues.some(issue => issue.path.startsWith('documents[0].primaryScripture')))
  assert.ok(resRights.issues.some(issue => issue.path.startsWith('documents[1].scriptureCitation')))
})

test('plan digest binds both versioned delivery adapter and source-proof state', async t => {
  const { dir } = await makePackage(t)
  const legacyPlan = await planImport(dir)
  assert.equal(legacyPlan.packageValidation, 'passed')
  if (legacyPlan.packageValidation !== 'passed') return

  const customAdapterPlan = await planImport(dir, {}, {
    deliveryAdapter: {
      contractId: 'custom-v2-adapter-id',
      supportsVersion2Monthly: true,
      evaluateTranche: documents => ({
        contractId: 'custom-v2-adapter-id',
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
    },
  })
  assert.equal(customAdapterPlan.packageValidation, 'passed')
  if (customAdapterPlan.packageValidation !== 'passed') return

  assert.notEqual(computePlanDigest(legacyPlan), computePlanDigest(customAdapterPlan))
  assert.equal(legacyPlan.plan.deliveryContract, 'legacy-v1')
  assert.equal(customAdapterPlan.plan.deliveryContract, 'custom-v2-adapter-id')
  assert.equal(legacyPlan.plan.sourceProof.status, 'not-required')
})
