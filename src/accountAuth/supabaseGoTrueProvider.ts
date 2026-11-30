import type { AccountId } from '../accountSync/index.ts'
import { parseAccountId } from '../accountSync/index.ts'
import type { AuthProvider, AuthSessionCheck, AuthSessionLifecycle } from './provider.ts'
import { isValidEmailInput, isValidSixDigitOtpCode } from './provider.ts'
import type {
  AuthOperationOptions,
  AuthProviderRestoreResult,
  AuthProviderSignInResult,
  AuthProviderSignOutResult,
  AuthSignInRequest,
  EmailOtpChallenge,
  VerifiedAuthSession,
  VerifyEmailOtpRequest,
} from './types.ts'

/**
 * R13-2B (Issue #251, Sable Harbor): concrete Supabase Auth (GoTrue) `AuthProvider`
 * for the passwordless six-digit email OTP flow.
 *
 * Boundary rules:
 * - Talks only to the public GoTrue REST endpoints (`/auth/v1/otp`, `/auth/v1/verify`,
 *   `/auth/v1/user`, `/auth/v1/token?grant_type=refresh_token`, `/auth/v1/logout`) through an
 *   injectable `fetch`. No SDK dependency is added.
 * - Only a publishable/anon project key is accepted; secret and service-role keys are refused.
 * - Account identity is never read from an unverified JWT. Every promoted session is confirmed by
 *   asking GoTrue `GET /auth/v1/user` with the freshly issued access token.
 * - Session tokens are persisted only through a caller-injected `AuthTokenStore`. There is no
 *   implicit browser-persistence default.
 * - Google and Apple are approved future methods but are not implemented here; they fail
 *   explicitly with `unsupportedMethod`.
 * - Tokens, refresh tokens, email addresses and codes never appear in results or log messages.
 */

// ---------------------------------------------------------------------------
// Token store contract
// ---------------------------------------------------------------------------

/** Versioned record persisted by an `AuthTokenStore`. Treat every field as a secret. */
export interface StoredAuthTokens {
  readonly version: 1
  readonly accountId: AccountId
  readonly method: 'emailOtp'
  readonly accessToken: string
  readonly refreshToken: string
  /** Access-token expiry in epoch milliseconds, derived from GoTrue's `expires_at`/`expires_in`. */
  readonly expiresAt: number
}

export interface AuthTokenStoreSnapshot {
  /** Opaque revision of the entire slot, including an empty slot. */
  readonly revision: string
  /** Identifies one local installation across rotations, even when the same account signs in again. */
  readonly owner: string | null
  /** Persisted tokens are untrusted until parsed and verified by the provider. */
  readonly record: unknown
}

export type AuthTokenStoreUpdate =
  | { readonly kind: 'install' | 'rotate'; readonly tokens: StoredAuthTokens }
  | { readonly kind: 'clear' }

/**
 * One secure session slot. All clients of the same backing slot must share its atomic updates
 * and refresh exclusion. Reads observe a coherent snapshot. A successful update issues a
 * never-reused revision, including on clear; install also issues a new owner, rotate preserves
 * its owner and clear resets it. A conflict returns null. A rejected update committed nothing.
 * Implementations must never log the snapshot or its contents.
 */
export interface AuthTokenStore {
  load(): Promise<AuthTokenStoreSnapshot>
  compareAndSet(revision: string, update: AuthTokenStoreUpdate): Promise<AuthTokenStoreSnapshot | null>
  /** Serialize refresh attempts across all clients of this slot. Reads and writes remain independent. */
  withRefreshLock<T>(operation: () => Promise<T>): Promise<T>
}

/** Non-persistent token store explicitly shared by callers in one JS realm. */
export function createInMemoryAuthTokenStore(): AuthTokenStore {
  let revision = 0n
  let snapshot: AuthTokenStoreSnapshot = Object.freeze({ revision: '0', owner: null, record: null })
  let refreshQueue = Promise.resolve()
  return {
    async load() {
      return snapshot
    },
    async compareAndSet(expectedRevision, update) {
      if (snapshot.revision !== expectedRevision) return null
      const nextRevision = String(++revision)
      snapshot = Object.freeze({
        revision: nextRevision,
        owner: update.kind === 'install' ? nextRevision : update.kind === 'clear' ? null : snapshot.owner,
        record: update.kind === 'clear' ? null : Object.freeze({ ...update.tokens }),
      })
      return snapshot
    },
    withRefreshLock(operation) {
      const result = refreshQueue.then(operation)
      refreshQueue = result.then(() => undefined, () => undefined)
      return result
    },
  }
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export type GoTrueFetch = typeof fetch

export interface SupabaseGoTrueAuthProviderOptions {
  /** Supabase project URL. Non-loopback endpoints must use HTTPS. */
  readonly url: string
  /** Publishable/anon key. Secret (`sb_secret_…`) and service-role keys are refused. */
  readonly apiKey: string
  /** Required secure persistence boundary. */
  readonly tokenStore: AuthTokenStore
  readonly fetch?: GoTrueFetch
  /** Per-request timeout. Default 15 s. */
  readonly timeoutMs?: number
  readonly now?: () => number
  /** Receives fixed, secret-free diagnostic strings only. */
  readonly logger?: (message: string) => void
  /**
   * Client-side lifetime of a pending challenge. Must not exceed the server `otp_expiry`
   * (GoTrue default 3600 s). Default 10 minutes.
   */
  readonly challengeTtlMs?: number
  /** Wrong-code attempts allowed per challenge before it is discarded. Default 5. */
  readonly maxOtpAttempts?: number
  /** Refresh the access token when it expires within this margin. Default 60 s. */
  readonly refreshLeewayMs?: number
  /** Whether `/otp` may create a new GoTrue user (`create_user`). Default true. */
  readonly allowAccountCreation?: boolean
  /** Challenge ID generator override for deterministic tests. Must be unguessable in production. */
  readonly generateChallengeId?: () => string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type JsonObject = Record<string, unknown>

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function validateBaseUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new TypeError('Supabase Auth endpoint must be a valid URL')
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname))) {
    throw new TypeError('Supabase Auth endpoint must use HTTPS')
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new TypeError('Supabase Auth endpoint must not contain credentials or query parameters')
  }
  return parsed.toString().replace(/\/$/, '')
}

function decodeBase64UrlJson(segment: string): unknown {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/')
  return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')))
}

const PUBLISHABLE_KEY_PATTERN = /^sb_publishable_[A-Za-z0-9_-]{8,}$/
const JWT_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/

/**
 * Allowlist for the configured *project key*: only a `sb_publishable_…` key or a legacy JWT
 * project key whose role is exactly `anon` is accepted. Unknown formats, malformed JWTs, missing
 * roles and every other role (`authenticated`, `service_role`, …) are refused.
 *
 * This is a format classification of the caller's configuration, never cryptographic verification
 * of a user token (the adapter never decodes user tokens for identity).
 */
export function isPublishableSupabaseKey(key: unknown): boolean {
  if (typeof key !== 'string') return false
  if (PUBLISHABLE_KEY_PATTERN.test(key)) return true
  const parts = key.split('.')
  if (parts.length !== 3 || !parts.every((part) => part.length > 0 && JWT_SEGMENT_PATTERN.test(part))) return false
  try {
    const header = decodeBase64UrlJson(parts[0])
    const claims = decodeBase64UrlJson(parts[1])
    return isObject(header) && typeof header.alg === 'string' && isObject(claims) && claims.role === 'anon'
  } catch {
    return false
  }
}

/** Detects keys that would grant privileged access (used for diagnostics and tests). */
export function isPrivilegedSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const claims = decodeBase64UrlJson(parts[1])
    return isObject(claims) && claims.role === 'service_role'
  } catch {
    return false
  }
}

function defaultChallengeIdGenerator(): () => string {
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
    throw new TypeError('A cryptographically secure random source is required for OTP challenge IDs')
  }
  return () => {
    const bytes = cryptoApi.getRandomValues!(new Uint8Array(16))
    return `gotrue-otp-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at <= 0) return '***'
  return `${email[0]}***@${email.slice(at + 1)}`
}

function errorCodeOf(body: unknown): string | undefined {
  if (!isObject(body)) return undefined
  if (typeof body.error_code === 'string') return body.error_code
  if (typeof body.code === 'string') return body.code
  if (typeof body.error === 'string') return body.error
  return undefined
}

function isOpaqueToken(value: unknown, minLength: number): value is string {
  return typeof value === 'string' && value.length >= minLength && value.length <= 16_384 && !/\s/.test(value)
}

interface ParsedTokenResponse {
  readonly accessToken: string
  readonly refreshToken: string
  readonly expiresAt: number
  /** User ID echoed by the token endpoint; only cross-checked, never trusted alone. */
  readonly echoedUserId?: string
}

function parseTokenResponse(body: unknown, nowMs: number): ParsedTokenResponse | null {
  if (!isObject(body)) return null
  if (!isOpaqueToken(body.access_token, 16) || !isOpaqueToken(body.refresh_token, 1)) return null
  if (body.token_type !== undefined && (typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer')) {
    return null
  }
  const candidates: number[] = []
  if (body.expires_at !== undefined) {
    if (typeof body.expires_at !== 'number' || !Number.isFinite(body.expires_at)) return null
    candidates.push(body.expires_at * 1000)
  }
  if (body.expires_in !== undefined) {
    if (typeof body.expires_in !== 'number' || !Number.isFinite(body.expires_in) || body.expires_in <= 0) return null
    candidates.push(nowMs + body.expires_in * 1000)
  }
  if (candidates.length === 0) return null
  const expiresAt = Math.min(...candidates)
  if (expiresAt <= nowMs) return null
  let echoedUserId: string | undefined
  if (body.user !== undefined) {
    if (!isObject(body.user) || typeof body.user.id !== 'string') return null
    echoedUserId = body.user.id
  }
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt, echoedUserId }
}

function parseStoredTokens(value: unknown): StoredAuthTokens | null {
  if (!isObject(value) || value.version !== 1 || value.method !== 'emailOtp') return null
  const accountId = parseAccountId(value.accountId)
  if (!accountId) return null
  if (!isOpaqueToken(value.accessToken, 16) || !isOpaqueToken(value.refreshToken, 1)) return null
  if (typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt)) return null
  return {
    version: 1,
    accountId,
    method: 'emailOtp',
    accessToken: value.accessToken,
    refreshToken: value.refreshToken,
    expiresAt: value.expiresAt,
  }
}

type HttpResult =
  | { readonly kind: 'ok'; readonly status: number; readonly body: unknown }
  | { readonly kind: 'http'; readonly status: number; readonly errorCode?: string; readonly retryAfterMs?: number }
  | { readonly kind: 'network'; readonly timedOut: boolean }
  | { readonly kind: 'malformed' }
  | { readonly kind: 'aborted' }

type VerifiedUserResult =
  | { readonly ok: true; readonly accountId: AccountId; readonly email?: string }
  | { readonly ok: false; readonly failure: 'unauthorized' | 'rateLimited' | 'network' | 'malformed' | 'aborted'; readonly retryable: boolean; readonly retryAfterMs?: number }

function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  return Number.isFinite(delay) ? Math.max(0, delay) : undefined
}

type StoredSession = { snapshot: AuthTokenStoreSnapshot; tokens: StoredAuthTokens }
type LoadedSession =
  | { kind: 'tokens'; stored: StoredSession }
  | { kind: 'result'; result: AuthProviderRestoreResult }

interface PendingChallenge {
  readonly challengeId: string
  readonly email: string
  readonly expiresAt: number
  readonly generation: number
  attempts: number
  inFlight: boolean
}

const MSG = {
  unsupported: (method: string) => `${method === 'apple' ? 'Apple' : 'Google'} sign-in is not available yet.`,
  invalidEmail: 'Enter a valid email address.',
  emailUnavailable: 'Email sign-in is not available right now.',
  rateLimited: 'Too many attempts. Please wait and try again.',
  network: 'The sign-in service could not be reached.',
  timeout: 'The sign-in service did not respond in time.',
  malformed: 'The sign-in service returned an invalid response.',
  aborted: 'The sign-in request was aborted.',
  challengeExpired: 'This verification code has expired. Request a new code.',
  invalidCode: 'That verification code is not correct.',
  verifyInFlight: 'A verification for this code is already in progress.',
  identityMismatch: 'The verified account did not match this sign-in.',
  supersededBySignOut: 'Sign-in was cancelled because the session was signed out.',
  supersededByNewerRequest: 'A newer verification code was requested.',
  supersededSession: 'Sign-in was cancelled because the saved session changed.',
  storeRead: 'The saved session could not be read.',
  storeWrite: 'The session could not be saved securely.',
  storeClear: 'The saved session could not be cleared on this device.',
  invalidStored: 'The saved session is invalid and was discarded.',
  refreshFailed: 'Your session has ended. Please sign in again.',
  accountDisabled: 'This account cannot sign in.',
} as const

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export class SupabaseGoTrueAuthProvider implements AuthProvider {
  readonly sessionLifecycle: AuthSessionLifecycle

  private readonly baseUrl: string
  private readonly apiKey: string
  private readonly tokenStore: AuthTokenStore
  private readonly requestFetch: GoTrueFetch
  private readonly timeoutMs: number
  private readonly now: () => number
  private readonly logger?: (message: string) => void
  private readonly challengeTtlMs: number
  private readonly maxOtpAttempts: number
  private readonly refreshLeewayMs: number
  private readonly allowAccountCreation: boolean
  private readonly generateChallengeId: () => string

  /** Incremented by `signOut()`; late async completions from an older generation are discarded. */
  private generation = 0
  /** Incremented by every OTP request; only the newest request may install a challenge. */
  private otpSequence = 0
  private pending: PendingChallenge | null = null
  private readonly sessionOwners = new WeakMap<VerifiedAuthSession, string>()

  constructor(options: SupabaseGoTrueAuthProviderOptions) {
    if (!options || !isPublishableSupabaseKey(options.apiKey)) {
      throw new TypeError('A Supabase publishable/anon project key is required')
    }
    if (!options.tokenStore || typeof options.tokenStore.load !== 'function' ||
        typeof options.tokenStore.compareAndSet !== 'function' || typeof options.tokenStore.withRefreshLock !== 'function') {
      throw new TypeError('An injected AuthTokenStore is required')
    }
    this.baseUrl = validateBaseUrl(options.url)
    this.apiKey = options.apiKey
    this.tokenStore = options.tokenStore
    const injectedFetch = options.fetch ?? (typeof fetch === 'function' ? fetch : undefined)
    if (!injectedFetch) throw new TypeError('A fetch implementation is required')
    this.requestFetch = injectedFetch
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.now = options.now ?? (() => Date.now())
    this.logger = options.logger
    this.challengeTtlMs = options.challengeTtlMs ?? 10 * 60_000
    this.maxOtpAttempts = options.maxOtpAttempts ?? 5
    this.refreshLeewayMs = options.refreshLeewayMs ?? 60_000
    this.sessionLifecycle = {
      renewalLeewayMs: this.refreshLeewayMs,
      createCheck: session => this.createLifecycleCheck(session),
    }
    this.allowAccountCreation = options.allowAccountCreation ?? true
    this.generateChallengeId = options.generateChallengeId ?? defaultChallengeIdGenerator()
  }

  // -------------------------------------------------------------------------
  // AuthProvider
  // -------------------------------------------------------------------------

  async signIn(request: AuthSignInRequest, options?: AuthOperationOptions): Promise<AuthProviderSignInResult> {
    if (!request || typeof request !== 'object') {
      return { status: 'unauthorized', reason: 'invalidCredentials', message: 'Unsupported sign-in request.' }
    }
    if (request.method === 'google' || request.method === 'apple') {
      return { status: 'unauthorized', reason: 'unsupportedMethod', message: MSG.unsupported(request.method) }
    }
    if (request.method !== 'emailOtp') {
      return { status: 'unauthorized', reason: 'unsupportedMethod', message: 'Unsupported sign-in method.' }
    }
    if (!isValidEmailInput(request.email)) {
      return { status: 'unauthorized', reason: 'invalidEmail', message: MSG.invalidEmail }
    }
    if (options?.signal?.aborted) return { status: 'aborted', message: MSG.aborted }

    const email = normalizeEmail(request.email)
    const generation = this.generation
    const sequence = ++this.otpSequence
    // A new request always invalidates any earlier pending challenge.
    this.pending = null

    const result = await this.request('/auth/v1/otp', {
      method: 'POST',
      body: { email, create_user: this.allowAccountCreation },
    }, options?.signal)

    if (generation !== this.generation) {
      return { status: 'cancelled', message: MSG.supersededBySignOut }
    }
    if (sequence !== this.otpSequence) {
      // A newer OTP request began while this one was in flight; it alone owns the live challenge.
      return { status: 'cancelled', message: MSG.supersededByNewerRequest }
    }
    switch (result.kind) {
      case 'aborted':
        return { status: 'aborted', message: MSG.aborted }
      case 'network':
        return { status: 'networkError', retryable: true, message: result.timedOut ? MSG.timeout : MSG.network }
      case 'malformed':
        return { status: 'networkError', retryable: false, message: MSG.malformed }
      case 'http':
        return this.mapOtpRequestFailure(result)
      case 'ok':
        break
    }

    let challengeId: string
    try {
      challengeId = this.generateChallengeId()
    } catch {
      return { status: 'networkError', retryable: false, message: MSG.malformed }
    }
    if (typeof challengeId !== 'string' || challengeId.length < 16) {
      return { status: 'networkError', retryable: false, message: MSG.malformed }
    }
    const expiresAt = this.now() + this.challengeTtlMs
    this.pending = { challengeId, email, expiresAt, generation, attempts: 0, inFlight: false }
    const challenge: EmailOtpChallenge = {
      challengeId,
      method: 'emailOtp',
      maskedDestination: maskEmail(email),
      expiresAt,
    }
    this.log('GoTrue email OTP requested.')
    return { status: 'challengeRequired', challenge }
  }

  async verifyEmailOtp(request: VerifyEmailOtpRequest, options?: AuthOperationOptions): Promise<AuthProviderSignInResult> {
    const pending = this.pending
    if (!pending || !request || typeof request.challengeId !== 'string' || request.challengeId !== pending.challengeId ||
        pending.generation !== this.generation) {
      return { status: 'unauthorized', reason: 'challengeExpired', message: MSG.challengeExpired }
    }
    if (pending.expiresAt <= this.now()) {
      this.pending = null
      return { status: 'unauthorized', reason: 'challengeExpired', message: MSG.challengeExpired }
    }
    if (pending.inFlight) {
      return { status: 'networkError', retryable: true, message: MSG.verifyInFlight }
    }
    if (pending.attempts >= this.maxOtpAttempts) {
      this.pending = null
      return { status: 'unauthorized', reason: 'challengeExpired', message: MSG.challengeExpired }
    }
    if (!isValidSixDigitOtpCode(request.code)) {
      return this.countFailedAttempt(pending)
    }
    if (options?.signal?.aborted) return { status: 'aborted', message: MSG.aborted }

    const sequence = this.otpSequence
    pending.inFlight = true
    let snapshot: AuthTokenStoreSnapshot
    let result: HttpResult
    try {
      try {
        snapshot = await this.tokenStore.load()
      } catch {
        return this.nonRetryableError(MSG.storeRead)
      }
      if (pending.generation !== this.generation || this.pending !== pending) {
        return { status: 'cancelled', message: MSG.supersededSession }
      }
      if (options?.signal?.aborted) return { status: 'aborted', message: MSG.aborted }
      pending.attempts += 1
      result = await this.request('/auth/v1/verify', {
        method: 'POST',
        body: { type: 'email', email: pending.email, token: request.code.trim() },
      }, options?.signal)
    } finally {
      pending.inFlight = false
    }

    if (pending.generation !== this.generation || this.pending !== pending) {
      if (result.kind === 'ok') this.revokeUnpublishedSignIn(parseTokenResponse(result.body, this.now())?.accessToken)
      return {
        status: 'cancelled',
        message: pending.generation !== this.generation ? MSG.supersededBySignOut : MSG.supersededByNewerRequest,
      }
    }

    switch (result.kind) {
      case 'aborted':
        return { status: 'aborted', message: MSG.aborted }
      case 'network':
        return { status: 'networkError', retryable: true, message: result.timedOut ? MSG.timeout : MSG.network }
      case 'malformed':
        // The server may have consumed the code; the challenge cannot be trusted any further.
        this.pending = null
        return { status: 'networkError', retryable: false, message: MSG.malformed }
      case 'http':
        if (result.status === 429) {
          return { status: 'unauthorized', reason: 'rateLimited', message: MSG.rateLimited }
        }
        if (result.status >= 500) {
          return { status: 'networkError', retryable: true, message: MSG.network }
        }
        if (result.errorCode === 'user_banned') {
          this.pending = null
          return { status: 'unauthorized', reason: 'accountDisabled', message: MSG.accountDisabled }
        }
        // GoTrue reports wrong, expired and already-used codes alike (`otp_expired`).
        return this.afterRejectedCode(pending)
      case 'ok':
        break
    }

    // Success from GoTrue consumes the server-side code: the challenge can never be replayed.
    this.pending = null
    const tokens = parseTokenResponse(result.body, this.now())
    if (!tokens) {
      return { status: 'networkError', retryable: false, message: MSG.malformed }
    }
    if (options?.signal?.aborted) {
      this.revokeUnpublishedSignIn(tokens.accessToken)
      return { status: 'aborted', message: MSG.aborted }
    }

    return this.promoteSignIn(tokens, snapshot, pending, sequence, options?.signal)
  }

  async restoreSession(options?: AuthOperationOptions): Promise<AuthProviderRestoreResult> {
    if (options?.signal?.aborted) return { status: 'aborted', message: MSG.aborted }
    const generation = this.generation
    const loaded = await this.loadStored(generation)
    if (loaded.kind === 'result') return loaded.result
    return this.restoreStored(loaded.stored, generation, options?.signal)
  }

  private createLifecycleCheck(session?: VerifiedAuthSession): AuthSessionCheck {
    const generation = this.generation
    let owner = session ? this.sessionOwners.get(session) ?? null : undefined
    let accountId = session?.accountId
    return async options => {
      const signal = options?.signal
      if (signal?.aborted) return { status: 'aborted', message: MSG.aborted }
      if (generation !== this.generation || owner === null) return { status: 'guest' }
      const loaded = await this.loadStored(generation, {
        signal,
        acceptOwner: current => {
          if (owner === undefined) owner = current
          return current === owner
        },
      })
      if (loaded.kind === 'result') return loaded.result
      accountId ??= loaded.stored.tokens.accountId
      if (accountId !== loaded.stored.tokens.accountId) return { status: 'guest' }
      return this.restoreStored(loaded.stored, generation, signal)
    }
  }

  private async restoreStored(
    stored: StoredSession,
    generation: number,
    signal?: AbortSignal,
  ): Promise<AuthProviderRestoreResult> {
    if (stored.tokens.expiresAt - this.refreshLeewayMs <= this.now()) {
      return this.refreshAndPromote(stored, generation, signal)
    }

    const verified = await this.fetchVerifiedUser(stored.tokens.accessToken, signal)
    if (signal?.aborted) return { status: 'aborted', message: MSG.aborted }
    if (generation !== this.generation) return { status: 'guest' }
    if (!verified.ok && verified.failure === 'unauthorized') {
      // Access token rejected (revoked/expired early): one explicit refresh attempt.
      return this.refreshAndPromote(stored, generation, signal)
    }
    if (verified.ok && verified.accountId !== stored.tokens.accountId) {
      return this.discardStored(stored, generation, this.identityMismatch(), signal)
    }
    return this.confirmCurrent(stored, generation,
      verified.ok ? this.authenticated(stored) : this.verificationFailure(verified.failure, verified.retryAfterMs), signal)
  }

  async recoverSession(options?: AuthOperationOptions): Promise<AuthProviderRestoreResult> {
    if (options?.signal?.aborted) return { status: 'aborted', message: MSG.aborted }
    const generation = this.generation
    const loaded = await this.loadStored(generation)
    if (loaded.kind === 'result') return loaded.result
    return this.refreshAndPromote(loaded.stored, generation, options?.signal)
  }

  async signOut(options?: AuthOperationOptions): Promise<AuthProviderSignOutResult> {
    this.generation += 1
    this.pending = null

    let stored: StoredAuthTokens | null = null
    try {
      let current = await this.tokenStore.load()
      const owner = current.owner
      for (;;) {
        const cleared = await this.tokenStore.compareAndSet(current.revision, { kind: 'clear' })
        if (cleared) {
          stored = parseStoredTokens(current.record)
          break
        }
        current = await this.tokenStore.load()
        // Follow rotations of the session being signed out, never a fresh installation.
        if (owner === null || current.owner !== owner) break
      }
    } catch {
      return this.nonRetryableError(MSG.storeClear)
    }

    let remote: AuthProviderSignOutResult = { status: 'signedOut' }
    if (stored) {
      const result = await this.request('/auth/v1/logout?scope=local', { method: 'POST', accessToken: stored.accessToken }, options?.signal)
      if (result.kind === 'aborted') {
        remote = { status: 'aborted', message: 'Remote sign-out was aborted; this device is signed out.' }
      } else if (result.kind === 'network') {
        remote = { status: 'networkError', retryable: true, message: 'Remote sign-out could not be confirmed; this device is signed out.' }
      } else if (result.kind === 'http' && result.status >= 500) {
        remote = { status: 'networkError', retryable: true, message: 'Remote sign-out could not be confirmed; this device is signed out.' }
      }
      // 2xx, and 401/403/404 (session already gone), are a completed sign-out.
    }
    this.log('GoTrue session signed out.')
    return remote
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private countFailedAttempt(pending: PendingChallenge): AuthProviderSignInResult {
    pending.attempts += 1
    return this.afterRejectedCode(pending)
  }

  private afterRejectedCode(pending: PendingChallenge): AuthProviderSignInResult {
    if (pending.attempts >= this.maxOtpAttempts) {
      if (this.pending === pending) this.pending = null
      return { status: 'unauthorized', reason: 'challengeExpired', message: MSG.challengeExpired }
    }
    return { status: 'unauthorized', reason: 'invalidOtpCode', message: MSG.invalidCode }
  }

  private mapOtpRequestFailure(result: { status: number; errorCode?: string }): AuthProviderSignInResult {
    if (result.status === 429 || result.errorCode === 'over_email_send_rate_limit' || result.errorCode === 'over_request_rate_limit') {
      return { status: 'unauthorized', reason: 'rateLimited', message: MSG.rateLimited }
    }
    if (result.status >= 500) {
      // Includes GoTrue's failure to deliver mail when no SMTP/mail capture is configured.
      return { status: 'networkError', retryable: true, message: MSG.emailUnavailable }
    }
    switch (result.errorCode) {
      case 'email_address_invalid':
      case 'email_address_not_authorized':
      case 'validation_failed':
        return { status: 'unauthorized', reason: 'invalidEmail', message: MSG.invalidEmail }
      case 'otp_disabled':
      case 'email_provider_disabled':
      case 'signup_disabled':
        return { status: 'unauthorized', reason: 'unsupportedMethod', message: MSG.emailUnavailable }
      case 'user_banned':
        return { status: 'unauthorized', reason: 'accountDisabled', message: MSG.accountDisabled }
      default:
        return { status: 'unauthorized', reason: 'invalidCredentials', message: MSG.emailUnavailable }
    }
  }

  private restoreResultToSignIn(result: AuthProviderRestoreResult): AuthProviderSignInResult {
    switch (result.status) {
      case 'authenticated':
      case 'unauthorized':
      case 'networkError':
      case 'aborted':
        return result
      case 'guest':
        return { status: 'cancelled', message: MSG.supersededSession }
      case 'expired':
        return { status: 'unauthorized', reason: 'invalidToken', message: result.message }
    }
  }

  private toSession(stored: StoredAuthTokens): VerifiedAuthSession {
    return {
      accountId: stored.accountId,
      method: 'emailOtp',
      verificationSource: 'serverVerified',
      token: stored.accessToken,
      expiresAt: stored.expiresAt,
      issuedAt: this.now(),
    }
  }

  private nonRetryableError(message: string): { status: 'networkError'; retryable: false; message: string } {
    return { status: 'networkError', retryable: false, message }
  }

  private identityMismatch(): AuthProviderRestoreResult {
    return { status: 'unauthorized', reason: 'invalidToken', message: MSG.identityMismatch }
  }

  private expiredRefresh(): AuthProviderRestoreResult {
    return { status: 'expired', reason: 'refreshFailed', method: 'emailOtp', message: MSG.refreshFailed }
  }

  private authenticated(stored: StoredSession): AuthProviderRestoreResult {
    const session = this.toSession(stored.tokens)
    if (stored.snapshot.owner !== null) this.sessionOwners.set(session, stored.snapshot.owner)
    return { status: 'authenticated', session }
  }

  private verificationFailure(
    failure: Extract<VerifiedUserResult, { ok: false }>['failure'],
    retryAfterMs?: number,
  ): AuthProviderRestoreResult {
    switch (failure) {
      case 'aborted':
        return { status: 'aborted', message: MSG.aborted }
      case 'rateLimited':
        return {
          status: 'unauthorized', reason: 'rateLimited', message: MSG.rateLimited,
          ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
        }
      case 'network':
        return { status: 'networkError', retryable: true, message: MSG.network }
      case 'malformed':
        return this.nonRetryableError(MSG.malformed)
      case 'unauthorized':
        return this.identityMismatch()
    }
  }

  private async loadStored(
    generation: number,
    lifecycle?: { signal?: AbortSignal; acceptOwner: (owner: string | null) => boolean },
  ): Promise<LoadedSession> {
    let snapshot: AuthTokenStoreSnapshot
    try {
      snapshot = await this.tokenStore.load()
    } catch {
      return { kind: 'result', result: this.nonRetryableError(MSG.storeRead) }
    }
    if (lifecycle?.signal?.aborted) {
      return { kind: 'result', result: { status: 'aborted', message: MSG.aborted } }
    }
    if (generation !== this.generation ||
        (lifecycle && !lifecycle.acceptOwner(snapshot.owner)) || snapshot.record == null) {
      return { kind: 'result', result: { status: 'guest' } }
    }
    const tokens = parseStoredTokens(snapshot.record)
    if (tokens && snapshot.owner !== null) return { kind: 'tokens', stored: { snapshot, tokens } }
    let cleared: AuthTokenStoreSnapshot | null
    try {
      cleared = await this.tokenStore.compareAndSet(snapshot.revision, { kind: 'clear' })
    } catch {
      return { kind: 'result', result: this.nonRetryableError(MSG.storeClear) }
    }
    if (!cleared) return { kind: 'result', result: { status: 'guest' } }
    try {
      const current = await this.tokenStore.load()
      const stillCleared = generation === this.generation && current.revision === cleared.revision
      return { kind: 'result', result: stillCleared
        ? { status: 'unauthorized', reason: 'invalidToken', message: MSG.invalidStored }
        : { status: 'guest' } }
    } catch {
      return { kind: 'result', result: this.nonRetryableError(MSG.storeRead) }
    }
  }

  /**
   * A replacement can be adopted only within the original installation and account. Verify its
   * own bearer with GoTrue, then check that the verified revision still owns the slot.
   */
  private async verifyWinner(
    original: StoredSession,
    winner: AuthTokenStoreSnapshot,
    generation: number,
    signal?: AbortSignal,
  ): Promise<AuthProviderRestoreResult> {
    const tokens = parseStoredTokens(winner.record)
    if (generation !== this.generation || winner.owner !== original.snapshot.owner ||
        !tokens || tokens.accountId !== original.tokens.accountId) return { status: 'guest' }
    const verified = await this.fetchVerifiedUser(tokens.accessToken, signal)
    if (signal?.aborted) return { status: 'aborted', message: MSG.aborted }
    const current = await this.tokenStore.load()
    if (generation !== this.generation || current.revision !== winner.revision) return { status: 'guest' }
    if (!verified.ok) return this.verificationFailure(verified.failure, verified.retryAfterMs)
    return verified.accountId === tokens.accountId
      ? this.authenticated({ snapshot: winner, tokens })
      : this.identityMismatch()
  }

  private async confirmCurrent(
    stored: StoredSession,
    generation: number,
    result: AuthProviderRestoreResult,
    signal?: AbortSignal,
    expectedRevision = stored.snapshot.revision,
  ): Promise<AuthProviderRestoreResult> {
    try {
      const current = await this.tokenStore.load()
      if (signal?.aborted) return { status: 'aborted', message: MSG.aborted }
      if (generation !== this.generation) return { status: 'guest' }
      return current.revision === expectedRevision
        ? result
        : await this.verifyWinner(stored, current, generation, signal)
    } catch {
      return this.nonRetryableError(MSG.storeRead)
    }
  }

  private async discardStored(
    stored: StoredSession,
    generation: number,
    result: AuthProviderRestoreResult,
    signal?: AbortSignal,
  ): Promise<AuthProviderRestoreResult> {
    if (generation !== this.generation) return { status: 'guest' }
    let cleared: AuthTokenStoreSnapshot | null
    try {
      cleared = await this.tokenStore.compareAndSet(stored.snapshot.revision, { kind: 'clear' })
    } catch {
      return this.nonRetryableError(MSG.storeClear)
    }
    return this.confirmCurrent(stored, generation, cleared ? result : { status: 'guest' }, signal, cleared?.revision)
  }

  /**
   * A caller can stop waiting without abandoning the shared refresh, whose request may already
   * have consumed a token. Each waiter re-reads the store after taking the shared lock.
   */
  private async refreshAndPromote(
    stored: StoredSession,
    generation: number,
    signal?: AbortSignal,
  ): Promise<AuthProviderRestoreResult> {
    if (signal?.aborted) return { status: 'aborted', message: MSG.aborted }
    const operation = this.tokenStore.withRefreshLock(async () => {
      if (generation !== this.generation) return { status: 'guest' } as const
      const current = await this.tokenStore.load()
      if (generation !== this.generation) return { status: 'guest' } as const
      if (signal?.aborted) return { status: 'aborted', message: MSG.aborted } as const
      if (current.revision !== stored.snapshot.revision) return this.verifyWinner(stored, current, generation)
      return this.performRefresh(stored, generation)
    }).catch(() => this.nonRetryableError(MSG.storeRead))
    const outcome = await raceAbort(operation, signal)
    if (outcome === 'aborted' || signal?.aborted) return { status: 'aborted', message: MSG.aborted }
    if (generation !== this.generation) return { status: 'guest' }
    return outcome
  }

  private async performRefresh(stored: StoredSession, generation: number): Promise<AuthProviderRestoreResult> {
    const result = await this.request('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: stored.tokens.refreshToken },
    })
    if (generation !== this.generation) return { status: 'guest' }
    switch (result.kind) {
      case 'aborted':
        return this.confirmCurrent(stored, generation, { status: 'aborted', message: MSG.aborted })
      case 'network':
        return this.confirmCurrent(stored, generation, {
          status: 'networkError', retryable: true, message: result.timedOut ? MSG.timeout : MSG.network,
        })
      case 'malformed':
        return this.confirmCurrent(stored, generation, this.nonRetryableError(MSG.malformed))
      case 'http':
        if (result.status === 429) {
          return this.confirmCurrent(stored, generation, this.verificationFailure('rateLimited', result.retryAfterMs))
        }
        if (result.status >= 500) {
          return this.confirmCurrent(stored, generation, this.verificationFailure('network'))
        }
        return this.discardStored(stored, generation, this.expiredRefresh())
      case 'ok':
        break
    }
    const tokens = parseTokenResponse(result.body, this.now())
    if (!tokens) return this.confirmCurrent(stored, generation, this.nonRetryableError(MSG.malformed))

    const verified = await this.fetchVerifiedUser(tokens.accessToken)
    if (generation !== this.generation) return { status: 'guest' }
    const accountId = stored.tokens.accountId
    if ((verified.ok && verified.accountId !== accountId) ||
        (tokens.echoedUserId !== undefined && tokens.echoedUserId !== accountId)) {
      return this.discardStored(stored, generation, this.identityMismatch())
    }
    if (!verified.ok && (verified.failure === 'unauthorized' || verified.failure === 'malformed')) {
      return this.discardStored(stored, generation,
        verified.failure === 'unauthorized' ? this.expiredRefresh() : this.verificationFailure(verified.failure))
    }

    // A transient /user failure may leave this rotation as the only usable pair. Keep it
    // under the previous binding and require server re-verification before promotion.
    const record = this.makeRecord(tokens, accountId)
    let rotated: AuthTokenStoreSnapshot | null
    try {
      rotated = await this.tokenStore.compareAndSet(stored.snapshot.revision, { kind: 'rotate', tokens: record })
    } catch {
      return this.discardStored(stored, generation, this.nonRetryableError(MSG.storeWrite))
    }
    if (!rotated) return this.confirmCurrent(stored, generation, { status: 'guest' })
    return this.confirmCurrent({ snapshot: rotated, tokens: record }, generation,
      verified.ok ? this.authenticated({ snapshot: rotated, tokens: record })
        : this.verificationFailure(verified.failure, verified.retryAfterMs))
  }

  private makeRecord(tokens: ParsedTokenResponse, accountId: AccountId): StoredAuthTokens {
    return {
      version: 1,
      accountId,
      method: 'emailOtp',
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
    }
  }

  private async promoteSignIn(
    tokens: ParsedTokenResponse,
    snapshot: AuthTokenStoreSnapshot,
    pending: PendingChallenge,
    sequence: number,
    signal?: AbortSignal,
  ): Promise<AuthProviderSignInResult> {
    const fail = (result: AuthProviderRestoreResult): AuthProviderSignInResult => {
      this.revokeUnpublishedSignIn(tokens.accessToken)
      return this.restoreResultToSignIn(result)
    }
    const isSuperseded = () => pending.generation !== this.generation || sequence !== this.otpSequence
    const isAbandoned = () => isSuperseded() || signal?.aborted === true
    const verified = await this.fetchVerifiedUser(tokens.accessToken, signal)
    if (isSuperseded()) return fail({ status: 'guest' })
    if (signal?.aborted) return fail({ status: 'aborted', message: MSG.aborted })
    if (!verified.ok) return fail(this.verificationFailure(verified.failure))
    if ((tokens.echoedUserId !== undefined && tokens.echoedUserId !== verified.accountId) ||
        verified.email === undefined || normalizeEmail(verified.email) !== pending.email) {
      return fail(this.identityMismatch())
    }

    const record = this.makeRecord(tokens, verified.accountId)
    let installed: AuthTokenStoreSnapshot | null
    try {
      installed = await this.tokenStore.compareAndSet(snapshot.revision, { kind: 'install', tokens: record })
    } catch {
      return fail(this.nonRetryableError(MSG.storeWrite))
    }
    if (!installed) return fail({ status: 'guest' })

    if (!isAbandoned()) {
      const confirmed = await this.confirmCurrent(
        { snapshot: installed, tokens: record }, pending.generation,
        this.authenticated({ snapshot: installed, tokens: record }), signal,
      )
      if (!isAbandoned()) {
        if (confirmed.status === 'authenticated') this.log('GoTrue email OTP verified.')
        return this.restoreResultToSignIn(confirmed)
      }
    }

    // Cancellation can arrive during the install acknowledgement or the final confirmation.
    // Only revoke if this exact write is still ours to undo.
    try {
      if (await this.tokenStore.compareAndSet(installed.revision, { kind: 'clear' })) {
        this.revokeUnpublishedSignIn(tokens.accessToken)
      }
    } catch {
      return this.nonRetryableError(MSG.storeClear)
    }
    return signal?.aborted
      ? { status: 'aborted', message: MSG.aborted }
      : { status: 'cancelled', message: MSG.supersededSession }
  }

  private async fetchVerifiedUser(accessToken: string, signal?: AbortSignal): Promise<VerifiedUserResult> {
    const result = await this.request('/auth/v1/user', { method: 'GET', accessToken }, signal)
    switch (result.kind) {
      case 'aborted':
        return { ok: false, failure: 'aborted', retryable: true }
      case 'network':
        return { ok: false, failure: 'network', retryable: true }
      case 'malformed':
        return { ok: false, failure: 'malformed', retryable: false }
      case 'http':
        if (result.status === 429) {
          return { ok: false, failure: 'rateLimited', retryable: true, retryAfterMs: result.retryAfterMs }
        }
        if (result.status >= 500) return { ok: false, failure: 'network', retryable: true }
        return { ok: false, failure: 'unauthorized', retryable: false }
      case 'ok':
        break
    }
    const user = result.body
    if (!isObject(user)) return { ok: false, failure: 'malformed', retryable: false }
    const accountId = parseAccountId(user.id)
    if (!accountId) return { ok: false, failure: 'malformed', retryable: false }
    if (user.aud !== undefined && user.aud !== 'authenticated') return { ok: false, failure: 'unauthorized', retryable: false }
    if (user.role !== undefined && user.role !== 'authenticated') return { ok: false, failure: 'unauthorized', retryable: false }
    if (user.is_anonymous === true) return { ok: false, failure: 'unauthorized', retryable: false }
    if (user.email !== undefined && user.email !== null && typeof user.email !== 'string') {
      return { ok: false, failure: 'malformed', retryable: false }
    }
    return { ok: true, accountId, ...(typeof user.email === 'string' ? { email: user.email } : {}) }
  }

  /** Only fresh OTP issuance is known to create an independent GoTrue session. */
  private revokeUnpublishedSignIn(accessToken: string | undefined): void {
    if (!accessToken) return
    void this.request('/auth/v1/logout?scope=local', { method: 'POST', accessToken }).catch(() => undefined)
  }

  private log(message: string): void {
    try {
      this.logger?.(message)
    } catch {
      // Diagnostics must never affect authentication outcomes.
    }
  }

  private async request(
    path: string,
    init: { method: 'GET' | 'POST'; body?: JsonObject; accessToken?: string },
    signal?: AbortSignal,
  ): Promise<HttpResult> {
    if (signal?.aborted) return { kind: 'aborted' }
    const controller = new AbortController()
    const onAbort = () => controller.abort(signal?.reason)
    signal?.addEventListener('abort', onAbort, { once: true })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, this.timeoutMs)
    const headers: Record<string, string> = { apikey: this.apiKey, Accept: 'application/json' }
    if (init.body) headers['Content-Type'] = 'application/json'
    if (init.accessToken) headers.Authorization = `Bearer ${init.accessToken}`
    try {
      const response = await this.requestFetch(`${this.baseUrl}${path}`, {
        method: init.method,
        headers,
        ...(init.body ? { body: JSON.stringify(init.body) } : {}),
        signal: controller.signal,
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
      })
      let body: unknown = null
      let parseFailed = false
      const text = await response.text()
      if (text.length > 0) {
        try {
          body = JSON.parse(text) as unknown
        } catch {
          parseFailed = true
        }
      }
      if (!response.ok) {
        const retryAfterMs = response.status === 429 ? parseRetryAfter(response.headers.get('Retry-After'), this.now()) : undefined
        return {
          kind: 'http', status: response.status,
          ...(parseFailed ? {} : { errorCode: errorCodeOf(body) }),
          ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
        }
      }
      if (parseFailed) return { kind: 'malformed' }
      return { kind: 'ok', status: response.status, body }
    } catch {
      if (signal?.aborted) return { kind: 'aborted' }
      this.log(timedOut ? 'GoTrue request timed out.' : 'GoTrue request failed.')
      return { kind: 'network', timedOut }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
}

function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | 'aborted'> {
  if (!signal) return promise
  if (signal.aborted) return Promise.resolve('aborted')
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve('aborted')
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

export function createSupabaseGoTrueAuthProvider(options: SupabaseGoTrueAuthProviderOptions): SupabaseGoTrueAuthProvider {
  return new SupabaseGoTrueAuthProvider(options)
}
