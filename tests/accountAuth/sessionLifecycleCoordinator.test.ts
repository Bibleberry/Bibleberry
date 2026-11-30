import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { test } from 'node:test'
import {
  createAccountSessionController,
  createInMemoryAuthTokenStore,
  createSessionLifecycleCoordinator,
  createSupabaseGoTrueAuthProvider,
  type AuthProvider,
  type SessionLifecycleCoordinatorOptions,
} from '../../src/accountAuth/index.ts'
import { createMergeFeedbackModel } from '../../src/accountFeedback/mergeFeedbackModel.ts'
import type { CommittedMergeEvidence } from '../../src/accountFeedback/verifiedMerge.ts'
import {
  createMockAuthorizedAccountTransport,
  type AuthorizedAccountTransport,
} from '../../src/accountSync/index.ts'
import type { AppLifecycleEvent } from '../../src/native/lifecycleAdapter.ts'
import { accountA, accountB, makeGuest } from '../accountFeedback/fixtures.ts'

const start = Date.UTC(2030, 0, 1)
const emailA = 'reader-a@example.test'
const emailB = 'reader-b@example.test'
const userPath = '/auth/v1/user'
const refreshPath = '/auth/v1/token?grant_type=refresh_token'
const signIn = (email: string) => ({ method: 'emailOtp', email }) as const
const json = (body: unknown, status = 200, headers?: HeadersInit) => Response.json(body, { status, headers })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function source<T>() {
  const listeners = new Set<(value: T) => void>()
  return {
    subscribe(listener: (value: T) => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    emit(value: T) {
      for (const listener of listeners) listener(value)
    },
    get subscribers() { return listeners.size },
  }
}

function timeline(initiallyOnline: boolean) {
  let wall = start
  let monotonic = 0
  let online = initiallyOnline
  const timers = new Map<() => void, number>()
  const changes = source<void>()
  const lifecycle = source<AppLifecycleEvent>()
  const network = source<boolean>()
  return {
    clock: { now: () => wall, monotonicNow: () => monotonic, subscribe: changes.subscribe },
    schedule(delay: number, callback: () => void) {
      timers.set(callback, monotonic + delay)
      return () => { timers.delete(callback) }
    },
    lifecycle,
    connectivity: { isOnline: () => online, subscribe: network.subscribe },
    get networkSubscribers() { return network.subscribers },
    get clockSubscribers() { return changes.subscribers },
    get pendingTimers() { return timers.size },
    setOnline(value: boolean) {
      online = value
      network.emit(value)
    },
    jumpWall(delta: number) {
      wall += delta
      changes.emit()
    },
    async advance(ms: number) {
      await flush()
      const end = monotonic + ms
      for (let ticks = 0; ticks < 1000; ticks++) {
        const next = [...timers].sort((left, right) => left[1] - right[1])[0]
        if (!next || next[1] > end) {
          wall += end - monotonic
          monotonic = end
          return
        }
        const [callback, due] = next
        wall += due - monotonic
        monotonic = due
        timers.delete(callback)
        callback()
        await flush()
      }
      assert.fail('Lifecycle continuously rescheduled a timer')
    },
  }
}

async function setup({
  initiallyOnline = true,
  existing = true,
  expiresIn = 300_000,
  autoSync = true,
  retry,
}: {
  initiallyOnline?: boolean
  existing?: boolean
  expiresIn?: number
  autoSync?: boolean
  retry?: SessionLifecycleCoordinatorOptions['retry']
} = {}) {
  const time = timeline(initiallyOnline)
  const slot = createInMemoryAuthTokenStore()
  const requests: string[] = []
  let sequence = 0
  let lastOtpEmail = emailA
  const tokenAccounts = new Map<string, typeof accountA>()
  const intercept = new Map<string, () => Response | Promise<Response>>()
  const tokenResponse = (accountId: typeof accountA, lifetime = 300_000) => {
    const access = 'synthetic-access-' + ++sequence
    const refresh = 'synthetic-refresh-' + sequence
    tokenAccounts.set(access, accountId)
    tokenAccounts.set(refresh, accountId)
    return {
      access_token: access,
      refresh_token: refresh,
      expires_at: (time.clock.now() + lifetime) / 1000,
      user: { id: accountId },
    }
  }
  const install = async (accountId: typeof accountA, lifetime = expiresIn) => {
    const tokens = tokenResponse(accountId, lifetime)
    assert.ok(await slot.compareAndSet((await slot.load()).revision, {
      kind: 'install',
      tokens: {
        version: 1,
        accountId,
        method: 'emailOtp',
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: tokens.expires_at * 1000,
      },
    }))
    return tokens.access_token
  }
  if (existing) await install(accountA)

  const provider = createSupabaseGoTrueAuthProvider({
    url: 'http://127.0.0.1:54321',
    apiKey: 'sb_publishable_synthetic',
    tokenStore: slot,
    now: time.clock.now,
    async fetch(input, init) {
      const url = new URL(String(input))
      assert.equal(url.origin, 'http://127.0.0.1:54321')
      const path = url.pathname + url.search
      requests.push(path)
      const handler = intercept.get(path)
      if (handler) return handler()
      switch (path) {
        case userPath: {
          const bearer = new Headers(init?.headers).get('Authorization')?.slice('Bearer '.length)
          const accountId = bearer && tokenAccounts.get(bearer)
          return accountId ? json({ id: accountId, email: accountId === accountA ? emailA : emailB }) : json({}, 401)
        }
        case refreshPath: {
          const accountId = tokenAccounts.get(JSON.parse(String(init?.body)).refresh_token)
          return accountId ? json(tokenResponse(accountId)) : json({}, 401)
        }
        case '/auth/v1/otp':
          lastOtpEmail = JSON.parse(String(init?.body)).email
          return json({})
        case '/auth/v1/verify':
          return json(tokenResponse(lastOtpEmail === emailA ? accountA : accountB))
        case '/auth/v1/logout?scope=local':
          return new Response(null, { status: 204 })
        default:
          return json({}, 404)
      }
    },
  })

  const guest = makeGuest()
  const backing = createMockAuthorizedAccountTransport()
  const reads: string[] = []
  const commits: string[] = []
  const keys: string[] = []
  let clearanceCount = 0
  let evidence: CommittedMergeEvidence | undefined
  let fetchGate: Promise<void> | undefined
  let snapshotGate: Promise<void> | undefined
  let failCommit = false
  const transport: AuthorizedAccountTransport = {
    async getAccount(session, options) {
      reads.push(session.accountId)
      await fetchGate
      return backing.getAccount(session, options)
    },
    async commitAccount(session, payload, options) {
      commits.push(session.accountId)
      keys.push(payload.idempotencyKey)
      if (failCommit) return { status: 'networkError', retryable: true, message: 'Synthetic transport failure' }
      const result = await backing.commitAccount(session, payload, options)
      if (result.status === 'committed') evidence = { guest, committedEnvelope: result.committedEnvelope }
      return result
    },
  }
  const controller = createAccountSessionController(provider, {
    guest: {
      async getSnapshot() { await snapshotGate; return guest },
      clearGuestStorage() { clearanceCount++; return true },
    },
    transport,
    autoSyncOnSignIn: autoSync,
    defaultSyncOptions: { idempotencyKey: 'synthetic-existing-attempt', maxRetries: 1 },
    now: time.clock.now,
  })
  const coordinator = createSessionLifecycleCoordinator({ ...time, controller, retry })

  return {
    ...time, controller, coordinator, provider, slot, install, tokenResponse, requests, intercept, reads, commits, keys, backing,
    get pendingTimers() { return time.pendingTimers },
    get subscriberCounts() { return [time.lifecycle.subscribers, time.networkSubscribers, time.clockSubscribers] },
    get clearances() { return clearanceCount },
    getEvidence: () => evidence,
    gateReads: (gate: Promise<void>) => { fetchGate = gate },
    gateGuest: (gate: Promise<void>) => { snapshotGate = gate },
    failCommit: (fail: boolean) => { failCommit = fail },
    async emit(event: AppLifecycleEvent) { time.lifecycle.emit(event); await flush() },
    async verify(email: string) {
      const outcome = await controller.signIn(signIn(email))
      assert.equal(outcome.state.status, 'awaitingEmailOtp')
      if (outcome.state.status !== 'awaitingEmailOtp') throw new Error('Expected OTP challenge')
      return controller.verifyEmailOtp({ challengeId: outcome.state.challenge.challengeId, code: '123456' })
    },
  }
}

test('offline cold restore coalesces with resume and transfers once, with the existing G08 receipt', async t => {
  const run = await setup({ initiallyOnline: false })
  t.after(run.coordinator.dispose)
  const claims = new Set<string>()
  const feedbackEvents: string[] = []
  const feedback = createMergeFeedbackModel({
    controller: run.controller,
    getEvidence: run.getEvidence,
    acknowledgements: {
      async isAcknowledged(receipt) { return claims.has(JSON.stringify(receipt)) },
      async claim(receipt, signal) {
        signal.throwIfAborted()
        const key = JSON.stringify(receipt)
        if (claims.has(key)) return false
        claims.add(key)
        return true
      },
    },
  })
  t.after(feedback.dispose)
  feedback.subscribe(() => { feedbackEvents.push(feedback.getState().status) })
  await run.emit('coldStart')
  await run.emit('foreground')
  assert.deepEqual(run.requests, [])
  assert.deepEqual(run.reads, [])
  assert.equal(run.controller.getState().status, 'guest')
  run.setOnline(true)
  run.lifecycle.emit('foreground')
  await flush()
  assert.deepEqual(run.requests, [userPath])
  assert.deepEqual(run.commits, [accountA])
  assert.equal(run.clearances, 1)
  const synced = run.controller.getState()
  assert.equal(synced.status, 'authenticated')
  assert.equal(feedback.getState().status, 'success')

  await run.emit('background')
  await run.emit('foreground')
  assert.deepEqual(run.requests, [userPath, userPath])
  await run.advance(240_000)
  assert.deepEqual(run.requests, [userPath, userPath, refreshPath, userPath])
  const renewed = run.controller.getState()
  assert.equal(renewed.status, 'authenticated')
  if (renewed.status !== 'authenticated' || synced.status !== 'authenticated') return assert.fail()
  assert.notEqual(renewed.session.token, synced.session.token)
  assert.strictEqual(renewed.lastSyncOutcome, synced.lastSyncOutcome)
  assert.equal(renewed.syncStatus, 'synced')

  await run.emit('background')
  assert.equal(run.pendingTimers, 0)
  await run.advance(400_000)
  await run.emit('foreground')
  assert.equal(run.controller.getState().status, 'authenticated')
  assert.deepEqual(run.requests.slice(-2), [refreshPath, userPath])
  assert.deepEqual(run.commits, [accountA])
  assert.equal(run.clearances, 1)
  assert.equal(claims.size, 1)
  assert.equal(feedbackEvents.filter(status => status === 'success').length, 1)
})

test('a transient rotated-bearer verification failure removes authority and preserves explicit transfer retry', async t => {
  const run = await setup()
  t.after(run.coordinator.dispose)
  run.failCommit(true)
  await run.emit('coldStart')
  const failed = run.controller.getState()
  assert.equal(failed.status === 'authenticated' && failed.syncStatus, 'syncFailed')
  run.intercept.set(userPath, () => json({}, 503))
  await run.advance(240_000)
  assert.equal(run.controller.getState().status, 'expired')
  assert.equal((await run.controller.retrySync()).ok, false)
  assert.deepEqual(run.reads, [accountA])
  assert.deepEqual(run.commits, [accountA])
  assert.equal(run.clearances, 0)

  run.intercept.delete(userPath)
  run.setOnline(false)
  run.setOnline(true)
  await flush()
  const recovered = run.controller.getState()
  assert.equal(recovered.status, 'authenticated')
  if (recovered.status !== 'authenticated' || failed.status !== 'authenticated') return assert.fail()
  assert.strictEqual(recovered.lastSyncOutcome, failed.lastSyncOutcome)
  assert.equal(recovered.syncStatus, 'syncFailed')
  assert.deepEqual(run.requests, [userPath, refreshPath, userPath, userPath])

  run.failCommit(false)
  assert.equal((await run.controller.retrySync()).ok, true)
  assert.deepEqual(run.keys, ['synthetic-existing-attempt', 'synthetic-existing-attempt'])
  assert.equal(run.clearances, 1)
})

test('rate limit deadlines survive foreground, connection and wall-clock changes', async t => {
  const run = await setup({ retry: { maxRetries: 1, delayMs: () => 100 } })
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  run.intercept.set(refreshPath, () => json({}, 429, { 'Retry-After': '2' }))
  await run.advance(240_000)
  assert.equal(run.controller.getState().status, 'expired')
  assert.equal((await run.controller.retrySync()).ok, false)
  await run.emit('background')
  await run.emit('foreground')
  run.setOnline(false)
  run.setOnline(true)
  run.jumpWall(30_000)
  run.intercept.delete(refreshPath)
  await run.advance(1_999)
  assert.deepEqual(run.requests, [userPath, refreshPath])
  await run.advance(1)
  assert.deepEqual(run.requests, [userPath, refreshPath, refreshPath, userPath])
  assert.equal(run.controller.getState().status, 'authenticated')
})

test('retry budget stops repeated transient failures despite connectivity and foreground events', async t => {
  const run = await setup({ retry: { maxRetries: 2, delayMs: (_error, retry) => 100 * retry } })
  t.after(run.coordinator.dispose)
  run.intercept.set(userPath, () => { throw new TypeError('Synthetic offline request') })
  await run.emit('coldStart')
  await run.advance(99)
  assert.equal(run.requests.length, 1)
  await run.advance(1)
  assert.equal(run.requests.length, 2)
  await run.advance(200)
  assert.equal(run.requests.length, 3)
  await run.emit('background')
  await run.emit('foreground')
  run.setOnline(false)
  run.setOnline(true)
  await run.advance(100_000)
  assert.equal(run.requests.length, 3)
  assert.equal(run.pendingTimers, 0)
  assert.equal(run.controller.getState().status, 'guest')
  assert.deepEqual(run.reads, [])
})

test('a missing expiry verifies on resume without arming a timer', async t => {
  const time = timeline(true)
  let checks = 0
  const session = { accountId: accountA, method: 'emailOtp', verificationSource: 'serverVerified' } as const
  const provider: Pick<AuthProvider, 'sessionLifecycle'> = {
    sessionLifecycle: {
      renewalLeewayMs: 60_000,
      createCheck: () => async () => { checks++; return { status: 'authenticated', session } },
    },
  }
  const controller = createAccountSessionController(provider as AuthProvider, { now: time.clock.now })
  const coordinator = createSessionLifecycleCoordinator({ ...time, controller })
  t.after(coordinator.dispose)
  time.lifecycle.emit('coldStart')
  await flush()
  assert.equal(checks, 1)
  assert.equal(time.pendingTimers, 0)
  time.lifecycle.emit('background')
  time.lifecycle.emit('foreground')
  await flush()
  assert.equal(checks, 2)
  assert.equal(time.pendingTimers, 0)
})

test('wall-clock rollback reschedules renewal and offline expiry prevents transport until recovery', async t => {
  const run = await setup({ autoSync: false })
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  run.jumpWall(-120_000)
  await run.advance(240_000)
  assert.deepEqual(run.requests, [userPath])
  run.setOnline(false)
  run.jumpWall(190_000)
  await flush()
  assert.equal(run.controller.getState().status, 'expired')
  assert.equal((await run.controller.syncGuestToAccount()).ok, false)
  assert.deepEqual(run.reads, [])
  run.setOnline(true)
  await flush()
  assert.deepEqual(run.requests, [userPath, refreshPath, userPath])
  assert.equal(run.controller.getState().status, 'authenticated')
  assert.deepEqual(run.commits, [])
})

test('a short-lived refreshed token schedules a future check inside the provider leeway', async t => {
  const run = await setup({ autoSync: false })
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  run.intercept.set(refreshPath, () => json(run.tokenResponse(accountA, 30_000)))
  await run.advance(240_000)
  assert.deepEqual(run.requests, [userPath, refreshPath, userPath])
  await run.advance(14_999)
  assert.equal(run.requests.length, 3)
  await run.advance(1)
  assert.deepEqual(run.requests, [userPath, refreshPath, userPath, refreshPath, userPath])
})

test('background and disposal ignore delayed results even if the shared rotation settles', async t => {
  const run = await setup({ autoSync: false })
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  const before = run.controller.getState()
  const response = deferred<Response>()
  run.intercept.set(refreshPath, () => response.promise)
  await run.advance(240_000)
  assert.deepEqual(run.requests, [userPath, refreshPath])
  assert.equal((await run.controller.syncGuestToAccount()).error?.code, 'operationInProgress')

  await run.emit('background')
  response.resolve(json(run.tokenResponse(accountA)))
  await flush()
  assert.strictEqual(run.controller.getState(), before)
  assert.equal(run.pendingTimers, 0)
  await run.emit('foreground')
  const after = run.controller.getState()
  assert.equal(after.status, 'authenticated')
  if (after.status !== 'authenticated' || before.status !== 'authenticated') return assert.fail()
  assert.notEqual(after.session.token, before.session.token)
  assert.deepEqual(run.requests, [userPath, refreshPath, userPath, userPath])

  const verify = deferred<Response>()
  run.intercept.set(userPath, () => verify.promise)
  await run.emit('background')
  await run.emit('foreground')
  run.coordinator.dispose()
  verify.resolve(json({ id: accountA }))
  await flush()
  assert.strictEqual(run.controller.getState(), after)
  assert.deepEqual(run.subscriberCounts, [0, 0, 0])
  assert.equal(run.pendingTimers, 0)
  await run.emit('background')
  await run.emit('foreground')
  assert.equal(run.requests.length, 5)
  assert.deepEqual(run.reads, [])
})

test('sign-out and email sign-in for another account supersede an outstanding refresh', async t => {
  const run = await setup()
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  const response = deferred<Response>()
  run.intercept.set(refreshPath, () => response.promise)
  await run.advance(240_000)
  assert.deepEqual(run.requests, [userPath, refreshPath])
  await run.controller.signOut()
  assert.deepEqual(await run.slot.load().then(snapshot => snapshot.record), null)
  const replacement = await run.verify(emailB)
  assert.equal(replacement.state.status === 'authenticated' && replacement.state.session.accountId, accountB)
  const winningSlot = await run.slot.load()

  response.resolve(json(run.tokenResponse(accountA)))
  await flush()
  assert.strictEqual(await run.slot.load(), winningSlot)
  assert.strictEqual(run.controller.getState(), replacement.state)
  assert.deepEqual(run.commits, [accountA, accountB])
  assert.equal(run.clearances, 2)
  assert.deepEqual(run.requests, [
    userPath, refreshPath, '/auth/v1/logout?scope=local', '/auth/v1/otp', '/auth/v1/verify', userPath,
  ])
})

test('a shared-slot replacement during refresh wins without promotion or clearance by its old controller', async t => {
  const run = await setup({ autoSync: false })
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  const response = deferred<Response>()
  run.intercept.set(refreshPath, () => response.promise)
  await run.advance(240_000)
  await run.install(accountB)
  const winner = await run.slot.load()
  response.resolve(json(run.tokenResponse(accountA)))
  await flush()
  assert.strictEqual(await run.slot.load(), winner)
  assert.equal(run.controller.getState().status, 'guest')
  await run.emit('background')
  await run.emit('foreground')
  assert.deepEqual(run.requests, [userPath, refreshPath, userPath])
  assert.equal((await run.controller.syncGuestToAccount()).ok, false)
  assert.deepEqual(run.reads, [])
  assert.equal(run.clearances, 0)
})

test('between checks, a same-account reinstall and a replacement after cold failure both end the original binding', async t => {
  const reinstalled = await setup({ autoSync: false })
  t.after(reinstalled.coordinator.dispose)
  await reinstalled.emit('coldStart')
  await reinstalled.install(accountA)
  await reinstalled.emit('background')
  await reinstalled.emit('foreground')
  assert.equal(reinstalled.controller.getState().status, 'guest')
  assert.deepEqual(reinstalled.requests, [userPath])
  assert.deepEqual(reinstalled.reads, [])

  const cold = await setup()
  t.after(cold.coordinator.dispose)
  cold.intercept.set(userPath, () => json({}, 503))
  await cold.emit('coldStart')
  await cold.install(accountB)
  cold.intercept.delete(userPath)
  await cold.advance(1_000)
  assert.equal(cold.controller.getState().status, 'guest')
  assert.deepEqual(cold.requests, [userPath])
  assert.deepEqual(cold.commits, [])
  assert.equal(cold.clearances, 0)
})

test('foreground and connectivity events leave both pending OTP stages in control', async t => {
  const run = await setup({ existing: false })
  t.after(run.coordinator.dispose)
  const request = deferred<Response>()
  run.intercept.set('/auth/v1/otp', () => request.promise)
  const signingIn = run.controller.signIn(signIn(emailA))
  await flush()
  await run.emit('coldStart')
  run.setOnline(false)
  run.setOnline(true)
  await flush()
  assert.deepEqual(run.requests, ['/auth/v1/otp'])
  request.resolve(json({}))
  const pending = (await signingIn).state
  assert.equal(pending.status, 'awaitingEmailOtp')
  if (pending.status !== 'awaitingEmailOtp') return assert.fail()

  await run.emit('background')
  await run.emit('foreground')
  assert.deepEqual(run.requests, ['/auth/v1/otp'])
  const verification = deferred<Response>()
  run.intercept.set('/auth/v1/verify', () => verification.promise)
  const verifying = run.controller.verifyEmailOtp({ challengeId: pending.challenge.challengeId, code: '123456' })
  await run.emit('background')
  await run.emit('foreground')
  assert.deepEqual(run.requests, ['/auth/v1/otp', '/auth/v1/verify'])
  verification.resolve(json(run.tokenResponse(accountA)))
  assert.equal((await verifying).ok, true)
  await flush()
  await run.advance(1)
  assert.equal(run.controller.getState().status, 'authenticated')
  assert.deepEqual(run.commits, [accountA])
  assert.equal(run.clearances, 1)
})

test('pending transfer keeps ownership through resume, while expiry blocks new account transport', async t => {
  const run = await setup({ autoSync: false })
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  const read = deferred<void>()
  run.gateReads(read.promise)
  const syncing = run.controller.syncGuestToAccount()
  await flush()
  assert.deepEqual(run.reads, [accountA])
  await run.emit('background')
  await run.advance(301_000)
  await run.emit('foreground')
  assert.deepEqual(run.requests, [userPath])
  assert.equal((await run.controller.retrySync()).error?.code, 'operationInProgress')
  read.resolve()
  assert.equal((await syncing).syncOutcome?.status, 'authFailure')
  await flush()
  assert.deepEqual(run.requests, [userPath, refreshPath, userPath])
  assert.deepEqual(run.commits, [])
  assert.equal(run.clearances, 0)

  const guest = deferred<void>()
  run.gateGuest(guest.promise)
  const nextSync = run.controller.retrySync()
  await run.emit('background')
  await run.advance(301_000)
  guest.resolve()
  assert.equal((await nextSync).syncOutcome?.status, 'authFailure')
  assert.deepEqual(run.reads, [accountA])
  assert.deepEqual(run.commits, [])
  assert.equal(run.clearances, 0)
})

test('an explicitly cancelled transfer releases its state and lets deferred foreground verification run', async t => {
  const run = await setup({ autoSync: false })
  t.after(run.coordinator.dispose)
  await run.emit('coldStart')
  const read = deferred<void>()
  run.gateReads(read.promise)
  const abort = new AbortController()
  const sync = run.controller.syncGuestToAccount({ signal: abort.signal })
  await flush()
  await run.emit('background')
  await run.emit('foreground')
  assert.deepEqual(run.requests, [userPath])
  abort.abort()
  read.resolve()
  assert.equal((await sync).error?.code, 'aborted')
  await flush()
  await run.advance(1)
  const state = run.controller.getState()
  assert.equal(state.status === 'authenticated' && state.syncStatus, 'idle')
  assert.deepEqual(run.requests, [userPath, userPath])
  assert.deepEqual(run.commits, [])
  assert.equal(run.clearances, 0)
})

for (const method of ['restoreSession', 'recoverSession'] as const) {
  test(method + ' after retry exhaustion preserves the successful receipt and G08 claim', async t => {
    const run = await setup({ retry: { maxRetries: 0, delayMs: () => 1 } })
    t.after(run.coordinator.dispose)
    let claims = 0
    let confirmations = 0
    const feedback = createMergeFeedbackModel({
      controller: run.controller,
      getEvidence: run.getEvidence,
      acknowledgements: {
        async isAcknowledged() { return claims > 0 },
        async claim() { claims++; return true },
      },
    })
    t.after(feedback.dispose)
    feedback.subscribe(() => { if (feedback.getState().status === 'success') confirmations++ })
    await run.emit('coldStart')
    const first = run.controller.getState()
    assert.equal(first.status === 'authenticated' && first.syncStatus, 'synced')
    assert.equal(claims, 1)

    run.intercept.set(userPath, () => json({}, 503))
    await run.advance(240_000)
    assert.equal(run.controller.getState().status, 'expired')
    run.intercept.delete(userPath)
    run.setOnline(false)
    run.setOnline(true)
    await flush()
    assert.equal(run.controller.getState().status, 'expired')

    const restored = await run.controller[method]()
    await flush()
    assert.equal(restored.ok, true)
    assert.equal(restored.state.status === 'authenticated' && restored.state.syncStatus, 'synced')
    if (first.status !== 'authenticated' || restored.state.status !== 'authenticated') return assert.fail()
    assert.strictEqual(restored.state.lastSyncOutcome, first.lastSyncOutcome)
    assert.deepEqual(run.requests, [userPath, refreshPath, userPath, userPath])
    assert.deepEqual(run.reads, [accountA])
    assert.deepEqual(run.commits, [accountA])
    assert.equal(run.clearances, 1)
    assert.equal(claims, 1)
    assert.equal(confirmations, 1)
    assert.equal(run.pendingTimers, 1)
    await run.advance(240_000)
    assert.deepEqual(run.requests.slice(-2), [refreshPath, userPath])
  })

  test(method + ' after retryable verification preserves the failed transfer for explicit retry', async t => {
    const run = await setup()
    t.after(run.coordinator.dispose)
    run.failCommit(true)
    await run.emit('coldStart')
    const original = run.controller.getState()
    assert.equal(original.status === 'authenticated' && original.syncStatus, 'syncFailed')
    run.intercept.set(userPath, () => json({}, 503))
    await run.advance(240_000)
    assert.equal(run.controller.getState().status, 'expired')

    run.intercept.delete(userPath)
    run.failCommit(false)
    const restored = await run.controller[method]()
    await flush()
    assert.equal(restored.ok, true)
    assert.equal(restored.state.status === 'authenticated' && restored.state.syncStatus, 'syncFailed')
    if (original.status !== 'authenticated' || restored.state.status !== 'authenticated') return assert.fail()
    assert.strictEqual(restored.state.lastSyncOutcome, original.lastSyncOutcome)
    assert.strictEqual(restored.state.lastError, original.lastError)
    assert.deepEqual(run.reads, [accountA])
    assert.deepEqual(run.commits, [accountA])
    assert.equal(run.clearances, 0)
    assert.equal((await run.controller.retrySync()).ok, true)
    assert.deepEqual(run.keys, ['synthetic-existing-attempt', 'synthetic-existing-attempt'])
    assert.equal(run.clearances, 1)
  })

  for (const replacement of [accountA, accountB]) {
    const replacementKind = replacement === accountA ? 'same-account reinstall' : 'different-account replacement'
    test(method + ' rejects a ' + replacementKind + ' after suspension', async t => {
      const run = await setup()
      t.after(run.coordinator.dispose)
      await run.emit('coldStart')
      run.intercept.set(userPath, () => json({}, 503))
      await run.advance(240_000)
      assert.equal(run.controller.getState().status, 'expired')
      await run.install(replacement)
      const winner = await run.slot.load()
      run.intercept.delete(userPath)

      for (const operation of [method, 'restoreSession', 'recoverSession'] as const) {
        const outcome = await run.controller[operation]()
        assert.equal(outcome.state.status, 'guest')
        assert.equal(outcome.ok, false)
      }
      assert.equal((await run.controller.retrySync()).ok, false)
      assert.strictEqual(await run.slot.load(), winner)
      assert.deepEqual(run.requests, [userPath, refreshPath, userPath])
      assert.deepEqual(run.reads, [accountA])
      assert.deepEqual(run.commits, [accountA])
      assert.equal(run.clearances, 1)

      const signedIn = await run.verify(emailB)
      assert.equal(signedIn.state.status === 'authenticated' && signedIn.state.session.accountId, accountB)
    })
  }
}
