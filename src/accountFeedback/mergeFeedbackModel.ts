import type { AccountSessionController, AccountSessionState } from '../accountAuth/index.ts'
import {
  deriveMergeConfirmation,
  verifyMergeReceipt,
  type CommittedMergeEvidence,
  type MergeConfirmation,
  type MergeReceiptIdentity,
} from './verifiedMerge.ts'

export interface MergeAcknowledgements {
  isAcknowledged(receipt: MergeReceiptIdentity, signal: AbortSignal): Promise<boolean>
  /**
   * Atomically and durably claim presentation for this account and revision.
   * Return false when another observer already claimed it. Honor cancellation before writing.
   */
  claim(receipt: MergeReceiptIdentity, signal: AbortSignal): Promise<boolean>
}

type RetryAction = 'sync' | 'verify'
type FeedbackError = 'failed' | 'partial' | 'unverified' | 'acknowledgement' | 'signIn'

export type MergeFeedbackState =
  | { readonly status: 'idle' }
  | { readonly status: 'pending'; readonly retry?: RetryAction }
  | { readonly status: 'error'; readonly reason: FeedbackError; readonly retry?: RetryAction }
  | { readonly status: 'success'; readonly confirmation: MergeConfirmation }

export interface MergeFeedbackOptions {
  readonly controller: Pick<AccountSessionController, 'getState' | 'subscribe' | 'retrySync'>
  readonly acknowledgements: MergeAcknowledgements
  /** Return the key already assigned to the active account's recoverable attempt. */
  readonly getRetryKey?: (accountId: string) => string | undefined
  readonly getEvidence: (receipt: MergeReceiptIdentity) => CommittedMergeEvidence | undefined
}

const idle: MergeFeedbackState = { status: 'idle' }

/** A single account-enabled host owns this observer for the lifetime of its controller. */
export function createMergeFeedbackModel({ controller, acknowledgements, getEvidence, getRetryKey }: MergeFeedbackOptions) {
  let state = idle
  let generation = new AbortController()
  let activeReceipt: MergeReceiptIdentity | undefined
  let runningRetry: { readonly action: RetryAction } | undefined
  const listeners = new Set<() => void>()

  function publish(next: MergeFeedbackState) {
    if (state === next) return
    state = next
    for (const listener of listeners) listener()
  }

  function finish(next: MergeFeedbackState) {
    runningRetry = undefined
    publish(next)
  }

  async function observe(session: AccountSessionState, recheck = false) {
    const verified = session.status === 'authenticated' &&
      session.session.verificationSource === 'serverVerified' &&
      session.syncStatus === 'synced' && session.lastSyncOutcome
      ? verifyMergeReceipt(session.session.accountId, session.lastSyncOutcome)
      : undefined
    const receipt = verified && typeof verified !== 'string' ? {
      accountId: verified.receipt.accountId,
      durableRevision: verified.receipt.durableRevision,
    } : undefined
    if (!recheck && receipt && activeReceipt?.accountId === receipt.accountId &&
        activeReceipt.durableRevision === receipt.durableRevision) return

    generation.abort()
    generation = new AbortController()
    const { signal } = generation
    activeReceipt = receipt

    if (session.status === 'expired' && session.reason === 'authFailure') {
      finish({ status: 'error', reason: 'signIn' })
      return
    }
    if (session.status !== 'authenticated' || session.session.verificationSource !== 'serverVerified' ||
        session.syncStatus === 'idle') {
      finish(idle)
      return
    }
    if (session.syncStatus === 'syncing') {
      publish({ status: 'pending', retry: runningRetry?.action })
      return
    }
    if (session.syncStatus === 'syncFailed') {
      const canRetry = session.lastError?.retryable && getRetryKey?.(session.session.accountId)?.trim()
      finish({ status: 'error', reason: 'failed', retry: canRetry ? 'sync' : undefined })
      return
    }
    if (!receipt || !verified || typeof verified === 'string') {
      finish({ status: 'error', reason: verified === 'partial' ? 'partial' : 'unverified', retry: 'verify' })
      return
    }
    publish({ status: 'pending', retry: runningRetry?.action })

    try {
      const acknowledged = await acknowledgements.isAcknowledged(receipt, signal)
      if (signal.aborted) return
      if (acknowledged) {
        finish(idle)
        return
      }
    } catch {
      if (!signal.aborted) finish({ status: 'error', reason: 'acknowledgement', retry: 'verify' })
      return
    }

    let confirmation: ReturnType<typeof deriveMergeConfirmation> = 'unverified'
    try {
      const evidence = getEvidence(receipt)
      if (evidence) confirmation = deriveMergeConfirmation(verified, evidence)
    } catch {
      // Invalid or temporarily unavailable evidence requires another verification.
    }
    if (signal.aborted) return
    if (typeof confirmation === 'string') {
      finish(confirmation === 'empty' ? idle : { status: 'error', reason: confirmation, retry: 'verify' })
      return
    }

    try {
      const claimed = await acknowledgements.claim(receipt, signal)
      if (!signal.aborted) finish(claimed ? { status: 'success', confirmation } : idle)
    } catch {
      if (!signal.aborted) finish({ status: 'error', reason: 'acknowledgement', retry: 'verify' })
    }
  }

  const unsubscribe = controller.subscribe(session => { void observe(session) })
  void observe(controller.getState())

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    async retry() {
      if (generation.signal.aborted || state.status !== 'error' || !state.retry || runningRetry) return
      const session = controller.getState()
      if (session.status !== 'authenticated' || session.session.verificationSource !== 'serverVerified') return
      const attempt = { action: state.retry }
      runningRetry = attempt
      if (attempt.action === 'verify') {
        await observe(session, true)
      } else {
        try {
          const idempotencyKey = getRetryKey?.(session.session.accountId)
          if (idempotencyKey?.trim()) await controller.retrySync({ idempotencyKey })
        } catch {
          const current = controller.getState()
          if (runningRetry === attempt && !generation.signal.aborted && current.status === 'authenticated' &&
              current.session.accountId === session.session.accountId && current.syncStatus === 'syncFailed') {
            finish({ status: 'error', reason: 'failed', retry: 'sync' })
          }
        } finally {
          if (runningRetry === attempt) runningRetry = undefined
        }
      }
    },
    dispose() {
      unsubscribe()
      generation.abort()
      listeners.clear()
    },
  }
}

export type MergeFeedbackModel = ReturnType<typeof createMergeFeedbackModel>
