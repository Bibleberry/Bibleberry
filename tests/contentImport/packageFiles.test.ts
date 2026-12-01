import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { InputError, parseDocuments, readPackageFile } from '../../scripts/contentImport/packageFiles.ts'

test('reads JSON and NDJSON without exposing malformed source contents', () => {
  const expected = [{ _id: 'test' }, { _id: 'next' }]
  assert.deepEqual(parseDocuments(Buffer.from(JSON.stringify(expected)), 'json'), expected)
  assert.deepEqual(parseDocuments(Buffer.from('\n{"_id":"test"}\r\n{"_id":"next"}\n'), 'ndjson'), expected)
  assert.throws(() => parseDocuments(Buffer.from('\n{private content\n'), 'ndjson'), {
    message: 'invalid JSON',
    path: 'documents:line:2',
  })
  assert.throws(() => parseDocuments(Buffer.from(String.raw`[{"id":"x","\u0069d":"y"}]`), 'json'), {
    message: 'duplicate JSON object member',
    path: 'documents',
  })
  assert.throws(() => parseDocuments(Buffer.from([0xff]), 'json'), InputError)
})

test('confines inputs to regular files inside the package', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'quartz-river-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const root = join(temp, 'package')
  await mkdir(root)
  await writeFile(join(temp, 'outside.json'), '[]')
  await writeFile(join(root, 'inside.json'), '[]')
  await symlink(join(temp, 'outside.json'), join(root, 'escape.json'))

  assert.equal(String(await readPackageFile(root, 'inside.json', 'input')), '[]')
  for (const file of ['../outside.json', '/outside.json', 'escape.json', 'https://example.invalid/a.png']) {
    await assert.rejects(readPackageFile(root, file, 'input'), { path: 'input' })
  }
})
