import assert from 'node:assert/strict'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { loadPackage } from '../../scripts/contentImport/package.ts'
import { challengeId, makeChallenge, makeDocuments, makeFoundation, makeMonth, writePackage } from './fixturePackage.ts'

async function load(documents: unknown[], manifest?: Record<string, unknown>) {
  const dir = await writePackage(documents, manifest)
  try {
    return await loadPackage(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function messages(result: Awaited<ReturnType<typeof loadPackage>>): string[] {
  return result.ok ? [] : result.issues.map(issue => `${issue.path}: ${issue.message}`)
}

test('a sparse version 2 month with embedded WEBP passages, a break and a cover image is a valid package', async () => {
  const result = await load(makeDocuments())
  assert.equal(result.ok, true, messages(result).join('\n'))
  if (!result.ok) return
  assert.equal(result.package.documents.length, 28)
  assert.equal(result.package.assets.size, 1)
  assert.match(result.package.digest, /^[0-9a-f]{64}$/)
  assert.deepEqual(result.warnings, [])
})

test('an evergreen Foundation Reading is a valid package without a monthly assignment', async () => {
  const result = await load([makeFoundation()])
  assert.equal(result.ok, true, messages(result).join('\n'))
  if (!result.ok) return
  assert.equal(result.package.documents[0].type, 'foundationReading')
})

test('the package digest covers document and asset bytes', async () => {
  const first = await load(makeDocuments())
  const changed = makeDocuments()
  ;(changed[1] as Record<string, unknown>).title = 'Changed title'
  const second = await load(changed)
  assert.ok(first.ok && second.ok)
  if (first.ok && second.ok) assert.notEqual(first.package.digest, second.package.digest)
})

test('retired approval and rights markers are removed with a warning, artwork rights are kept', async () => {
  const challenge = makeChallenge(1)
  ;(challenge.primaryScripture as Record<string, unknown>).usageRightsConfirmed = false
  ;((challenge.screens as Record<string, unknown>[])[0].blocks as Record<string, unknown>[])[0].reviewStatus = 'approved'
  const documents = makeDocuments()
  documents[1] = challenge
  const result = await load(documents)
  assert.equal(result.ok, true, messages(result).join('\n'))
  if (!result.ok) return
  assert.equal(result.warnings.length, 2)
  const stored = result.package.documents.find(document => document.id === challengeId(1))!
  assert.equal(Object.hasOwn(stored.raw.primaryScripture as object, 'usageRightsConfirmed'), false)
})

test('typos, malformed Scripture and unsupported blocks are reported with their location', async () => {
  const documents = makeDocuments()
  documents[1] = { ...makeChallenge(1), primaryScriptue: {} }
  documents[2] = makeChallenge(2, {
    primaryScripture: { reference: 'Psalm 1:1', translation: 'WEBP', textStatus: 'referenceOnly', passage: 'text', practiceStatus: 'notConfigured' },
  })
  documents[3] = makeChallenge(3, {
    screens: [{ _key: 's', _type: 'challengeScreen', blocks: [{ _key: 'x', _type: 'videoBlock' }] }],
  })
  const found = messages(await load(documents)).join('\n')
  assert.match(found, /documents\.ndjson\[1\]: unknown field\(s\): primaryScriptue/)
  assert.match(found, /documents\.ndjson\[2\]\.primaryScripture: provided text needs a passage/)
  assert.match(found, /documents\.ndjson\[3\]\.screens\[0\]\.blocks\[0\]\._type: unsupported block type/)
})

test('calendar, identity and reference integrity are checked across the package', async () => {
  const month = makeMonth()
  const slots = month.slots as Record<string, unknown>[]
  slots[1] = { ...slots[1], challenge: { _type: 'reference', _ref: challengeId(1) } }
  slots[2] = { ...slots[2], date: '2098-06-03' }
  const documents = makeDocuments().filter(document => (document as { _type: string })._type !== 'monthlyPublication')
  documents.push(month)
  documents.push({ ...makeChallenge(30), slug: { _type: 'slug', current: 'gh-test-2098-05-01' } })
  documents.push({ ...makeChallenge(31), _id: 'drifting-comet-2027-01-01', slug: { _type: 'slug', current: 'unique-31' } })
  const found = messages(await load(documents)).join('\n')
  assert.match(found, /slots\[1\]\.challenge: Challenge is already assigned in month-2098-05 2098-05-01/)
  assert.match(found, /slots\[2\]\.date: slot date must fall in the month/)
  assert.match(found, /slug: slug already used by gh-test-2098-05-01/)
  assert.match(found, /identity is reserved for the January 2027 staging rehearsal/)
})

test('references outside the package are allowed offline and listed for the staging preflight', async () => {
  const documents = makeDocuments().filter(document => (document as { _id: string })._id !== 'gh-test-series-2098-05')
  const result = await load(documents)
  assert.equal(result.ok, true, messages(result).join('\n'))
  if (!result.ok) return
  assert.equal(result.package.externalReferences.length, 25)
  assert.equal(result.package.externalReferences[0].id, 'gh-test-series-2098-05')
})

test('the manifest needs a packageId, and assets must be images inside the package', async () => {
  assert.match(messages(await load(makeDocuments(), { description: 'x' })).join('\n'), /manifest\.packageId/)
  const dir = await writePackage()
  try {
    await writeFile(join(dir, 'assets', 'cover.png'), 'not an image')
    const result = await loadPackage(dir)
    assert.match(messages(result).join('\n'), /asset is not a PNG, JPEG or WebP image/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  const month = makeMonth({ coverImage: { _type: 'image', alt: 'x', _sanityAsset: 'image@file://./../outside.png' } })
  const documents = makeDocuments().map(document => (document as { _type: string })._type === 'monthlyPublication' ? month : document)
  assert.match(messages(await load(documents)).join('\n'), /coverImage/)
})
