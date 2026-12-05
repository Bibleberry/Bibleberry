// @ts-nocheck -- Sanity exec runs this Node test file.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createSchema} from 'sanity'
import {schemaTypes} from '../schemaTypes/index'

test('Foundation Reading authors evergreen order and all nine shared content blocks', () => {
  const schema = createSchema({name: 'foundation-test', types: schemaTypes})
  const reading = schema.get('foundationReading')
  assert.ok(reading)
  assert.deepEqual(
    reading.fields.map(field => field.name),
    ['title', 'slug', 'sortOrder', 'publicationStatus', 'withdrawn', 'summary', 'primaryScripture', 'screens', 'companionLinks'],
  )
  const screen = schema.get('challengeScreen')
  const blockNames = screen.fields.find(field => field.name === 'blocks').type.of.map(item => item.name)
  assert.deepEqual(blockNames, [
    'scriptureBlock',
    'richTextBlock',
    'statementBlock',
    'comparisonBlock',
    'visualCardsBlock',
    'connectedSequenceBlock',
    'reflectionBlock',
    'optionalStudyBlock',
    'prayerBlock',
  ])
})
