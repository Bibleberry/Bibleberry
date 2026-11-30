import type { AppLifecycleEventSource } from '../native/lifecycleAdapter.ts'
import type { AccountSessionController } from './controller.ts'
import type { AccountSessionState, AuthControllerError } from './types.ts'

export interface SessionLifecycleCoordinatorOptions {
  readonly controller: AccountSessionController
  readonly lifecycle: AppLifecycleEventSource
  readonly connectivity: {
    isOnline(): boolean
    subscribe(listener: (online: boolean) => void): () => void
  }
  /** Use the same wall clock as the controller and provider. */
  readonly clock: {
    now(): number
    monotonicNow(): number
    subscribe?(listener: () => void): () => void
  }
  /** Schedule an asynchronous callback after the delay and return its cancellation function. */
  readonly schedule: (delayMs: number, callback: () => void) => () => void
  readonly retry?: {
    readonly maxRetries: number
    delayMs(error: AuthControllerError, retry: number): number
  }
}

const DEFAULT_RETRY = {
  maxRetries: 3,
  delayMs(error: AuthControllerError, retry: number): number {
    return error.reason === 'rateLimited' ? 60_000 : Math.min(1_000 * 2 ** (retry - 1), 30_000)
  },
}
const MAX_TIMER_DELAY = 2_147_483_647

function accountOperationInProgress(state: AccountSessionState): boolean {
  return state.status === 'restoring' || state.status === 'signingIn' ||
    state.status === 'signingOut' || state.status === 'awaitingEmailOtp' ||
    (state.status === 'authenticated' && state.syncStatus === 'syncing')
}

/** Opt-in lifecycle driver. It never invokes transfer or retries a reconciliation. */
export function createSessionLifecycleCoordinator({
  controller, lifecycle, connectivity, clock, schedule, retry = DEFAULT_RETRY,
}: SessionLifecycleCoordinatorOptions): { dispose(): void } {
  if (!Number.isSafeInteger(retry.maxRetries) || retry.maxRetries < 0) {
    throw new RangeError('Session lifecycle retries must be a non-negative integer.')
  }

  let disposed = false
  let active = false
  let sawLifecycle = false
  let online = connectivity.isOnline()
  let requested = false
  let queued = false
  let identity = 0
  let running: AbortController | undefined
  let cancelTimer: (() => void) | undefined
  let renewal: { expiresAt: number; at: number } | undefined
  let retryCount = 0
  let retryAt: number | undefined
  let retryError: AuthControllerError | undefined
  let exhausted = false
  let waitForOperation = false
  let lastStatus = controller.getState().status

  function resetRetry() {
    retryCount = 0
    retryAt = undefined
    retryError = undefined
    exhausted = false
  }

  function queueCheck() {
    if (queued || disposed || !active) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (!disposed && active) drive()
    })
  }

  function planRenewal(state: AccountSessionState, now: number, leeway: number | undefined) {
    if (state.status !== 'authenticated') return
    if (state.session.expiresAt === undefined || leeway === undefined) {
      renewal = undefined
      return
    }
    const expiresAt = state.session.expiresAt
    if (renewal?.expiresAt === expiresAt) return
    const dueAt = expiresAt - leeway
    // A lifetime already inside the leeway needs a future wake-up, even if a
    // refresh just succeeded. Use half the remaining lifetime, with a floor.
    const at = dueAt > now || expiresAt <= now
      ? dueAt
      : Math.min(expiresAt, now + Math.max(1_000, (expiresAt - now) / 2))
    renewal = { expiresAt, at }
  }

  function recordFailure(error: AuthControllerError) {
    const canRetry = error.reason === 'rateLimited' || error.retryable
    if (!canRetry || retryCount >= retry.maxRetries) {
      exhausted = true
      return
    }
    const delay = retry.delayMs(error, ++retryCount)
    if (!Number.isFinite(delay) || delay < 0) {
      exhausted = true
      return
    }
    retryError = error
    retryAt = clock.monotonicNow() + Math.max(1, delay, error.retryAfterMs ?? 0)
  }

  async function check() {
    const abort = new AbortController()
    const checkedIdentity = identity
    running = abort
    requested = false
    retryAt = undefined
    try {
      const outcome = await controller.maintainSession({ signal: abort.signal })
      if (disposed || abort.signal.aborted || checkedIdentity !== identity) return
      if (outcome.ok) {
        resetRetry()
        const now = clock.now()
        planRenewal(outcome.state, now, controller.lifecycleRenewalLeewayMs)
        if (renewal && renewal.at <= now) renewal.at = renewal.expiresAt
      } else if (outcome.error?.code === 'operationInProgress') {
        requested = true
        waitForOperation = true
      } else if (outcome.error) {
        recordFailure(outcome.error)
      }
    } finally {
      running = undefined
      queueCheck()
    }
  }

  function drive() {
    cancelTimer?.()
    cancelTimer = undefined
    const now = clock.now()
    const leeway = controller.lifecycleRenewalLeewayMs
    const before = controller.getState()
    planRenewal(before, now, leeway)
    if (before.status === 'authenticated' && renewal && !running && now >= renewal.at) {
      requested = true
    }
    controller.expireSessionIfNeeded()
    const state = controller.getState()
    const busy = accountOperationInProgress(state)
    const retryDelay = retryAt === undefined ? undefined : retryAt - clock.monotonicNow()
    const canCheck = leeway !== undefined && !exhausted && online && !running && !busy
    const due = retryDelay === undefined ? requested : retryDelay <= 0
    if (canCheck && due && !waitForOperation) void check()

    let delay = Infinity
    if (state.status === 'authenticated' && state.session.expiresAt !== undefined && state.session.expiresAt > now) {
      delay = state.session.expiresAt - now
      if (canCheck && !running && retryAt === undefined && renewal && renewal.at > now) {
        delay = Math.min(delay, renewal.at - now)
      }
    }
    if (canCheck && !running && retryDelay !== undefined && retryDelay > 0) delay = Math.min(delay, retryDelay)
    if (canCheck && waitForOperation) {
      // A terminal state notification can precede release of the controller's
      // operation guard. Wait until the current task and its continuations end.
      delay = Math.min(delay, 1)
    }
    if (Number.isFinite(delay)) {
      cancelTimer = schedule(Math.min(MAX_TIMER_DELAY, delay), () => {
        waitForOperation = false
        queueCheck()
      })
    }
  }

  const unsubscribeController = controller.subscribe(state => {
    if (state.status === 'signingIn' || state.status === 'signingOut') {
      identity += 1
      requested = false
      renewal = undefined
      resetRetry()
    } else if (!running && state.status === 'authenticated' && lastStatus !== 'authenticated') {
      // An explicit verification can re-establish a session after retry exhaustion.
      requested = false
      resetRetry()
    }
    lastStatus = state.status
    queueCheck()
  })
  const unsubscribeConnectivity = connectivity.subscribe(next => {
    if (next === online) return
    online = next
    if (online) {
      if (retryAt !== undefined && retryError?.code === 'networkError') retryAt = clock.monotonicNow()
      if (!running || running.signal.aborted) requested = true
    }
    queueCheck()
  })
  const unsubscribeClock = clock.subscribe?.(queueCheck)
  const unsubscribeLifecycle = lifecycle.subscribe(event => {
    if (event === 'coldStart' && sawLifecycle) return
    sawLifecycle = true
    if (event === 'background') {
      active = false
      cancelTimer?.()
      cancelTimer = undefined
      running?.abort()
    } else if (!active) {
      active = true
      requested = true
      queueCheck()
    }
  })

  return {
    dispose() {
      if (disposed) return
      disposed = true
      cancelTimer?.()
      running?.abort()
      unsubscribeLifecycle()
      unsubscribeClock?.()
      unsubscribeConnectivity()
      unsubscribeController()
    },
  }
}
