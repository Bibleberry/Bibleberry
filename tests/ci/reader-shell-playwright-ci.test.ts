import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { evaluateScope } from '../../scripts/ci/check-scope.mjs'

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(REPO_ROOT, relativePath), 'utf8')
}

test('Bibleberry CI runs the R06 reader-shell Playwright suite in two partition-checked shards after Chromium setup', () => {
  const workflow = readRepoFile('.github/workflows/ci.yml')

  assert.match(workflow, /^name: Bibleberry CI\r?$/m)
  assert.match(
    workflow,
    /^ {2}pull_request:\s*\n(?: {4}#.*\n)* {4}types: \[opened, reopened, synchronize, ready_for_review\]\s*\n {4}branches: \[main\]\s*$/m,
    'ci.yml must preserve pull_request triggers targeting main',
  )
  assert.match(
    workflow,
    /^ {2}merge_group:\s*\n {4}types: \[checks_requested\]\s*\n {4}branches: \[main\]\s*$/m,
    'ci.yml must preserve merge_group triggers targeting main',
  )
  assert.match(
    workflow,
    /^ {2}push:\s*\n {4}branches: \[main\]\s*$/m,
    'ci.yml must preserve push triggers targeting main',
  )

  // Brisk Current (#427): the suite runs only in the two shard jobs that Build reader application aggregates.
  assert.equal(
    [...workflow.matchAll(/npx playwright test --config tests\/readerShell\/playwright\.config\.ts(?! g09-connected)/g)].length,
    2,
    'Expected the full R06 reader-shell suite to be invoked exactly once per shard',
  )

  for (const shard of [1, 2]) {
    const jobId = `reader-shell-acceptance-${shard}`
    const readerJob = workflow.split(new RegExp(`^ {2}${jobId}:\\r?$`, 'm'))[1]?.split(/^ {2}[\w-]+:/m)[0]
    assert.ok(readerJob, `Expected the ${jobId} job in .github/workflows/ci.yml`)
    assert.match(readerJob, new RegExp(`^ {4}name: Reader R06 shell Playwright acceptance \\(shard ${shard}/2\\)\\r?$`, 'm'))
    assert.doesNotMatch(readerJob, /continue-on-error/i)

    const steps = readerJob.split(/^ {6}- /m).slice(1).map(step => step.trim())
    const playwrightSteps = steps.filter(step =>
      /^ {8}run: npx playwright test --config tests\/readerShell\/playwright\.config\.ts/m.test(step),
    )
    assert.equal(playwrightSteps.length, 1, `Expected exactly one R06 Playwright step in ${jobId}`)

    const [playwrightStep] = playwrightSteps
    assert.deepEqual(playwrightStep.split(/\r?\n/), [
      'name: Run R06 reader shell Playwright acceptance suite',
      "        if: steps.scope.outputs.should_run == 'true'",
      `        run: npx playwright test --config tests/readerShell/playwright.config.ts --shard=${shard}/2`,
    ])
    assert.doesNotMatch(playwrightStep, /\|\|\s*true\b/)

    const index = (pattern: RegExp) => steps.findIndex(step => pattern.test(step))
    const scopeIndex = index(/node scripts\/ci\/check-scope\.mjs --target reader\b/)
    const installIndex = index(/^ {8}run: npm ci\r?$/m)
    const chromiumIndex = index(/^ {8}run: npx playwright install chromium\r?$/m)
    const partitionIndex = index(new RegExp(
      `^ {8}run: node scripts/ci/verify-playwright-shards\\.mjs --config tests/readerShell/playwright\\.config\\.ts --total 2 --shard ${shard}\\r?$`,
      'm',
    ))
    const playwrightIndex = steps.indexOf(playwrightStep)
    const evidenceIndex = index(/^name: Upload Silent Observatory browser evidence\r?$/m)
    const failureIndex = index(/^name: Upload R06 reader shell failure artifacts\r?$/m)
    const verifiedIndex = index(/^name: Record completed reader verification\r?$/m)

    assert.ok(scopeIndex >= 0 && scopeIndex < installIndex, 'Scope check must precede npm ci')
    assert.ok(installIndex >= 0 && installIndex < chromiumIndex, 'Chromium setup must follow npm ci')
    assert.ok(chromiumIndex < partitionIndex, 'Partition check follows setup')
    assert.ok(partitionIndex >= 0 && partitionIndex < playwrightIndex, 'Partition check must precede the shard run')
    assert.match(steps[partitionIndex], /if: steps\.scope\.outputs\.should_run == 'true'/)
    assert.ok(playwrightIndex < evidenceIndex && evidenceIndex < failureIndex, 'Evidence uploads follow the suite')
    assert.ok(failureIndex < verifiedIndex, 'Completion is recorded after the suite')
    // Artifact names are collision-safe across shards.
    assert.match(steps[evidenceIndex], new RegExp(`name: silent-observatory-browser-evidence-\\$\\{\\{ github\\.sha \\}\\}-shard-${shard}\\r?$`, 'm'))
    assert.match(steps[failureIndex], new RegExp(`name: reader-shell-acceptance-results-shard-${shard}-`))
    assert.match(steps[failureIndex], /if: failure\(\) && steps\.scope\.outputs\.should_run == 'true'/)
  }
})

test('reader scope runs R06 reader-shell Playwright suite on relevant edits, unknown diffs, merge_group, and push main', () => {
  const relevantFiles = [
    'tests/readerShell/shell.spec.ts',
    'tests/readerShell/playwright.config.ts',
    'src/readerShell/R06ReaderShell.tsx',
    '.github/workflows/ci.yml',
  ]

  // Editing this CI policy test runs the CI policy tests (reader-core), not the browser shards.
  assert.equal(evaluateScope('reader', ['tests/ci/reader-shell-playwright-ci.test.ts'], 'pull_request').shouldRun, false)
  assert.equal(evaluateScope('reader-core', ['tests/ci/reader-shell-playwright-ci.test.ts'], 'pull_request').shouldRun, true)

  for (const file of relevantFiles) {
    assert.equal(
      evaluateScope('reader', [file], 'pull_request').shouldRun,
      true,
      `Expected reader scope to run on relevant change: ${file}`,
    )
  }

  assert.equal(evaluateScope('reader', null, 'pull_request').shouldRun, true)
  assert.equal(evaluateScope('reader', undefined, 'pull_request').shouldRun, true)
  assert.equal(evaluateScope('reader', [], 'merge_group').shouldRun, true)
  assert.equal(evaluateScope('reader', ['docs/readme.md'], 'merge_group').shouldRun, true)
  assert.equal(evaluateScope('reader', ['docs/readme.md'], 'push').shouldRun, true)
})

test('Playwright test runner exits nonzero when a spec fails', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'parchment-circuit-pw-failure-'))
  try {
    const configPath = join(tempDir, 'playwright.config.mjs')
    const specPath = join(tempDir, 'intentionalFailure.spec.mjs')
    const playwrightEntryUrl = pathToFileURL(
      createRequire(import.meta.url).resolve('@playwright/test'),
    ).href

    writeFileSync(
      configPath,
      [
        `import pkg from '${playwrightEntryUrl}'`,
        'const { defineConfig } = pkg',
        'export default defineConfig({',
        "  testDir: '.',",
        "  testMatch: 'intentionalFailure.spec.mjs',",
        '  workers: 1,',
        "  reporter: [['list']],",
        '})',
        '',
      ].join('\n'),
      'utf8',
    )
    writeFileSync(
      specPath,
      [
        `import pkg from '${playwrightEntryUrl}'`,
        'const { expect, test } = pkg',
        "test('intentional playwright failure', () => {",
        '  expect(1).toBe(2)',
        '})',
        '',
      ].join('\n'),
      'utf8',
    )

    const playwrightBin = resolve(REPO_ROOT, 'node_modules/.bin/playwright')
    const result = spawnSync(
      playwrightBin,
      ['test', '--config', configPath],
      { encoding: 'utf8', cwd: REPO_ROOT },
    )

    assert.equal(result.error, undefined)
    assert.notEqual(
      result.status,
      0,
      'A failing Playwright test must exit nonzero so its shard job and Build reader application fail',
    )
    assert.match(
      `${result.stdout}\n${result.stderr}`,
      /intentional playwright failure/,
      'Expected the failing Playwright test case to execute and report its failure',
    )
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})
