import assert from 'node:assert/strict'
import test from 'node:test'
import { computeGuestPayloadFingerprint, createEmptyAccountEnvelope, reconcileGuestIntoAccount } from '../../src/accountSync/reconcile.ts'
import type { GuestParticipationEnvelopeV2 } from '../../src/accountSync/types.ts'
import { createTrustedScreenOrderReader } from '../../src/accountVerification/trustedScreenOrder.ts'
import { mapPublishedChallenge } from '../../src/cms/sanity/mapChallenge.ts'
import { validateAndProjectChallenge } from '../../src/gateway/projection.ts'
import { CHALLENGE_BY_SLUG_GROQ_QUERY, TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY } from '../../src/gateway/query.ts'
import { parseLocalCalendarDate, parseStoredChallengeId } from '../../src/participation/identity.ts'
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
    ['invalid companion metadata', publishedChallenge({
      companionLinks: [{ _key: 'related', _type: 'companionLink', provider: 'other', label: 'Related', url: 'javascript:invalid' }],
    }), 'notFound'],
    ['missing screens', publishedChallenge({ screens: undefined }), 'notFound'],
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

const accountId = '550e8400-e29b-41d4-a716-446655440000'
const contentRevision = REVISION
const accountPosition = { screenId: FIRST.screenId, updatedOn: parseLocalCalendarDate('2026-11-05')! }
const guestPosition = { screenId: LAST.screenId, updatedOn: parseLocalCalendarDate('2026-11-04')! }
const published = publishedChallenge({ monthlyAssignments: [monthlyAssignment()] })
const withdrawn = publishedChallenge({ monthlyAssignments: [monthlyAssignment({}, { withdrawn: true })] })

function createCmsFixture() {
  let document: unknown = published
  const reader = setup(async () => Response.json({ result: document }), '2026-11-05T12:00:00.000Z')
  return { reader, publish: (value: unknown) => { document = value } }
}

const guestEnvelope: GuestParticipationEnvelopeV2 = {
  schemaVersion: 2,
  data: {
    completedChallenges: {},
    inProgressChallenges: { [CHALLENGE_ID]: guestPosition },
    savedChallenges: {},
    savedScriptures: [],
    lastOpenedChallenge: null,
    earnedAwards: {},
  },
}

test('accepted reconciliation supplies the competing guest position only as evidence', async () => {
  const account = createEmptyAccountEnvelope({ accountId })
  const reconciled = reconcileGuestIntoAccount({
    mode: 'existingAccountMerge',
    guest: { envelope: guestEnvelope },
    account: { ...account, data: { ...account.data, inProgressChallenges: { [CHALLENGE_ID]: accountPosition } } },
    context: { expectedAccountId: accountId, maxCredibleDateUtcPlus14: accountPosition.updatedOn },
  })
  assert.ok(reconciled.ok)
  assert.equal(reconciled.mergedAccount.data.inProgressChallenges[CHALLENGE_ID]?.screenId, accountPosition.screenId)
  assert.equal(reconciled.guestClearanceEligible, false)
  const evidence = reconciled.unresolvedItems.find(item => item.kind === 'undecidableReadingPosition')
  assert.ok(evidence)
  assert.deepEqual(evidence.guestPosition, guestPosition)

  const { reader } = createCmsFixture()
  // A matching revision added by a caller passes comparison. Comparison assumes admission.
  const screenId = evidence.guestPosition.screenId
  assert.ok(screenId)
  const forged = { screenId, contentRevision }
  assert.deepEqual(await reader.compareFreshPositions(
    CHALLENGE_ID, { ...accountPosition, contentRevision }, forged,
  ), { status: 'resolved', furthest: 'guest' })
})

test('a final successful published read cannot fence a subsequent withdrawal', async () => {
  const boundAccount = { ...accountPosition, contentRevision }
  const boundGuest = { ...guestPosition, contentRevision }
  const unchanged = createCmsFixture()
  const changed = createCmsFixture()

  const lastRead = await changed.reader.compareFreshPositions(CHALLENGE_ID, boundAccount, boundGuest)
  assert.deepEqual(lastRead, { status: 'resolved', furthest: 'guest' })
  changed.publish(withdrawn)
  // A writer sees the same successful last observation in both histories. A month withdrawal
  // need not change the Challenge revision and does not participate in the account lock.
  assert.deepEqual(lastRead, await unchanged.reader.compareFreshPositions(CHALLENGE_ID, boundAccount, boundGuest))
  assert.deepEqual(await changed.reader.compareFreshPositions(CHALLENGE_ID, boundAccount, boundGuest), {
    status: 'unresolved', reason: 'screenOrderUnavailable',
  })
})

type Position = { readonly screenId: string; readonly contentRevision?: string }
type AdmissionScope = {
  readonly accountId: string
  readonly challengeId: string
  readonly guestFingerprint: string
  readonly idempotencyKey: string
}
type AccountSnapshot = {
  readonly accountId: string
  readonly challengeId: string
  readonly revision: number
  readonly completed: boolean
  readonly position: Position
}

// This fixture models two inputs that the accepted system cannot issue: a server-owned guest
// admission and a revision-bound account position read under the TX1 lock. No value here can
// authorize a write. The real private CMS reader supplies the conditional comparison.
function createBoundaryProof() {
  const cms = createCmsFixture()
  const request = {
    accountId,
    challengeId: CHALLENGE_ID,
    guestFingerprint: computeGuestPayloadFingerprint({ envelope: guestEnvelope }),
    idempotencyKey: 'jade-kestrel-boundary',
    expectedRevision: 7,
  }
  const snapshot: AccountSnapshot = {
    accountId, challengeId: CHALLENGE_ID, revision: 7, completed: false, position: { ...accountPosition, contentRevision },
  }
  const admittedGuest = new Map<unknown, AdmissionScope & { readonly position: Position }>()
  const guestReference = Object.freeze({})
  admittedGuest.set(guestReference, { ...request, position: { ...guestPosition, contentRevision } })

  async function evaluate(
    authenticatedId: string | undefined,
    attempt: AdmissionScope & { readonly expectedRevision: number },
    reference: unknown,
    locked: AccountSnapshot,
  ) {
    const canonicalId = parseStoredChallengeId(attempt.challengeId, 'cms')
    if (!authenticatedId || authenticatedId !== attempt.accountId || authenticatedId !== locked.accountId
      || !canonicalId || canonicalId !== locked.challengeId) {
      return { status: 'scopeMismatch' }
    }
    if (locked.revision !== attempt.expectedRevision) return { status: 'revisionConflict' }
    if (locked.completed) return { status: 'completed' }
    const guest = admittedGuest.get(reference)
    if (!guest || guest.accountId !== authenticatedId || guest.challengeId !== canonicalId
      || guest.guestFingerprint !== attempt.guestFingerprint || guest.idempotencyKey !== attempt.idempotencyKey) {
      return { status: 'guestNotAdmitted' }
    }
    if (!locked.position.contentRevision || !guest.position.contentRevision) return { status: 'unboundPosition' }
    return cms.reader.compareFreshPositions(
      canonicalId,
      { screenId: locked.position.screenId, contentRevision: locked.position.contentRevision },
      { screenId: guest.position.screenId, contentRevision: guest.position.contentRevision },
    )
  }

  return { ...cms, evaluate, request, snapshot, guestReference }
}

test('modeled admission binds a server-owned reference to the authenticated account and exact attempt', async () => {
  const { evaluate, request, snapshot, guestReference } = createBoundaryProof()
  const otherAccount = '660e8400-e29b-41d4-a716-446655440111'
  const otherChallenge = 'cms:different-canonical-challenge'
  const forged = { ...request, position: { ...guestPosition, contentRevision } }

  assert.deepEqual(await evaluate(accountId, request, forged, snapshot), { status: 'guestNotAdmitted' })
  assert.deepEqual(await evaluate(accountId, request, JSON.parse(JSON.stringify(guestReference)), snapshot), {
    status: 'guestNotAdmitted',
  })
  assert.deepEqual(await evaluate(undefined, request, guestReference, snapshot), { status: 'scopeMismatch' })
  assert.deepEqual(await evaluate(otherAccount, request, guestReference, snapshot), { status: 'scopeMismatch' })
  assert.deepEqual(await evaluate(otherAccount, { ...request, accountId: otherAccount }, guestReference, {
    ...snapshot, accountId: otherAccount,
  }), { status: 'guestNotAdmitted' })
  assert.deepEqual(await evaluate(accountId, { ...request, challengeId: DOCUMENT_ID }, guestReference, snapshot), {
    status: 'scopeMismatch',
  })
  assert.deepEqual(await evaluate(accountId, { ...request, challengeId: otherChallenge }, guestReference, {
    ...snapshot, challengeId: otherChallenge,
  }), { status: 'guestNotAdmitted' })
  for (const mismatch of [{ guestFingerprint: '0'.repeat(64) }, { idempotencyKey: 'another-attempt' }]) {
    assert.deepEqual(await evaluate(accountId, { ...request, ...mismatch }, guestReference, snapshot), {
      status: 'guestNotAdmitted',
    })
  }
  assert.deepEqual(await evaluate(accountId, request, guestReference, { ...snapshot, position: accountPosition }), {
    status: 'unboundPosition',
  })
  assert.deepEqual(await evaluate(accountId, request, guestReference, snapshot), { status: 'resolved', furthest: 'guest' })
})

test('the modeled locked account revision and completion take precedence over a previously valid comparison', async () => {
  const { evaluate, request, snapshot, guestReference } = createBoundaryProof()
  assert.deepEqual(await evaluate(accountId, request, guestReference, snapshot), { status: 'resolved', furthest: 'guest' })
  const completed = { ...snapshot, revision: snapshot.revision + 1, completed: true }
  assert.deepEqual(await evaluate(accountId, request, guestReference, completed), { status: 'revisionConflict' })
  assert.deepEqual(await evaluate(accountId, { ...request, expectedRevision: completed.revision }, guestReference, completed), {
    status: 'completed',
  })
})

test('rechecking in the modeled account lock catches observable CMS changes and uncertainty', async () => {
  const cases = [
    [null, 'screenOrderUnavailable'],
    [withdrawn, 'screenOrderUnavailable'],
    [{ ...published, _rev: 'editedRev' }, 'staleOrMissingRevision'],
    [{ ...published, screens: [screens[0]] }, 'unknownScreenId'],
    [{ ...published, _id: 'different-challenge' }, 'screenOrderUnavailable'],
  ] as const

  for (const [document, reason] of cases) {
    const { evaluate, publish, reader, request, snapshot, guestReference } = createBoundaryProof()
    assert.equal((await reader.readReleasedScreenOrder(CHALLENGE_ID)).status, 'found')
    publish(document)
    assert.deepEqual(await evaluate(accountId, request, guestReference, snapshot), { status: 'unresolved', reason })
  }
})

test('trusted screen order enforces v2 UTC release, whole-roster authority, and forbids standalone releaseAt', async () => {
  const releasedAt = '2026-12-01T14:00:00Z'
  const beforeRelease = '2026-12-01T13:59:59Z'
  const v2Assignment = {
    _id: 'month-2026-12',
    yearMonth: '2026-12',
    year: 2026,
    month: 12,
    title: 'December V2',
    publicationStatus: 'scheduled',
    withdrawn: false,
    releaseContractVersion: 2,
    availableAt: releasedAt,
    releaseEvidence: { releaseContractVersion: 2, availableAt: releasedAt },
    slots: [{
      _key: 'day-01',
      dayOfMonth: 1,
      date: '2026-12-01',
      slotStatus: 'scheduled',
      rawChallengeRef: DOCUMENT_ID,
      challengeRef: DOCUMENT_ID,
      slotReleaseEvidence: { challenge: { _ref: DOCUMENT_ID } },
      challenge: { _id: DOCUMENT_ID, releasePolicy: 'monthly', challengeReleaseEvidence: { releasePolicy: 'monthly' } },
    }],
  }

  // Positive v2 UTC release (no stored releaseAt in challengeReleaseEvidence)
  const validV2 = publishedChallenge({
    releasePolicy: 'monthly',
    challengeReleaseEvidence: { releasePolicy: 'monthly' },
    monthlyAssignments: [v2Assignment],
  })
  const found = await readerFor(validV2, releasedAt).readReleasedScreenOrder(CHALLENGE_ID)
  assert.equal(found.status, 'found')

  // Before UTC availableAt -> notFound
  assert.deepEqual(
    await readerFor(validV2, beforeRelease).readReleasedScreenOrder(CHALLENGE_ID),
    { status: 'notFound' },
  )

  // Unassigned managed, mixed legacy/v2, or managed with forbidden standalone releaseAt (null or elapsed) -> notFound
  for (const document of [
    publishedChallenge({ releasePolicy: 'monthly', challengeReleaseEvidence: { releasePolicy: 'monthly' } }),
    publishedChallenge({ monthlyAssignments: [monthlyAssignment({}, { releaseContractVersion: 2 })] }),
    publishedChallenge({
      releasePolicy: 'monthly',
      releaseAt: null,
      challengeReleaseEvidence: { releasePolicy: 'monthly', releaseAt: null },
      monthlyAssignments: [v2Assignment],
    }),
    publishedChallenge({
      releasePolicy: 'monthly',
      releaseAt: '2026-12-01T00:00:00Z',
      challengeReleaseEvidence: { releasePolicy: 'monthly', releaseAt: '2026-12-01T00:00:00Z' },
      monthlyAssignments: [v2Assignment],
    }),
  ]) {
    assert.deepEqual(
      await readerFor(document, releasedAt).readReleasedScreenOrder(CHALLENGE_ID),
      { status: 'notFound' },
    )
  }
})
