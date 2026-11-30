import type {
  AuthorizedAccountTransport,
  CoordinateGuestSyncOutcome,
  GuestReconciliationInput,
  GuestStorageAccessor,
  SyncLogger,
} from '../accountSync/index.ts'
import { coordinateGuestSync, sanitizeLogMessage } from '../accountSync/index.ts'
import type { AuthProvider, AuthSessionCheck } from './provider.ts'
import {
  isSessionExpired,
  isValidAuthMethod,
  isValidEmailInput,
  isValidSixDigitOtpCode,
  toAuthorizedAccountSession,
  validateVerifiedAuthSession,
} from './provider.ts'
import type {
  AccountSessionControllerOptions,
  AccountSessionState,
  AuthActionOutcome,
  AuthControllerError,
  AuthMethod,
  AuthOperationOptions,
  AuthProviderRestoreResult,
  AuthProviderSignInResult,
  AuthSignInRequest,
  SyncInvocationOptions,
  VerifiedAuthSession,
  VerifyEmailOtpRequest,
} from './types.ts'

export type SessionStateListener = (state: AccountSessionState) => void
type AuthenticatedState = Extract<AccountSessionState, { status: 'authenticated' }>

function logSafe(logger: SyncLogger | undefined, level: keyof SyncLogger, message: string): void {
  if (!logger) return
  const fn = logger[level]
  if (typeof fn === 'function') {
    fn(sanitizeLogMessage(message))
  }
}

function linkAbortSignal(external?: AbortSignal): {
  controller: AbortController
  cleanup: () => void
} {
  const controller = new AbortController()
  if (!external) {
    return { controller, cleanup: () => {} }
  }
  if (external.aborted) {
    controller.abort(external.reason)
    return { controller, cleanup: () => {} }
  }
  const onAbort = () => controller.abort(external.reason)
  external.addEventListener('abort', onAbort, { once: true })
  return {
    controller,
    cleanup: () => external.removeEventListener('abort', onAbort),
  }
}

function makeError(
  code: AuthControllerError['code'],
  message: string,
  retryable: boolean,
  reason?: string,
  retryAfterMs?: number,
): AuthControllerError {
  return {
    code,
    retryable,
    message: sanitizeLogMessage(message),
    ...(reason ? { reason } : {}),
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  }
}

/**
 * Provider-neutral, testable session state controller for Bibleberry R13-2A.
 * Manages optional guest mode, session restoration, Google/Apple/email-OTP sign-in,
 * cancellation, expired-session recovery, sign-out, and safe R13-1 sync invocation.
 */
export class AccountSessionController {
  private readonly provider: AuthProvider
  private readonly guest?: GuestReconciliationInput | GuestStorageAccessor
  private readonly transport?: AuthorizedAccountTransport
  private readonly autoSyncOnSignIn: boolean
  private readonly defaultSyncOptions?: Omit<SyncInvocationOptions, 'signal'>
  private readonly logger?: SyncLogger
  private readonly now: () => number

  private state: AccountSessionState = { status: 'guest' }
  private readonly listeners = new Set<SessionStateListener>()
  private operationEpoch = 0
  private activeAbortController: AbortController | null = null
  private returnStateOnCancel: AccountSessionState = { status: 'guest' }
  private lifecycleCheck: AuthSessionCheck | null | undefined
  private lifecycleEpoch?: number
  private lastVerifiedState?: AuthenticatedState
  // An exhausted or lost installation cannot fall back to unbound restoration.
  private hasLifecycleInstallation = false

  constructor(provider: AuthProvider, options: AccountSessionControllerOptions = {}) {
    this.provider = provider
    this.guest = options.guest
    this.transport = options.transport
    this.autoSyncOnSignIn =
      options.autoSyncOnSignIn ?? Boolean(options.guest && options.transport)
    this.defaultSyncOptions = options.defaultSyncOptions
    this.logger = options.logger
    this.now = options.now ?? (() => Date.now())
  }

  getState(): AccountSessionState {
    return this.state
  }

  get lifecycleRenewalLeewayMs(): number | undefined {
    return this.lifecycleCheck === null ? undefined : this.provider.sessionLifecycle?.renewalLeewayMs
  }

  subscribe(listener: SessionStateListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private setState(next: AccountSessionState): void {
    this.state = next
    if (next.status === 'authenticated' && next.syncStatus !== 'syncing' && this.provider.sessionLifecycle) {
      this.lastVerifiedState = next
    }
    for (const listener of this.listeners) {
      listener(next)
    }
  }

  private beginOperation(externalSignal?: AbortSignal): {
    epoch: number
    signal: AbortSignal
    cleanup: () => void
  } {
    this.activeAbortController?.abort('superseded')
    this.operationEpoch += 1
    const epoch = this.operationEpoch
    const { controller, cleanup } = linkAbortSignal(externalSignal)
    this.activeAbortController = controller
    return { epoch, signal: controller.signal, cleanup }
  }

  private isStale(epoch: number): boolean {
    return epoch !== this.operationEpoch
  }

  private wasCancelled(epoch: number, signal: AbortSignal): boolean {
    return this.isStale(epoch) || signal.aborted
  }

  private cancelledOutcome(message: string, fallback: AccountSessionState): AuthActionOutcome {
    const error = makeError('cancelled', message, true)
    const state = fallback.status === 'expired'
      ? { ...fallback, lastError: error }
      : fallback.status === 'awaitingEmailOtp'
        ? fallback
        : ({ status: 'guest', lastError: error } as AccountSessionState)
    this.setState(state)
    return { ok: false, state: this.state, error }
  }

  private clearActiveAbort(epoch: number): void {
    if (epoch === this.operationEpoch) {
      this.activeAbortController = null
    }
  }

  private validateAndPromoteSession(
    rawSession: VerifiedAuthSession,
    fallbackMethod?: AuthMethod,
  ):
    | { ok: true; session: VerifiedAuthSession }
    | { ok: false; nextState: AccountSessionState; error: AuthControllerError } {
    const validation = validateVerifiedAuthSession(rawSession, this.now())
    if (validation.valid) {
      const lifecycle = this.provider.sessionLifecycle
      if (lifecycle) {
        this.lifecycleCheck = lifecycle.createCheck(rawSession)
        this.hasLifecycleInstallation = true
      }
      return { ok: true, session: validation.session }
    }

    if (validation.reason === 'expired') {
      const error = makeError('expired', validation.message, true, 'sessionExpired')
      return {
        ok: false,
        nextState: {
          status: 'expired',
          method: rawSession?.method ?? fallbackMethod,
          reason: 'sessionExpired',
          lastError: error,
        },
        error,
      }
    }

    const code = validation.reason === 'unverifiedSession' ? 'unverifiedSession' : 'invalidSession'
    const error = makeError(code, validation.message, false, validation.reason)
    return {
      ok: false,
      nextState: { status: 'guest', lastError: error },
      error,
    }
  }

  private async finalizeAuthenticatedSession(
    session: VerifiedAuthSession,
    externalSignal?: AbortSignal,
  ): Promise<AuthActionOutcome> {
    const epoch = this.operationEpoch
    this.setState({
      status: 'authenticated',
      session,
      syncStatus: 'idle',
    })

    if (this.isStale(epoch) || !this.autoSyncOnSignIn || !this.guest || !this.transport) {
      return { ok: true, state: this.state }
    }

    return this.syncGuestToAccount({
      ...this.defaultSyncOptions,
      signal: externalSignal,
    })
  }

  private handleRestoreOutcome(
    result: AuthProviderRestoreResult,
    fallbackState: AccountSessionState,
  ): { promoted?: VerifiedAuthSession; outcome?: AuthActionOutcome } {
    switch (result.status) {
      case 'guest': {
        this.setState({ status: 'guest' })
        return { outcome: { ok: true, state: this.state } }
      }
      case 'authenticated': {
        const checked = this.validateAndPromoteSession(result.session)
        if (!checked.ok) {
          logSafe(this.logger, 'warn', `Rejected unverified or invalid session: ${checked.error.message}`)
          this.setState(checked.nextState)
          return { outcome: { ok: false, state: this.state, error: checked.error } }
        }
        return { promoted: checked.session }
      }
      case 'expired': {
        const error = makeError('expired', result.message, true, result.reason)
        this.setState({
          status: 'expired',
          method: result.method,
          reason: result.reason,
          lastError: error,
        })
        return { outcome: { ok: false, state: this.state, error } }
      }
      case 'unauthorized': {
        const error = makeError('unauthorized', result.message, false, result.reason, result.retryAfterMs)
        if (fallbackState.status === 'expired') {
          this.setState({
            ...fallbackState,
            lastError: error,
          })
        } else {
          this.setState({ status: 'guest', lastError: error })
        }
        return { outcome: { ok: false, state: this.state, error } }
      }
      case 'networkError': {
        const error = makeError('networkError', result.message, result.retryable)
        if (fallbackState.status === 'expired') {
          this.setState({
            ...fallbackState,
            lastError: error,
          })
        } else {
          this.setState({ status: 'guest', lastError: error })
        }
        return { outcome: { ok: false, state: this.state, error } }
      }
      case 'aborted': {
        const error = makeError('aborted', result.message, true)
        this.setState(fallbackState)
        return { outcome: { ok: false, state: this.state, error } }
      }
    }
  }

  async restoreSession(options?: AuthOperationOptions): Promise<AuthActionOutcome> {
    if (
      this.lifecycleEpoch === this.operationEpoch ||
      this.state.status === 'restoring' ||
      this.state.status === 'signingIn' ||
      this.state.status === 'signingOut'
    ) {
      const error = makeError(
        'operationInProgress',
        `Cannot restore session while state is '${this.state.status}'.`,
        true,
      )
      return { ok: false, state: this.state, error }
    }

    if (this.state.status === 'authenticated') {
      if (!isSessionExpired(this.state.session, this.now())) {
        return { ok: true, state: this.state }
      }
    }
    if (this.hasLifecycleInstallation) return this.recoverBoundSession(options)

    if (this.state.status === 'authenticated') {
      const expiredError = makeError('expired', 'Authenticated session has expired.', true, 'sessionExpired')
      this.setState({
        status: 'expired',
        method: this.state.session.method,
        reason: 'sessionExpired',
        lastError: expiredError,
      })
    }

    const previousState = this.state
    this.returnStateOnCancel = previousState
    const { epoch, signal, cleanup } = this.beginOperation(options?.signal)
    this.setState({ status: 'restoring' })

    try {
      const result = await this.provider.restoreSession({ signal })
      if (this.wasCancelled(epoch, signal)) {
        if (this.isStale(epoch)) return { ok: false, state: this.state, error: makeError('cancelled', 'Session restore was superseded or cancelled.', true) }
        return this.cancelledOutcome('Session restore was cancelled.', previousState)
      }

      const handled = this.handleRestoreOutcome(result, previousState)
      if (handled.promoted) {
        return await this.finalizeAuthenticatedSession(handled.promoted, options?.signal)
      }
      return handled.outcome!
    } catch (err) {
      if (this.wasCancelled(epoch, signal)) {
        if (!this.isStale(epoch)) return this.cancelledOutcome('Session restore was cancelled.', previousState)
        return {
          ok: false,
          state: this.state,
          error: makeError('cancelled', 'Session restore was cancelled.', true),
        }
      }
      const message = err instanceof Error ? err.message : 'Unexpected error restoring session.'
      const error = makeError('networkError', message, true)
      this.setState({ status: 'guest', lastError: error })
      return { ok: false, state: this.state, error }
    } finally {
      cleanup()
      this.clearActiveAbort(epoch)
    }
  }

  async signIn(request: AuthSignInRequest, options?: AuthOperationOptions): Promise<AuthActionOutcome> {
    if (this.state.status === 'signingIn') {
      const error = makeError('signInAlreadyInProgress', 'A sign-in attempt is already in progress.', false)
      return { ok: false, state: this.state, error }
    }

    if (this.state.status === 'authenticated') {
      const error = makeError(
        'alreadyAuthenticated',
        'An authenticated session is already active. Sign out before switching accounts.',
        false,
      )
      return { ok: false, state: this.state, error }
    }

    if (this.state.status === 'restoring' || this.state.status === 'signingOut') {
      const error = makeError(
        'operationInProgress',
        `Cannot sign in while state is '${this.state.status}'.`,
        true,
      )
      return { ok: false, state: this.state, error }
    }

    if (!request || !isValidAuthMethod(request.method)) {
      const error = makeError('invalidRequest', 'Unsupported authentication method.', false)
      return { ok: false, state: this.state, error }
    }

    if (request.method === 'emailOtp' && !isValidEmailInput(request.email)) {
      const error = makeError('invalidRequest', 'Please provide a valid email address.', false, 'invalidEmail')
      return { ok: false, state: this.state, error }
    }

    const previousState =
      this.state.status === 'expired' ? this.state : ({ status: 'guest' } as AccountSessionState)
    this.hasLifecycleInstallation = false
    this.clearLifecycleSession()
    this.returnStateOnCancel = previousState
    const { epoch, signal, cleanup } = this.beginOperation(options?.signal)
    this.setState({ status: 'signingIn', method: request.method })

    try {
      const result = await this.provider.signIn(request, { signal })
      if (this.wasCancelled(epoch, signal)) {
        if (!this.isStale(epoch)) return this.cancelledOutcome('Sign-in was cancelled.', previousState)
        return {
          ok: false,
          state: this.state,
          error: makeError('cancelled', 'Sign-in was cancelled.', true),
        }
      }

      return await this.processSignInResult(result, request.method, previousState, options?.signal)
    } catch (err) {
      if (this.wasCancelled(epoch, signal)) {
        if (!this.isStale(epoch)) return this.cancelledOutcome('Sign-in was cancelled.', previousState)
        return {
          ok: false,
          state: this.state,
          error: makeError('cancelled', 'Sign-in was cancelled.', true),
        }
      }
      const message = err instanceof Error ? err.message : 'Unexpected sign-in failure.'
      const error = makeError('networkError', message, true)
      this.setState(
        previousState.status === 'expired'
          ? { ...previousState, lastError: error }
          : { status: 'guest', lastError: error },
      )
      return { ok: false, state: this.state, error }
    } finally {
      cleanup()
      this.clearActiveAbort(epoch)
    }
  }

  async verifyEmailOtp(
    request: VerifyEmailOtpRequest,
    options?: AuthOperationOptions,
  ): Promise<AuthActionOutcome> {
    if (this.state.status !== 'awaitingEmailOtp') {
      const error = makeError(
        'invalidRequest',
        'No email verification challenge is currently awaiting a code.',
        false,
      )
      return { ok: false, state: this.state, error }
    }

    const activeChallenge = this.state.challenge
    if (!request || request.challengeId !== activeChallenge.challengeId) {
      const error = makeError('invalidRequest', 'Verification challenge ID does not match active challenge.', false)
      return { ok: false, state: this.state, error }
    }

    if (!isValidSixDigitOtpCode(request.code)) {
      const error = makeError(
        'invalidRequest',
        'Verification code must be a 6-digit numeric code.',
        true,
        'invalidOtpCode',
      )
      this.setState({
        status: 'awaitingEmailOtp',
        challenge: activeChallenge,
        lastError: error,
      })
      return { ok: false, state: this.state, error }
    }

    const challengeResumeState: AccountSessionState = {
      status: 'awaitingEmailOtp',
      challenge: activeChallenge,
    }
    this.returnStateOnCancel = { status: 'guest' }
    const { epoch, signal, cleanup } = this.beginOperation(options?.signal)
    this.setState({ status: 'signingIn', method: 'emailOtp' })

    try {
      const result = await this.provider.verifyEmailOtp(
        { challengeId: request.challengeId, code: request.code.trim() },
        { signal },
      )
      if (this.wasCancelled(epoch, signal)) {
        if (!this.isStale(epoch)) return this.cancelledOutcome('Email verification was cancelled.', challengeResumeState)
        return {
          ok: false,
          state: this.state,
          error: makeError('cancelled', 'Email verification was cancelled.', true),
        }
      }

      if (result.status === 'unauthorized' && result.reason !== 'challengeExpired') {
        const error = makeError('unauthorized', result.message, true, result.reason)
        this.setState({
          status: 'awaitingEmailOtp',
          challenge: activeChallenge,
          lastError: error,
        })
        return { ok: false, state: this.state, error }
      }

      if (result.status === 'networkError') {
        const error = makeError('networkError', result.message, result.retryable)
        this.setState({
          status: 'awaitingEmailOtp',
          challenge: activeChallenge,
          lastError: error,
        })
        return { ok: false, state: this.state, error }
      }

      return await this.processSignInResult(result, 'emailOtp', challengeResumeState, options?.signal)
    } catch (err) {
      if (this.wasCancelled(epoch, signal)) {
        if (!this.isStale(epoch)) return this.cancelledOutcome('Email verification was cancelled.', challengeResumeState)
        return {
          ok: false,
          state: this.state,
          error: makeError('cancelled', 'Email verification was cancelled.', true),
        }
      }
      const message = err instanceof Error ? err.message : 'Unexpected OTP verification failure.'
      const error = makeError('networkError', message, true)
      this.setState({
        status: 'awaitingEmailOtp',
        challenge: activeChallenge,
        lastError: error,
      })
      return { ok: false, state: this.state, error }
    } finally {
      cleanup()
      this.clearActiveAbort(epoch)
    }
  }

  private async processSignInResult(
    result: AuthProviderSignInResult,
    method: AuthMethod,
    fallbackState: AccountSessionState,
    externalSignal?: AbortSignal,
  ): Promise<AuthActionOutcome> {
    switch (result.status) {
      case 'authenticated': {
        const checked = this.validateAndPromoteSession(result.session, method)
        if (!checked.ok) {
          logSafe(this.logger, 'warn', `Rejected sign-in session: ${checked.error.message}`)
          this.setState(checked.nextState)
          return { ok: false, state: this.state, error: checked.error }
        }
        return await this.finalizeAuthenticatedSession(checked.session, externalSignal)
      }
      case 'challengeRequired': {
        this.setState({
          status: 'awaitingEmailOtp',
          challenge: result.challenge,
        })
        return { ok: true, state: this.state }
      }
      case 'cancelled': {
        const error = makeError('cancelled', result.message, true)
        this.setState(
          fallbackState.status === 'expired'
            ? { ...fallbackState, lastError: error }
            : { status: 'guest', lastError: error },
        )
        return { ok: false, state: this.state, error }
      }
      case 'aborted': {
        const error = makeError('aborted', result.message, true)
        this.setState(
          fallbackState.status === 'expired'
            ? { ...fallbackState, lastError: error }
            : { status: 'guest', lastError: error },
        )
        return { ok: false, state: this.state, error }
      }
      case 'unauthorized': {
        const error = makeError('unauthorized', result.message, false, result.reason)
        this.setState(
          fallbackState.status === 'expired'
            ? { ...fallbackState, lastError: error }
            : { status: 'guest', lastError: error },
        )
        return { ok: false, state: this.state, error }
      }
      case 'networkError': {
        const error = makeError('networkError', result.message, result.retryable)
        this.setState(
          fallbackState.status === 'expired'
            ? { ...fallbackState, lastError: error }
            : { status: 'guest', lastError: error },
        )
        return { ok: false, state: this.state, error }
      }
    }
  }

  cancelSignIn(): AuthActionOutcome {
    if (
      this.state.status !== 'signingIn' &&
      this.state.status !== 'awaitingEmailOtp' &&
      this.state.status !== 'restoring'
    ) {
      return { ok: true, state: this.state }
    }

    if (this.state.status === 'restoring' && this.lifecycleEpoch === this.operationEpoch) {
      this.clearLifecycleSession()
    }
    this.operationEpoch += 1
    if (this.activeAbortController) {
      this.activeAbortController.abort('cancelled')
      this.activeAbortController = null
    }

    const error = makeError('cancelled', 'Sign-in flow cancelled by reader.', true)
    const target =
      this.returnStateOnCancel.status === 'expired'
        ? { ...this.returnStateOnCancel, lastError: error }
        : ({ status: 'guest', lastError: error } as AccountSessionState)

    this.setState(target)
    return { ok: false, state: this.state, error }
  }

  async recoverSession(options?: AuthOperationOptions): Promise<AuthActionOutcome> {
    if (this.state.status === 'authenticated' && !isSessionExpired(this.state.session, this.now())) {
      return { ok: true, state: this.state }
    }

    if (
      this.lifecycleEpoch === this.operationEpoch ||
      this.state.status === 'signingIn' ||
      this.state.status === 'restoring' ||
      this.state.status === 'signingOut'
    ) {
      const error = makeError(
        'operationInProgress',
        `Cannot recover session while state is '${this.state.status}'.`,
        true,
      )
      return { ok: false, state: this.state, error }
    }

    if (this.hasLifecycleInstallation) return this.recoverBoundSession(options)

    const previousState = this.state
    this.returnStateOnCancel = previousState
    const { epoch, signal, cleanup } = this.beginOperation(options?.signal)
    this.setState({ status: 'restoring' })

    try {
      const result = await this.provider.recoverSession({ signal })
      if (this.wasCancelled(epoch, signal)) {
        if (!this.isStale(epoch)) return this.cancelledOutcome('Session recovery was cancelled.', previousState)
        return {
          ok: false,
          state: this.state,
          error: makeError('cancelled', 'Session recovery was cancelled.', true),
        }
      }

      const handled = this.handleRestoreOutcome(result, previousState)
      if (handled.promoted) {
        return await this.finalizeAuthenticatedSession(handled.promoted, options?.signal)
      }
      return handled.outcome!
    } catch (err) {
      if (this.wasCancelled(epoch, signal)) {
        if (!this.isStale(epoch)) return this.cancelledOutcome('Session recovery was cancelled.', previousState)
        return {
          ok: false,
          state: this.state,
          error: makeError('cancelled', 'Session recovery was cancelled.', true),
        }
      }
      const message = err instanceof Error ? err.message : 'Unexpected session recovery failure.'
      const error = makeError('networkError', message, true)
      this.setState(
        previousState.status === 'expired'
          ? { ...previousState, lastError: error }
          : { status: 'guest', lastError: error },
      )
      return { ok: false, state: this.state, error }
    } finally {
      cleanup()
      this.clearActiveAbort(epoch)
    }
  }

  private async recoverBoundSession(options?: AuthOperationOptions): Promise<AuthActionOutcome> {
    if (this.lifecycleCheck) {
      const outcome = await this.maintainSession(options)
      if (!outcome.ok || outcome.state.status !== 'guest') return outcome
    }
    const error = makeError('invalidSession', 'The prior account session is unavailable. Sign in to continue.', false)
    return { ok: false, state: this.state, error }
  }

  private clearLifecycleSession(): void {
    this.lifecycleCheck = null
    this.lastVerifiedState = undefined
  }

  /** Drop expired authority even when a lifecycle check cannot reach the network. */
  expireSessionIfNeeded(): void {
    const state = this.state
    if (state.status !== 'authenticated' || state.syncStatus === 'syncing' ||
        !isSessionExpired(state.session, this.now())) return
    const error = makeError('expired', 'Authenticated session has expired.', true, 'sessionExpired')
    this.setState({ status: 'expired', method: state.session.method, reason: 'sessionExpired', lastError: error })
  }

  /**
   * Cold restoration can establish the first authenticated session. Subsequent
   * checks only replace verified credentials and retain the existing sync outcome.
   */
  async maintainSession(options?: AuthOperationOptions): Promise<AuthActionOutcome> {
    const lifecycle = this.provider.sessionLifecycle
    if (!lifecycle || this.lifecycleCheck === null) return { ok: true, state: this.state }
    const state = this.state
    if (this.activeAbortController || state.status === 'awaitingEmailOtp' ||
        (state.status === 'authenticated' && state.syncStatus === 'syncing')) {
      const error = makeError('operationInProgress', 'Another account operation is in progress.', true)
      return { ok: false, state: this.state, error }
    }

    const fallback = this.state
    const previous = this.lastVerifiedState
    const check = this.lifecycleCheck ??= lifecycle.createCheck()
    const { epoch, signal, cleanup } = this.beginOperation(options?.signal)
    const cancelled = (): AuthActionOutcome => {
      if (!this.isStale(epoch) && this.state.status === 'restoring') this.setState(fallback)
      const error = makeError('cancelled', 'Lifecycle session check was cancelled.', true)
      return { ok: false, state: this.state, error }
    }
    this.lifecycleEpoch = epoch

    try {
      if (signal.aborted) return cancelled()
      this.expireSessionIfNeeded()
      if (this.wasCancelled(epoch, signal)) return cancelled()
      if (!previous) {
        this.returnStateOnCancel = fallback
        this.setState({ status: 'restoring' })
      }
      if (this.wasCancelled(epoch, signal)) return cancelled()
      let result: AuthProviderRestoreResult
      try {
        result = await check({ signal })
      } catch {
        result = { status: 'networkError', retryable: true, message: 'Lifecycle session check failed.' }
      }
      if (this.wasCancelled(epoch, signal)) return cancelled()
      if (result.status === 'aborted') {
        if (!previous) this.setState(fallback)
        const error = makeError('aborted', result.message, true)
        return { ok: false, state: this.state, error }
      }
      if (result.status !== 'authenticated') return this.handleLifecycleFailure(result, fallback, previous)

      if (previous && result.session.accountId !== previous.session.accountId) {
        return this.handleLifecycleFailure({
          status: 'unauthorized', reason: 'invalidToken', message: 'Lifecycle session account changed.',
        }, fallback, previous)
      }
      const validated = this.validateAndPromoteSession(result.session, previous?.session.method)
      if (!validated.ok) {
        this.clearLifecycleSession()
        this.setState(validated.nextState)
        return { ok: false, state: this.state, error: validated.error }
      }
      if (previous) {
        this.setState({ ...previous, session: validated.session })
      } else {
        // After verification the transfer belongs to the normal auth/sync path,
        // including its receipt and retry key. Lifecycle cancellation ends here.
        this.lifecycleEpoch = undefined
        await this.finalizeAuthenticatedSession(validated.session)
      }
      if (this.isStale(epoch)) return cancelled()
      return { ok: true, state: this.state }
    } finally {
      if (this.lifecycleEpoch === epoch) this.lifecycleEpoch = undefined
      cleanup()
      this.clearActiveAbort(epoch)
    }
  }

  private handleLifecycleFailure(
    result: Exclude<AuthProviderRestoreResult, { status: 'authenticated' | 'aborted' }>,
    fallback: AccountSessionState,
    previous?: AuthenticatedState,
  ): AuthActionOutcome {
    const canRetry = (result.status === 'networkError' && result.retryable) ||
      (result.status === 'unauthorized' && result.reason === 'rateLimited')
    if (!canRetry) this.clearLifecycleSession()
    if (!previous || result.status === 'guest') return this.handleRestoreOutcome(result, fallback).outcome!

    const reason = result.status === 'networkError' ? 'sessionUnverified' : result.reason
    const code = result.status === 'networkError' || result.status === 'unauthorized' ? result.status : 'expired'
    const error = makeError(code, result.message, canRetry, reason,
      result.status === 'unauthorized' ? result.retryAfterMs : undefined)
    this.setState({ status: 'expired', method: previous.session.method, reason, lastError: error })
    return { ok: false, state: this.state, error }
  }

  async signOut(options?: AuthOperationOptions): Promise<AuthActionOutcome> {
    this.hasLifecycleInstallation = false
    this.clearLifecycleSession()
    const { epoch, signal, cleanup } = this.beginOperation(options?.signal)
    this.setState({ status: 'signingOut' })

    try {
      const result = await this.provider.signOut({ signal })
      if (this.isStale(epoch)) {
        return { ok: false, state: this.state }
      }

      if (result.status === 'networkError') {
        const error = makeError('networkError', result.message, result.retryable)
        logSafe(this.logger, 'warn', `Remote sign-out failed; local session cleared: ${result.message}`)
        this.setState({ status: 'guest', lastError: error })
        return { ok: true, state: this.state, error }
      }

      this.setState({ status: 'guest' })
      return { ok: true, state: this.state }
    } catch (err) {
      if (this.isStale(epoch)) {
        return { ok: false, state: this.state }
      }
      const message = err instanceof Error ? err.message : 'Sign-out encountered an error.'
      const error = makeError('networkError', message, true)
      this.setState({ status: 'guest', lastError: error })
      return { ok: true, state: this.state, error }
    } finally {
      cleanup()
      this.clearActiveAbort(epoch)
    }
  }

  async syncGuestToAccount(options?: SyncInvocationOptions): Promise<AuthActionOutcome> {
    if (this.state.status !== 'authenticated') {
      const error = makeError('invalidSession', 'Cannot sync guest data without an authenticated session.', false)
      return { ok: false, state: this.state, error }
    }

    const previousState = this.state
    const activeSession = previousState.session
    if (this.state.syncStatus === 'syncing' || this.lifecycleEpoch === this.operationEpoch) {
      const error = makeError('operationInProgress', 'Another account operation is in progress.', true)
      return { ok: false, state: this.state, error }
    }
    const check = validateVerifiedAuthSession(activeSession, this.now())
    if (!check.valid) {
      if (check.reason === 'expired') {
        const error = makeError('expired', check.message, true, 'sessionExpired')
        this.setState({
          status: 'expired',
          method: activeSession.method,
          reason: 'sessionExpired',
          lastError: error,
        })
        return { ok: false, state: this.state, error }
      }
      const error = makeError('unverifiedSession', check.message, false, check.reason)
      this.setState({ status: 'guest', lastError: error })
      return { ok: false, state: this.state, error }
    }

    if (!this.guest || !this.transport) {
      const error = makeError(
        'invalidRequest',
        'Guest storage accessor and authorized transport must be configured to invoke sync.',
        false,
      )
      return { ok: false, state: this.state, error }
    }

    const epoch = this.operationEpoch
    const { controller, cleanup } = linkAbortSignal(options?.signal)
    this.activeAbortController = controller
    const finishCancelledSync = () => {
      if (!this.isStale(epoch) && this.activeAbortController === controller) {
        this.setState(previousState)
      }
    }

    this.setState({
      status: 'authenticated',
      session: check.session,
      syncStatus: 'syncing',
      lastSyncOutcome: this.state.lastSyncOutcome,
    })

    try {
      const transport = this.transport
      const sameSession = () => !controller.signal.aborted && !this.isStale(epoch) &&
        this.state.status === 'authenticated' && this.state.session.accountId === check.session.accountId
      const changed = { status: 'aborted', message: 'Session changed before account transport.' } as const
      const expired = { status: 'unauthorized', reason: 'expiredToken', message: 'Session token expired before account transport.' } as const
      const sessionAwareTransport: AuthorizedAccountTransport = {
        getAccount: (session, fetchOptions) => {
          if (!sameSession()) return Promise.resolve(changed)
          if (isSessionExpired(check.session, this.now())) return Promise.resolve(expired)
          return transport.getAccount(session, fetchOptions)
        },
        commitAccount: (session, payload, commitOptions) => {
          if (!sameSession()) return Promise.resolve(changed)
          if (isSessionExpired(check.session, this.now())) return Promise.resolve(expired)
          return transport.commitAccount(session, payload, commitOptions)
        },
      }
      const syncOutcome: CoordinateGuestSyncOutcome = await coordinateGuestSync(
        sessionAwareTransport,
        {
          session: toAuthorizedAccountSession(check.session),
          guest: this.guest && typeof (this.guest as GuestStorageAccessor).getSnapshot === 'function'
            ? {
                getSnapshot: () => (this.guest as GuestStorageAccessor).getSnapshot(),
                clearGuestStorage: (decision) => {
                  if (!sameSession()) return false
                  const clear = (this.guest as GuestStorageAccessor).clearGuestStorage
                  return clear ? clear.call(this.guest, decision) : false
                },
              }
            : this.guest,
          mode: options?.mode ?? this.defaultSyncOptions?.mode ?? 'auto',
          context: options?.context ?? this.defaultSyncOptions?.context,
        },
        {
          maxRetries: options?.maxRetries ?? this.defaultSyncOptions?.maxRetries,
          idempotencyKey: options?.idempotencyKey ?? this.defaultSyncOptions?.idempotencyKey,
          clearGuestStorageOnSuccess:
            options?.clearGuestStorageOnSuccess ?? this.defaultSyncOptions?.clearGuestStorageOnSuccess,
          logger: this.logger,
          signal: controller.signal,
        },
      )

      if (this.isStale(epoch) || controller.signal.aborted || this.state.status !== 'authenticated') {
        finishCancelledSync()
        return {
          ok: false,
          state: this.state,
          error: makeError('aborted', 'Session changed while sync was in progress.', true),
          syncOutcome,
        }
      }

      if (syncOutcome.status === 'authFailure') {
        const error = makeError(
          'unauthorized',
          syncOutcome.message ?? 'Session authorization failed during account sync.',
          false,
          'authFailure',
        )
        this.setState({
          status: 'expired',
          method: check.session.method,
          reason: 'authFailure',
          lastError: error,
        })
        return { ok: false, state: this.state, error, syncOutcome }
      }

      if (syncOutcome.ok) {
        this.setState({
          status: 'authenticated',
          session: check.session,
          syncStatus: 'synced',
          lastSyncOutcome: syncOutcome,
        })
        return { ok: true, state: this.state, syncOutcome }
      }

      const retryable = syncOutcome.status === 'networkError' || syncOutcome.status === 'conflict'
      const error = makeError(
        syncOutcome.status === 'aborted' ? 'aborted' : 'syncFailed',
        syncOutcome.message ?? `Account sync did not complete (${syncOutcome.status}).`,
        retryable,
        syncOutcome.status,
      )
      this.setState({
        status: 'authenticated',
        session: check.session,
        syncStatus: 'syncFailed',
        lastSyncOutcome: syncOutcome,
        lastError: error,
      })
      return { ok: false, state: this.state, error, syncOutcome }
    } catch (err) {
      if (this.isStale(epoch) || controller.signal.aborted || this.state.status !== 'authenticated') {
        finishCancelledSync()
        return {
          ok: false,
          state: this.state,
          error: makeError('aborted', 'Session changed while sync was in progress.', true),
        }
      }
      const message = err instanceof Error ? err.message : 'Unexpected error invoking guest sync.'
      const error = makeError('syncFailed', message, true)
      this.setState({
        status: 'authenticated',
        session: check.session,
        syncStatus: 'syncFailed',
        lastSyncOutcome: this.state.lastSyncOutcome,
        lastError: error,
      })
      return { ok: false, state: this.state, error }
    } finally {
      cleanup()
      if (this.activeAbortController === controller) this.clearActiveAbort(epoch)
    }
  }

  async retrySync(options?: SyncInvocationOptions): Promise<AuthActionOutcome> {
    return this.syncGuestToAccount(options)
  }
}

export function createAccountSessionController(
  provider: AuthProvider,
  options?: AccountSessionControllerOptions,
): AccountSessionController {
  return new AccountSessionController(provider, options)
}
