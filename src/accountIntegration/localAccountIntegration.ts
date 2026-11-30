import {
  createAccountSessionController,
  createInMemoryAuthTokenStore,
  createSupabaseGoTrueAuthProvider,
} from '../accountAuth/index.ts'
import { createMergeFeedbackModel, type MergeAcknowledgements } from '../accountFeedback/mergeFeedbackModel.ts'
import type { CommittedMergeEvidence } from '../accountFeedback/verifiedMerge.ts'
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
  readonly acknowledgements: MergeAcknowledgements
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
  const lifetime = new AbortController()
  const fetchLocal: typeof fetch = (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input)
    if (target.origin !== url || target.username || target.password) {
      throw new Error('Account request is outside the configured local origin.')
    }
    const requestSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const signal = requestSignal ? AbortSignal.any([requestSignal, lifetime.signal]) : lifetime.signal
    return fetch(input, { ...init, signal, redirect: 'error' })
  }
  const tokenStore = createInMemoryAuthTokenStore()
  const provider = createSupabaseGoTrueAuthProvider({ url, apiKey: options.publishableKey, tokenStore, fetch: fetchLocal })
  const remote = new SupabasePostgrestTransport({ url, apiKey: options.publishableKey, fetch: fetchLocal })
  const attempt = {
    accountId: undefined as string | undefined,
    key: crypto.randomUUID(),
    guest: undefined as GuestReconciliationInput | undefined,
    fingerprint: undefined as string | undefined,
    evidence: undefined as CommittedMergeEvidence | undefined,
  }

  const transport: AuthorizedAccountTransport = {
    getAccount: (session, request) => remote.getAccount(session, request),
    async commitAccount(session, payload, request) {
      if (session.accountId !== attempt.accountId || !attempt.guest || payload.idempotencyKey !== attempt.key ||
          payload.guestPayloadFingerprint !== attempt.fingerprint) {
        return { status: 'rejected', reason: 'invalidPayload', message: 'The guest transfer no longer matches the original attempt.' }
      }
      const guest = attempt.guest
      const result = await remote.commitAccount(session, payload, request)
      // A duplicate's envelope can reflect a later write. Never substitute it for original evidence.
      if (!request?.signal?.aborted && result.status === 'committed') {
        attempt.evidence = { guest, committedEnvelope: result.committedEnvelope }
      }
      return result
    },
  }

  const controller = createAccountSessionController(provider, {
    transport,
    guest: {
      async getSnapshot() {
        const current = await readCommittedGuest()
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

  let started = false
  let disposed = false
  const unsubscribe = controller.subscribe(state => {
    if (state.status === 'authenticated' && state.session.accountId === attempt.accountId &&
        state.syncStatus === 'synced' && state.lastSyncOutcome?.status === 'committed' &&
        attempt.evidence && attempt.evidence.committedEnvelope.revision === state.lastSyncOutcome.committedRevision) {
      attempt.evidence = { ...attempt.evidence, originalOutcome: state.lastSyncOutcome }
    }
    if (options.mode !== 'transfer' || started || state.status !== 'authenticated' ||
        state.session.verificationSource !== 'serverVerified') return
    started = true
    attempt.accountId = state.session.accountId
    // Let the controller finish publishing its sign-in transition before starting sync.
    queueMicrotask(() => {
      if (!disposed && controller.getState() === state) {
        void controller.syncGuestToAccount({ idempotencyKey: attempt.key })
      }
    })
  })

  const feedback = createMergeFeedbackModel({
    controller,
    acknowledgements: options.acknowledgements,
    getRetryKey: accountId => accountId === attempt.accountId ? attempt.key : undefined,
    getEvidence(receipt) {
      const evidence = attempt.evidence
      if (evidence?.committedEnvelope.accountId === receipt.accountId &&
          evidence.committedEnvelope.revision === receipt.durableRevision) return evidence
    },
  })

  return {
    controller,
    feedback,
    async readAccount() {
      const state = controller.getState()
      if (disposed || state.status !== 'authenticated' || state.session.verificationSource !== 'serverVerified') return
      const result = await remote.getAccount(state.session)
      if (!disposed && controller.getState() === state) return result
    },
    dispose() {
      disposed = true
      lifetime.abort()
      unsubscribe()
      feedback.dispose()
      attempt.evidence = undefined
      attempt.guest = undefined
      controller.cancelSignIn()
      void provider.signOut({ signal: lifetime.signal })
    },
  }
}

export type LocalAccountIntegration = ReturnType<typeof createLocalAccountIntegration>
