/** Sable Harbor #251. Run only through the guarded local Supabase acceptance runner. */
import { randomUUID } from 'node:crypto'
import { describe, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  createAccountSessionController,
  createInMemoryAuthTokenStore,
  createSupabaseGoTrueAuthProvider,
} from '../../src/accountAuth/index.ts'
import type { AuthActionOutcome, StoredAuthTokens } from '../../src/accountAuth/index.ts'
import { SupabasePostgrestTransport } from '../../src/accountSync/index.ts'
import type { GuestReconciliationInput } from '../../src/accountSync/index.ts'
import { bearer, http, loadStack, signUpUser, skipReason } from './lib/localStack.ts'

const EXPIRY_MS = 600_000
const MAIL_SUBJECT = 'Bibleberry local sign-in code'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`OTP acceptance: ${message}`)
}

function challengeId(outcome: AuthActionOutcome): string {
  check(outcome.ok && outcome.state.status === 'awaitingEmailOtp', 'controller did not start an email challenge')
  return outcome.state.challenge.challengeId
}

function session(outcome: AuthActionOutcome) {
  check(outcome.ok && outcome.state.status === 'authenticated', 'controller did not authenticate')
  check(outcome.state.session.method === 'emailOtp' && outcome.state.session.token, 'expected an email OTP session with a token')
  return outcome.state.session
}

function createClient() {
  const stack = loadStack()
  const inbox = process.env.SB1_MAILPIT_URL
  check(inbox && /^http:\/\/127\.0\.0\.1:[0-9]+$/.test(inbox), 'expected the guarded loopback Mailpit URL')
  const tokenStore = createInMemoryAuthTokenStore()
  const makeProvider = (store = tokenStore) => createSupabaseGoTrueAuthProvider({
    url: stack.apiUrl,
    apiKey: stack.publishableKey,
    tokenStore: store,
  })
  const provider = makeProvider()

  async function mailJson<T>(path: string): Promise<T> {
    try {
      const response = await fetch(`${inbox}${path}`, {
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
      })
      if (response.ok) return await response.json() as T
    } catch {
      // Keep network and parser diagnostics out of the test reporter.
    }
    throw new Error('OTP acceptance: Mailpit request failed')
  }

  async function readCode(email: string, previousMessageId?: string) {
    const query = new URLSearchParams({ query: `to:${email}` })
    const deadline = Date.now() + 15_000
    do {
      const { messages } = await mailJson<{
        messages: Array<{ ID: string; To: Array<{ Address: string }>; Subject: string }>
      }>(`/api/v1/search?${query}`)
      const message = messages.find(candidate => candidate.ID !== previousMessageId
        && candidate.To.some(recipient => recipient.Address === email))
      if (message) {
        check(message.Subject === MAIL_SUBJECT, 'unexpected OTP mail subject')
        const { HTML } = await mailJson<{ HTML: string }>(`/api/v1/message/${encodeURIComponent(message.ID)}`)
        const match = /<strong>(\d{6})<\/strong>/.exec(HTML)
        check(match && !/<a\b/i.test(HTML), 'email must render a six digit code without a sign-in link')
        return { id: message.ID, code: match[1] }
      }
      await delay(250)
    } while (Date.now() < deadline)
    throw new Error('OTP acceptance: no code email arrived in Mailpit')
  }

  async function expectServerRejection(email: string, code: string) {
    const result = await http(stack, 'POST', '/auth/v1/verify', { body: { type: 'email', email, token: code } })
    const body = result.body as { error_code?: string } | null
    check(result.status === 403 && body?.error_code === 'otp_expired', 'GoTrue did not reject the old code')
  }

  return { stack, tokenStore, provider, makeProvider, readCode, expectServerRejection }
}

describe('R13-2B real local email OTP', {
  skip: skipReason || (process.env.SB1_RUN_EMAIL_OTP === '1' ? false : 'enable SB1_RUN_EMAIL_OTP via the guarded runner'),
  concurrency: true,
}, () => {
  test('new user code, invalid code guest retention, replay, PostgREST, restore, recovery and sign-out', async () => {
    const { stack, tokenStore, provider, makeProvider, readCode, expectServerRejection } = createClient()
    const transport = new SupabasePostgrestTransport({ url: stack.apiUrl, apiKey: stack.publishableKey })
    const key = 'cms:sable-harbor-otp'
    let guest: GuestReconciliationInput = {
      envelope: {
        schemaVersion: 2,
        data: {
          completedChallenges: { [key]: { completedOn: '2026-11-19' } },
          inProgressChallenges: {},
          savedChallenges: {},
          savedScriptures: [],
          lastOpenedChallenge: null,
          earnedAwards: {},
        },
      },
    }
    const original = JSON.stringify(guest)
    let clearCalls = 0
    const controller = createAccountSessionController(provider, {
      transport,
      guest: {
        getSnapshot: () => structuredClone(guest),
        clearGuestStorage: decision => {
          if (!decision.shouldClearGuestStorage) return false
          clearCalls += 1
          guest = { envelope: { schemaVersion: 2, data: {} } }
          return true
        },
      },
    })
    const email = `sb1-otp-${randomUUID()}@example.test`
    const id = challengeId(await controller.signIn({ method: 'emailOtp', email }))
    const { code } = await readCode(email)
    const wrongCode = code === '000000' ? '000001' : '000000'
    const wrong = await controller.verifyEmailOtp({ challengeId: id, code: wrongCode })
    check(!wrong.ok && wrong.error?.reason === 'invalidOtpCode', 'wrong code did not fail closed')
    check(wrong.state.status === 'awaitingEmailOtp' && (await tokenStore.load()).record === null, 'wrong code promoted a session')
    check(JSON.stringify(guest) === original, 'wrong code changed guest storage')

    const verified = await controller.verifyEmailOtp({ challengeId: id, code })
    const verifiedSession = session(verified)
    check(verified.state.status === 'authenticated' && verified.state.syncStatus === 'synced', 'verified guest transfer did not sync')
    check(clearCalls === 1, 'durable transfer did not clear guest storage once')
    const read = await transport.getAccount(verifiedSession)
    check(read.status === 'found' && Boolean(read.envelope.data.completedChallenges?.[key]), 'PostgREST did not return the transferred progress')
    check(read.envelope.accountId === verifiedSession.accountId, 'PostgREST account does not match the verified identity')

    const replay = await provider.verifyEmailOtp({ challengeId: id, code })
    check(replay.status === 'unauthorized' && replay.reason === 'challengeExpired', 'provider accepted a consumed challenge')
    await expectServerRejection(email, code)

    const restored = session(await createAccountSessionController(makeProvider()).restoreSession())
    check(restored.accountId === verifiedSession.accountId, 'restore changed the verified account')
    const recoveredController = createAccountSessionController(makeProvider())
    const recovered = session(await recoveredController.recoverSession())
    check(recovered.accountId === verifiedSession.accountId, 'refresh changed the verified account')
    check((await transport.getAccount(recovered)).status === 'found', 'refreshed token failed at PostgREST')
    const rotated = (await tokenStore.load()).record as StoredAuthTokens | null
    check(rotated, 'refresh did not persist a session')
    const signedOut = await recoveredController.signOut()
    check(signedOut.ok && signedOut.state.status === 'guest' && !signedOut.error, 'sign-out did not complete')
    check((await tokenStore.load()).record === null, 'sign-out retained local tokens')
    const staleStore = createInMemoryAuthTokenStore()
    const empty = await staleStore.load()
    check(await staleStore.compareAndSet(empty.revision, { kind: 'install', tokens: rotated }) !== null,
      'could not seed the stale-session assertion')
    check((await makeProvider(staleStore).recoverSession()).status === 'expired', 'signed-out refresh token was still usable')
  })

  test('existing user receives a replacement code and only the newest code authenticates', async () => {
    const { stack, provider, readCode } = createClient()
    const existing = await signUpUser(stack, 'otp-existing')
    const controller = createAccountSessionController(provider)
    const firstId = challengeId(await controller.signIn({ method: 'emailOtp', email: existing.email }))
    const first = await readCode(existing.email)
    // The pinned CLI default enforces a one-second per-address resend interval.
    await delay(1_100)
    const secondId = challengeId(await controller.signIn({ method: 'emailOtp', email: existing.email }))
    const second = await readCode(existing.email, first.id)
    check(first.code !== second.code, 'resend generated the same random code')
    const superseded = await provider.verifyEmailOtp({ challengeId: firstId, code: first.code })
    check(superseded.status === 'unauthorized' && superseded.reason === 'challengeExpired', 'provider accepted a superseded challenge')
    const oldCode = await controller.verifyEmailOtp({ challengeId: secondId, code: first.code })
    check(!oldCode.ok && oldCode.error?.reason === 'invalidOtpCode', 'GoTrue accepted a superseded code')
    const verified = session(await controller.verifyEmailOtp({ challengeId: secondId, code: second.code }))
    check(verified.accountId === existing.id, 'OTP did not authenticate the existing password-grant identity')
    const identity = await http(stack, 'GET', '/auth/v1/user', { headers: bearer(verified.token!) })
    check(identity.status === 200 && (identity.body as { id?: string }).id === existing.id, 'GoTrue user did not match the existing identity')
    const signedOut = await controller.signOut()
    check(signedOut.ok && !signedOut.error, 'existing user sign-out did not complete')
  })

  test('an unused delivered code expires at both the provider and GoTrue', { timeout: EXPIRY_MS + 60_000 }, async () => {
    const { provider, readCode, tokenStore, expectServerRejection } = createClient()
    const controller = createAccountSessionController(provider)
    const email = `sb1-expiry-${randomUUID()}@example.test`
    const id = challengeId(await controller.signIn({ method: 'emailOtp', email }))
    const { code } = await readCode(email)
    // Start the wait from observed delivery so the code is older than both real timers.
    await delay(EXPIRY_MS + 1_000)
    const expired = await provider.verifyEmailOtp({ challengeId: id, code })
    check(expired.status === 'unauthorized' && expired.reason === 'challengeExpired', 'provider accepted a timed out challenge')
    await expectServerRejection(email, code)
    check((await tokenStore.load()).record === null, 'expiry left a stored session')
  })
})
