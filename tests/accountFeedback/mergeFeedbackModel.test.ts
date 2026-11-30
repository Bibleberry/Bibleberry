import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { createMergeFeedbackModel, type MergeAcknowledgements } from '../../src/accountFeedback/mergeFeedbackModel.ts'
import { accountA, accountB, makeController } from './fixtures.ts'

function syntheticAcknowledgements() {
  const claims = new Set<string>()
  let writes = 0
  const key = (receipt: Parameters<MergeAcknowledgements['claim']>[0]) =>
    JSON.stringify([receipt.accountId, receipt.durableRevision])
  const acknowledgements: MergeAcknowledgements = {
    async isAcknowledged(receipt) { return claims.has(key(receipt)) },
    async claim(receipt, signal) {
      signal.throwIfAborted()
      if (claims.has(key(receipt))) return false
      writes++
      claims.add(key(receipt))
      return true
    },
  }
  return { acknowledgements, get writes() { return writes } }
}

const google = { method: 'google' } as const

test('suppresses repeat, duplicate delivery and recreated observers per receipt and account', async () => {
  const storage = syntheticAcknowledgements()
  const setup = makeController()
  const build = (source: ReturnType<typeof makeController>) =>
    createMergeFeedbackModel({ ...source, acknowledgements: storage.acknowledgements })
  const first = build(setup)
  await setup.controller.signIn(google)
  await setImmediate()
  const confirmation = first.getState()
  assert.equal(confirmation.status, 'success')
  assert.strictEqual(first.getState(), confirmation)
  const second = build(setup)
  await setImmediate()
  assert.equal(second.getState().status, 'idle')
  await setup.controller.retrySync()
  await setImmediate()
  assert.equal(first.getState().status, 'idle')
  assert.equal(storage.writes, 1)
  await setup.controller.signOut()
  assert.equal(first.getState().status, 'idle')

  const differentAccount = makeController({ accountId: accountB })
  const third = build(differentAccount)
  await differentAccount.controller.signIn(google)
  await setImmediate()
  assert.equal(third.getState().status, 'success')
  assert.equal(storage.writes, 2)

  await setup.controller.signIn(google)
  await setup.controller.retrySync({ idempotencyKey: 'synthetic-new-receipt' })
  await setImmediate()
  assert.equal(first.getState().status, 'success')
  assert.equal(storage.writes, 3)
  first.dispose()
  second.dispose()
  third.dispose()
})

test('retryable transport failure retains guest source and retries through the controller using the same key', async () => {
  const storage = syntheticAcknowledgements()
  const setup = makeController()
  const model = createMergeFeedbackModel({
    ...setup,
    acknowledgements: storage.acknowledgements,
    getRetryKey: id => id === accountA ? 'synthetic-attempt' : undefined,
  })
  const states: string[] = []
  model.subscribe(() => { states.push(model.getState().status) })
  setup.failCommit(true)
  const failed = setup.controller.signIn(google)
  await failed
  assert.deepEqual(model.getState(), { status: 'error', reason: 'failed', retry: 'sync' })
  assert.equal(setup.clearCalls, 0)
  assert.equal(storage.writes, 0)
  setup.failCommit(false)
  await Promise.all([model.retry(), model.retry()])
  await setImmediate()
  assert.equal(model.getState().status, 'success')
  assert.equal(setup.getEvidence()?.committedEnvelope.revision, 1)
  const snapshot = setup.controller.getState()
  assert.equal(snapshot.status === 'authenticated' && snapshot.lastSyncOutcome?.receipt?.idempotencyKey,
    'synthetic-attempt')
  assert.equal(setup.commitCount, 1)
  assert.equal(setup.clearCalls, 1)
  assert.ok(states.includes('pending'))
  model.dispose()
})

test('can recheck acknowledgement failure without starting a new transfer', async () => {
  const storage = syntheticAcknowledgements()
  const setup = makeController()
  let fail = true
  const model = createMergeFeedbackModel({
    ...setup,
    acknowledgements: {
      ...storage.acknowledgements,
      async claim(receipt, signal) {
        if (fail) throw Error('Storage unavailable')
        return storage.acknowledgements.claim(receipt, signal)
      },
    },
  })
  await setup.controller.signIn(google)
  await setImmediate()
  assert.deepEqual(model.getState(), { status: 'error', reason: 'acknowledgement', retry: 'verify' })
  assert.equal(storage.writes, 0)
  fail = false
  await model.retry()
  assert.equal(model.getState().status, 'success')
  assert.equal(setup.commitCount, 1)
  model.dispose()
})

test('missing and mismatched receipts remain unverified and never acknowledge or clear the guest source', async () => {
  for (const mismatch of ['missing', 'ownership'] as const) {
    const setup = makeController()
    setup.modifyCommit(result => {
      if (result.status !== 'committed') return result
      return {
        ...result,
        get receipt() {
          // The coordinator expects a receipt on this response path and reads it twice.
          return mismatch === 'missing' ? undefined! : { ...result.receipt, accountId: accountB }
        },
      }
    })
    const storage = syntheticAcknowledgements()
    const model = createMergeFeedbackModel({ ...setup, acknowledgements: storage.acknowledgements })
    await setup.controller.signIn(google)
    await setImmediate()
    assert.equal(model.getState().status, 'error')
    assert.equal(storage.writes, 0)
    assert.equal(setup.clearCalls, 0)
    model.dispose()
  }
})

test('concurrent observers have one winner and sign-out cancels an in-flight claim', async () => {
  const storage = syntheticAcknowledgements()
  const setup = makeController()
  const first = createMergeFeedbackModel({ ...setup, acknowledgements: storage.acknowledgements })
  const second = createMergeFeedbackModel({ ...setup, acknowledgements: storage.acknowledgements })
  await setup.controller.signIn(google)
  await setImmediate()
  assert.equal([first, second].filter(model => model.getState().status === 'success').length, 1)
  assert.equal(storage.writes, 1)
  first.dispose()
  second.dispose()

  let release!: () => void
  const paused = new Promise<void>(resolve => { release = resolve })
  const delayedSetup = makeController({ accountId: accountB })
  const cancelled = createMergeFeedbackModel({
    ...delayedSetup,
    acknowledgements: {
      ...storage.acknowledgements,
      async claim(receipt, signal) {
        await paused
        return storage.acknowledgements.claim(receipt, signal)
      },
    },
  })
  await delayedSetup.controller.signIn(google)
  await setImmediate()
  assert.equal(cancelled.getState().status, 'pending')
  await delayedSetup.controller.signOut()
  assert.equal(cancelled.getState().status, 'idle')
  release()
  await setImmediate()
  assert.equal(cancelled.getState().status, 'idle')
  assert.equal(storage.writes, 1)
  cancelled.dispose()
})
