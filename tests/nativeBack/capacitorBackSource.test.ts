import assert from 'node:assert/strict'
import test from 'node:test'
import type { BackButtonListener } from '@capacitor/app'
import { createCapacitorBackSource } from '../../src/native/capacitorBackSource.ts'

const settle = () => new Promise<void>(resolve => setImmediate(resolve))

test('web and iOS subscriptions leave the plugin unloaded', async () => {
  for (const platform of ['web', 'ios']) {
    const source = createCapacitorBackSource({
      getPlatform: () => platform,
      loadAppPluginModule: () => {
        assert.fail('plugin loaded outside Android')
      },
    })
    source.subscribe(() => assert.fail('unexpected event'))()
  }
  await settle()
})

test('only the current Android listener delivers and each handle is removed once', async () => {
  const callbacks: BackButtonListener[] = []
  const removed: number[] = []
  const source = createCapacitorBackSource({
    getPlatform: () => 'android',
    loadAppPluginModule: async () => ({
      App: {
        async addListener(event, callback) {
          assert.equal(event, 'backButton')
          const index = callbacks.push(callback) - 1
          return { remove: () => { removed.push(index) } }
        },
      },
    }),
  })
  let count = 0
  const stopOld = source.subscribe(() => assert.fail('stale callback delivered'))
  await settle()
  const stop = source.subscribe(() => { count++ })
  await settle()
  stopOld()
  callbacks[0]({ canGoBack: true })
  callbacks[1]({ canGoBack: false })
  assert.equal(count, 1)
  stop()
  stop()
  callbacks[1]({ canGoBack: true })
  await settle()
  assert.equal(count, 1)
  assert.deepEqual(removed, [0, 1])
})

test('teardown before module resolution skips registration', async () => {
  let registered = false
  const source = createCapacitorBackSource({
    getPlatform: () => 'android',
    loadAppPluginModule: async () => ({
      App: {
        async addListener() {
          registered = true
          return { remove() {} }
        },
      },
    }),
  })
  source.subscribe(() => assert.fail('unexpected event'))()
  await settle()
  assert.equal(registered, false)
})

test('teardown during registration removes the late handle and invalidates callbacks', async () => {
  let emit: BackButtonListener | undefined
  let finishRegistration: (() => void) | undefined
  let removed = 0
  const source = createCapacitorBackSource({
    getPlatform: () => 'android',
    loadAppPluginModule: async () => ({
      App: {
        async addListener(_event, listener) {
          emit = listener
          await new Promise<void>(resolve => { finishRegistration = resolve })
          return { remove() { removed++ } }
        },
      },
    }),
  })
  const stop = source.subscribe(() => assert.fail('callback delivered after teardown'))
  await settle()
  stop()
  assert.ok(emit && finishRegistration)
  emit({ canGoBack: true })
  finishRegistration()
  await settle()
  assert.equal(removed, 1)
})

test('failed registration invalidates its callback and allows a later subscription', async () => {
  let previous: BackButtonListener | undefined
  let current: BackButtonListener | undefined
  const source = createCapacitorBackSource({
    getPlatform: () => 'android',
    loadAppPluginModule: async () => ({
      App: {
        async addListener(_event, listener) {
          if (!previous) {
            previous = listener
            throw new Error('registration rejected')
          }
          current = listener
          return { remove() { throw new Error('cleanup rejected') } }
        },
      },
    }),
  })
  source.subscribe(() => assert.fail('failed listener was still active'))
  await settle()
  assert.ok(previous)
  previous({ canGoBack: true })
  let count = 0
  const stop = source.subscribe(() => { count++ })
  await settle()
  assert.ok(current)
  current({ canGoBack: true })
  stop()
  await settle()
  assert.equal(count, 1)
})
