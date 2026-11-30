import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import type { VerifiedAuthSession } from '../../src/accountAuth/types.ts'
import { createMergeFeedbackModel } from '../../src/accountFeedback/mergeFeedbackModel.ts'
import { createLocalSupabaseMergeAcknowledgements } from '../../src/accountFeedback/supabaseMergeAcknowledgements.ts'
import { makeController } from './fixtures.ts'

const accountA = '11111111-1111-4111-8111-111111111111'
const accountB = '22222222-2222-4222-8222-222222222222'
const receipt = { accountId: accountA, durableRevision: 1 }
const session: VerifiedAuthSession = {
  accountId: accountA,
  method: 'emailOtp',
  verificationSource: 'serverVerified',
  token: 'synthetic-user-token',
}
const options = {
  url: 'http://127.0.0.1:54321',
  apiKey: 'sb_publishable_synthetic',
  getSession: () => session,
}

test('sends only the scoped RPC input with the active bearer and handles boolean replies', async () => {
  const claims: boolean[] = []
  const backing = createLocalSupabaseMergeAcknowledgements({
    ...options,
    async fetch(input, init) {
      assert.equal(String(input), options.url + '/rest/v1/rpc/g08_merge_acknowledgement')
      assert.equal(init?.method, 'POST')
      assert.equal(init.redirect, 'error')
      assert.equal(init.credentials, 'omit')
      const headers = new Headers(init.headers)
      assert.equal(headers.get('Authorization'), 'Bearer synthetic-user-token')
      assert.equal(headers.get('apikey'), options.apiKey)
      const payload = JSON.parse(String(init.body))
      claims.push(payload.p_claim)
      assert.deepEqual(payload, { p_account_id: accountA, p_committed_revision: 1, p_claim: payload.p_claim })
      return Response.json(payload.p_claim)
    },
  })
  const { signal } = new AbortController()
  assert.equal(await backing.isAcknowledged(receipt, signal), false)
  assert.equal(await backing.claim(receipt, signal), true)
  assert.deepEqual(claims, [false, true])
})

test('rejects foreign endpoints, privileged keys and invalid or inactive requests before shipping a bearer', async () => {
  for (const url of ['https://example.com', 'http://localhost@remote.example', 'http://localhost/api']) {
    assert.throws(() => createLocalSupabaseMergeAcknowledgements({ ...options, url }), /loopback/)
  }
  for (const apiKey of ['sb_secret_synthetic', `a.${btoa('{"role":"service_role"}')}.b`]) {
    assert.throws(() => createLocalSupabaseMergeAcknowledgements({ ...options, apiKey }), /publishable/)
  }

  let sent = 0
  let current: VerifiedAuthSession | undefined = session
  const backing = createLocalSupabaseMergeAcknowledgements({
    ...options,
    getSession: () => current,
    async fetch() { sent++; return Response.json(true) },
  })
  const { signal } = new AbortController()
  await assert.rejects(backing.claim({ ...receipt, accountId: accountB }, signal), /authorization/)
  await assert.rejects(backing.claim({ ...receipt, durableRevision: 0 }, signal), /revision/)
  await assert.rejects(backing.claim(receipt, AbortSignal.abort()), { name: 'AbortError' })
  current = { ...session, expiresAt: 0 }
  await assert.rejects(backing.claim(receipt, signal), /authorization/)
  current = undefined
  await assert.rejects(backing.claim(receipt, signal), /authorization/)
  assert.equal(sent, 0)
})

test('fails closed on late verification after account switch or sign-out', async () => {
  for (const current of [{ ...session, accountId: accountB }, undefined]) {
    let active = session as VerifiedAuthSession | undefined
    let finish!: (response: Response) => void
    const backing = createLocalSupabaseMergeAcknowledgements({
      ...options,
      getSession: () => active,
      fetch: () => new Promise(resolve => { finish = resolve }),
    })
    const pending = backing.isAcknowledged(receipt, new AbortController().signal)
    active = current
    finish(Response.json(false))
    await assert.rejects(pending, /authorization/)
  }
})

test('sanitizes network and malformed reply failures and allows a fresh read', async () => {
  const serverReplies = [
    () => { throw new Error('private transport diagnostic') },
    () => Response.json({ unexpected: true }),
    () => new Response('private server diagnostic', { status: 403 }),
    () => Response.json(true),
  ]
  const backing = createLocalSupabaseMergeAcknowledgements({
    ...options,
    async fetch() { return serverReplies.shift()!() },
  })
  const { signal } = new AbortController()
  await assert.rejects(backing.claim(receipt, signal), { message: 'Acknowledgement request failed' })
  await assert.rejects(backing.isAcknowledged(receipt, signal), { message: 'Acknowledgement request failed' })
  await assert.rejects(backing.isAcknowledged(receipt, signal), { message: 'Acknowledgement request failed' })
  assert.equal(await backing.isAcknowledged(receipt, signal), true)
})

test('a lost claim response remains quiet across recheck and observer restart', async () => {
  const setup = makeController()
  let claimed = false
  let claimRequests = 0
  const createBacking = () => createLocalSupabaseMergeAcknowledgements({
    ...options,
    getSession: () => {
      const state = setup.controller.getState()
      return state.status === 'authenticated' ? state.session : undefined
    },
    async fetch(_input, init) {
      const payload = JSON.parse(String(init?.body))
      if (!payload.p_claim) return Response.json(claimed)
      claimRequests++
      claimed = true
      throw new Error('Synthetic loss after commit')
    },
  })
  const model = createMergeFeedbackModel({ ...setup, acknowledgements: createBacking() })
  await setup.controller.signIn({ method: 'google' })
  await setImmediate()
  assert.deepEqual(model.getState(), { status: 'error', reason: 'acknowledgement', retry: 'verify' })
  const clearCalls = setup.clearCalls
  await model.retry()
  assert.equal(model.getState().status, 'idle')
  model.dispose()

  const restarted = createMergeFeedbackModel({ ...setup, acknowledgements: createBacking() })
  await setImmediate()
  assert.equal(restarted.getState().status, 'idle')
  assert.equal(claimRequests, 1)
  assert.equal(setup.commitCount, 1)
  assert.equal(setup.clearCalls, clearCalls)
  restarted.dispose()
})
