import type { VerifiedAuthSession } from '../accountAuth/types.ts'
import type { MergeAcknowledgements } from './mergeFeedbackModel.ts'
import type { MergeReceiptIdentity } from './verifiedMerge.ts'

interface LocalMergeAcknowledgementsOptions {
  readonly url: string
  readonly apiKey: string
  readonly getSession: () => VerifiedAuthSession | undefined
  readonly fetch?: typeof fetch
  readonly timeoutMs?: number
}

function isPublicKey(key: string): boolean {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true
  const parts = key.split('.')
  if (parts.length !== 3 || !parts.every(part => /^[\w-]+$/.test(part))) return false
  try {
    return JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))?.role === 'anon'
  } catch {
    return false
  }
}

/** Opt-in proof for the disposable local account stack. */
export function createLocalSupabaseMergeAcknowledgements({
  url,
  apiKey,
  getSession,
  fetch: request = fetch,
  timeoutMs = 15_000,
}: LocalMergeAcknowledgementsOptions): MergeAcknowledgements {
  const base = new URL(url)
  if (!['http:', 'https:'].includes(base.protocol) ||
      !['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname) ||
      base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw new TypeError('A loopback Supabase origin is required')
  }
  if (!isPublicKey(apiKey)) throw new TypeError('A Supabase publishable/anon project key is required')

  const endpoint = new URL('/rest/v1/rpc/g08_merge_acknowledgement', base)

  function activeSession(accountId: string) {
    const session = getSession()
    if (session?.verificationSource !== 'serverVerified' || session.accountId !== accountId ||
        !session.token?.trim() || (session.expiresAt !== undefined && session.expiresAt <= Date.now())) {
      throw new Error('Acknowledgement authorization failed')
    }
    return session
  }

  async function access(receipt: MergeReceiptIdentity, claim: boolean, signal: AbortSignal) {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    const { accountId, durableRevision } = receipt
    requestSignal.throwIfAborted()
    if (!Number.isSafeInteger(durableRevision) || durableRevision < 1) {
      throw new TypeError('Invalid acknowledgement revision')
    }
    const { token } = activeSession(accountId)
    let result: unknown
    try {
      const response = await request(endpoint, {
        method: 'POST',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_account_id: accountId,
          p_committed_revision: durableRevision,
          p_claim: claim,
        }),
        signal: requestSignal,
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
      })
      if (response.ok) result = await response.json()
    } catch {
      // Provider and network failures can contain request details.
      throw new Error('Acknowledgement request failed')
    }
    requestSignal.throwIfAborted()
    activeSession(accountId)
    if (typeof result !== 'boolean') throw new Error('Acknowledgement request failed')
    return result
  }

  return {
    isAcknowledged: (receipt, signal) => access(receipt, false, signal),
    claim: (receipt, signal) => access(receipt, true, signal),
  }
}
