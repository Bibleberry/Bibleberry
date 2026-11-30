import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { evaluateScope } from '../../scripts/ci/check-scope.mjs'
import { READER_CHILD_JOBS, READER_CHILD_TARGETS, evaluateReaderAggregate } from '../../scripts/ci/reader-aggregate.mjs'
import { collectTestKeys, verifyPartition } from '../../scripts/ci/verify-playwright-shards.mjs'

/**
 * Brisk Current (#427): the protected `Build reader application` check is a fail-closed aggregate
 * of parallel reader jobs. These tests exercise the aggregate script itself (not just strings),
 * the shard partition proof, and that every pre-#427 reader command still runs exactly once.
 */

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const AGGREGATE = resolve(REPO_ROOT, 'scripts/ci/reader-aggregate.mjs')
const SHA = 'a'.repeat(40)
const OTHER_SHA = 'b'.repeat(40)

const readRepoFile = (path: string) => readFileSync(resolve(REPO_ROOT, path), 'utf8')

function jobBlock(workflow: string, jobId: string): string {
  const block = workflow.split(new RegExp(`^ {2}${jobId}:\\r?$`, 'm'))[1]?.split(/^ {2}[\w-]+:\r?$/m)[0]
  assert.ok(block, `Expected job ${jobId}`)
  return block
}

function steps(block: string): string[] {
  return block.split(/^ {6}- /m).slice(1).map(step => step.trim())
}

type Child = { result: string; outputs: Record<string, string> }

function needsWith(overrides: Record<string, Partial<Child> | undefined> = {}, shouldRun = 'true', coreShouldRun = shouldRun) {
  const needs: Record<string, Child> = {}
  for (const job of READER_CHILD_JOBS) {
    const childShouldRun = READER_CHILD_TARGETS[job] === 'reader-core' ? coreShouldRun : shouldRun
    needs[job] = {
      result: 'success',
      outputs: { should_run: childShouldRun, sha: SHA, verified: childShouldRun === 'true' ? 'true' : '' },
    }
    if (job in overrides) {
      const override = overrides[job]
      if (override === undefined) delete needs[job]
      else needs[job] = { ...needs[job], ...override, outputs: { ...needs[job].outputs, ...override.outputs } }
    }
  }
  return needs
}

const decide = (needs: unknown, scopeShouldRun: unknown = true, headSha: unknown = SHA, coreScopeShouldRun: unknown = scopeShouldRun) =>
  evaluateReaderAggregate({
    needs,
    scopeShouldRun: scopeShouldRun as boolean,
    coreScopeShouldRun: coreScopeShouldRun as boolean,
    headSha: headSha as string,
  })

test('aggregate passes when every applicable child executed and verified the same commit', () => {
  const decision = decide(needsWith())
  assert.deepEqual(decision.errors, [])
  assert.equal(decision.ok, true)
  assert.equal(decision.mode, 'executed')
  assert.equal(decision.rows.length, READER_CHILD_JOBS.length)
})

test('aggregate reports a verified scope skip as skipped, never as executed coverage', () => {
  const decision = decide(needsWith({}, 'false'), false)
  assert.equal(decision.ok, true)
  assert.equal(decision.mode, 'skipped')
})

test('every reviewed child declares its scope target; only reader-core uses reader-core', () => {
  assert.deepEqual(Object.keys(READER_CHILD_TARGETS), READER_CHILD_JOBS)
  assert.deepEqual(
    READER_CHILD_JOBS.filter(job => READER_CHILD_TARGETS[job as keyof typeof READER_CHILD_TARGETS] === 'reader-core'),
    ['reader-core'],
  )
})

test('aggregate reports reader-core execution with skipped browser lanes as core-only', () => {
  const decision = decide(needsWith({}, 'false', 'true'), false, SHA, true)
  assert.deepEqual(decision.errors, [])
  assert.equal(decision.ok, true)
  assert.equal(decision.mode, 'core-only')
})

test('aggregate fails when reader-core skipped although reader-core applies, or the scopes are inverted', () => {
  // CI-policy-only change: reader-core must execute; a reader-core skip is not acceptable.
  const coreSkipped = decide(needsWith({}, 'false', 'false'), false, SHA, true)
  assert.equal(coreSkipped.ok, false)
  assert.match(coreSkipped.errors.join('\n'), /reader-core: scope decision should_run=false disagrees/)

  // A browser lane that runs when only reader-core applies disagrees too.
  const laneRan = decide(needsWith({ 'reader-smoke': { outputs: { should_run: 'true', verified: 'true' } } }, 'false', 'true'), false, SHA, true)
  assert.equal(laneRan.ok, false)
  assert.match(laneRan.errors.join('\n'), /reader-smoke: scope decision should_run=true disagrees/)

  // reader ⊆ reader-core: reader applying without reader-core is a classifier defect.
  const inverted = decide(needsWith({}, 'true', 'false'), true, SHA, false)
  assert.equal(inverted.ok, false)
  assert.match(inverted.errors.join('\n'), /Classifier is inconsistent/)

  for (const core of [null, undefined, 'true']) {
    const missing = evaluateReaderAggregate({ needs: needsWith(), scopeShouldRun: true, coreScopeShouldRun: core as boolean, headSha: SHA })
    assert.equal(missing.ok, false, `reader-core scope ${JSON.stringify(core)} must fail`)
    assert.match(missing.errors.join('\n'), /Aggregate reader-core scope decision is missing or invalid/)
  }
})

test('aggregate fails on any failed, cancelled or job-level skipped child', () => {
  for (const result of ['failure', 'cancelled', 'skipped', '', 'neutral']) {
    const decision = decide(needsWith({ 'reader-smoke': { result } }))
    assert.equal(decision.ok, false, `result=${result} must fail`)
    assert.equal(decision.mode, 'failed')
    assert.match(decision.errors.join('\n'), /reader-smoke: job result is/)
  }
})

test('aggregate fails when a child is missing or an unreviewed child appears', () => {
  const missing = decide(needsWith({ 'reader-shell-acceptance-2': undefined }))
  assert.equal(missing.ok, false)
  assert.match(missing.errors.join('\n'), /reader-shell-acceptance-2: result is missing/)

  const extra = decide({ ...needsWith(), 'reader-extra': { result: 'success', outputs: {} } })
  assert.equal(extra.ok, false)
  assert.match(extra.errors.join('\n'), /Unexpected child job "reader-extra"/)
})

test('aggregate fails on missing, invalid or disagreeing scope decisions', () => {
  for (const shouldRun of ['', 'yes', 'TRUE']) {
    const decision = decide(needsWith({ 'reader-core': { outputs: { should_run: shouldRun } } }))
    assert.equal(decision.ok, false, `should_run=${JSON.stringify(shouldRun)} must fail`)
    assert.match(decision.errors.join('\n'), /reader-core: scope output should_run is missing or invalid/)
  }

  // One child thinks the change is unrelated while the aggregate says reader applies.
  const mixed = decide(needsWith({ 'reader-library-shelf': { outputs: { should_run: 'false', verified: '' } } }))
  assert.equal(mixed.ok, false)
  assert.match(mixed.errors.join('\n'), /reader-library-shelf: scope decision should_run=false disagrees/)

  // Children skipped but the aggregate's own classifier says reader applies.
  const skippedButApplicable = decide(needsWith({}, 'false'), true)
  assert.equal(skippedButApplicable.ok, false)

  for (const scope of [null, undefined, 'true']) {
    const decision = evaluateReaderAggregate({ needs: needsWith(), scopeShouldRun: scope as boolean, coreScopeShouldRun: true, headSha: SHA })
    assert.equal(decision.ok, false, `aggregate scope ${JSON.stringify(scope)} must fail`)
    assert.match(decision.errors.join('\n'), /Aggregate scope decision is missing or invalid/)
  }
})

test('aggregate fails when an applicable child did not record completed verification', () => {
  for (const verified of ['', 'false']) {
    const decision = decide(needsWith({ 'reader-shell-acceptance-1': { outputs: { verified } } }))
    assert.equal(decision.ok, false)
    assert.match(decision.errors.join('\n'), /reader-shell-acceptance-1: applicable verification did not report completion/)
  }
  const inconsistent = decide(needsWith({ 'reader-core': { outputs: { verified: 'true' } } }, 'false'), false)
  assert.equal(inconsistent.ok, false)
  assert.match(inconsistent.errors.join('\n'), /reported verified=true for a scope skip/)
})

test('aggregate fails when a child verified a different or unknown commit', () => {
  const mismatch = decide(needsWith({ 'reader-smoke': { outputs: { sha: OTHER_SHA } } }))
  assert.equal(mismatch.ok, false)
  assert.match(mismatch.errors.join('\n'), /reader-smoke: verified commit b{40} differs from the aggregate checkout a{40}/)

  const missing = decide(needsWith({ 'reader-core': { outputs: { sha: '' } } }))
  assert.equal(missing.ok, false)

  const badHead = decide(needsWith(), true, 'HEAD')
  assert.equal(badHead.ok, false)
  assert.match(badHead.errors.join('\n'), /Aggregate checkout SHA is missing or invalid/)
})

test('aggregate fails on malformed needs', () => {
  for (const needs of [null, undefined, [], 'success', 42]) {
    assert.equal(decide(needs).ok, false, `needs=${JSON.stringify(needs)} must fail`)
  }
})

function runAggregate(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'brisk-current-aggregate-'))
  const summary = join(dir, 'summary.md')
  const output = join(dir, 'output.txt')
  try {
    const result = spawnSync(process.execPath, [AGGREGATE], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...env },
    })
    const read = (path: string) => { try { return readFileSync(path, 'utf8') } catch { return '' } }
    return { status: result.status, stdout: result.stdout, summary: read(summary), output: read(output) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('aggregate CLI exits 0 only for valid results and writes a step summary', () => {
  const pass = runAggregate({
    READER_NEEDS_JSON: JSON.stringify(needsWith()),
    READER_SCOPE_SHOULD_RUN: 'true',
    READER_CORE_SCOPE_SHOULD_RUN: 'true',
    READER_HEAD_SHA: SHA,
  })
  assert.equal(pass.status, 0, pass.stdout)
  assert.match(pass.summary, /Reader verification executed/)
  assert.match(pass.output, /^mode=executed$/m)

  const skip = runAggregate({
    READER_NEEDS_JSON: JSON.stringify(needsWith({}, 'false')),
    READER_SCOPE_SHOULD_RUN: 'false',
    READER_CORE_SCOPE_SHOULD_RUN: 'false',
    READER_HEAD_SHA: SHA,
  })
  assert.equal(skip.status, 0, skip.stdout)
  assert.match(skip.summary, /skipped by change scope \(no executed coverage\)/)

  const coreOnly = runAggregate({
    READER_NEEDS_JSON: JSON.stringify(needsWith({}, 'false', 'true')),
    READER_SCOPE_SHOULD_RUN: 'false',
    READER_CORE_SCOPE_SHOULD_RUN: 'true',
    READER_HEAD_SHA: SHA,
  })
  assert.equal(coreOnly.status, 0, coreOnly.stdout)
  assert.match(coreOnly.summary, /Reader core executed .*browser lanes skipped by change scope/)
  assert.match(coreOnly.output, /^mode=core-only$/m)

  const failed = runAggregate({
    READER_NEEDS_JSON: JSON.stringify(needsWith({ 'reader-core': { result: 'failure' } })),
    READER_SCOPE_SHOULD_RUN: 'true',
    READER_CORE_SCOPE_SHOULD_RUN: 'true',
    READER_HEAD_SHA: SHA,
  })
  assert.equal(failed.status, 1)
  assert.match(failed.summary, /Reader verification failed/)
  assert.match(failed.output, /^mode=failed$/m)

  const scopes = { READER_SCOPE_SHOULD_RUN: 'true', READER_CORE_SCOPE_SHOULD_RUN: 'true' }
  for (const env of [
    { READER_NEEDS_JSON: '{not json', ...scopes, READER_HEAD_SHA: SHA },
    { ...scopes, READER_HEAD_SHA: SHA },
    { READER_NEEDS_JSON: JSON.stringify(needsWith()), READER_CORE_SCOPE_SHOULD_RUN: 'true', READER_HEAD_SHA: SHA },
    { READER_NEEDS_JSON: JSON.stringify(needsWith()), READER_SCOPE_SHOULD_RUN: 'true', READER_HEAD_SHA: SHA },
    { READER_NEEDS_JSON: JSON.stringify(needsWith()), ...scopes },
  ]) {
    assert.equal(runAggregate(env).status, 1, `Expected failure for ${Object.keys(env).join(',')}`)
  }
})

test('Build reader application aggregates exactly the reviewed child jobs with always() and the script', () => {
  const workflow = readRepoFile('.github/workflows/ci.yml')
  const aggregate = jobBlock(workflow, 'reader-app')
  assert.match(aggregate, /^ {4}name: Build reader application\r?$/m)
  assert.match(aggregate, /^ {4}if: always\(\)\r?$/m)
  assert.match(aggregate, /^ {4}runs-on: ubuntu-24\.04\r?$/m)
  assert.doesNotMatch(aggregate, /continue-on-error|\|\|\s*true\b/)

  const needs = [...(aggregate.match(/^ {4}needs:\r?\n((?: {6}- [\w-]+\r?\n)+)/m)?.[1] ?? '').matchAll(/- ([\w-]+)/g)]
    .map(match => match[1])
  assert.deepEqual(needs, READER_CHILD_JOBS)

  const aggregateSteps = steps(aggregate)
  const verify = aggregateSteps.find(step => step.startsWith('name: Verify reader child jobs'))
  assert.ok(verify, 'Expected the aggregate verification step')
  assert.doesNotMatch(verify, /^ {8}if:/m, 'Aggregate verification must run for every scope decision')
  assert.match(verify, /READER_NEEDS_JSON: \$\{\{ toJSON\(needs\) \}\}/)
  assert.match(verify, /READER_SCOPE_SHOULD_RUN: \$\{\{ steps\.scope\.outputs\.should_run \}\}/)
  assert.match(verify, /READER_CORE_SCOPE_SHOULD_RUN: \$\{\{ steps\.core_scope\.outputs\.should_run \}\}/)
  assert.match(verify, /set -euo pipefail/)
  assert.match(verify, /test "\$head_sha" = "\$GITHUB_SHA"/)
  assert.match(verify, /READER_HEAD_SHA="\$head_sha" node scripts\/ci\/reader-aggregate\.mjs/)
  assert.match(aggregate, /node scripts\/ci\/check-scope\.mjs --target reader\r?$/m)
  assert.match(aggregate, /^ {8}id: core_scope\r?\n {8}run: node scripts\/ci\/check-scope\.mjs --target reader-core\r?$/m)
  for (const jobId of READER_CHILD_JOBS) {
    const target = READER_CHILD_TARGETS[jobId as keyof typeof READER_CHILD_TARGETS]
    assert.match(
      jobBlock(workflow, jobId),
      new RegExp(`^ {8}run: node scripts/ci/check-scope\\.mjs --target ${target}\\r?$`, 'm'),
      `${jobId} must evaluate the ${target} target`,
    )
  }
  assert.match(aggregate, /^ {10}fetch-depth: 0\r?$/m, 'Aggregate scope needs full history like the children')
})

test('every reader child exports scope, commit and a completion marker recorded after all verification', () => {
  const workflow = readRepoFile('.github/workflows/ci.yml')
  for (const jobId of READER_CHILD_JOBS) {
    const block = jobBlock(workflow, jobId)
    assert.match(block, /^ {4}runs-on: ubuntu-24\.04\r?$/m)
    assert.doesNotMatch(block, /^ {4}if:/m, `${jobId} must not be skipped at job level`)
    assert.doesNotMatch(block, /continue-on-error|\|\|\s*true\b/, `${jobId} must not mask failures`)
    assert.match(block, /^ {4}outputs:\r?\n {6}should_run: \$\{\{ steps\.scope\.outputs\.should_run \}\}\r?\n {6}sha: \$\{\{ steps\.commit\.outputs\.sha \}\}\r?\n {6}verified: \$\{\{ steps\.verified\.outputs\.verified \}\}\r?$/m)

    const jobSteps = steps(block)
    const index = (name: string) => jobSteps.findIndex(step => step.split(/\r?\n/, 1)[0] === `name: ${name}`)
    const commitIndex = index('Record verified commit')
    const scopeIndex = index('Evaluate change scope')
    const verifiedIndex = index('Record completed reader verification')
    const skipIndex = index('Report skipped reader verification')
    assert.ok(commitIndex >= 0 && commitIndex < scopeIndex, `${jobId} records its commit before scope`)
    assert.match(jobSteps[commitIndex], /run: echo "sha=\$\(git rev-parse HEAD\)" >> "\$GITHUB_OUTPUT"/)
    assert.deepEqual(jobSteps[verifiedIndex].split(/\r?\n/).filter(line => !/^\s*#/.test(line)), [
      'name: Record completed reader verification',
      '        id: verified',
      "        if: steps.scope.outputs.should_run == 'true'",
      '        run: echo "verified=true" >> "$GITHUB_OUTPUT"',
    ])
    assert.equal(skipIndex, jobSteps.length - 1, `${jobId} skip report is the last step`)
    assert.equal(verifiedIndex, jobSteps.length - 2, `${jobId} records completion after every other step`)
    // Every step before completion is either a guarded verification step, an upload, or setup.
    for (const step of jobSteps.slice(scopeIndex + 1, verifiedIndex)) {
      assert.match(step, /^ {8}if: (?:steps\.scope\.outputs\.should_run == 'true'|always\(\) && steps\.scope|failure\(\) && steps\.scope)/m, step)
    }
  }
})

test('every pre-#427 Build reader application command still runs exactly once across the reader jobs', () => {
  const workflow = readRepoFile('.github/workflows/ci.yml')
  const commands = READER_CHILD_JOBS.flatMap(jobId =>
    steps(jobBlock(workflow, jobId))
      .filter(step => /^ {8}if: steps\.scope\.outputs\.should_run == 'true'\r?$/m.test(step))
      .map(step => step.split(/^ {8}run: /m)[1]?.trim())
      .filter((command): command is string => Boolean(command)),
  )
  const count = (command: string) => commands.filter(candidate => candidate === command).length

  for (const command of [
    'node --experimental-strip-types --test tests/ci/*.test.ts',
    'npm run test:shelf-persistence',
    'npm run test:reader-profile',
    'npm run test:reader-shell',
    'npm run test:library-shelf',
    'npm run lint',
    'npm run build',
    'npm run check:staging',
    'npm run test:smoke',
  ]) {
    assert.equal(count(command), 1, `${command} must run exactly once`)
  }
  assert.equal(commands.filter(command => command.startsWith('>-\n          node --experimental-strip-types --test')).length, 1)
  assert.equal(count('npx playwright test --config tests/readerShell/playwright.config.ts --shard=1/2'), 1)
  assert.equal(count('npx playwright test --config tests/readerShell/playwright.config.ts --shard=2/2'), 1)
  assert.equal(count('npm ci'), READER_CHILD_JOBS.length, 'Each child installs dependencies on its own runner')
})

test('shard partition check accepts an exact partition and rejects gaps, overlaps and empty shards', () => {
  const full = ['|a', '|b', '|c', 'mobile|a']
  assert.deepEqual(verifyPartition(full, [['|a', '|b'], ['|c', 'mobile|a']]), [])
  assert.match(verifyPartition(full, [['|a', '|b'], ['|c']]).join('\n'), /mobile\|a is not assigned to any shard/)
  assert.match(verifyPartition(full, [['|a', '|b', '|c'], ['|c', 'mobile|a']]).join('\n'), /\|c is listed by shards 1 and 2/)
  assert.match(verifyPartition(full, [full, []]).join('\n'), /Shard 2 contains no tests/)
  assert.match(verifyPartition(full, [['|a', '|b', '|z'], ['|c', 'mobile|a']]).join('\n'), /not in the full suite/)
  assert.match(verifyPartition([], [[], []]).join('\n'), /Full test list is empty/)
  assert.match(verifyPartition(['|a', '|a'], [['|a'], ['|a']]).join('\n'), /duplicate test ids/)
})

test('shard partition check reads nested suites and fails on discovery errors', () => {
  const report = {
    suites: [{
      specs: [{ id: 's1', tests: [{ projectName: '' }] }],
      suites: [{ specs: [{ id: 's2', tests: [{ projectName: 'chromium' }, { projectName: 'mobile' }] }] }],
    }],
    errors: [],
  }
  assert.deepEqual(collectTestKeys(report), ['|s1', 'chromium|s2', 'mobile|s2'])
  assert.throws(() => collectTestKeys({ ...report, errors: [{ message: 'SyntaxError in spec' }] }), /discovery errors: SyntaxError/)
  assert.throws(() => collectTestKeys({}), /malformed/)
})

test('the real R06 reader-shell suite partitions exactly into two non-empty shards', () => {
  for (const shard of ['1', '2']) {
    const result = spawnSync(process.execPath, [
      resolve(REPO_ROOT, 'scripts/ci/verify-playwright-shards.mjs'),
      '--config', 'tests/readerShell/playwright.config.ts', '--total', '2', '--shard', shard,
    ], { cwd: REPO_ROOT, encoding: 'utf8' })
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    assert.match(result.stdout, /\[shards\] tests\/readerShell\/playwright\.config\.ts: \d+ tests; shard sizes \d+ \+ \d+/)
  }
})

test('aggregate and shard scripts are CI logic that always triggers full reader verification', () => {
  for (const file of ['scripts/ci/reader-aggregate.mjs', 'scripts/ci/verify-playwright-shards.mjs']) {
    assert.equal(evaluateScope('reader', [file], 'pull_request').shouldRun, true, file)
    assert.equal(evaluateScope('reader-core', [file], 'pull_request').shouldRun, true, file)
  }
  // A CI policy test edit runs the CI policy tests (reader-core), not the browser lanes.
  assert.equal(evaluateScope('reader-core', ['tests/ci/reader-aggregate.test.ts'], 'pull_request').shouldRun, true)
  assert.equal(evaluateScope('reader', ['tests/ci/reader-aggregate.test.ts'], 'pull_request').shouldRun, false)
})
