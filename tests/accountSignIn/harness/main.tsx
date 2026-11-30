import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AccountSessionController } from '../../../src/accountAuth/controller.ts'
import type { AuthProvider } from '../../../src/accountAuth/provider.ts'
import type { AuthProviderSignInResult, VerifiedAuthSession } from '../../../src/accountAuth/types.ts'
import { EmailCodeSignIn } from '../../../src/accountSignIn/EmailCodeSignIn.tsx'
import { createMockAuthorizedAccountTransport, parseAccountId } from '../../../src/accountSync/index.ts'
import type { AccountTransportFetchResult, AuthorizedAccountTransport } from '../../../src/accountSync/index.ts'
import '../../../src/index.css'
import '../../../src/App.css'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function pendingResult(signal?: AbortSignal) {
  return { ...deferred<AuthProviderSignInResult>(), signal }
}

const requests: ReturnType<typeof pendingResult>[] = []
const verifications: ReturnType<typeof pendingResult>[] = []
const verificationInputs: Array<{ challengeId: string; code: string }> = []
const submittedEmails: string[] = []
const session: VerifiedAuthSession = {
  accountId: parseAccountId('550e8400-e29b-41d4-a716-446655440000')!,
  method: 'emailOtp',
  verificationSource: 'serverVerified',
  token: 'synthetic-private-session-marker',
}
const provider: AuthProvider = {
  restoreSession: async () => ({
    status: 'expired',
    reason: 'sessionExpired',
    message: 'raw provider marker',
  }),
  recoverSession: async () => ({ status: 'guest' }),
  signOut: async () => ({ status: 'signedOut' }),
  signIn: (request, { signal } = {}) => {
    if (request.method === 'emailOtp') submittedEmails.push(request.email)
    const operation = pendingResult(signal)
    requests.push(operation)
    return operation.promise
  },
  verifyEmailOtp: (request, { signal } = {}) => {
    verificationInputs.push(request)
    const operation = pendingResult(signal)
    verifications.push(operation)
    return operation.promise
  },
}

const syncMode = new URLSearchParams(location.search).get('sync')
const mockTransport = createMockAuthorizedAccountTransport()
const fetchResult = deferred<AccountTransportFetchResult>()
const transport: AuthorizedAccountTransport = {
  getAccount: async (auth, options) => syncMode === 'fail'
    ? fetchResult.promise
    : mockTransport.getAccount(auth, options),
  commitAccount: async (auth, payload, options) => {
    const result = await mockTransport.commitAccount(auth, payload, options)
    if (syncMode === 'duplicate' && result.status === 'committed') {
      // Submit the same idempotent commit twice so the mock returns its contract-valid duplicate.
      const duplicate = await mockTransport.commitAccount(auth, payload, options)
      if (duplicate.status !== 'alreadyCommittedDuplicate') {
        throw new Error('Expected the repeated mock commit to return a duplicate acknowledgement.')
      }
      return duplicate
    }
    if (syncMode === 'unverified' && result.status === 'committed') {
      return { ...result, receipt: { ...result.receipt, committedGuestFingerprint: 'wrong' } }
    }
    if (syncMode === 'unresolved' && result.status === 'committed') {
      return {
        ...result,
        receipt: { ...result.receipt, unresolvedCount: 1, unresolvedPersistedOnServer: true },
      }
    }
    return result
  },
}
const controller = new AccountSessionController(provider, syncMode ? {
  guest: { envelope: {
    schemaVersion: 2,
    data: {
      completedChallenges: {},
      inProgressChallenges: {},
      savedChallenges: {},
      savedScriptures: [],
      lastOpenedChallenge: null,
      earnedAwards: {},
    },
  } },
  transport,
  defaultSyncOptions: { maxRetries: 1 },
} : undefined)

const root = createRoot(document.getElementById('root')!)
function mount(show = true) {
  root.render(
    <StrictMode>
      <main style={{ padding: '1rem' }}>
        <h1>Simulated sign-in</h1>
        <p>Test provider only. No email is sent.</p>
        {show && <EmailCodeSignIn controller={controller} />}
      </main>
    </StrictMode>,
  )
}
mount()

const harness = {
  mount,
  state: () => controller.getState().status,
  restore: () => controller.restoreSession().then(() => undefined),
  signOut: () => controller.signOut().then(() => undefined),
  calls: () => ({ submittedEmails, verificationInputs }),
  aborted: (kind: 'request' | 'verify', index: number) =>
    (kind === 'request' ? requests : verifications)[index].signal?.aborted,
  finishRequest: (index: number, result: AuthProviderSignInResult) => requests[index].resolve(result),
  finishVerification: (index: number, result: AuthProviderSignInResult | 'authenticated' | 'unverified') => {
    if (result === 'authenticated') verifications[index].resolve({ status: 'authenticated', session })
    else if (result === 'unverified') {
      verifications[index].resolve({
        status: 'authenticated',
        session: { ...session, verificationSource: 'untrusted' as VerifiedAuthSession['verificationSource'] },
      })
    } else verifications[index].resolve(result)
  },
  failSync: () => fetchResult.resolve({ status: 'networkError', retryable: false, message: 'raw provider marker' }),
}

declare global {
  interface Window {
    emailSignInHarness: typeof harness
  }
}
window.emailSignInHarness = harness
