import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyArtifactResults } from '../readerShell/g09-connected/verifyArtifactResults.mjs'

function passingReport() {
  const suites = [
    { file: 'g09-connected/journeys.spec.ts', count: 15 },
    { file: 'notebook-journeys/shell.spec.ts', count: 4 },
    { file: 'tablet-composition/shell.spec.ts', count: 6 },
  ].map(({ file, count }) => ({
    specs: Array.from({ length: count }, (_, index) => ({
      file,
      title: `Browser case ${index + 1}`,
      tests: [{ expectedStatus: 'passed', status: 'expected', results: [{ status: 'passed' }] }],
    })),
  }))
  suites[0].specs[14].title = 'G09 legacy regression: the flag-off production build opens the legacy shell and never starts R06'
  return { suites, errors: [] }
}

test('artifact results require all three suites and the separate flag-off case', () => {
  const report = passingReport()
  assert.deepEqual([...verifyArtifactResults(report).values()], [15, 4, 6])
  report.suites[0].specs[14].title = 'Another flag-on case'
  assert.throws(() => verifyArtifactResults(report), /flag-off legacy case/)
})

test('artifact results reject an absent suite, a partial suite and an unrelated suite', () => {
  const report = passingReport()
  const tablet = report.suites.pop()!
  assert.throws(() => verifyArtifactResults(report), /Expected 6 passed tests .* got 0/)
  tablet.specs.pop()
  report.suites.push(tablet)
  assert.throws(() => verifyArtifactResults(report), /Expected 6 passed tests .* got 5/)
  tablet.specs[0].file = 'responsiveAccessibility.spec.ts'
  assert.throws(() => verifyArtifactResults(report), /Unexpected artifact spec/)
})

test('artifact results reject skips, missing attempts, failures, expected failures and retries', () => {
  const report = passingReport()
  const [browserTest] = report.suites[0].specs[0].tests
  for (const [expectedStatus, outcome, attempts] of [
    ['skipped', 'skipped', ['skipped']],
    ['passed', 'skipped', []],
    ['passed', 'unexpected', ['failed']],
    ['failed', 'expected', ['failed']],
    ['passed', 'flaky', ['failed', 'passed']],
  ] as const) {
    browserTest.expectedStatus = expectedStatus
    browserTest.status = outcome
    browserTest.results = attempts.map(status => ({ status }))
    assert.throws(() => verifyArtifactResults(report), /must pass on its first attempt/)
  }
})
