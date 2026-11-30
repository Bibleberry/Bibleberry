import assert from 'node:assert/strict'
import test from 'node:test'
import { createDeepLinkIngressController } from '../../src/deepLinkIngress/controller.ts'
import type { DeepLinkIngressOutcome } from '../../src/deepLinkIngress/types.ts'
import { createCapacitorUrlSource } from '../../src/native/capacitorUrlSource.ts'

const launch = 'https://reader.example.test/challenge/launch'
const warm = 'https://reader.example.test/challenge/warm'
const flush = () => new Promise<void>(resolve => setImmediate(resolve))

function fakePlugin() {
  type Event = { url: string }
  const registration = Promise.withResolvers<{ remove(): void }>()
  const snapshot = Promise.withResolvers<Event | undefined>()
  const listeners: Array<(event: Event) => void> = []
  let removals = 0
  let reads = 0
  const App = {
    getLaunchUrl() {
      reads += 1
      return snapshot.promise
    },
    addListener(event: 'appUrlOpen', callback: (event: Event) => void) {
      assert.equal(event, 'appUrlOpen')
      listeners.push(callback)
      return registration.promise
    },
  }
  const adapter = createCapacitorUrlSource({
    isNativePlatform: () => true,
    loadAppPluginModule: async () => ({ App }),
  })

  return {
    App, adapter, listeners, snapshot,
    emit: (url: string) => listeners.at(-1)!({ url }),
    removals: () => removals,
    reads: () => reads,
    resolveRegistration: () => registration.resolve({ remove: () => { removals += 1 } }),
    rejectRegistration: registration.reject,
  }
}

test('browser source is inert and never loads the App plugin', () => {
  const adapter = createCapacitorUrlSource({
    isNativePlatform: () => false,
    loadAppPluginModule: async () => assert.fail('unexpected plugin import'),
  })
  assert.deepEqual(adapter, {})
})

test('launch URL is delivered once and a remount still subscribes for warm events', async () => {
  const native = fakePlugin()
  const received: string[] = []
  const stop = native.adapter.subscribeUrlOpen!(url => received.push(url))
  const initial = native.adapter.getInitialUrl!()
  native.snapshot.resolve({ url: launch })
  assert.equal(await initial, launch)
  assert.equal(await native.adapter.getInitialUrl!(), null)
  stop()
  stop()

  const stopAgain = native.adapter.subscribeUrlOpen!(url => received.push(url))
  assert.equal(await native.adapter.getInitialUrl!(), null)
  native.listeners[0]!({ url: launch })
  native.emit('')
  native.emit(warm)
  native.resolveRegistration()
  await flush()
  assert.deepEqual(received, [warm])
  assert.equal(native.reads(), 1)
  assert.equal(native.removals(), 1)
  stopAgain()
  await flush()
  assert.equal(native.removals(), 2)
})

test('teardown cancels an outstanding snapshot and removes a late listener exactly once', async () => {
  const native = fakePlugin()
  const stop = native.adapter.subscribeUrlOpen!(() => assert.fail('delivery after stop'))
  const initial = native.adapter.getInitialUrl!()
  await flush()
  stop()
  assert.equal(await initial, null)
  native.emit(warm)
  native.resolveRegistration()
  native.snapshot.resolve({ url: launch })
  await flush()
  assert.equal(native.removals(), 1)
  const stopAgain = native.adapter.subscribeUrlOpen!(() => {})
  assert.equal(await native.adapter.getInitialUrl!(), launch)
  stopAgain()
})

test('plugin load cancelled before resolution makes no calls into the plugin', async () => {
  const native = fakePlugin()
  const module = Promise.withResolvers<{ App: typeof native.App }>()
  const adapter = createCapacitorUrlSource({
    isNativePlatform: () => true,
    loadAppPluginModule: () => module.promise,
  })
  const stop = adapter.subscribeUrlOpen!(() => {})
  stop()
  module.resolve({ App: native.App })
  await flush()
  assert.equal(native.listeners.length, 0)
  assert.equal(native.reads(), 0)
})

test('registration rejection leaves cold retrieval available', async () => {
  const native = fakePlugin()
  const stop = native.adapter.subscribeUrlOpen!(() => {})
  native.rejectRegistration(new Error('listener unavailable'))
  native.snapshot.resolve({ url: launch })
  assert.equal(await native.adapter.getInitialUrl!(), launch)
  stop()
})

test('launch retrieval failure leaves warm events available', async () => {
  const native = fakePlugin()
  const received: string[] = []
  const stop = native.adapter.subscribeUrlOpen!(url => received.push(url))
  native.resolveRegistration()
  native.snapshot.reject(new Error('snapshot unavailable'))
  assert.equal(await native.adapter.getInitialUrl!(), null)
  native.emit(warm)
  assert.deepEqual(received, [warm])
  stop()
})

test('controller drops a stale snapshot and deduplicates repeated warm events during registration', async () => {
  const native = fakePlugin()
  const outcomes: DeepLinkIngressOutcome[] = []
  const controller = createDeepLinkIngressController({
    policy: {},
    destinationOptions: { releasedChallengeRouteEnabled: true },
    source: native.adapter,
    now: () => 0,
    onUnavailable: outcome => outcomes.push(outcome),
    onDuplicateIgnored: outcome => outcomes.push(outcome),
  })
  const started = controller.start()
  await flush()
  native.emit(warm)
  native.emit(warm)
  native.snapshot.resolve({ url: launch })
  assert.equal(await started, null)
  assert.deepEqual(outcomes.map(outcome => [outcome.status, outcome.sourceEvent.trigger]), [
    ['unavailable', 'resumedSession'],
    ['ignoredDuplicate', 'resumedSession'],
  ])
  controller.stop()
  native.resolveRegistration()
  await flush()
  assert.equal(native.removals(), 1)
})
