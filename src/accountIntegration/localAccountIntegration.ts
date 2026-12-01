import {
  createAccountSessionController,
  createInMemoryAuthTokenStore,
  createSessionLifecycleCoordinator,
  createSupabaseGoTrueAuthProvider,
} from '../accountAuth/index.ts'
import { createMergeFeedbackModel, type MergeAcknowledgements } from '../accountFeedback/mergeFeedbackModel.ts'
import { createLocalSupabaseMergeAcknowledgements } from '../accountFeedback/supabaseMergeAcknowledgements.ts'
import type { CommittedMergeEvidence, MergeReceiptIdentity } from '../accountFeedback/verifiedMerge.ts'
import { createBrowserSessionInputs, type LocalSessionInputs } from './browserSessionInputs.ts'
import {
  computeGuestPayloadFingerprint,
  SupabasePostgrestTransport,
  type AuthorizedAccountTransport,
  type GuestReconciliationInput,
} from '../accountSync/index.ts'
import { defaultGuestParticipationStore } from '../participation/defaultGuestStore.ts'
import { defaultGuestShelfStore } from '../shelfPersistence/defaultGuestShelfStore.ts'

export function requireLoopbackOrigin(value: string): string {
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(value) || new URL(value).origin !== value) {
    throw new Error('The account harness requires an explicit IPv4 loopback HTTP origin.')
  }
  return value
}

interface LocalAccountOptions {
  readonly apiOrigin: string
  readonly publishableKey: string
  readonly mode: 'transfer' | 'readback'
  readonly acknowledgementFixture?: MergeAcknowledgements
  readonly sessionInputs?: LocalSessionInputs
  readonly fetch?: typeof fetch
}

async function readCommittedGuest(): Promise<GuestReconciliationInput> {
  await Promise.all([defaultGuestParticipationStore.whenReady(), defaultGuestShelfStore.whenReady()])
  const participation = defaultGuestParticipationStore.getSnapshot()
  const shelf = defaultGuestShelfStore.getSnapshot()
  if (participation.health !== 'ok' || shelf.health !== 'ok' ||
      participation.hasPendingWrites || shelf.hasPendingWrites) {
    throw new Error('Guest activity is not ready for transfer.')
  }
  return structuredClone({
    envelope: { schemaVersion: 3, data: participation.committedData },
    namespace: 'cms',
    ...(shelf.state.months.length || shelf.state.activeFocusMonth ? { shelf: shelf.state } : {}),
  })
}

/** One explicitly opted-in browser host. No runtime or production entry imports this module. */
export function createLocalAccountIntegration(options: LocalAccountOptions) {
  requireLoopbackOrigin(window.location.origin)
  const url = requireLoopbackOrigin(options.apiOrigin)
  // Require the CLI's publishable key shape and follow no redirects with account credentials.
  if (!/^sb_publishable_[A-Za-z0-9_-]{8,}$/.test(options.publishableKey)) {
    throw new Error('The account harness requires a local publishable key.')
  }
  const inputs = options.sessionInputs ?? createBrowserSessionInputs()
  const now = () => inputs.clock.now()
  const request = options.fetch ?? fetch
  const lifetime = new AbortController()
  const fetchLocal: typeof fetch = (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input)
    if (target.origin !== url || target.username || target.password) {
      throw new Error('Account request is outside the configured local origin.')
    }
    const requestSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const signal = requestSignal ? AbortSignal.any([requestSignal, lifetime.signal]) : lifetime.signal
    signal.throwIfAborted()
    return request(input, { ...init, signal, redirect: 'error' })
  }
  const tokenStore = createInMemoryAuthTokenStore()
  const local = { url, apiKey: options.publishableKey, fetch: fetchLocal }
  const provider = createSupabaseGoTrueAuthProvider({ ...local, tokenStore, now })
  const remote = new SupabasePostgrestTransport({ ...local, now })

  interface Installation {
    readonly accountId: string
    readonly lifetime: AbortController
  }

  let installation: Installation | undefined
  function endInstallation() {
    installation?.lifetime.abort()
    installation = undefined
    attempt.guest = undefined
    attempt.evidence = undefined
  }
  const attempt = {
    owner: undefined as Installation | undefined,
    key: crypto.randomUUID(),
    guest: undefined as GuestReconciliationInput | undefined,
    fingerprint: undefined as string | undefined,
    evidence: undefined as CommittedMergeEvidence | undefined,
  }

  const transport: AuthorizedAccountTransport = {
    getAccount(session, options) {
      if (!installation || installation !== attempt.owner || session.accountId !== installation.accountId) {
        return Promise.resolve({ status: 'aborted', message: 'The guest transfer installation ended.' })
      }
      return remote.getAccount(session, options)
    },
    async commitAccount(session, payload, request) {
      const owner = installation
      if (!owner || owner !== attempt.owner || session.accountId !== owner.accountId || !attempt.guest ||
          payload.idempotencyKey !== attempt.key || payload.guestPayloadFingerprint !== attempt.fingerprint) {
        return { status: 'rejected', reason: 'invalidPayload', message: 'The guest transfer no longer matches the original attempt.' }
      }
      const guest = attempt.guest
      const result = await remote.commitAccount(session, payload, request)
      // A duplicate's envelope can reflect a later write. Never substitute it for original evidence.
      if (installation === owner && !request?.signal?.aborted && result.status === 'committed') {
        attempt.evidence = { guest, committedEnvelope: result.committedEnvelope }
      }
      return result
    },
  }

  const controller = createAccountSessionController(provider, {
    transport,
    now,
    guest: {
      async getSnapshot() {
        const owner = installation
        if (!owner || owner !== attempt.owner) throw new Error('The guest transfer installation ended.')
        const current = await readCommittedGuest()
        owner.lifetime.signal.throwIfAborted()
        if (!attempt.guest) {
          attempt.guest = current
          attempt.fingerprint = computeGuestPayloadFingerprint(current)
        }
        return current
      },
    },
    autoSyncOnSignIn: false,
    defaultSyncOptions: { clearGuestStorageOnSuccess: false, maxRetries: 1 },
  })

  function currentSession() {
    const state = controller.getState()
    if (!lifetime.signal.aborted && state.status === 'authenticated' &&
        state.session.accountId === installation?.accountId && state.session.verificationSource === 'serverVerified' &&
        (state.session.expiresAt === undefined || state.session.expiresAt > now())) return state.session
  }

  const unsubscribe = controller.subscribe(state => {
    if (state.status === 'signingOut' || state.status === 'signingIn' || state.status === 'guest' ||
        (state.status === 'expired' && controller.lifecycleRenewalLeewayMs === undefined)) endInstallation()
    if (lifetime.signal.aborted || state.status !== 'authenticated' ||
        state.session.verificationSource !== 'serverVerified') return
    if (installation?.accountId !== state.session.accountId) {
      endInstallation()
      installation = { accountId: state.session.accountId, lifetime: new AbortController() }
    }
    const owner = installation
    const outcome = state.lastSyncOutcome
    const evidence = attempt.evidence
    if (attempt.owner === owner && state.syncStatus === 'synced' && outcome?.status === 'committed' &&
        evidence && !evidence.originalOutcome && evidence.committedEnvelope.revision === outcome.committedRevision) {
      attempt.evidence = { ...evidence, originalOutcome: outcome }
    }
    if (options.mode !== 'transfer' || attempt.owner) return
    attempt.owner = owner
    // Let the controller finish publishing its sign-in transition before starting sync.
    queueMicrotask(() => {
      if (installation === owner && currentSession()) {
        void controller.syncGuestToAccount({ idempotencyKey: attempt.key, signal: owner.lifetime.signal })
      }
    })
  })

  const backing = options.acknowledgementFixture ?? createLocalSupabaseMergeAcknowledgements({
    ...local,
    getSession: currentSession,
  })
  async function acknowledge(method: keyof MergeAcknowledgements, receipt: MergeReceiptIdentity, signal: AbortSignal) {
    const owner = installation
    if (!owner || owner !== attempt.owner || currentSession()?.accountId !== receipt.accountId) {
      throw new Error('Acknowledgement installation is unavailable.')
    }
    // Renewal can rotate the bearer. Installation replacement must cancel both
    // dispatch and completion, even when the new bearer belongs to the same account.
    const bound = AbortSignal.any([signal, owner.lifetime.signal, lifetime.signal])
    bound.throwIfAborted()
    const result = await backing[method](receipt, bound)
    bound.throwIfAborted()
    if (!currentSession()) throw new Error('Acknowledgement authority is unavailable.')
    return result
  }

  const feedback = createMergeFeedbackModel({
    controller,
    acknowledgements: {
      isAcknowledged: (receipt, signal) => acknowledge('isAcknowledged', receipt, signal),
      claim: (receipt, signal) => acknowledge('claim', receipt, signal),
    },
    getRetryKey: accountId => installation === attempt.owner && installation?.accountId === accountId
      ? attempt.key
      : undefined,
    getEvidence(receipt) {
      const evidence = attempt.evidence
      if (installation === attempt.owner && evidence?.committedEnvelope.accountId === receipt.accountId &&
          evidence.committedEnvelope.revision === receipt.durableRevision) return evidence
    },
  })
  const lifecycle = createSessionLifecycleCoordinator({ ...inputs, controller })

  return {
    controller,
    feedback,
    async readAccount() {
      const owner = installation
      const session = currentSession()
      if (!owner || !session) return
      const result = await remote.getAccount(session, { signal: owner.lifetime.signal })
      if (installation === owner && currentSession()) return result
    },
    dispose() {
      if (lifetime.signal.aborted) return
      lifecycle.dispose()
      lifetime.abort()
      endInstallation()
      unsubscribe()
      feedback.dispose()
      void controller.signOut({ signal: lifetime.signal })
    },
  }
}

export type LocalAccountIntegration = ReturnType<typeof createLocalAccountIntegration>
