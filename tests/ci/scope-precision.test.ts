import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, normalize, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import {
  GITHUB_PATHS,
  UNIVERSAL_PATTERNS,
  changedPaths,
  evaluateScope,
  getChangedFilesFromGit,
  getPullRequestChangedFiles,
  isClassifiedPath,
  resolveChangedFiles,
} from '../../scripts/ci/check-scope.mjs'

/**
 * Brisk Current (#427) increment B: precise Linux CI scope.
 *
 * - Every tracked `.github` path is classified explicitly; unknown ones run every target.
 * - Every repository path that reader-side code reads or imports is in the scope of the job that
 *   runs that code (`reader-core` for CI policy and Node unit tests, `reader` for browser lanes).
 * - Git comparisons fail safe to full execution (symlinks, submodules, shallow or mismatched
 *   checkouts, missing or ambiguous history, empty diffs).
 */

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const ALL_TARGETS = ['reader', 'reader-core', 'studio', 'cms-adapter', 'release-gateway', 'collections-browser']
const SCRIPT = resolve(REPO_ROOT, 'scripts/ci/check-scope.mjs')

const trackedFiles = () => execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT, encoding: 'utf8' })
  .split('\0').filter(Boolean)

const runs = (target: string, files: string[]) => evaluateScope(target, files, 'pull_request').shouldRun
const targetsFor = (files: string[]) => ALL_TARGETS.filter(target => runs(target, files))

test('every tracked .github path is explicitly classified (ci.yml universal, others audited)', () => {
  const githubFiles = trackedFiles().filter(file => file.startsWith('.github/'))
  assert.ok(githubFiles.length > 0)
  const universal = (file: string) => UNIVERSAL_PATTERNS.some((pattern: RegExp) => pattern.test(file))
  const unclassified = githubFiles.filter(file => !universal(file) && !Object.hasOwn(GITHUB_PATHS, file))
  assert.deepEqual(unclassified, [], 'Classify new .github files in GITHUB_PATHS (scripts/ci/check-scope.mjs)')
  for (const [file, targets] of Object.entries(GITHUB_PATHS) as Array<[string, string[]]>) {
    for (const target of targets) assert.ok(ALL_TARGETS.includes(target), `${file} names unknown target ${target}`)
  }
})

test('.github changes run exactly the targets that read or execute them', () => {
  assert.deepEqual(targetsFor(['.github/workflows/ci.yml']), ALL_TARGETS)
  assert.deepEqual(targetsFor(['.github/workflows/native-ios.yml']), ['reader-core'])
  assert.deepEqual(targetsFor(['.github/workflows/native-android.yml']), ['reader-core'])
  assert.deepEqual(targetsFor(['.github/workflows/merge-queue-batch.yml']), ['reader-core'])
  assert.deepEqual(targetsFor(['.github/workflows/native-ios-runner-comparison.yml']), ['reader-core'])
  assert.deepEqual(targetsFor(['.github/workflows/collections-browser.yml']), ['reader-core', 'collections-browser'])
  assert.deepEqual(targetsFor(['.github/pull_request_template.md']), [])
  assert.deepEqual(targetsFor(['.github/copilot-instructions.md']), [])
  assert.deepEqual(targetsFor(['.github/dependabot.yml']), [])
})

test('unknown or new .github paths run every target', () => {
  for (const file of [
    '.github/workflows/new-workflow.yml',
    '.github/actions/setup/action.yml',
    '.github/CODEOWNERS',
    '.github/ISSUE_TEMPLATE/bug.md',
  ]) {
    assert.deepEqual(targetsFor([file]), ALL_TARGETS, file)
    assert.match(evaluateScope('studio', [file], 'pull_request').reason, /Unclassified \.github path/)
  }
  // An unknown path wins even alongside known-unrelated ones.
  assert.deepEqual(targetsFor(['.github/pull_request_template.md', '.github/workflows/unknown.yml']), ALL_TARGETS)
})

test('every workflow a CI policy test reads triggers reader-core', () => {
  const ciTests = trackedFiles().filter(file => /^tests\/ci\/.*\.test\.ts$/.test(file))
  const workflows = new Set<string>()
  for (const file of ciTests) {
    for (const match of readFileSync(join(REPO_ROOT, file), 'utf8').matchAll(/\.github\/workflows\/[\w.-]+\.yml/g)) {
      workflows.add(match[0])
    }
  }
  assert.ok(workflows.size >= 4)
  for (const workflow of workflows) {
    if (!trackedFiles().includes(workflow)) continue // retired workflows named as history
    assert.equal(runs('reader-core', [workflow]), true, `${workflow} is read by tests/ci but does not run reader-core`)
  }
})

test('every tracked path outside .github is positively classified', () => {
  const unclassified = trackedFiles().filter(file => !file.startsWith('.github/') && !isClassifiedPath(file))
  assert.deepEqual(unclassified, [], 'Classify new paths in TARGET_PATTERNS or KNOWN_UNRELATED_PATTERNS')
})

test('unknown regular files run every target, alone or mixed with known-unrelated paths', () => {
  for (const file of [
    'new-root-tool.ts',
    'tools/config.yaml',
    'notes.txt',
    'Makefile',
    'config/new-service.json',
    'new-top-level-dir/script.mjs',
  ]) {
    assert.deepEqual(targetsFor([file]), ALL_TARGETS, file)
    assert.match(evaluateScope('studio', [file], 'pull_request').reason, /Unclassified path changed/)
  }
  assert.deepEqual(targetsFor(['docs/readme.md', 'tools/config.yaml']), ALL_TARGETS)
  assert.deepEqual(targetsFor(['.github/pull_request_template.md', 'notes.txt']), ALL_TARGETS)
})

test('known prose, native-only and audited paths keep their savings', () => {
  for (const file of [
    'docs/testing/draft-pr-hosted-ci.md',
    'docs/prototypes/sketch.png',
    'README.md',
    'NEW_HANDOFF.md',
    '.gitignore',
    '.gitattributes',
    'android/app/build.gradle',
    'ios/App/App/AppDelegate.swift',
    'supabase/config.toml',
    '.github/pull_request_template.md',
  ]) {
    assert.deepEqual(targetsFor([file]), [], file)
  }
})

test('every module ESLint lints selects reader-core, wherever it lives (eslint . contract)', async () => {
  const eslint = new ESLint({ cwd: REPO_ROOT })
  const linted = async (file: string) =>
    !(await eslint.isPathIgnored(file)) && (await eslint.calculateConfigForFile(file)) !== undefined

  const probes = [
    'new-root-tool.ts',
    'docs/example.ts',
    'docs/prototypes/new-demo.js',
    'docs/tools/build.mjs',
    'studio/schemaTypes/new.ts',
    'android/app/tooling.js',
    'ios/App/tooling.cjs',
    'supabase/functions/edge.ts',
    'config/new.mts',
    'scripts/new.cts',
    'src/new.jsx',
  ]
  const candidates = [...trackedFiles(), ...probes]
  const missed: string[] = []
  let lintedCount = 0
  for (const file of candidates) {
    if (!(await linted(file))) continue
    lintedCount++
    if (!runs('reader-core', [file])) missed.push(file)
  }
  assert.ok(lintedCount > 500, `Expected ESLint to cover the repository (${lintedCount} files)`)
  assert.deepEqual(missed, [], 'Every file `npm run lint` lints must run reader-core')

  // Build outputs ESLint ignores are not treated as lint inputs.
  assert.equal(await linted('studio/dist/bundle.js'), false)
  assert.equal(runs('reader-core', ['studio/dist/bundle.js']), false)
})

test('TypeScript or JavaScript in an otherwise non-code directory runs reader-core only', () => {
  for (const file of ['docs/example.ts', 'docs/prototypes/new-demo.js', 'android/app/tooling.js', 'ios/App/tooling.cjs', 'supabase/functions/edge.ts']) {
    assert.deepEqual(targetsFor([file]), ['reader-core'], file)
  }
})

test('CI policy, lint config and CI-test-only edits run reader-core without the browser lanes', () => {
  for (const file of ['tests/ci/check-scope.test.ts', 'tests/ci/scope-precision.test.ts', 'eslint.config.js', 'scripts/ios-simulator-smoke.py']) {
    assert.deepEqual(targetsFor([file]), ['reader-core'], file)
  }
})

test('reader-core also covers files its steps read or lint outside the reader tree', () => {
  for (const file of [
    'supabase/migrations/20261116000001_r13_3_account_schema_and_rls.sql',
    'supabase/migrations/20990101000000_future.sql',
    'docs/release/r06-staging-preflight.md',
    'studio/schemaTypes/challenge.ts',
    'studio/components/Example.tsx',
  ]) {
    assert.equal(runs('reader-core', [file]), true, file)
    assert.equal(runs('reader', [file]), false, `${file} should not run the browser lanes`)
  }
  for (const file of ['docs/testing/draft-pr-hosted-ci.md', 'supabase/config.toml', 'studio/README.md', 'android/app/build.gradle']) {
    assert.equal(runs('reader-core', [file]), false, file)
  }
})

test('reader is a subset of reader-core for every tracked path and a set of probes', () => {
  const probes = [...trackedFiles(), '.github/new.yml', 'src/new.ts', 'tests/new/x.spec.ts', 'scripts/new.mjs', 'unknown-root-file.txt']
  const violations = probes.filter(file => runs('reader', [file]) && !runs('reader-core', [file]))
  assert.deepEqual(violations, [])
})

test('mixed changes run every target that any file needs', () => {
  assert.deepEqual(targetsFor(['docs/readme.md', 'tests/ci/check-scope.test.ts']), ['reader-core'])
  assert.deepEqual(targetsFor(['.github/pull_request_template.md', 'src/App.tsx']), ['reader', 'reader-core', 'cms-adapter', 'collections-browser'])
  assert.deepEqual(targetsFor(['studio/schemaTypes/challenge.ts', '.github/workflows/native-ios.yml']), ['reader-core', 'studio'])
})

// ---------------------------------------------------------------------------------------------
// Read/import boundary scan
// ---------------------------------------------------------------------------------------------

const READ_CONTEXT = /\b(?:read\w*|resolve|join|existsSync|statSync|new URL|readdir\w*|createReadStream|import)\s*\(|\bfrom\s+['"]/
const LITERAL = /(['"`])((?:\.{1,2}\/)*[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@*-]+)*\/?)\1/g

/** Job target that runs a reader-side file: CI code and Node unit tests run in reader-core. */
function runnerTarget(file: string): 'reader' | 'reader-core' {
  return /^(?:tests|scripts)\/ci\//.test(file) || /\.test\.[cm]?[jt]sx?$/.test(file) ? 'reader-core' : 'reader'
}

/**
 * Finds tracked paths that reader-side code reads or imports but whose change would not run the
 * job that executes the reading code. Resolves each literal relative to the reading file and to
 * the repository root; a directory literal expands to every tracked file inside it.
 */
function findScopeGaps(
  tracked: string[],
  readSource: (file: string) => string,
  evaluate: (target: string, file: string) => boolean,
): Array<{ path: string; from: string; target: string }> {
  const trackedSet = new Set(tracked)
  const resolveLiteral = (file: string, literal: string): string[] => {
    const found: string[] = []
    for (const base of [dirname(file), '.']) {
      const candidate = normalize(join(base, literal)).replace(/\\/g, '/').replace(/\/$/, '')
      if (candidate.startsWith('..') || candidate === '.') continue
      if (trackedSet.has(candidate)) found.push(candidate)
      else found.push(...tracked.filter(path => path.startsWith(`${candidate}/`)))
      for (const extension of ['.ts', '.tsx', '.mjs', '.js']) {
        if (trackedSet.has(candidate + extension)) found.push(candidate + extension)
      }
    }
    return found
  }

  const gaps: Array<{ path: string; from: string; target: string }> = []
  for (const file of tracked.filter(path => /^(?:src|tests|scripts)\//.test(path) && /\.[cm]?[jt]sx?$/.test(path))) {
    const target = runnerTarget(file)
    for (const line of readSource(file).split('\n')) {
      if (!READ_CONTEXT.test(line)) continue
      for (const match of line.matchAll(LITERAL)) {
        const literal = match[2]
        if (!literal.includes('/') && !/\.\w+$/.test(literal)) continue
        for (const path of new Set(resolveLiteral(file, literal))) {
          if (!evaluate(target, path)) gaps.push({ path, from: file, target })
        }
      }
    }
  }
  return gaps
}

test('every repository path that reader-side code reads or imports is in its job scope', () => {
  const gaps = findScopeGaps(
    trackedFiles(),
    file => readFileSync(join(REPO_ROOT, file), 'utf8'),
    (target, file) => runs(target, [file]),
  )
  assert.deepEqual(gaps, [], 'Add the read path to TARGET_PATTERNS for the job that runs the reading code')
})

test('boundary scan catches a new dependency on a formerly excluded path', () => {
  const tracked = [
    'docs/testing/new-evidence.md',
    'supabase/migrations/2099_new.sql',
    'studio/schemaTypes/new.ts',
    'tests/newSuite/thing.spec.ts',
    'tests/newSuite/model.test.ts',
    'tests/ci/new-policy.test.ts',
    'tests/newSuite/fixture.json',
  ]
  const sources: Record<string, string> = {
    'tests/newSuite/thing.spec.ts': [
      "const evidence = readFileSync('docs/testing/new-evidence.md', 'utf8')",
      "import { schema } from '../../studio/schemaTypes/new.ts'",
      "const fixture = JSON.parse(readFileSync(join(here, 'fixture.json'), 'utf8'))",
    ].join('\n'),
    'tests/newSuite/model.test.ts': "const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations'), 'utf8')",
    'tests/ci/new-policy.test.ts': "const fixtures = ['docs/testing/new-evidence.md'] // input data only, not a read",
  }
  const gaps = findScopeGaps(tracked, file => sources[file] ?? '', (target, file) => runs(target, [file]))
  // The browser spec's new docs and Studio reads are gaps. The Node unit test's migration read is
  // covered by reader-core; the spec's relative fixture is in the reader tree; a path that only
  // appears as data (no read context) is not a read.
  assert.deepEqual(gaps.map(gap => `${gap.from} -> ${gap.path} (${gap.target})`).sort(), [
    'tests/newSuite/thing.spec.ts -> docs/testing/new-evidence.md (reader)',
    'tests/newSuite/thing.spec.ts -> studio/schemaTypes/new.ts (reader)',
  ])

  // The same Node unit test reading a docs file is a reader-core gap.
  const unitGaps = findScopeGaps(
    tracked,
    file => file === 'tests/newSuite/model.test.ts' ? "readFileSync('docs/testing/new-evidence.md', 'utf8')" : '',
    (target, file) => runs(target, [file]),
  )
  assert.deepEqual(unitGaps, [{ path: 'docs/testing/new-evidence.md', from: 'tests/newSuite/model.test.ts', target: 'reader-core' }])
})

// ---------------------------------------------------------------------------------------------
// Fail-safe Git comparison (real temporary repositories)
// ---------------------------------------------------------------------------------------------

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'brisk-current-scope-'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.email=ci@example.invalid', '-c', 'user.name=ci', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  write('docs/readme.md', 'base\n')
  write('src/app.ts', 'export const a = 1\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'base')
  return { dir, git, write, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

test('local comparison lists modified, added, deleted and renamed paths (both names)', () => {
  const repo = makeRepo()
  try {
    repo.git('checkout', '-q', '-b', 'feature')
    repo.write('docs/readme.md', 'changed\n')
    repo.write('docs/new.md', 'new\n')
    repo.git('mv', 'src/app.ts', 'src/renamed.ts')
    repo.git('add', '-A')
    repo.git('commit', '-q', '-m', 'feature')
    assert.deepEqual(getChangedFilesFromGit('main', repo.dir)?.sort(), ['docs/new.md', 'docs/readme.md', 'src/app.ts', 'src/renamed.ts'])
  } finally {
    repo.cleanup()
  }
})

test('symlinks and submodules in the comparison fail safe to full execution', () => {
  const repo = makeRepo()
  try {
    repo.git('checkout', '-q', '-b', 'symlink')
    symlinkSync('../src/app.ts', join(repo.dir, 'docs/link.md'))
    repo.git('add', '-A')
    repo.git('commit', '-q', '-m', 'symlink')
    assert.throws(() => changedPaths(repo.dir, 'main', 'HEAD'), /Non-regular file/)
    assert.equal(getChangedFilesFromGit('main', repo.dir), null)
    assert.equal(evaluateScope('reader', getChangedFilesFromGit('main', repo.dir), 'pull_request').shouldRun, true)

    repo.git('checkout', '-q', 'main')
    repo.git('checkout', '-q', '-b', 'submodule')
    const sha = repo.git('rev-parse', 'HEAD')
    repo.git('update-index', '--add', '--cacheinfo', `160000,${sha},docs/vendor`)
    repo.git('commit', '-q', '-m', 'gitlink')
    assert.equal(getChangedFilesFromGit('main', repo.dir), null)
  } finally {
    repo.cleanup()
  }
})

test('missing base, unrelated history and empty diffs never skip', () => {
  const repo = makeRepo()
  try {
    assert.equal(getChangedFilesFromGit('no-such-branch', repo.dir), null)

    repo.git('checkout', '-q', '--orphan', 'unrelated')
    repo.git('rm', '-rq', '--cached', '.')
    repo.write('docs/other.md', 'x\n')
    repo.git('add', 'docs/other.md')
    repo.git('commit', '-q', '-m', 'unrelated root')
    assert.equal(getChangedFilesFromGit('main', repo.dir), null)

    repo.git('checkout', '-q', '-f', 'main')
    repo.git('checkout', '-q', '-b', 'empty')
    assert.deepEqual(getChangedFilesFromGit('main', repo.dir), [])
    for (const target of ALL_TARGETS) {
      assert.equal(evaluateScope(target, getChangedFilesFromGit('main', repo.dir), 'pull_request').shouldRun, true, target)
    }
  } finally {
    repo.cleanup()
  }
})

function prFixture(changes: (repo: ReturnType<typeof makeRepo>) => void) {
  const repo = makeRepo()
  repo.git('checkout', '-q', '-b', 'pr')
  changes(repo)
  repo.git('add', '-A')
  repo.git('commit', '-q', '-m', 'pr change')
  const head = repo.git('rev-parse', 'HEAD')
  repo.git('checkout', '-q', 'main')
  repo.write('docs/main-only.md', 'main moved\n')
  repo.git('add', '-A')
  repo.git('commit', '-q', '-m', 'main moved')
  const base = repo.git('rev-parse', 'HEAD')
  repo.git('merge', '-q', '--no-ff', '--no-edit', head)
  const merge = repo.git('rev-parse', 'HEAD')
  const eventPath = join(repo.dir, '..', `${repo.dir.split('/').pop()}-event.json`)
  writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: base }, head: { sha: head } } }))
  return { ...repo, base, head, merge, eventPath, cleanupAll: () => { repo.cleanup(); rmSync(eventPath, { force: true }) } }
}

test('pull_request comparison uses the verified merge commit and the PR changes only', () => {
  const pr = prFixture(repo => repo.write('.github/pull_request_template.md', 'template\n'))
  try {
    const files = getPullRequestChangedFiles({ cwd: pr.dir, eventPath: pr.eventPath, sha: pr.merge })
    assert.deepEqual(files, ['.github/pull_request_template.md'])
    assert.deepEqual(targetsFor(files ?? []), [])
  } finally {
    pr.cleanupAll()
  }
})

test('pull_request comparison fails safe on mismatched checkout, event or history', () => {
  const pr = prFixture(repo => repo.write('docs/pr.md', 'pr\n'))
  try {
    const check = (overrides: { sha?: string; eventPath?: string }) =>
      getPullRequestChangedFiles({ cwd: pr.dir, eventPath: pr.eventPath, sha: pr.merge, ...overrides })

    // HEAD must be exactly the event SHA.
    assert.equal(check({ sha: pr.head }), null)
    // The event SHA must be the merge commit of base and head.
    pr.git('checkout', '-q', pr.head)
    assert.equal(check({ sha: pr.head }), null)
    pr.git('checkout', '-q', pr.merge)
    assert.deepEqual(check({}), ['docs/pr.md'])

    for (const payload of ['{}', 'not json', JSON.stringify({ pull_request: { base: { sha: 'x' }, head: { sha: pr.head } } })]) {
      writeFileSync(pr.eventPath, payload)
      assert.equal(check({}), null, payload)
    }
    assert.equal(check({ eventPath: join(pr.dir, 'missing.json') }), null)
  } finally {
    pr.cleanupAll()
  }
})

test('pull_request comparison fails safe in a shallow checkout', () => {
  const pr = prFixture(repo => repo.write('docs/pr.md', 'pr\n'))
  const shallow = mkdtempSync(join(tmpdir(), 'brisk-current-shallow-'))
  try {
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${pr.dir}`, shallow])
    assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: shallow, encoding: 'utf8' }).trim(), pr.merge)
    assert.equal(getPullRequestChangedFiles({ cwd: shallow, eventPath: pr.eventPath, sha: pr.merge }), null)
  } finally {
    pr.cleanupAll()
    rmSync(shallow, { recursive: true, force: true })
  }
})

test('resolveChangedFiles: merge_group never diffs; Actions pull_request needs the event payload', () => {
  const args = (eventName: string, files: string[] | null = null) => ({ target: 'reader', eventName, baseRef: 'main', files })
  assert.equal(resolveChangedFiles(args('merge_group', ['docs/a.md']), {}), null)
  assert.deepEqual(resolveChangedFiles(args('pull_request', ['docs/a.md']), {}), ['docs/a.md'])
  assert.equal(resolveChangedFiles(args('pull_request'), { GITHUB_ACTIONS: 'true' }), null)
  assert.equal(resolveChangedFiles(args('pull_request'), { GITHUB_ACTIONS: 'true', GITHUB_SHA: 'a'.repeat(40) }), null)
})

function cliDecisions(pr: ReturnType<typeof prFixture>, targets: string[]) {
  pr.git('checkout', '-q', pr.merge)
  const decisions: Record<string, boolean> = {}
  for (const target of targets) {
    const output = join(pr.dir, '..', `${pr.dir.split('/').pop()}-${target}.out`)
    const result = spawnSync(process.execPath, [SCRIPT, '--target', target], {
      cwd: pr.dir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH ?? '',
        GITHUB_ACTIONS: 'true',
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: pr.eventPath,
        GITHUB_SHA: pr.merge,
        GITHUB_OUTPUT: output,
      },
    })
    assert.equal(result.status, 0, result.stderr)
    const line = readFileSync(output, 'utf8')
    rmSync(output, { force: true })
    assert.match(line, /^should_run=(?:true|false)\n$/)
    decisions[target] = line === 'should_run=true\n'
  }
  return decisions
}

test('real PR comparisons: unknown file, root TypeScript and docs TypeScript fail safe; known prose skips', () => {
  const cases: Array<{ name: string; change: (repo: ReturnType<typeof makeRepo>) => void; expected: string[] }> = [
    { name: 'unclassified regular file', change: repo => repo.write('tools/config.yaml', 'a: 1\n'), expected: ALL_TARGETS },
    { name: 'root TypeScript', change: repo => repo.write('new-root-tool.ts', 'export const x = 1\n'), expected: ALL_TARGETS },
    { name: 'TypeScript in docs/', change: repo => repo.write('docs/example.ts', 'export const x = 1\n'), expected: ['reader-core'] },
    { name: 'docs prose', change: repo => repo.write('docs/guide.md', 'prose\n'), expected: [] },
    { name: 'native Android only', change: repo => repo.write('android/app/build.gradle', 'x\n'), expected: [] },
    { name: 'mixed prose and source', change: repo => { repo.write('docs/guide.md', 'prose\n'); repo.write('src/feature.ts', 'export {}\n') }, expected: ['reader', 'reader-core', 'cms-adapter', 'collections-browser'] },
  ]
  for (const { name, change, expected } of cases) {
    const pr = prFixture(change)
    try {
      const decisions = cliDecisions(pr, ALL_TARGETS)
      assert.deepEqual(ALL_TARGETS.filter(target => decisions[target]), expected, name)
    } finally {
      pr.cleanupAll()
    }
  }
})

test('CLI in an Actions-like pull_request writes the scoped decision for each target', () => {
  const pr = prFixture(repo => repo.write('tests/ci/new-policy.test.ts', 'export {}\n'))
  try {
    pr.git('checkout', '-q', pr.merge)
    const decide = (target: string) => {
      const output = join(pr.dir, '..', `${pr.dir.split('/').pop()}-${target}.out`)
      const result = spawnSync(process.execPath, [SCRIPT, '--target', target], {
        cwd: pr.dir,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH ?? '',
          GITHUB_ACTIONS: 'true',
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_EVENT_PATH: pr.eventPath,
          GITHUB_SHA: pr.merge,
          GITHUB_OUTPUT: output,
        },
      })
      assert.equal(result.status, 0, result.stderr)
      const decision = readFileSync(output, 'utf8')
      rmSync(output, { force: true })
      return decision
    }
    assert.equal(decide('reader-core'), 'should_run=true\n')
    assert.equal(decide('reader'), 'should_run=false\n')
    assert.equal(decide('studio'), 'should_run=false\n')
  } finally {
    pr.cleanupAll()
  }
})
