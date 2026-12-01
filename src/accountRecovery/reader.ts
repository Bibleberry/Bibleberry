import { toAuthorizedAccountSession, validateVerifiedAuthSession } from '../accountAuth/provider.ts'
import type { VerifiedAuthSession } from '../accountAuth/types.ts'
import type { AuthorizedAccountTransport } from '../accountSync/transport.ts'
import {
  projectAccountRecovery,
  type AccountRecoveryProjection,
  type RecoveryReleaseCatalog,
} from './projection.ts'

export interface RecoveryAuthority {
  readonly session: VerifiedAuthSession
  /** Issued by the host for each verified installation, including same-account sign-in. */
  readonly installation: object
}

export type RecoveryState =
  | { readonly status: 'unavailable' | 'idle' | 'loading' | 'missing' | 'failed' | 'cancelled' }
  | { readonly status: 'ready'; readonly presentationKey: number; readonly projection: AccountRecoveryProjection }

const UNAVAILABLE: RecoveryState = Object.freeze({ status: 'unavailable' })

interface RecoveryClock {
  now(): number
  /** Schedule a callback and return its cancellation function. */
  schedule(callback: () => void, delayMs: number): () => void
}

const systemClock: RecoveryClock = {
  now: Date.now,
  schedule(callback, delayMs) {
    const timer = setTimeout(callback, delayMs)
    return () => clearTimeout(timer)
  },
}

/** In-memory, read-only recovery. The host publishes authority transitions synchronously. */
export function createAccountRecoveryReader(
  transport: Pick<AuthorizedAccountTransport, 'getAccount'>,
  catalog: RecoveryReleaseCatalog,
  clock: RecoveryClock = systemClock,
) {
  let state: RecoveryState = UNAVAILABLE
  let authority: RecoveryAuthority | null = null
  let pending: AbortController | undefined
  let cancelExpiry: (() => void) | undefined
  let disposed = false
  let presentationKey = 0
  const listeners = new Set<() => void>()
  const acceptedRevisions = new Map<string, number>()

  function publish(next: RecoveryState) {
    state = next
    for (const listener of listeners) listener()
  }

  function abortRead() {
    const previous = pending
    pending = undefined
    previous?.abort()
  }

  function setAuthority(next: RecoveryAuthority | null) {
    if (disposed) return
    const validated = validateVerifiedAuthSession(next?.session, clock.now())
    authority = next?.installation && typeof next.installation === 'object' && validated.valid
      ? { installation: next.installation, session: validated.session }
      : null
    cancelExpiry?.()
    cancelExpiry = undefined
    state = authority ? { status: 'idle' } : UNAVAILABLE
    abortRead()
    if (authority) scheduleExpiry(authority)
    publish(state)
  }

  function scheduleExpiry(bound: RecoveryAuthority) {
    if (bound.session.expiresAt === undefined) return
    const remaining = bound.session.expiresAt - clock.now()
    cancelExpiry = clock.schedule(() => {
      if (authority !== bound) return
      if (!validateVerifiedAuthSession(bound.session, clock.now()).valid) setAuthority(null)
      else scheduleExpiry(bound)
    }, Math.max(0, Math.min(remaining, 2_147_483_647)))
  }

  async function read(): Promise<void> {
    if (disposed) return
    if (!authority || !validateVerifiedAuthSession(authority.session, clock.now()).valid) {
      setAuthority(null)
      return
    }

    const bound = authority
    const { accountId } = bound.session
    state = { status: 'loading' }
    abortRead()
    const request = new AbortController()
    pending = request
    publish(state)

    try {
      if (pending !== request) return
      const result = await transport.getAccount(toAuthorizedAccountSession(bound.session), { signal: request.signal })
      if (pending !== request || authority !== bound) return
      if (!validateVerifiedAuthSession(bound.session, clock.now()).valid || result?.status === 'unauthorized') {
        setAuthority(null)
        return
      }
      const accepted = acceptedRevisions.get(accountId)
      if (result?.status === 'notFound' && result.accountId === accountId && accepted === undefined) {
        pending = undefined
        publish({ status: 'missing' })
      } else if (result?.status === 'aborted') {
        pending = undefined
        publish({ status: 'cancelled' })
      } else if (result?.status === 'found' && (accepted === undefined || result.revision >= accepted)) {
        const projection = projectAccountRecovery(result.envelope, { accountId, installation: bound.installation },
          result.revision, catalog)
        if (!projection) {
          pending = undefined
          publish({ status: 'failed' })
          return
        }
        acceptedRevisions.set(accountId, projection.revision)
        pending = undefined
        publish({ status: 'ready', presentationKey: ++presentationKey, projection })
      } else {
        pending = undefined
        publish({ status: 'failed' })
      }
    } catch {
      if (authority !== bound || pending !== request) return
      pending = undefined
      if (!validateVerifiedAuthSession(bound.session, clock.now()).valid) setAuthority(null)
      else publish({ status: 'failed' })
    }
  }

  return {
    getSnapshot: () => authority && validateVerifiedAuthSession(authority.session, clock.now()).valid
      ? state : UNAVAILABLE,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setAuthority,
    read,
    cancel() {
      if (!pending) return
      abortRead()
      publish({ status: 'cancelled' })
    },
    dispose() {
      if (disposed) return
      setAuthority(null)
      disposed = true
      acceptedRevisions.clear()
      listeners.clear()
    },
  }
}

export type AccountRecoveryReader = ReturnType<typeof createAccountRecoveryReader>
