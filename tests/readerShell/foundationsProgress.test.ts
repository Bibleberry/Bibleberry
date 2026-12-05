import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createFoundationProgressStorage,
  resolveResumableFoundation,
} from '../../src/readerShell/library/foundationProgress.ts'

test('Foundations progress is durable, isolated by document and ignores unavailable or completed readings', () => {
  const data = new Map<string, string>()
  const storage = createFoundationProgressStorage({
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  })
  const progress = {
    documentId: 'foundation-two',
    slug: 'second',
    screenId: 'screen-4',
    completed: false,
    updatedAt: '2026-12-05T00:00:00.000Z',
  }
  assert.equal(storage.save(progress.documentId, progress), true)
  storage.save('foundation-one', { ...progress, documentId: 'foundation-one', slug: 'first', completed: true })

  const restored = createFoundationProgressStorage({
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  }).load()
  assert.equal(restored['foundation-two'].screenId, 'screen-4')
  assert.equal(
    resolveResumableFoundation(
      [{ _id: 'foundation-two', slug: 'second' }, { _id: 'foundation-one', slug: 'first' }],
      restored,
    )?.slug,
    'second',
  )
  assert.equal(
    resolveResumableFoundation([{ _id: 'foundation-one', slug: 'first' }], restored),
    undefined,
  )
})

test('corrupt Foundations progress fails closed and an unavailable saved reading is not resumed', () => {
  const storage = createFoundationProgressStorage({
    getItem: () => '{"version":99,"readings":{"bad":true}}',
    setItem: () => undefined,
  })
  assert.deepEqual(storage.load(), {})
  assert.equal(resolveResumableFoundation([], storage.load()), undefined)
})

test('Foundation progress never claims durable success when browser storage is unavailable', () => {
  const storage = createFoundationProgressStorage()
  assert.equal(storage.save('foundation-one', {
    documentId: 'foundation-one',
    slug: 'first',
    screenId: 'screen-1',
    completed: false,
    updatedAt: '2026-12-05T00:00:00.000Z',
  }), false)
  assert.deepEqual(storage.load(), {})
})
