import assert from 'node:assert/strict'
import test from 'node:test'
import { createTrustedScreenOrderReader } from '../../src/accountVerification/trustedScreenOrder.ts'
import { mapPublishedChallenge } from '../../src/cms/sanity/mapChallenge.ts'
import { validateAndProjectChallenge } from '../../src/gateway/projection.ts'
import { CHALLENGE_BY_SLUG_GROQ_QUERY, TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY } from '../../src/gateway/query.ts'
import { parseStoredChallengeId } from '../../src/participation/identity.ts'
import { validChallengeFixture } from '../sanity/fixtures.ts'

const DOCUMENT_ID = 'jade-kestrel-test-challenge'
const CHALLENGE_ID = parseStoredChallengeId(`cms:${DOCUMENT_ID}`)!
const REVISION = 'sourceRev123'
const NOW = '2026-11-04T11:59:59.000Z'
const TOKEN = 'synthetic-server-token'
const screens = [...validChallengeFixture.screens].reverse()
const START = {}
const FIRST = { screenId: screens[0]._key, contentRevision: REVISION }
const LAST = { screenId: screens[1]._key, contentRevision: REVISION }

function publishedChallenge(overrides: Record<string, unknown> = {}) {
  return {
    ...validChallengeFixture,
    _id: DOCUMENT_ID,
    _rev: REVISION,
    editorialEligibility: { adaptationReviewed: true, reviewedAt: '2026-11-01T00:00:00.000Z' },
    withdrawn: false,
    unapprovedBlockCount: 0,
    monthlyAssignments: [],
    screens,
    ...overrides,
  }
}

function monthlyAssignment(slotOverrides: Record<string, unknown> = {}, monthOverrides: Record<string, unknown> = {}) {
  return {
    _id: 'month-2026-11',
    title: 'Structural test month',
    yearMonth: '2026-11',
    editorialStatus: 'scheduled',
    slots: [{
      challengeRef: DOCUMENT_ID,
      date: '2026-11-04',
      dayOfMonth: 4,
      slotStatus: 'scheduled',
      ...slotOverrides,
    }],
    ...monthOverrides,
  }
}

function setup(fetchResponse: (url: URL, init: RequestInit | undefined) => Promise<Response>, now = NOW) {
  return createTrustedScreenOrderReader({
    projectId: '80016lrq',
    dataset: 'staging',
    readToken: TOKEN,
    now: () => new Date(now),
    fetchImpl: async (url, init) => {
      assert.ok(url instanceof URL)
      return fetchResponse(url, init)
    },
  })
}

function readerFor(document: unknown, now?: string) {
  return setup(async () => Response.json({ result: document }), now)
}

test('private lookup queries the published document by exact ID and projects reader IDs in source order', async () => {
  let request: { url: URL; init: RequestInit | undefined } | undefined
  const raw = publishedChallenge({ screenIds: [LAST.screenId, FIRST.screenId], revision: 'forged' })
  const reader = setup(async (url, init) => {
    request = { url, init }
    return Response.json({ result: raw })
  })
  const result = await reader.readReleasedScreenOrder(CHALLENGE_ID)
  const gateway = validateAndProjectChallenge(raw, Date.parse(NOW))
  assert.ok(gateway.ok)
  const mapped = mapPublishedChallenge(gateway.document)
  assert.ok(mapped.ok)
  assert.deepEqual(result, {
    status: 'found',
    challengeId: CHALLENGE_ID,
    revision: REVISION,
    screenIds: mapped.challenge.screens.map(screen => screen.id),
  })
  assert.ok(result.status === 'found')
  assert.deepEqual(result.screenIds, [FIRST.screenId, LAST.screenId])
  assert.ok(Object.isFrozen(result.screenIds))
  assert.ok(request)
  assert.equal(request.url.hostname, '80016lrq.api.sanity.io')
  assert.ok(request.url.pathname.endsWith('/data/query/staging'))
  assert.equal(request.url.searchParams.get('perspective'), 'published')
  assert.equal(request.url.searchParams.get('query'), TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY)
  assert.equal(request.url.searchParams.get('$challengeDocumentId'), JSON.stringify(DOCUMENT_ID))
  assert.equal(request.url.searchParams.get('$authorizedLocalDate'), JSON.stringify('2026-11-03'))
  assert.equal(request.url.searchParams.get('$nowUtc'), JSON.stringify(NOW))
  assert.equal(request.init?.cache, 'no-store')
  assert.equal(request.init?.redirect, 'error')
  assert.ok(request.init?.signal instanceof AbortSignal)
  assert.equal(new Headers(request.init?.headers).get('Authorization'), `Bearer ${TOKEN}`)
  assert.equal(request.url.href.includes(TOKEN), false)
  assert.match(TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY, /_id == \$challengeDocumentId/)
  assert.equal(CHALLENGE_BY_SLUG_GROQ_QUERY.includes('_rev'), false)
})

test('monthly slots require the UTC-12 civil date and cannot fall back to legacy releaseAt', async () => {
  const raw = publishedChallenge({ monthlyAssignments: [monthlyAssignment()] })
  assert.deepEqual(await readerFor(raw).readReleasedScreenOrder(CHALLENGE_ID), { status: 'notFound' })
  const released = await readerFor(raw, '2026-11-04T12:00:00.000Z').readReleasedScreenOrder(CHALLENGE_ID)
  assert.equal(released.status, 'found')
  const earlyLegacy = publishedChallenge({ releaseAt: '2026-11-04T12:00:00.000Z' })
  assert.equal((await readerFor(earlyLegacy).readReleasedScreenOrder(CHALLENGE_ID)).status, 'notFound')
})

test('withdrawn, unreleased and malformed documents never return an order', async () => {
  const cases: [string, unknown, string][] = [
    ['missing', null, 'notFound'],
    ['identity', publishedChallenge({ _id: 'another-challenge' }), 'unavailable'],
    ['draft', publishedChallenge({ _id: `drafts.${DOCUMENT_ID}` }), 'unavailable'],
    ['release version', publishedChallenge({ _id: `versions.preview.${DOCUMENT_ID}` }), 'unavailable'],
    ['wrong type', publishedChallenge({ _type: 'article' }), 'unavailable'],
    ['missing revision', publishedChallenge({ _rev: undefined }), 'unavailable'],
    ['invalid revision', publishedChallenge({ _rev: 'invalid revision' }), 'unavailable'],
    ['withdrawn Challenge', publishedChallenge({ withdrawn: true }), 'notFound'],
    ['withdrawn month', publishedChallenge({ monthlyAssignments: [monthlyAssignment({}, { withdrawn: true })] }), 'notFound'],
    ['withdrawn slot', publishedChallenge({ monthlyAssignments: [monthlyAssignment({ slotStatus: 'withdrawn' })] }), 'notFound'],
    ['missing assignments field', publishedChallenge({ monthlyAssignments: undefined }), 'unavailable'],
    ['missing slot link', publishedChallenge({ monthlyAssignments: [monthlyAssignment({ challengeRef: undefined })] }), 'unavailable'],
    ['wrong slot link', publishedChallenge({ monthlyAssignments: [monthlyAssignment({ challengeRef: 'unrelated-challenge' })] }), 'unavailable'],
    ['ambiguous slot', publishedChallenge({ monthlyAssignments: [monthlyAssignment({}, { slots: [
      ...monthlyAssignment().slots, ...monthlyAssignment().slots,
    ] })] }), 'unavailable'],
    ['unreviewed', publishedChallenge({ editorialEligibility: { adaptationReviewed: false } }), 'notFound'],
    ['duplicate screen', publishedChallenge({ screens: [screens[0], screens[0]] }), 'notFound'],
    ['changed whitespace key', publishedChallenge({ screens: [{ ...screens[0], _key: ` ${FIRST.screenId}` }] }), 'unavailable'],
  ]
  for (const [name, raw, status] of cases) {
    const reader = readerFor(raw, '2026-11-04T12:00:00.000Z')
    assert.deepEqual(await reader.readReleasedScreenOrder(CHALLENGE_ID), { status }, name)
    assert.deepEqual(await reader.compareFreshPositions(CHALLENGE_ID, FIRST, LAST), {
      status: 'unresolved', reason: 'screenOrderUnavailable',
    }, name)
  }
})

test('noncanonical identities and an invalid server clock never reach Sanity, and upstream errors are redacted', async () => {
  const calls: URL[] = []
  const failed = setup(async (url) => {
    calls.push(url)
    throw new Error(TOKEN)
  })
  for (const id of [DOCUMENT_ID, `pilot:${DOCUMENT_ID}`, `cms:drafts.${DOCUMENT_ID}`, 'cms:fixture-challenge-document', {}]) {
    assert.deepEqual(await failed.readReleasedScreenOrder(id), { status: 'notFound' })
  }
  assert.equal(calls.length, 0)
  const invalidClock = setup(async (url) => {
    calls.push(url)
    throw new Error(TOKEN)
  }, 'invalid date')
  assert.deepEqual(await invalidClock.readReleasedScreenOrder(CHALLENGE_ID), { status: 'unavailable' })
  assert.equal(calls.length, 0)
  assert.deepEqual(await failed.readReleasedScreenOrder(CHALLENGE_ID), { status: 'unavailable' })
  assert.equal(calls.length, 1)
  const oversized = setup(async () => new Response('{}', {
    headers: { 'content-length': String(4 * 1024 * 1024 + 1) },
  }))
  assert.deepEqual(await oversized.readReleasedScreenOrder(CHALLENGE_ID), { status: 'unavailable' })
})

test('orders a fresh collision by screen index with start before the first screen', async () => {
  assert.ok(FIRST.screenId > LAST.screenId, 'fixture order runs against lexical order')
  const reader = readerFor(publishedChallenge())
  const newerFirst = { ...FIRST, updatedOn: '2026-11-12' }
  const olderLast = { ...LAST, updatedOn: '2026-11-02' }
  for (const [account, guest, furthest] of [
    [newerFirst, olderLast, 'guest'],
    [olderLast, newerFirst, 'account'],
    [START, FIRST, 'guest'],
    [FIRST, START, 'account'],
  ] as const) {
    assert.deepEqual(await reader.compareFreshPositions(CHALLENGE_ID, account, guest), { status: 'resolved', furthest })
  }
  const noRead = setup(async () => { throw new Error('unexpected upstream read') })
  assert.deepEqual(await noRead.compareFreshPositions(CHALLENGE_ID, START, START), { status: 'sameScreen' })
  assert.deepEqual(await noRead.compareFreshPositions(CHALLENGE_ID, FIRST, FIRST), { status: 'sameScreen' })
})

test('revision changes and deleted screens defer; original TX1 evidence has no trusted revision', async () => {
  const stale = readerFor(publishedChallenge({ _rev: 'updatedRev' }))
  assert.deepEqual(await stale.compareFreshPositions(CHALLENGE_ID, FIRST, LAST), {
    status: 'unresolved', reason: 'staleOrMissingRevision',
  })
  const deleted = readerFor(publishedChallenge({ screens: [screens[0]] }))
  assert.deepEqual(await deleted.compareFreshPositions(CHALLENGE_ID, FIRST, LAST), {
    status: 'unresolved', reason: 'unknownScreenId',
  })
  const originalGuestEvidence = { screenId: LAST.screenId, updatedOn: '2026-11-02' }
  // Simulate a caller disregarding the typed boundary. An original unresolved item has no revision.
  assert.deepEqual(await readerFor(publishedChallenge()).compareFreshPositions(
    CHALLENGE_ID, FIRST, originalGuestEvidence as typeof LAST,
  ), { status: 'unresolved', reason: 'staleOrMissingRevision' })
})

test('a month withdrawal invalidates a previously found order even when the Challenge revision is unchanged', async () => {
  const released = publishedChallenge({ monthlyAssignments: [monthlyAssignment()] })
  const withdrawn = publishedChallenge({
    monthlyAssignments: [monthlyAssignment({}, { withdrawn: true })],
  })
  let result = released
  const reader = setup(async () => Response.json({ result }), '2026-11-04T12:00:00.000Z')
  assert.deepEqual(await reader.compareFreshPositions(CHALLENGE_ID, FIRST, LAST), {
    status: 'resolved', furthest: 'guest',
  })
  result = withdrawn
  assert.deepEqual(await reader.compareFreshPositions(CHALLENGE_ID, FIRST, LAST), {
    status: 'unresolved', reason: 'screenOrderUnavailable',
  })
})
