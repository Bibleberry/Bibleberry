import { readFile } from 'node:fs/promises'

// Paths are relative to testDir in the existing readerShell Playwright config.
const expectedCounts = new Map([
  ['g09-connected/journeys.spec.ts', 15],
  ['notebook-journeys/shell.spec.ts', 4],
  ['tablet-composition/shell.spec.ts', 6],
])
const legacyTitle = 'G09 legacy regression: the flag-off production build opens the legacy shell and never starts R06'

function collectSpecs(suites) {
  return suites.flatMap(suite => [...suite.specs, ...collectSpecs(suite.suites ?? [])])
}

export function verifyArtifactResults(report) {
  if (report.errors.length) throw new Error('Playwright reported errors outside individual tests.')

  const counts = new Map()
  let legacyCases = 0
  for (const spec of collectSpecs(report.suites)) {
    if (!expectedCounts.has(spec.file)) throw new Error(`Unexpected artifact spec: ${spec.file}`)
    for (const test of spec.tests) {
      if (test.expectedStatus !== 'passed' || test.status !== 'expected'
        || test.results.length !== 1 || test.results[0].status !== 'passed') {
        throw new Error(`Artifact test must pass on its first attempt: ${spec.file} › ${spec.title} `
          + `(expected ${test.expectedStatus}, outcome ${test.status}, attempts: ${test.results.map(result => result.status).join(', ') || 'none'})`)
      }
      counts.set(spec.file, (counts.get(spec.file) ?? 0) + 1)
      if (spec.file === 'g09-connected/journeys.spec.ts' && spec.title === legacyTitle) legacyCases++
    }
  }

  for (const [file, expected] of expectedCounts) {
    const actual = counts.get(file) ?? 0
    if (actual !== expected) throw new Error(`Expected ${expected} passed tests in ${file}; got ${actual}.`)
  }
  if (legacyCases !== 1) throw new Error('Expected one passing G09 flag-off legacy case.')
  return counts
}

if (import.meta.main) {
  const report = JSON.parse(await readFile(process.argv[2], 'utf8'))
  const counts = verifyArtifactResults(report)
  console.log('### R06 artifact browser test results')
  for (const [file, count] of counts) console.log(`- \`${file}\` — ${count} passed`)
  console.log('- G09 includes the separate flag-off legacy regression.')
}
