import { randomUUID } from 'node:crypto'
import { setImmediate as flush } from 'node:timers/promises'
import { test } from 'node:test'
import {
  createAccountSessionController,
  createInMemoryAuthTokenStore,
  createSessionLifecycleCoordinator,
  createSupabaseGoTrueAuthProvider,
  type AccountSessionState,
  type StoredAuthTokens,
} from '../../src/accountAuth/index.ts'
import { parseAccountId } from '../../src/accountSync/index.ts'
import type { AppLifecycleListener } from '../../src/native/lifecycleAdapter.ts'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('River Summit local GoTrue: ' + message)
}

function nextState(
  controller: ReturnType<typeof createAccountSessionController>,
  phase: string,
  start: () => void,
  matches: (state: AccountSessionState) => boolean,
): Promise<AccountSessionState> {
  return new Promise((resolve, reject) => {
    const unsubscribe = controller.subscribe(state => {
      if (!matches(state)) return
      clearTimeout(timer)
      unsubscribe()
      resolve(state)
    })
    const timer = setTimeout(() => {
      unsubscribe()
      reject(new Error('River Summit local GoTrue: ' + phase + ' ended in state ' + controller.getState().status))
    }, 15_000)
    start()
  })
}

test('pinned local GoTrue verifies and rotates the same installation before expiry', {
  skip: process.env.RIVER_SUMMIT_LOCAL_GO_TRUE === '1' ? false : 'requires the guarded disposable GoTrue stack',
  timeout: 30_000,
}, async t => {
  const origin = process.env.RIVER_SUMMIT_LOCAL_API_ORIGIN ?? ''
  const key = process.env.RIVER_SUMMIT_LOCAL_PUBLISHABLE_KEY ?? ''
  check(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin) && new URL(origin).origin === origin,
    'expected an IPv4 loopback origin')
  check(/^sb_publishable_[A-Za-z0-9_-]{8,}$/.test(key), 'expected a local publishable key')

  const paths: string[] = []
  const loopbackFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    check(url.origin === origin && !url.username && !url.password, 'remote requests are forbidden')
    check(url.pathname.startsWith('/auth/v1/'), 'expected the Supabase auth route prefix')
    paths.push(url.pathname)
    // The standalone GoTrue container provides these same routes without Kong's prefix.
    url.pathname = url.pathname.slice('/auth/v1'.length)
    return fetch(url, { ...init, redirect: 'error' })
  }

  const signup = await loopbackFetch(origin + '/auth/v1/signup', {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'river-summit-' + randomUUID() + '@example.test',
      password: randomUUID(),
    }),
    signal: AbortSignal.timeout(8_000),
  })
  check(signup.ok, 'the disposable stack did not issue a seeded session (HTTP ' + signup.status + ')')
  const issued = await signup.json() as {
    user?: { id?: string }
    access_token?: string
    refresh_token?: string
    expires_at?: number
    expires_in?: number
  }
  const accountId = parseAccountId(issued.user?.id)
  const initialWall = Date.now()
  const expiresAt = issued.expires_at !== undefined
    ? issued.expires_at * 1000
    : initialWall + Number(issued.expires_in) * 1000
  check(accountId && issued.access_token && issued.refresh_token && expiresAt > initialWall + 60_000,
    'the seeded session did not have the expected identity and lifetime')
  const record: StoredAuthTokens = {
    version: 1, method: 'emailOtp', accountId, expiresAt,
    accessToken: issued.access_token, refreshToken: issued.refresh_token,
  }
  const tokenStore = createInMemoryAuthTokenStore()
  const installed = await tokenStore.compareAndSet((await tokenStore.load()).revision, { kind: 'install', tokens: record })
  check(installed, 'could not seed the disposable session slot')

  let now = initialWall
  let listener: AppLifecycleListener = () => {}
  let scheduled: { delay: number; callback: () => void } | undefined
  const clock = { now: () => now, monotonicNow: () => now - initialWall }
  const provider = createSupabaseGoTrueAuthProvider({ url: origin, apiKey: key, tokenStore, now: clock.now, fetch: loopbackFetch })
  const controller = createAccountSessionController(provider, { now: clock.now })
  const coordinator = createSessionLifecycleCoordinator({
    controller,
    clock,
    lifecycle: { subscribe(handle) { listener = handle; return () => { listener = () => {} } } },
    connectivity: { isOnline: () => true, subscribe: () => () => {} },
    schedule(delay, callback) {
      const timer = { delay, callback }
      scheduled = timer
      return () => { if (scheduled === timer) scheduled = undefined }
    },
  })
  t.after(coordinator.dispose)

  const restored = await nextState(controller, 'cold restore', () => listener('coldStart'),
    state => state.status === 'authenticated')
  await flush()
  check(restored.status === 'authenticated' && restored.session.accountId === accountId, 'restoration changed the account')
  check(scheduled?.delay === expiresAt - initialWall - 60_000, 'renewal did not use the provider leeway')
  const trigger = scheduled.callback
  now = expiresAt - 60_000
  const renewed = await nextState(controller, 'proactive renewal', trigger,
    state => state !== restored && state.status === 'authenticated')
  check(renewed.status === 'authenticated' && renewed.session.accountId === accountId, 'renewal changed the account')
  const rotated = await tokenStore.load()
  check(rotated.owner === installed.owner && rotated.revision !== installed.revision, 'rotation changed the installation owner')
  check(paths.join(',') === '/auth/v1/signup,/auth/v1/user,/auth/v1/token,/auth/v1/user',
    'expected a refresh followed by GoTrue user verification before expiry')

  const signedOut = await controller.signOut()
  check(signedOut.state.status === 'guest' && !signedOut.error && (await tokenStore.load()).record === null,
    'sign-out did not clear the local installation')
})
