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
      'v2-month-and-delivery-contract (#515)',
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
