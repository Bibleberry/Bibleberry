import type { BrowserContext } from '@playwright/test'
import type { AccountTransportCommitPayload, ProposedAccountParticipationEnvelope } from '../../src/accountSync/index.ts'

const accountA = '550e8400-e29b-41d4-a716-446655440001'
const accountB = '550e8400-e29b-41d4-a716-446655440002'
export const fixtureEmail = 'atlas@example.test'
export const fixtureOtherEmail = 'atlas-other@example.test'
export const fixtureCode = '123456'
export const acknowledgementPath = '/rest/v1/rpc/g08_merge_acknowledgement'

/** Wire-level double. The browser runs the accepted providers, transport, G08 and reader. */
export function createAccountServiceFixture() {
  const access = new Map<string, { accountId: string; serial: number }>()
  const refresh = new Map<string, string>()
  const envelopes = new Map<string, ProposedAccountParticipationEnvelope>()
  const receipts = new Map<string, AccountTransportCommitPayload>()
  const claimed = new Set<string>()
  const events = { users: 0, refreshes: 0, commits: [] as AccountTransportCommitPayload[],
    reads: [] as number[], claims: [] as number[], unauthorized: 0 }
  let serial = 0
  let loseClaim = false
  let loseCommit = false
  let failUser = false
  let held: { path: string; waiting: Promise<void>; entered: () => void } | undefined

  function issue(accountId: string) {
    const id = ++serial
    const bearer = `atlas-fixture-access-${id}`
    const rotation = `atlas-fixture-refresh-${id}`
    access.set(bearer, { accountId, serial: id })
    refresh.set(rotation, accountId)
    return { access_token: bearer, refresh_token: rotation, expires_in: 120, user: { id: accountId } }
  }

  return {
    events,
    loseNextClaim: () => { loseClaim = true },
    loseNextCommit: () => { loseCommit = true },
    failNextUser: () => { failUser = true },
    holdNext(path: string) {
      let entered!: () => void
      let release!: () => void
      const dispatched = new Promise<void>(resolve => { entered = resolve })
      const waiting = new Promise<void>(resolve => { release = resolve })
      held = { path, entered, waiting }
      return { dispatched, release }
    },
    async install(context: BrowserContext, origin: string) {
      await context.route(`${origin}/**`, async route => {
        const request = route.request()
        const url = new URL(request.url())
        const headers = {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': 'authorization, apikey, content-type, accept',
        }
        const send = (json: unknown, status = 200) => route.fulfill({ json, status, headers })
        const deny = () => {
          events.unauthorized++
          return send({}, 403)
        }
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        const body = request.postDataJSON()
        const bearer = request.headers().authorization?.replace(/^Bearer /, '') ?? ''
        const session = access.get(bearer)
        const pause = held?.path === url.pathname ? held : undefined
        if (pause) {
          held = undefined
          pause.entered()
          await pause.waiting
          // The released response can arrive after its browser operation was cancelled.
        }
        if (url.pathname === '/auth/v1/otp') return send({})
        if (url.pathname === '/auth/v1/verify') {
          if (body.token !== fixtureCode) return send({ error_code: 'otp_expired' }, 403)
          return send(issue(body.email === fixtureOtherEmail ? accountB : accountA))
        }
        if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
          events.refreshes++
          const accountId = refresh.get(body.refresh_token)
          if (!accountId) return deny()
          refresh.delete(body.refresh_token)
          return send(issue(accountId))
        }
        if (!session) return deny()
        const { accountId, serial } = session
        switch (url.pathname) {
          case '/auth/v1/user':
            events.users++
            if (failUser) {
              failUser = false
              return send({}, 503)
            }
            return send({ id: accountId, email: accountId === accountB ? fixtureOtherEmail : fixtureEmail })
          case '/auth/v1/logout':
            access.delete(bearer)
            return send({})
          case '/rest/v1/rpc/get_account_participation': {
            const envelope = envelopes.get(accountId)
            return send(envelope ? { status: 'found', revision: envelope.revision, envelope } : { status: 'notFound' })
          }
          case '/rest/v1/rpc/reconcile_guest_participation': {
            const payload = body.p_payload as AccountTransportCommitPayload
            if (payload.accountId !== accountId || payload.envelope.accountId !== accountId) return deny()
            events.commits.push(payload)
            const key = `${accountId}:${payload.idempotencyKey}`
            const prior = receipts.get(key)
            if (prior && prior.guestPayloadFingerprint !== payload.guestPayloadFingerprint) return deny()
            const original = prior ?? payload
            if (!prior) {
              receipts.set(key, original)
              envelopes.set(accountId, payload.envelope)
            }
            const envelope = envelopes.get(accountId)!
            const status = prior ? 'alreadyCommittedDuplicate' : 'committed'
            if (loseCommit) {
              loseCommit = false
              return route.abort('failed')
            }
            return send({ status, committedEnvelope: envelope, committedEnvelopeRevision: envelope.revision, receipt: {
              ok: true, status, accountId, idempotencyKey: original.idempotencyKey,
              committedGuestFingerprint: original.guestPayloadFingerprint, durableRevision: original.envelope.revision,
              unresolvedCount: 0, unresolvedPersistedOnServer: true,
            } })
          }
          case acknowledgementPath: {
            const revision = body.p_committed_revision
            if (body.p_account_id !== accountId ||
                ![...receipts.values()].some(receipt => receipt.accountId === accountId && receipt.envelope.revision === revision)) {
              return deny()
            }
            const key = `${accountId}:${revision}`
            if (!body.p_claim) {
              events.reads.push(serial)
              return send(claimed.has(key))
            }
            events.claims.push(serial)
            const won = !claimed.has(key)
            claimed.add(key)
            if (loseClaim) {
              loseClaim = false
              return route.abort('failed')
            }
            return send(won)
          }
          default:
            return deny()
        }
      })
    },
  }
}
