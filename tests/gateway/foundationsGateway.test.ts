import assert from 'node:assert/strict'
import test from 'node:test'
import { handleGatewayRequest } from '../../src/gateway/handler.ts'
import type { GatewayEnv, GatewayFetch } from '../../src/gateway/types.ts'

const env: GatewayEnv = {
  SANITY_PROJECT_ID: 'test-project',
  SANITY_DATASET: 'test-dataset',
  SANITY_READ_TOKEN: 'test-secret',
}

const reading = (overrides: Record<string, unknown> = {}) => ({
  _id: 'foundation-test-reading',
  _type: 'foundationReading',
  title: 'Synthetic Foundation Reading',
  slug: 'synthetic-foundation-reading',
  sortOrder: 1,
  publicationStatus: 'released',
  withdrawn: false,
  summary: 'Synthetic test summary.',
  primaryScripture: {
    reference: 'Psalm 1:1',
    translation: 'WEBP',
    textStatus: 'referenceOnly',
    practiceStatus: 'notConfigured',
  },
  screens: [{
    _key: 'screen-1',
    _type: 'challengeScreen',
    heading: 'Synthetic screen',
    blocks: [{ _key: 'statement-1', _type: 'statementBlock', text: 'Synthetic block.' }],
  }],
  companionLinks: [],
  internalEditorialNotes: 'must not leak',
  ...overrides,
})

const upstream = (result: unknown): GatewayFetch => async () =>
  new Response(JSON.stringify({ result }), { status: 200 })

test('Foundations list and detail deliver only published reader-safe projections', async () => {
  const list = await handleGatewayRequest(
    new Request('https://reader.test/api/foundations'),
    env,
    { fetchImpl: upstream([reading()]) },
  )
  assert.equal(list.status, 200)
  const listBody = await list.json() as { readings: Record<string, unknown>[] }
  assert.equal(listBody.readings.length, 1)
  assert.equal(listBody.readings[0].summary, 'Synthetic test summary.')
  assert.equal(Object.hasOwn(listBody.readings[0], 'screens'), false)
  assert.equal(JSON.stringify(listBody).includes('must not leak'), false)

  const detail = await handleGatewayRequest(
    new Request('https://reader.test/api/foundations/synthetic-foundation-reading'),
    env,
    { fetchImpl: upstream(reading()) },
  )
  assert.equal(detail.status, 200)
  const body = await detail.json() as { reading: Record<string, unknown> }
  assert.equal(body.reading._type, 'foundationReading')
  assert.equal(body.reading.sortOrder, 1)
  assert.equal(Object.hasOwn(body.reading, 'publicationStatus'), false)
})

test('held, withdrawn and malformed Foundation Readings are neutral and inaccessible', async () => {
  for (const document of [
    reading({ publicationStatus: 'held' }),
    reading({ withdrawn: true }),
    reading({ screens: [] }),
    reading({ _id: 'drafts.foundation-test-reading' }),
  ]) {
    const response = await handleGatewayRequest(
      new Request('https://reader.test/api/foundations/synthetic-foundation-reading'),
      env,
      { fetchImpl: upstream(document) },
    )
    assert.equal(response.status, 404)
    assert.equal((await response.json() as { error: { kind: string } }).error.kind, 'notFound')
  }
})
