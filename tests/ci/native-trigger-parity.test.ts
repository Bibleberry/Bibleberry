import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SHARED_WEB_BUNDLE_PATHS = [
  'capacitor.config.ts',
  'package.json',
  'package-lock.json',
  'src/**',
  'public/**',
  'index.html',
  'vite.config.*',
  'tsconfig*.json',
  'tailwind.config.js',
  'postcss.config.js',
] as const;

const ANDROID_ONLY_PATHS = [
  'android/**',
  '.github/workflows/native-android.yml',
] as const;

function readRepoFile(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

function extractBlock(content: string, headerPattern: RegExp): string {
  const lines = content.split(/\r?\n/);
  const startIndex = lines.findIndex((line) => headerPattern.test(line));
  assert.notEqual(startIndex, -1, `Expected to find block matching ${headerPattern}`);

  const headerIndent = lines[startIndex].match(/^(\s*)/)?.[1].length ?? 0;
  const collected = [lines[startIndex]];

  for (let i = startIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      collected.push(line);
      continue;
    }
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= headerIndent) {
      break;
    }
    collected.push(line);
  }

  return collected.join('\n');
}

function extractPathsList(eventBlock: string): string[] {
  const pathsBlock = extractBlock(eventBlock, /^ {4}paths:\s*$/);
  const paths: string[] = [];

  for (const line of pathsBlock.split(/\r?\n/).slice(1)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const match = trimmed.match(/^-\s+(.+)$/);
    assert.ok(match, `Unexpected line inside paths block: ${line}`);
    paths.push(match[1].replace(/^['"]|['"]$/g, ''));
  }

  return paths;
}

/**
 * Converts a GitHub Actions path-filter glob pattern (`*` single segment, `**` recursive)
 * into a RegExp for deterministic static verification.
 */
function globToRegExp(pattern: string): RegExp {
  let regex = '^';
  let i = 0;
  while (i < pattern.length) {
    const char = pattern[i];
    if (char === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        regex += '(?:.*/)?';
        i += 3;
      } else {
        regex += '.*';
        i += 2;
      }
      continue;
    }
    if (char === '*') {
      regex += '[^/]*';
      i += 1;
      continue;
    }
    if (char === '?') {
      regex += '[^/]';
      i += 1;
      continue;
    }
    regex += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    i += 1;
  }
  regex += '$';
  return new RegExp(regex);
}

function matchesAnyPathFilter(filePath: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => globToRegExp(pattern).test(filePath));
}

test('Android retains its shared web-bundle and platform-specific path filters on PR and main push', () => {
  const workflow = readRepoFile('.github/workflows/native-android.yml');
  const prPaths = extractPathsList(extractBlock(workflow, /^ {2}pull_request:\s*$/));
  const pushPaths = extractPathsList(extractBlock(workflow, /^ {2}push:\s*$/));

  assert.deepEqual(prPaths, pushPaths);
  assert.deepEqual(
    prPaths.filter(path => !(ANDROID_ONLY_PATHS as readonly string[]).includes(path)),
    [...SHARED_WEB_BUNDLE_PATHS],
  );
  for (const path of ANDROID_ONLY_PATHS) assert.ok(prPaths.includes(path));

  for (const file of [
    'src/App.tsx',
    'src/screens/TodayScreen.tsx',
    'src/native/lifecycleService.ts',
    'src/participation/drivers/capacitorPreferencesDriver.ts',
    'public/worksheets/practice.pdf',
    'index.html',
    'vite.config.ts',
    'tsconfig.app.json',
    'tailwind.config.js',
    'postcss.config.js',
    'capacitor.config.ts',
    'package.json',
    'package-lock.json',
    'android/app/build.gradle',
  ]) {
    assert.ok(matchesAnyPathFilter(file, prPaths), `Android must cover ${file}`);
  }

  for (const file of [
    'ios/App/App/AppDelegate.swift',
    'scripts/ios-simulator-snapshot.py',
    'scripts/ios-simulator-smoke.py',
    'tests/ci/test_ios_simulator_smoke.py',
    '.github/workflows/native-ios.yml',
    'docs/testing/native-ci-trigger-parity.md',
    'README.md',
    'tests/ci/native-trigger-parity.test.ts',
    'tests/sanity/challengePlayerBoundary.test.ts',
    'studio/package.json',
    'supabase/migrations/20261110_example.sql',
  ]) {
    assert.ok(!matchesAnyPathFilter(file, prPaths), `Android should exclude ${file}`);
  }
});

test('iOS qualifies PRs with build-only scope and reserves runtime for pinned integrated candidates', () => {
  const workflow = readRepoFile('.github/workflows/native-ios.yml');
  const pr = extractBlock(workflow, /^ {2}pull_request:\s*$/);
  const schedule = extractBlock(workflow, /^ {2}schedule:\s*$/);
  const dispatch = extractBlock(workflow, /^ {2}workflow_dispatch:\s*$/);
  const scope = extractBlock(workflow, /^ {2}scope:\s*$/);
  const build = extractBlock(workflow, /^ {2}ios-simulator:\s*$/);
  const runtime = extractBlock(workflow, /^ {2}ios-runtime:\s*$/);
  const summary = extractBlock(workflow, /^ {2}ios-summary:\s*$/);

  assert.match(pr, /^ {4}branches: \[main\]$/m);
  assert.doesNotMatch(workflow, /^ {2}push:/m);
  assert.doesNotMatch(pr, /paths(?:-ignore)?:/);
  assert.doesNotMatch(workflow, /^ {2}merge_group:/m);
  assert.match(workflow, /group: .*github\.event_name == 'pull_request'.*pull_request\.number.*\|\| github\.run_id/);
  assert.match(workflow, /cancel-in-progress: .*github\.event_name == 'pull_request'/);
  assert.match(schedule, /^ {4}- cron: '17 7 \* \* \*'$/m);
  // Scope runs on every declared event; accepted-main runtime candidates are exact-SHA checked.
  assert.doesNotMatch(scope, /^ {4}if:/m);
  assert.match(scope, /runs-on: ubuntu-24\.04/);
  assert.match(scope, /fetch-depth: 0/);
  assert.match(scope, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(scope, /PR_BASE_SHA: .*github\.event\.pull_request\.base\.sha/);
  assert.match(scope, /PR_HEAD_SHA: .*github\.event\.pull_request\.head\.sha/);
  assert.match(scope, /ACCEPTED_SHA: .*inputs\.accepted_sha/);
  assert.match(workflow, /accepted_sha:[\s\S]*required: true/);
  assert.match(scope, /run: node scripts\/ci\/ios-scope\.mjs/);

  assert.match(build, /needs: scope/);
  assert.match(build, /if: \$\{\{ !cancelled\(\) && github\.event_name == 'pull_request'/);
  assert.match(runtime, /needs: scope/);
  // Classification failure still gets a signing-free PR build; full runtime is not a PR/push gate.
  assert.match(build, /github\.event_name == 'pull_request' && \(needs\.scope\.result != 'success' \|\| needs\.scope\.outputs\.scope != 'none'\)/);
  assert.match(runtime, /needs\.scope\.result == 'success' && needs\.scope\.outputs\.scope == 'runtime' && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'\)/);
  assert.match(scope, /scope_sha: \$\{\{ steps\.classify\.outputs\.scope_sha \}\}/);
  assert.match(summary, /runtime deferred to integrated milestone/);
  assert.match(summary, /GITHUB_EVENT_NAME" == pull_request && "\$scope" != none && "\$scope" != build/);
  assert.match(summary, /runtime_required" == true && "\$runtime_candidate_valid" == true && "\$RUNTIME_RESULT" == success && "\$RUNTIME_BUILD_PROOF" == success && "\$RUNTIME_SMOKE_PROOF" == success/);
  assert.match(dispatch, /run_lifecycle_probe:\s*\n.*\n {8}type: boolean\s*\n {8}default: false/);
  assert.match(summary, /if: always\(\)/);
  assert.match(summary, /needs: \[scope, ios-simulator, ios-runtime\]/);
});

test('The iOS jobs share strict build checks, with simulator provisioning and acceptance confined to runtime', () => {
  const workflow = readRepoFile('.github/workflows/native-ios.yml');
  const build = extractBlock(workflow, /^ {2}ios-simulator:\s*$/);
  const runtime = extractBlock(workflow, /^ {2}ios-runtime:\s*$/);
  const helper = readRepoFile('scripts/ci/build-ios-simulator.sh');

  for (const job of [build, runtime]) {
    assert.match(job, /runs-on: macos-26/);
    assert.match(job, /ref: \$\{\{ github\.sha \}\}/);
    assert.match(job, /source scripts\/ci\/build-ios-simulator\.sh/);
    for (const command of [
      'select_ios_xcode', 'prepare_ios_project', 'build_unsigned_ios_app',
      'verify_ios_bundle', 'run_ios_smoke_unit_tests',
    ]) {
      assert.match(job, new RegExp(`^ {10}${command}\\b`, 'm'));
    }
  }
  assert.match(build, /name: Signing-free iOS Simulator build/);
  assert.match(workflow, /shell: bash/);
  assert.doesNotMatch(workflow, /continue-on-error/);

  for (const requirement of [
    'git rev-parse HEAD', 'Xcode_26.4.1.app', 'Build version 17E202', 'xcodebuild -showsdks',
    'npm ci', 'npm run build', 'npx cap sync ios', 'CapApp-SPM/Package.swift',
    'CapacitorApp', 'CapacitorPreferences', '-sdk iphonesimulator26.4',
    "-destination 'generic/platform=iOS Simulator'", 'CODE_SIGNING_ALLOWED=NO',
    'CODE_SIGNING_REQUIRED=NO', "CODE_SIGN_IDENTITY=''", 'Print :CFBundleIdentifier',
    'com.example.bibleberry.r20poc', 'public/index.html', "'*.js' -size +0c",
    'python3 -m unittest -v tests/ci/test_ios_simulator_smoke.py',
    // Phase 4: one build-for-testing produces App.app, the UI test runner and one .xctestrun.
    "CODE_SIGN_IDENTITY='' \\\n    build-for-testing\n", "-name '*.xctestrun' | wc -l)\" -eq 1",
    'AppUITests-Runner.app',
  ]) assert.ok(helper.includes(requirement), `Build helper must include ${requirement}`);
  assert.doesNotMatch(build + helper, /simctl|downloadPlatform|importPlatform|ios-simulator-(?:snapshot|smoke)\.py|XCUITest/);

  // The harness runs the prebuilt UI tests on the verified .xctestrun and never compiles them.
  const harness = readRepoFile('scripts/ios-simulator-smoke.py');
  assert.match(harness, /"test-without-building",\s*\n\s*"-xctestrun",/);
  assert.doesNotMatch(harness, /^\s*"test",\s*$/m);
  assert.doesNotMatch(harness, /"build-for-testing",|"-derivedDataPath",/);

  assert.match(runtime, /xcodebuild -downloadPlatform iOS/);
  assert.match(runtime, /xcodebuild -importPlatform/);
  assert.match(runtime, /id: runtime-smoke\s*\n {8}run: \|/);
  assert.match(runtime, /python3 scripts\/ios-simulator-smoke\.py \\[^]+?--app-path .*App\.app[^]+?--derived-data[^]+?--evidence-dir/);
  assert.doesNotMatch(runtime, /--simctl-only|download-artifact/);
  assert.match(runtime, /name: Collect fallback CI diagnostics on failure\s*\n {8}if: failure\(\)/);
  assert.match(runtime, /name: Record runtime evidence provenance\s*\n {8}if: always\(\)/);
  assert.match(runtime, /name: Upload iOS Simulator runtime smoke evidence\s*\n {8}if: always\(\)/);
  assert.match(runtime, /name: bibleberry-r20-4-ios-simulator-evidence-.*github\.run_attempt/);
  assert.match(runtime, /name: bibleberry-r20-3-ios-simulator-app-/);
  assert.match(runtime, /github\.event_name == 'workflow_dispatch' && inputs\.run_lifecycle_probe == true/);
  assert.match(runtime, /VITE_ENABLE_NATIVE_LIFECYCLE_PROBE: 'true'/);
  assert.match(runtime, /--lifecycle-probe-only/);
  assert.match(runtime, /name: bibleberry-r20-4-ios-lifecycle-probe-evidence-/);
});

test('the iOS summary distinguishes deferred runtime, build-only, skipped and failed proof', t => {
  const workflow = readRepoFile('.github/workflows/native-ios.yml');
  const summary = extractBlock(workflow, /^ {2}ios-summary:\s*$/);
  const run = extractBlock(summary, /^ {8}run: \|$/);
  const script = run.split('\n').slice(1).map(line => line.slice(10)).join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'ios-summary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const common = {
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_SHA: 'integration-sha',
    HEAD_SHA: 'pr-head-sha',
    SCOPE_RESULT: 'success',
    IOS_SCOPE: 'none',
    SCOPE_REASON: 'Only unrelated paths changed',
    BUILD_RESULT: 'skipped',
    RUNTIME_RESULT: 'skipped',
    SCOPE_SHA: 'pr-head-sha',
  };
  const FULL = 'Full runtime acceptance';
  const BUILD = 'Build-only verification (runtime deferred to integrated milestone)';
  const SKIP = 'Skipped (no iOS-relevant change)';
  const FAIL = 'Failed verification';
  const runtimePass = { RUNTIME_RESULT: 'success', RUNTIME_BUILD_PROOF: 'success', RUNTIME_SMOKE_PROOF: 'success' };
  // `verified` defaults to whether the overall level is full runtime acceptance.
  const cases: Array<{ env: Record<string, string>; level: string; built: boolean; verified?: boolean }> = [
    // Pull requests.
    { env: { IOS_SCOPE: 'build', BUILD_RESULT: 'success' }, level: BUILD, built: true },
    { env: { IOS_SCOPE: 'none', RUNTIME_RESULT: 'skipped' }, level: SKIP, built: false },
    { env: { IOS_SCOPE: 'build', BUILD_RESULT: 'failure' }, level: FAIL, built: false },
    { env: { IOS_SCOPE: 'build', BUILD_RESULT: 'skipped' }, level: FAIL, built: false },
    { env: { IOS_SCOPE: 'build', BUILD_RESULT: 'cancelled' }, level: FAIL, built: false },
    { env: { IOS_SCOPE: 'none', BUILD_RESULT: 'cancelled', RUNTIME_RESULT: 'skipped' }, level: FAIL, built: false },
    // A failed job fails verification even when its proof was not required.
    { env: { IOS_SCOPE: 'build', BUILD_RESULT: 'success', RUNTIME_RESULT: 'failure' }, level: FAIL, built: true },
    // An unavailable classifier falls back to build-only on PRs.
    { env: { SCOPE_RESULT: 'failure', IOS_SCOPE: '', BUILD_RESULT: 'success' }, level: FAIL, built: true },
    { env: { IOS_SCOPE: '', BUILD_RESULT: 'skipped' }, level: FAIL, built: false },
    { env: { IOS_SCOPE: 'unexpected' }, level: FAIL, built: false },
    { env: { GITHUB_EVENT_NAME: 'push', IOS_SCOPE: 'invalid' }, level: FAIL, built: false },
    { env: { GITHUB_EVENT_NAME: 'workflow_dispatch', IOS_SCOPE: 'invalid' }, level: FAIL, built: false },
    // Scheduled and manual runs require complete runtime proof at the exact event SHA.
    ...['schedule', 'workflow_dispatch'].flatMap(event => [
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', ...runtimePass }, level: FULL, built: true },
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', RUNTIME_RESULT: 'success', RUNTIME_BUILD_PROOF: '', RUNTIME_SMOKE_PROOF: 'success' }, level: FAIL, built: false },
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', RUNTIME_RESULT: 'success', RUNTIME_BUILD_PROOF: 'failure', RUNTIME_SMOKE_PROOF: 'success' }, level: FAIL, built: false },
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', RUNTIME_RESULT: 'success', RUNTIME_BUILD_PROOF: 'skipped', RUNTIME_SMOKE_PROOF: 'success' }, level: FAIL, built: false },
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', RUNTIME_RESULT: 'failure', RUNTIME_BUILD_PROOF: 'success', RUNTIME_SMOKE_PROOF: 'failure' }, level: FAIL, built: true },
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', RUNTIME_RESULT: 'cancelled' }, level: FAIL, built: false },
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', RUNTIME_RESULT: '' }, level: FAIL, built: false },
      { env: { GITHUB_EVENT_NAME: event, IOS_SCOPE: 'runtime', SCOPE_SHA: 'other-sha', ...runtimePass }, level: FAIL, built: true, verified: false },
    ]),
    // Successful classifier jobs with invalid PR values must fail closed and still report fallback build evidence.
    ...['invalid', 'runtime', '', 'unexpected'].map(scope => ({
      env: { GITHUB_EVENT_NAME: 'pull_request', SCOPE_RESULT: 'success', IOS_SCOPE: scope, BUILD_RESULT: 'success' },
      level: FAIL, built: true,
    })),
  ];

  for (const [i, { env, level, built, verified = level === FULL }] of cases.entries()) {
    const path = join(dir, 'summary-' + i + '.md');
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
      env: { ...common, ...env, GITHUB_STEP_SUMMARY: path },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const body = readFileSync(path, 'utf8');
    const label = `case ${i} ${JSON.stringify(env)}\n${body}`;
    assert.equal(result.status, level === FAIL ? 1 : 0, label + result.stderr);
    assert.match(body, /PR head or run commit: .pr-head-sha/);
    assert.match(body, /Build\/integration SHA: .integration-sha/);
    assert.ok(body.includes(`Verification: **${level}**`), label);
    assert.equal(body.includes('iOS Runtime Verified'), verified, label);
    assert.equal(body.includes('iOS Build Passed'), built, label);
    if (level === SKIP) assert.match(body, /Runtime: \*\*Not run \/ Not required for this change\*\*/);
    if (level === BUILD) assert.match(body, /Runtime: \*\*Deferred to integrated milestone\*\*/);
    if (env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.SCOPE_SHA === 'other-sha') {
      assert.match(body, /integrated runtime SHA\/ref validation failed/, label);
    }
  }
});

test('Native Android preserves debug APK validation path, Draft-PR policy from Silver Badger, and unfiltered merge_group', () => {
  const workflow = readRepoFile('.github/workflows/native-android.yml');
  const prBlock = extractBlock(workflow, /^ {2}pull_request:\s*$/);
  const mergeGroupBlock = extractBlock(workflow, /^ {2}merge_group:\s*$/);

  assert.match(prBlock, /^ {4}types: \[opened, reopened, synchronize, ready_for_review\]\s*$/m);
  assert.doesNotMatch(workflow, /pull_request\.draft/);
  assert.match(mergeGroupBlock, /^ {4}types: \[checks_requested\]\s*\n {4}branches: \[main\]\s*$/m);
  assert.doesNotMatch(mergeGroupBlock, /paths:/);

  // Debug APK build, verification, and artifact upload stay intact.
  assert.match(workflow, /\.\/gradlew :app:assembleDebug :app:testDebugUnitTest --no-daemon/);
  assert.match(workflow, /package: name='com\.example\.bibleberry\.r20poc'/);
  assert.match(workflow, /unzip -Z1 "\$APK" \| grep -Fx 'assets\/public\/index\.html'/);
  assert.match(workflow, /name: bibleberry-r20-2a-debug-apk/);
});
