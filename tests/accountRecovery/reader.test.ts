import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAccountRecoveryReader, type RecoveryAuthority } from '../../src/accountRecovery/reader.ts'
import type { AccountTransportFetchResult } from '../../src/accountSync/transport.ts'
import type { ProposedAccountParticipationEnvelope } from '../../src/accountSync/types.ts'
import { accountA, accountB, accountEnvelope, catalog, verifiedSession } from './fixtures.ts'

function found(accountId = accountA, revision = 4): AccountTransportFetchResult {
  return { status: 'found', revision, envelope: accountEnvelope(accountId, revision) as ProposedAccountParticipationEnvelope }
}

function setup() {
  let now = 0
  const timers = new Map<() => void, number>()
  const requests: Array<{
    accountId: string
    token?: string
    signal?: AbortSignal
    resolve(value: AccountTransportFetchResult): void
    reject(error: Error): void
  }> = []
  const reader = createAccountRecoveryReader({
    getAccount(session, options) {
      return new Promise((resolve, reject) => {
        requests.push({ accountId: session.accountId, token: session.token, signal: options?.signal, resolve, reject })
      })
    },
  }, catalog, {
    now: () => now,
    schedule(callback, delayMs) {
      timers.set(callback, now + delayMs)
      return () => { timers.delete(callback) }
    },
  })
  return {
    reader,
    requests,
    advance(ms: number) {
      now += ms
      for (const [callback, deadline] of timers) {
        if (deadline > now) continue
        timers.delete(callback)
        callback()
      }
    },
  }
}

const install = (accountId = accountA, expiresAt?: number): RecoveryAuthority => ({
  session: verifiedSession(accountId, expiresAt),
  installation: {},
})

test('A → B → A cannot expose either previous installation or accept their late reads', async () => {
  const { reader, requests } = setup()
  const first = install()
  reader.setAuthority(first)
  const initial = reader.read()
  requests[0].resolve(found())
  await initial
  assert.equal(reader.getSnapshot().status, 'ready')

  const lateA = reader.read()
  reader.setAuthority(install(accountB))
  assert.equal(reader.getSnapshot().status, 'idle')
  assert.equal(requests[1].signal?.aborted, true)
  const lateB = reader.read()
  const replacement = install()
  reader.setAuthority(replacement)
  const current = reader.read()
  requests[1].resolve(found(accountA, 99))
  requests[2].resolve(found(accountB, 2))
  await Promise.all([lateA, lateB])
  assert.equal(reader.getSnapshot().status, 'loading')
  assert.deepEqual(requests.map(request => request.accountId), [accountA, accountA, accountB, accountA])
  assert.equal(requests[2].token, 'fixture-other')
  requests[3].resolve(found(accountA, 5))
  await current
  const state = reader.getSnapshot()
  assert.equal(state.status, 'ready')
  if (state.status === 'ready') assert.equal(state.projection.installation, replacement.installation)
})

test('revocation, expiry, unverified authority and disposal hide loaded and interrupted reads', async () => {
  const { reader, requests, advance } = setup()
  reader.setAuthority(install(accountA, 10))
  const promise = reader.read()
  requests[0].resolve(found())
  await promise
  const visibleStates: string[] = []
  reader.subscribe(() => visibleStates.push(reader.getSnapshot().status))
  advance(10)
  assert.equal(reader.getSnapshot().status, 'unavailable')
  assert.deepEqual(visibleStates, ['unavailable'])

  const unverified = install()
  reader.setAuthority({
    ...unverified,
    session: { ...unverified.session, verificationSource: 'client' } as never,
  })
  await reader.read()
  assert.equal(requests.length, 1)
  reader.setAuthority(install(accountA, 15))
  const expiredRead = reader.read()
  advance(5)
  requests[1].resolve(found())
  await expiredRead
  assert.equal(reader.getSnapshot().status, 'unavailable')

  reader.setAuthority(install())
  const forbidden = reader.read()
  requests[2].resolve({ status: 'unauthorized', reason: 'forbidden', message: 'private detail' })
  await forbidden
  assert.equal(reader.getSnapshot().status, 'unavailable')
  await reader.read()
  assert.equal(requests.length, 3)

  reader.setAuthority(install())
  const signingOut = reader.read()
  reader.setAuthority(null)
  requests[3].resolve(found())
  await signingOut
  assert.equal(reader.getSnapshot().status, 'unavailable')

  reader.setAuthority(install())
  const interrupted = reader.read()
  reader.dispose()
  requests[4].resolve(found())
  await interrupted
  reader.setAuthority(install())
  assert.equal(reader.getSnapshot().status, 'unavailable')
})

test('revision rollback, malformed, missing and failed responses cannot restore prior content', async () => {
  const { reader, requests } = setup()
  reader.setAuthority(install())
  const load = async (result: AccountTransportFetchResult | Error, status: string) => {
    const loading = reader.read()
    const request = requests.at(-1)!
    assert.deepEqual(reader.getSnapshot(), { status: 'loading' })
    if (result instanceof Error) request.reject(result)
    else request.resolve(result)
    await loading
    assert.equal(reader.getSnapshot().status, status)
    if (status !== 'ready') assert.deepEqual(reader.getSnapshot(), { status })
  }
  await load({ status: 'notFound', accountId: accountA }, 'missing')
  await load(found(), 'ready')
  reader.setAuthority(install())
  await load(found(accountA, 3), 'failed')
  await load(found(accountB, 5), 'failed')
  await load({ ...found(), revision: 5 } as AccountTransportFetchResult, 'failed')
  await load(null as never, 'failed')
  await load({ status: 'notFound', accountId: accountA }, 'failed')
  await load(new Error('private failure details'), 'failed')
  await load({ status: 'networkError', retryable: true, message: 'private failure details' }, 'failed')
  await load(found(accountA, 5), 'ready')
})

test('explicit cancellation and same-installation supersession invalidate transports that ignore abort', async () => {
  const { reader, requests } = setup()
  reader.setAuthority(install())
  const cancelled = reader.read()
  reader.cancel()
  assert.equal(requests[0].signal?.aborted, true)
  requests[0].resolve(found(accountA, 9))
  await cancelled
  assert.deepEqual(reader.getSnapshot(), { status: 'cancelled' })

  const older = reader.read()
  const latest = reader.read()
  assert.equal(requests[1].signal?.aborted, true)
  requests[2].resolve(found(accountA, 6))
  await latest
  const fresh = reader.getSnapshot()
  requests[1].resolve(found(accountA, 10))
  await older
  assert.equal(reader.getSnapshot(), fresh)
})
