import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  activeRestoration,
  activeRoute,
  createNavigationState,
  globalNavigation,
  navigationReducer as reduce,
  READER_TABS,
  type NavigationAction,
} from '../../src/readerShell/navigation/navigationModel.ts'

function navigate(...actions: NavigationAction[]) {
  return actions.reduce(reduce, createNavigationState())
}

const october = { kind: 'month', yearMonth: '2026-10' } as const
const november = { kind: 'month', yearMonth: '2026-11' } as const
const browse = { kind: 'detail', screen: 'foundations' } as const
const notebook = { kind: 'notebook' } as const
const gallery = { kind: 'detail', screen: 'notebookGallery', id: '2026-11' } as const
const article = { kind: 'detail', screen: 'newsArticle', id: 'update' } as const
const save = (scrollTop: number, focusId?: string): NavigationAction => ({
  type: 'saveRestoration', value: { scrollTop, focusId },
})

test('starts on Today, and primary tab selection always opens that destination’s landing at the top', () => {
  const fresh = createNavigationState()
  assert.deepEqual(READER_TABS, ['today', 'library', 'collections', 'settings'])
  assert.deepEqual(activeRoute(fresh), { kind: 'landing', tab: 'today' })
  assert.equal(activeRestoration(fresh), undefined)

  let state = navigate(
    save(64), { type: 'push', route: november }, save(420),
    { type: 'selectTab', tab: 'library' }, save(33), { type: 'push', route: browse }, save(124),
    { type: 'push', route: october }, save(237),
    { type: 'selectTab', tab: 'collections' }, { type: 'push', route: notebook },
    { type: 'push', route: gallery }, save(81, 'january'),
    { type: 'selectTab', tab: 'settings' }, { type: 'push', route: article }, save(52),
  )
  for (const tab of READER_TABS) {
    state = reduce(state, { type: 'selectTab', tab })
    assert.deepEqual(activeRoute(state), { kind: 'landing', tab })
    assert.deepEqual(activeRestoration(state), { scrollTop: 0 })
    assert.deepEqual(state.stacks[tab], [])
  }
})

test('a newly opened screen starts at its top while Back restores the screen it returns to', () => {
  let state = navigate(
    save(64), { type: 'push', route: november }, save(420, 'week-3'),
    { type: 'push', route: article }, save(12),
  )
  state = reduce(state, { type: 'pop' })
  assert.deepEqual(activeRoute(state), november)
  assert.deepEqual(activeRestoration(state), { scrollTop: 420, focusId: 'week-3' })
  state = reduce(state, { type: 'pop' })
  assert.equal(activeRestoration(state)?.scrollTop, 64)

  // Opening the same Month again from Today is a fresh entry, not a return.
  state = reduce(state, { type: 'push', route: november })
  assert.equal(activeRestoration(state), undefined)
})

test('active-tab reselection returns to its landing at top and preserves other tabs', () => {
  const state = navigate(
    { type: 'push', route: november },
    { type: 'selectTab', tab: 'library' }, save(261, 'library:foundations'),
    { type: 'push', route: browse }, { type: 'push', route: october },
    { type: 'selectTab', tab: 'library' },
  )
  assert.deepEqual(activeRoute(state), { kind: 'landing', tab: 'library' })
  assert.deepEqual(activeRestoration(state), { scrollTop: 0 })
  assert.deepEqual(state.stacks.today, [november])
  assert.deepEqual(state.stacks.library, [])
})

test('Challenge Exit, Finish and in-app Back restore each actual internal origin', () => {
  const cases = [
    [[], { kind: 'hub' }],
    [[{ type: 'push', route: november }], { kind: 'month', yearMonth: '2026-11' }],
    [[{ type: 'selectTab', tab: 'library' }], { kind: 'library' }],
  ] as const satisfies readonly (readonly [readonly NavigationAction[], object])[]

  for (const [actions, origin] of cases) {
    const before = navigate(...actions, save(210, 'challenge-link'))
    const reading = reduce(before, { type: 'openChallenge', slug: 'ordinary-teaching', expectedDocumentId: 'cms-id' })
    assert.deepEqual(reading.focused, {
      kind: 'challenge', entry: 'inSession', slug: 'ordinary-teaching', origin, expectedDocumentId: 'cms-id',
    })
    assert.equal(globalNavigation(reading), 'hidden')
    assert.equal(reduce(reading, { type: 'selectTab', tab: 'settings' }), reading)
    assert.equal(reduce(reading, save(999)), reading)
    for (const type of ['exitChallenge', 'finishChallenge', 'pop'] as const) {
      assert.deepEqual(reduce(reading, { type }), before)
    }
  }
})

test('guided and introduction modes preserve origin and never replace an active Challenge', () => {
  const settings = navigate({ type: 'selectTab', tab: 'settings' }, save(51, 'app-tutorial'))
  const intro = reduce(settings, { type: 'openIntro' })
  assert.equal(globalNavigation(intro), 'hidden')
  assert.deepEqual(reduce(intro, { type: 'closeGuidance' }), settings)
  const tutorial = reduce(settings, { type: 'openTutorial' })
  assert.equal(globalNavigation(tutorial), 'guided')
  const librarySpotlight = reduce(tutorial, { type: 'showTutorialTab', tab: 'library' })
  assert.deepEqual(librarySpotlight.focused, { kind: 'tutorial', shownTab: 'library' })
  assert.deepEqual(reduce(librarySpotlight, { type: 'closeGuidance' }), settings)

  const month = navigate({ type: 'push', route: november }, save(88))
  const monthIntro = reduce(month, { type: 'openMonthIntro' })
  assert.equal(globalNavigation(monthIntro), 'hidden')
  assert.deepEqual(reduce(monthIntro, { type: 'closeGuidance' }), month)
  assert.deepEqual(reduce(monthIntro, { type: 'pop' }), month)
  const reading = reduce(month, { type: 'openChallenge', slug: 'ordinary-teaching' })
  for (const type of ['openMonthIntro', 'openIntro', 'openTutorial'] as const) {
    assert.equal(reduce(reading, { type }), reading)
  }
})

test('warm external entry bypasses guidance and explicit return goes to Today without clearing other tabs', () => {
  const tutorial = navigate(
    { type: 'selectTab', tab: 'library' }, { type: 'push', route: october },
    { type: 'selectTab', tab: 'settings' }, { type: 'openTutorial' },
  )
  const reading = reduce(tutorial, { type: 'enterExternalChallenge', slug: 'external-teaching' })
  assert.deepEqual(reading.focused, {
    kind: 'challenge', slug: 'external-teaching', entry: 'external', origin: { kind: 'hub' },
  })
  assert.equal(reduce(reading, { type: 'pop' }), reading)
  for (const type of ['exitChallenge', 'finishChallenge'] as const) {
    const after = reduce(reading, { type })
    assert.deepEqual(activeRoute(after), { kind: 'landing', tab: 'today' })
    assert.equal(after.focused, null)
    assert.deepEqual(after.stacks.library, [october])
  }
})

test('rejects invalid model routes, restoration and Challenge slugs', () => {
  const initial = createNavigationState()
  assert.equal(reduce(initial, { type: 'push', route: { kind: 'month', yearMonth: '2026-13' } }), initial)
  assert.equal(reduce(initial, save(Number.POSITIVE_INFINITY)), initial)
  assert.equal(reduce(initial, save(-1)), initial)
  assert.equal(reduce(initial, { type: 'openChallenge', slug: 'not/a-slug' }), initial)
})
