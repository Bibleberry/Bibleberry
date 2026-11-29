import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const sha = /^[0-9a-f]{40}$/
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const nativeSource = /^src\/(?:(?:App|main)\.tsx$|(?:native|deepLinkIngress|participation|shelfPersistence|readerProfile|readerShell|appIntegration)\/)/
const nativeStorage = new Set([
  'src/components/announcements/announcementPreferencesStorage.ts',
  'src/components/month/monthIntroStorage.ts',
])
const nativeReference = /@capacitor\b|\b(?:Capacitor(?:App|Preferences)?|cordova|WKWebView|messageHandlers)\b|(?:^|[/'"])(?:native|deepLinkIngress|participation|shelfPersistence|readerProfile)\//im
const webSource = /^src\/.*\.(?:[cm]?[jt]sx?|css)$/
const sourceConfig = /\/(?:config\/|[^/]+\.config\.)/
const staticAsset = /\.(?:avif|gif|ico|jpe?g|png|svg|webp|woff2?|ttf|otf|pdf|mp3|mp4|webm|vtt)$/i
const unrelatedFolder = /^(?:android|docs|studio|supabase)\//
const runtimeTest = /^tests\/(?:ci\/|.*(?:ios|native|simulator|capacitor|lifecycle|deepLink|preferences|participation|shelfPersistence|readerProfile))/i
// Non-iOS tooling: no iOS job reads it. The iOS build runs only `npm ci`, `tsc -b` over
// `src` and `vite.config.ts`, `vite build`, `cap sync` and scripts/ci/build-ios-simulator.sh.
const unrelatedTooling = /^scripts\/(?:accountDatabase|accountSupabase|accountVerification|performance|release|releaseAudit|testing)\//
const unrelatedFiles = new Set([
  '.github/copilot-instructions.md',
  '.github/pull_request_template.md',
  '.github/dependabot.yml',
  '.github/workflows/ci.yml',
  '.github/workflows/collections-browser.yml',
  '.github/workflows/merge-queue-batch.yml',
  '.github/workflows/pr-assignment-identity.yml',
  'scripts/ci/check-scope.mjs',
  'scripts/ci/merge-queue-batch.ts',
  'scripts/ci/merge-queue-batch-lib.ts',
  'scripts/performance-baseline.ts',
  'scripts/r08a-monthly-fixtures.ts',
  'scripts/run-smoke-suite.ts',
  'scripts/staging-fixtures.ts',
  'scripts/verify-staging-acceptance.ts',
  // Linux-only CI policy tests that do not read any iOS workflow or harness.
  'tests/ci/check-scope.test.ts',
  'tests/ci/ci-coverage-repair.test.ts',
  'tests/ci/collections-browser-coverage.test.ts',
  'tests/ci/hermetic-regressions.test.ts',
  'tests/ci/merge-queue-batch.test.ts',
  'tests/ci/merge-queue-config.test.ts',
  'tests/ci/reader-shell-ci.test.ts',
  'tests/ci/reader-shell-playwright-ci.test.ts',
  'tests/ci/smokePreviewLifecycle.test.ts',
  'tests/ci/static-asset-headers.test.ts',
  '.github/workflows/native-android.yml',
  'README.md',
  'info.md',
  'INTERACTIVE_CHALLENGE_LAB_HANDOFF.md',
  'eslint.config.js',
  'playwright.config.ts',
  'wrangler.jsonc',
  'wrangler.staging.jsonc',
  'components.json',
])

function git(cwd, ...args) {
  return utf8.decode(execFileSync('git', args, {
    cwd,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }))
}

function changedPaths(cwd, before, after) {
  // Treat a rename as a deletion and addition so both names are classified.
  const fields = git(cwd, 'diff', '--no-ext-diff', '--no-renames', '--ignore-submodules=none', '--raw', '-z', before, after, '--').split('\0')
  if (fields.pop() !== '' || fields.length % 2 !== 0) throw new Error('Malformed Git diff')

  const changes = []
  for (let i = 0; i < fields.length; i += 2) {
    const [header, path] = [fields[i], fields[i + 1]]
    // Non-regular files (including symlinks) may change what a build input resolves to.
    const change = /^:(?:000000|100644|100755) (?:000000|100644|100755) [0-9a-f]+ [0-9a-f]+ ([ADM])$/.exec(header)
    if (!change || /[\x00-\x1f\x7f]/.test(path)
        || path.split('/').some(part => part === '' || part === '.' || part === '..')) {
      throw new Error('Unrecognized changed path or status')
    }
    changes.push({ status: change[1], path, before, after })
  }
  return changes
}

const zeroSha = /^0{40}$/

function classifyChanges(cwd, changes) {
  let scope = 'none'
  for (const { status, path, before, after } of changes) {
    if (unrelatedFolder.test(path) || unrelatedTooling.test(path) || unrelatedFiles.has(path)
        || (path.startsWith('tests/') && !runtimeTest.test(path))) continue
    if (nativeSource.test(path) || nativeStorage.has(path)) {
      return { scope: 'runtime', reason: 'Native integration source changed' }
    }

    if (webSource.test(path) && !sourceConfig.test(path)) {
      // Inspect both versions to catch a new native bridge and the removal of an existing one.
      if ((status !== 'A' && nativeReference.test(git(cwd, 'cat-file', 'blob', `${before}:${path}`)))
        || (status !== 'D' && nativeReference.test(git(cwd, 'cat-file', 'blob', `${after}:${path}`)))) {
        return { scope: 'runtime', reason: 'Changed web source references native integration' }
      }
    } else if (!/^(?:src|public)\//.test(path) || !staticAsset.test(path)) {
      // Native projects, CI, packaging inputs and unfamiliar paths all require runtime.
      return { scope: 'runtime', reason: 'Native, packaging, CI, or unclassified input changed' }
    }
    scope = 'build'
  }
  return { scope, reason: scope === 'build' ? 'Web bundle inputs changed' : 'Only unrelated paths changed' }
}

function verifiedCheckout(cwd, build) {
  return typeof build === 'string' && sha.test(build)
    && git(cwd, 'rev-parse', '--is-shallow-repository').trim() === 'false'
    && git(cwd, 'rev-parse', 'HEAD').trim() === build
}

function pullRequestScope({ base, head, build, cwd }) {
  try {
    if (![base, head].every(value => typeof value === 'string' && sha.test(value))
        || !verifiedCheckout(cwd, build)
        || git(cwd, 'show', '-s', '--format=%P', build).trim() !== `${base} ${head}`) {
      throw new Error('Cannot verify the PR merge commit against the event')
    }
    const mergeBase = git(cwd, 'merge-base', '--all', base, head).trim()
    if (!sha.test(mergeBase)) throw new Error('Expected one comparison merge base')

    const changes = [
      ...changedPaths(cwd, mergeBase, head),
      ...changedPaths(cwd, base, build),
    ]
    if (!changes.length) throw new Error('PR diff is empty')
    return classifyChanges(cwd, changes)
  } catch {
    return { scope: 'runtime', reason: 'PR comparison could not be established' }
  }
}

// A push to main is classified by exactly what it added to main: the previous main
// commit must be a strict ancestor of the pushed commit (no force push, no new branch).
function pushScope({ before, build, forced, cwd }) {
  try {
    if (forced !== 'false' || typeof before !== 'string' || !sha.test(before) || zeroSha.test(before)
        || before === build || !verifiedCheckout(cwd, build)) {
      throw new Error('Cannot verify the push against the previous main commit')
    }
    // Throws unless `before` is an ancestor of the pushed commit.
    git(cwd, 'merge-base', '--is-ancestor', before, build)
    const changes = changedPaths(cwd, before, build)
    if (!changes.length) throw new Error('Push diff is empty')
    return classifyChanges(cwd, changes)
  } catch {
    return { scope: 'runtime', reason: 'Push comparison could not be established' }
  }
}

export function detectIosScope({ event, base, head, build, before, forced, cwd }) {
  switch (event) {
    case 'pull_request': return pullRequestScope({ base, head, build, cwd })
    case 'push': return pushScope({ before, build, forced, cwd })
    case 'schedule': return { scope: 'runtime', reason: 'Scheduled full acceptance of accepted main' }
    case 'workflow_dispatch': return { scope: 'runtime', reason: 'Manual full acceptance' }
    default: return { scope: 'runtime', reason: 'Unrecognized event; full acceptance required' }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { scope, reason } = detectIosScope({
    event: process.env.GITHUB_EVENT_NAME,
    base: process.env.PR_BASE_SHA,
    head: process.env.PR_HEAD_SHA,
    build: process.env.GITHUB_SHA,
    before: process.env.PUSH_BEFORE_SHA,
    forced: process.env.PUSH_FORCED,
  })
  console.log(`iOS scope: ${scope} (${reason})`)
  appendFileSync(process.env.GITHUB_OUTPUT, `scope=${scope}\nreason=${reason}\n`)
}
