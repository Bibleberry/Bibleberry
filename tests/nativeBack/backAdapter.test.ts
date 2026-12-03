import assert from 'node:assert/strict'
import test from 'node:test'
import { attachR06NativeBack, decideR06NativeBack, type R06BackFrame } from '../../src/native/backAdapter.ts'
import { applyNavigationAction, createBrowserNavigation, restoreBrowserLocation } from '../../src/readerShell/navigation/navigationBrowser.ts'
import type { NavigationRouteOptions } from '../../src/readerShell/navigation/navigationHash.ts'
import type { NavigationAction } from '../../src/readerShell/navigation/navigationModel.ts'

const options: NavigationRouteOptions = {
  currentYearMonth: '2026-11',
  monthScreenEnabled: true,
  releasedChallengeRouteEnabled: true,
  fieldNotebookEnabled: true,
  savedScriptureEnabled: true,
}
const root = (): R06BackFrame => {
  const restored = restoreBrowserLocation(createBrowserNavigation('session'), { hash: '' }, options)
  assert.equal(restored.status, 'ready')
  assert.equal(restored.history.type, 'replace')
  return { navigation: restored.navigation, address: { hash: restored.history.hash, historyState: restored.history.state }, busy: false }
}

function advance(frame: R06BackFrame, action: NavigationAction): R06BackFrame {
  const { navigation, history } = applyNavigationAction(frame.navigation, action)
  assert.ok(history.type === 'push' || history.type === 'replace')
  return { navigation, address: { hash: history.hash, historyState: history.state }, busy: false }
}

const month = () => advance(root(), { type: 'push', route: { kind: 'month', yearMonth: '2026-11' } })
const noAction = { kind: 'noAction' }

test('existing overlay dismissal wins and a missing dismissal blocks route fallthrough', () => {
  const frame = month()
  const dismiss = () => {}
  assert.deepEqual(decideR06NativeBack({ ...frame, overlay: { dismiss } }), { kind: 'dismiss', run: dismiss })
  assert.deepEqual(decideR06NativeBack({ ...frame, overlay: { dismiss: null } }), noAction)
  assert.deepEqual(decideR06NativeBack({ ...frame, busy: true, overlay: { dismiss } }), noAction)
})

test('trusted Challenge exit requires the matching live receipt, origin and existing action', () => {
  const frame = advance(month(), { type: 'openChallenge', slug: 'released-challenge' })
  const exitChallenge = () => {}
  assert.deepEqual(decideR06NativeBack({ ...frame, exitChallenge }), { kind: 'exitChallenge', run: exitChallenge })
  assert.deepEqual(decideR06NativeBack(frame), noAction)
  assert.deepEqual(decideR06NativeBack({ ...frame, exitChallenge, address: month().address }), noAction)
  assert.deepEqual(decideR06NativeBack({
    ...frame,
    exitChallenge,
    address: { ...frame.address, historyState: { r06Navigation: { version: 1, sessionId: 'other', navId: frame.navigation.currentId } } },
  }), noAction)

  const focus = frame.navigation.state.focused
  assert.equal(focus?.kind, 'challenge')
  assert.deepEqual(decideR06NativeBack({
    ...frame,
    exitChallenge,
    navigation: {
      ...frame.navigation,
      state: { ...frame.navigation.state, focused: { ...focus, origin: { kind: 'month', yearMonth: '2026-10' } } },
    },
  }), noAction)

  const external = advance(root(), { type: 'enterExternalChallenge', slug: 'released-challenge' })
  assert.deepEqual(decideR06NativeBack({ ...external, exitChallenge }), noAction)
})

test('nested navigation only follows the existing R06 predecessor; root and replace fallback are inert', () => {
  const frame = month()
  assert.deepEqual(decideR06NativeBack(frame), { kind: 'nestedBack', action: { type: 'pop' } })
  assert.deepEqual(decideR06NativeBack(root()), noAction)
  const { currentId, entries } = frame.navigation
  assert.ok(currentId !== null && entries[currentId])
  assert.deepEqual(decideR06NativeBack({
    ...frame,
    navigation: {
      ...frame.navigation,
      entries: { ...entries, [currentId]: { ...entries[currentId], previousId: null } },
    },
  }), noAction)

  const library = advance(root(), { type: 'selectTab', tab: 'library' })
  const news = advance(library, { type: 'push', route: { kind: 'news', category: 'all' } })
  assert.deepEqual(decideR06NativeBack(news), { kind: 'nestedBack', action: { type: 'closeNews' } })
})

test('reentrant and same-turn deliveries coalesce, and stopped subscriptions ignore a late callback', async () => {
  let emit: () => void = () => assert.fail('not subscribed')
  let count = 0
  let cleanups = 0
  const frame = month()
  const stop = attachR06NativeBack({
    subscribe(listener) {
      emit = listener
      return () => { cleanups++ }
    },
  }, {
    readFrame: () => frame,
    dispatch() {
      count++
      emit()
    },
  })
  emit()
  emit()
  await Promise.resolve()
  assert.equal(count, 1)
  emit()
  await Promise.resolve()
  assert.equal(count, 2)
  emit()
  stop()
  stop()
  await Promise.resolve()
  emit()
  assert.equal(count, 2)
  assert.equal(cleanups, 1)
})
