import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Universal inputs that trigger every scoped CI job: the workflow that defines these jobs,
 * the scope classifier and CI helpers, root dependency manifests and the pinned Node toolchain.
 *
 * Brisk Current (#427): `.github/` is no longer universal as a whole. Each tracked `.github`
 * path is classified in GITHUB_PATHS below, and any other `.github` path is unknown and runs
 * every target.
 */
export const UNIVERSAL_PATTERNS = [
  /^\.github\/workflows\/ci\.yml$/,
  /^package\.json$/,
  /^package-lock\.json$/,
  /^scripts\/ci\//,
  /^\.nvmrc$/, // Pinned Node toolchain for every web CI job and the R06 release build
];

/**
 * Audited classification of every tracked `.github` path other than ci.yml (which is universal).
 * The value lists the targets the file is an input to. An empty list means no CI job reads or
 * executes the file. Paths missing from this map are unknown and run every target.
 */
export const GITHUB_PATHS = {
  // Read by the CI policy tests in tests/ci (run in reader-core).
  '.github/workflows/native-android.yml': ['reader-core'],
  '.github/workflows/native-ios.yml': ['reader-core'],
  '.github/workflows/native-ios-runner-comparison.yml': ['reader-core'],
  // Defines the collections browser job and is read by the CI policy tests.
  '.github/workflows/collections-browser.yml': ['reader-core', 'collections-browser'],
  // Prose and repository-service configuration: no CI job reads or executes them.
  '.github/pull_request_template.md': [],
  '.github/copilot-instructions.md': [],
  '.github/dependabot.yml': [],
};

// Browser-lane reader inputs: everything the reader build, browser suites and smoke runner read.
const READER_PATTERNS = [
  /^src\//,
  /^public\//,
  /^index\.html$/,
  /^vite\.config\.ts$/,
  /^tsconfig.*\.json$/,
  /^tailwind\.config\.js$/,
  /^postcss\.config\.js$/,
  /^components\.json$/,
  /^capacitor\.config\.ts$/,
  /^wrangler.*\.jsonc$/,
  /^playwright.*\.config\.ts$/,
  /^scripts\/(?!ios-simulator-smoke\.py$|ci\/).*/,
  /^tests\/(?!ci\/|studioAuthoring\/)/, // Reader suites outside CI-policy and Studio-only tests.
];

/**
 * Files `npm run lint` (`eslint .`) lints: every JS/TS module outside the ignored build outputs
 * (`dist`, `studio/dist`), including root files and files under docs/ or studio/.
 */
export const LINTED_FILE = /^(?!(?:studio\/)?dist\/).*\.(?:[cm]?[jt]sx?)$/;

/**
 * Paths positively classified as inputs to no Linux target, beyond lint (linted modules among
 * them still select reader-core through LINTED_FILE). Every other path that matches no target
 * pattern is unknown and runs every target.
 */
export const KNOWN_UNRELATED_PATTERNS = [
  /^docs\//, // Prose, plans and prototypes (exceptions read by tests are in reader-core)
  /^[^/]+\.md$/, // Root prose (README.md, handoff notes)
  /^\.gitignore$/,
  /^\.gitattributes$/,
  /^android\//, // Native Android project, verified by native-android.yml
  /^ios\//, // Native iOS project, verified by native-ios.yml
  /^supabase\//, // Local Supabase config (migrations are read by reader-core tests)
];

/**
 * Pattern definitions per target subsystem.
 *
 * - `reader`: the parallel reader browser lanes (R06 shell shards, smoke).
 * - `reader-core`: lint, build, unit, hermetic and CI policy tests. A superset of `reader`, plus
 *   everything those jobs lint or read outside the reader tree (tests/scope-boundaries.test.ts
 *   keeps the read list aligned with the code).
 */
export const TARGET_PATTERNS = {
  reader: [
    ...UNIVERSAL_PATTERNS,
    ...READER_PATTERNS,
  ],
  'reader-core': [
    ...UNIVERSAL_PATTERNS,
    ...READER_PATTERNS,
    /^tests\/ci\//,
    /^scripts\/ios-simulator-smoke\.py$/, // Read by tests/ci/native-trigger-parity.test.ts
    /^eslint\.config\.js$/,
    // `npm run lint` is `eslint .`: every JS/TS module in the repository, wherever it lives.
    LINTED_FILE,
    // Read by the hermetic tests/accountDatabase/*Static.test.ts suites.
    /^supabase\/migrations\//,
    // Read by tests/ci/ci-coverage-repair.test.ts (pinned Node version).
    /^docs\/release\/r06-staging-preflight\.md$/,
  ],
  studio: [
    ...UNIVERSAL_PATTERNS,
    /^studio\//,
    /^tests\/studioAuthoring\//,
    /^src\/gateway\/fixtures\//,
    // studio/tests/readinessGatewayParity.test.ts runs gateway month validation against Studio readiness.
    /^src\/gateway\/[^/]+\.ts$/,
  ],
  'cms-adapter': [
    ...UNIVERSAL_PATTERNS,
    /^src\//,
    /^tests\/sanity\//,
    /^tests\/participation\//,
    /^tests\/performance\//,
    /^scripts\/(?!ios-simulator-smoke\.py).*/,
  ],
  'release-gateway': [
    ...UNIVERSAL_PATTERNS,
    /^src\/gateway\//,
    // Gateway tests import the reader providers, Sanity mappers and fixture scripts.
    // tests/ci/gateway-scope-imports.test.ts keeps this list aligned with their import graph.
    /^src\/cms\/reader\//,
    /^src\/cms\/sanity\//,
    /^scripts\/(?:r08a-monthly-fixtures|staging-fixtures|verify-staging-acceptance)\.ts$/,
    /^src\/lib\/libraryMonthSearch\.ts$/,
    /^src\/types\//,
    /^src\/utils\//,
    /^tests\/gateway\//,
    // The roster-parity gateway test imports the shared trusted-month fixtures.
    /^tests\/accountVerification\/fixtures\.ts$/,
    /^wrangler.*\.jsonc$/,
  ],
  'collections-browser': [
    ...UNIVERSAL_PATTERNS,
    /^src\//,
    /^tests\/savedScripture\//,
    /^tests\/notebook\//,
    /^tests\/cardViewer\//,
    /^tests\/announcements\//,
    /^scripts\/testing\//,
    /^playwright.*\.config\.ts$/,
  ],
};

/**
 * Normalizes file paths for matching (standardizes forward slashes, strips leading './').
 */
export function normalizePath(filePath) {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

/**
 * Matches a list of file paths against regex patterns.
 * Returns true if at least one file matches any pattern.
 */
export function matchesPatterns(files, patterns) {
  for (const file of files) {
    const normalized = normalizePath(file);
    if (!normalized) continue;
    for (const pattern of patterns) {
      if (pattern.test(normalized)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Computes concurrency group name matching workflow configuration:
 * group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}
 */
export function getConcurrencyGroup(workflowName, prNumber, ref) {
  const qualifier = prNumber !== undefined && prNumber !== null && String(prNumber).trim() !== ''
    ? String(prNumber).trim()
    : ref;
  return `${workflowName}-${qualifier}`;
}

/**
 * Determines whether in-progress runs should be canceled matching:
 * cancel-in-progress: ${{ github.event_name == 'pull_request' }}
 */
export function shouldCancelInProgress(eventName) {
  return eventName === 'pull_request';
}

/**
 * Evaluates whether a target subsystem should run given an event and list of changed files.
 *
 * @param {string} target - Name of the target ('reader', 'reader-core', 'studio', etc.)
 * @param {string[]|null|undefined} changedFiles - List of repository-relative changed file paths
 * @param {string} eventName - 'push', 'pull_request', 'workflow_dispatch', etc.
 * @returns {{ shouldRun: boolean, reason: string }}
 */
export function evaluateScope(target, changedFiles, eventName = 'pull_request') {
  if (eventName === 'merge_group') {
    return { shouldRun: true, reason: 'Merge queue integration commits require full verification.' };
  }
  if (eventName === 'push') {
    return { shouldRun: true, reason: 'Pushes to main branch require full verification.' };
  }
  if (eventName === 'workflow_dispatch') {
    return { shouldRun: true, reason: 'Manual workflow dispatch requires full execution.' };
  }
  if (eventName !== 'pull_request') {
    return { shouldRun: true, reason: `Unrecognized event "${eventName}"; defaulting to execution.` };
  }

  const patterns = TARGET_PATTERNS[target];
  if (!patterns) {
    return { shouldRun: true, reason: `Unknown target "${target}"; defaulting to execution.` };
  }

  if (changedFiles === null || changedFiles === undefined || !Array.isArray(changedFiles)) {
    return { shouldRun: true, reason: 'Changed files could not be determined; safe default to execution.' };
  }

  // An empty comparison cannot prove anything was unrelated; verify fully.
  const normalizedFiles = changedFiles.map(file => normalizePath(String(file))).filter(Boolean);
  if (normalizedFiles.length === 0) {
    return { shouldRun: true, reason: 'Comparison found no changed files; safe default to execution.' };
  }

  // A path must be positively classified to be skipped. An unknown path runs every target.
  for (const normalized of normalizedFiles) {
    if (normalized.startsWith('.github/')) continue; // classified by GITHUB_PATHS below
    if (!isClassifiedPath(normalized)) {
      return { shouldRun: true, reason: `Unclassified path changed: ${normalized}` };
    }
  }

  // Check universal inputs and .github classification first
  for (const normalized of normalizedFiles) {
    for (const pattern of UNIVERSAL_PATTERNS) {
      if (pattern.test(normalized)) {
        return {
          shouldRun: true,
          reason: `Universal dependency or configuration changed: ${normalized}`,
        };
      }
    }
    if (normalized.startsWith('.github/')) {
      if (!Object.hasOwn(GITHUB_PATHS, normalized)) {
        return { shouldRun: true, reason: `Unclassified .github path changed: ${normalized}` };
      }
      if (GITHUB_PATHS[normalized].includes(target)) {
        return { shouldRun: true, reason: `Target-relevant workflow or repository file changed: ${normalized}` };
      }
    }
  }

  // Check target-specific patterns
  for (const normalized of normalizedFiles) {
    if (normalized.startsWith('.github/')) continue;
    for (const pattern of patterns) {
      if (pattern.test(normalized)) {
        return {
          shouldRun: true,
          reason: `Target-relevant file changed: ${normalized}`,
        };
      }
    }
  }

  return {
    shouldRun: false,
    reason: `No files matching target "${target}" were modified among ${normalizedFiles.length} changed files.`,
  };
}

/**
 * Whether a non-.github path is positively classified: it is a universal input, matches some
 * target's own patterns, or is listed as known unrelated. Lint coverage alone does not classify
 * a path, so a new root module or a module in a new directory runs every target.
 */
export function isClassifiedPath(filePath) {
  if (KNOWN_UNRELATED_PATTERNS.some(pattern => pattern.test(filePath))) return true;
  return Object.values(TARGET_PATTERNS).some(patterns =>
    patterns.some(pattern => pattern !== LINTED_FILE && pattern.test(filePath)));
}

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const REGULAR_MODE = '(?:000000|100644|100755)';
const RAW_HEADER = new RegExp(`^:${REGULAR_MODE} ${REGULAR_MODE} [0-9a-f]+ [0-9a-f]+ ([ADM])$`);

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/**
 * Lists the paths changed between two commits.
 *
 * Renames are reported as a deletion plus an addition so both names are classified. Symlinks,
 * submodules, type changes, unusual statuses and unsafe path segments throw, so callers fail safe
 * to full execution.
 */
export function changedPaths(cwd, from, to) {
  const fields = git(cwd, 'diff', '--no-ext-diff', '--no-renames', '--ignore-submodules=none', '--raw', '-z', from, to, '--').split('\0');
  if (fields.pop() !== '' || fields.length % 2 !== 0) throw new Error('Malformed Git diff output');

  const paths = [];
  for (let index = 0; index < fields.length; index += 2) {
    const [header, filePath] = [fields[index], fields[index + 1]];
    if (!RAW_HEADER.test(header)) throw new Error(`Non-regular file or unrecognized status: ${header}`);
    if (/[\x00-\x1f\x7f]/.test(filePath) || filePath.split('/').some(part => part === '' || part === '.' || part === '..')) {
      throw new Error('Unsafe changed path');
    }
    paths.push(filePath);
  }
  return paths;
}

/**
 * Retrieves changed files for a pull request from the event payload, verifying the checkout.
 *
 * Requirements (any failure returns null, which runs every target):
 * - a full (non-shallow) checkout whose HEAD is exactly the event SHA;
 * - that SHA is GitHub's merge commit whose parents are the event base and head SHAs;
 * - exactly one merge base between base and head.
 * The result is the union of the PR's own changes (merge base → head) and what the merge
 * changes on top of base (base → merge commit).
 */
export function getPullRequestChangedFiles({ cwd = process.cwd(), eventPath, sha } = {}) {
  try {
    const event = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
    const base = event?.pull_request?.base?.sha;
    const head = event?.pull_request?.head?.sha;
    if (![base, head, sha].every(value => typeof value === 'string' && SHA_PATTERN.test(value))) return null;
    if (git(cwd, 'rev-parse', '--is-shallow-repository').trim() !== 'false') return null;
    if (git(cwd, 'rev-parse', 'HEAD').trim() !== sha) return null;
    if (git(cwd, 'show', '-s', '--format=%P', sha).trim() !== `${base} ${head}`) return null;
    const mergeBases = git(cwd, 'merge-base', '--all', base, head).trim().split('\n');
    if (mergeBases.length !== 1 || !SHA_PATTERN.test(mergeBases[0])) return null;
    return [...new Set([...changedPaths(cwd, mergeBases[0], head), ...changedPaths(cwd, base, sha)])];
  } catch {
    return null;
  }
}

/**
 * Retrieves changed files via git diff against a base ref (local runs without an event payload).
 *
 * Safety requirement: Must never fall back to HEAD~1 or guess single-commit deltas,
 * as that would overlook earlier commits on a multi-commit PR branch.
 * If the merge base cannot be resolved against baseRef candidates, or the diff contains
 * non-regular files, returns null so evaluateScope fails safely open (shouldRun: true).
 */
export function getChangedFilesFromGit(baseRef = 'main', cwd = process.cwd()) {
  for (const ref of [`origin/${baseRef}`, baseRef]) {
    let mergeBase;
    try {
      mergeBase = git(cwd, 'merge-base', ref, 'HEAD').trim();
    } catch {
      continue; // Try next ref candidate
    }
    if (!SHA_PATTERN.test(mergeBase)) continue;
    try {
      return changedPaths(cwd, mergeBase, 'HEAD');
    } catch {
      return null;
    }
  }

  // When baseRef cannot be resolved, return null to force conservative execution
  return null;
}

/**
 * Parses CLI arguments.
 */
export function parseArgs(argv) {
  const args = {
    target: '',
    eventName: process.env.GITHUB_EVENT_NAME || 'pull_request',
    baseRef: process.env.GITHUB_BASE_REF || 'main',
    files: null,
  };

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--target' && i + 1 < argv.length) {
      args.target = argv[++i];
    } else if (arg === '--event' && i + 1 < argv.length) {
      args.eventName = argv[++i];
    } else if (arg === '--base-ref' && i + 1 < argv.length) {
      args.baseRef = argv[++i];
    } else if (arg === '--files' && i + 1 < argv.length) {
      args.files = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    }
  }

  return args;
}

/**
 * Chooses how changed files are determined for this invocation.
 * - merge_group: never diff; the integrated queue candidate always verifies fully.
 * - explicit --files: used as given (tests and local checks).
 * - pull_request inside GitHub Actions: the verified event comparison only.
 * - otherwise (local): merge base against the base ref.
 */
export function resolveChangedFiles(args, env = process.env, cwd = process.cwd()) {
  if (args.eventName === 'merge_group') return null;
  if (args.files !== null) return args.files;
  if (args.eventName === 'pull_request' && env.GITHUB_ACTIONS === 'true') {
    if (!env.GITHUB_EVENT_PATH || !env.GITHUB_SHA) return null;
    return getPullRequestChangedFiles({ cwd, eventPath: env.GITHUB_EVENT_PATH, sha: env.GITHUB_SHA });
  }
  return getChangedFilesFromGit(args.baseRef, cwd);
}

/**
 * Main CLI execution.
 */
export function runCli(argv = process.argv, env = process.env) {
  const args = parseArgs(argv);
  if (!args.target) {
    console.error('Error: --target <name> argument is required.');
    process.exit(1);
  }

  const changedFiles = resolveChangedFiles(args, env);
  const { shouldRun, reason } = evaluateScope(args.target, changedFiles, args.eventName);

  console.log(`[ci-scope] Target: "${args.target}"`);
  console.log(`[ci-scope] Event: "${args.eventName}"`);
  if (changedFiles) {
    console.log(`[ci-scope] Changed files evaluated: ${changedFiles.length}`);
    if (changedFiles.length > 0 && changedFiles.length <= 15) {
      changedFiles.forEach(f => console.log(`  - ${f}`));
    } else if (changedFiles.length > 15) {
      changedFiles.slice(0, 10).forEach(f => console.log(`  - ${f}`));
      console.log(`  ... and ${changedFiles.length - 10} more`);
    }
  } else {
    console.log('[ci-scope] Changed files could not be queried via git.');
  }
  console.log(`[ci-scope] Result: should_run=${shouldRun}`);
  console.log(`[ci-scope] Reason: ${reason}`);

  if (env.GITHUB_OUTPUT) {
    fs.appendFileSync(env.GITHUB_OUTPUT, `should_run=${shouldRun}\n`);
  }

  return shouldRun;
}

// Run CLI directly when invoked as a script
const isMainModule = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  runCli();
}
