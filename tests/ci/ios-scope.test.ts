import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectIosScope } from '../../scripts/ci/ios-scope.mjs';

function repository(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'ios-scope-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const write = (path: string, content = 'example\n') => {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };

  git('init', '--initial-branch=main');
  git('config', 'user.name', 'iOS Scope Test');
  git('config', 'user.email', 'ios-scope@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  write('src/native/shared.ts', 'export const shared = true;\n');
  write('src/components/Bridge.ts', 'import { Capacitor } from "@capacitor/core";\n');
  const ancestor = commit('Common ancestor');
  write('docs/base.md');
  const base = commit('Base moved forward');

  return {
    cwd,
    git,
    write,
    base,
    commit,
    // A fast-forward push to main of one or more commits made by `change`.
    push(change: () => void) {
      git('checkout', '--detach', base);
      change();
      const build = commit('Pushed to main');
      return { event: 'push', cwd, before: base, build, forced: 'false' };
    },
    pullRequest(change: () => void) {
      git('checkout', '--detach', ancestor);
      change();
      const head = commit('PR head');
      git('checkout', '--detach', base);
      git('merge', '--no-ff', '--no-edit', head);
      return { event: 'pull_request', cwd, base, head, build: git('rev-parse', 'HEAD') };
    },
  };
}

test('ordinary web and unrelated PR changes need neither macOS job', async t => {
  for (const [file, expected] of [
    ['src/components/month/MonthAgenda.tsx', 'none'],
    ['src/screens/TodayScreen.tsx', 'none'],
    ['src/index.css', 'none'],
    ['public/images/reader-cover.svg', 'none'],
    ['public/worksheets/practice journal.pdf', 'none'],
    ['docs/testing/native-ci-trigger-parity.md', 'none'],
    ['tests/smoke/navigation.spec.ts', 'none'],
    ['android/app/build.gradle', 'none'],
    // Governance and non-iOS tooling that no iOS job reads.
    ['.github/copilot-instructions.md', 'none'],
    ['.github/pull_request_template.md', 'none'],
    ['.github/dependabot.yml', 'none'],
    ['.github/workflows/ci.yml', 'none'],
    ['.github/workflows/collections-browser.yml', 'none'],
    ['.github/workflows/merge-queue-batch.yml', 'none'],
    ['.github/workflows/pr-assignment-identity.yml', 'none'],
    ['scripts/ci/check-scope.mjs', 'none'],
    ['scripts/ci/merge-queue-batch-lib.ts', 'none'],
    ['scripts/release/r06-preflight.mjs', 'none'],
    ['scripts/performance/r06-release-report.ts', 'none'],
    ['scripts/accountSupabase/run-local-supabase-acceptance.sh', 'none'],
    ['scripts/performance-baseline.ts', 'none'],
    ['tests/ci/merge-queue-batch.test.ts', 'none'],
    ['tests/ci/check-scope.test.ts', 'none'],
  ]) {
    await t.test(file, t => {
      const repo = repository(t);
      assert.equal(detectIosScope(repo.pullRequest(() => repo.write(file))).scope, expected);
    });
  }
});

test('ordinary reader-shell changes do not schedule macOS based on native references', t => {
  const repo = repository(t);
  const request = repo.pullRequest(() => {
    repo.write('src/readerShell/entry/entryCoordinator.ts', 'export const deferIntroduction = true;\n');
  });
  assert.deepEqual(detectIosScope(request), {
    scope: 'none',
    reason: 'Only unrelated paths changed',
  });
});

test('native, shared build and unknown inputs require a signing-free build on PRs', async t => {
  for (const file of [
    'ios/App/App/AppDelegate.swift',
    'ios/App/AppUITests/AppUITests.swift',
    'ios/App/CapApp-SPM/Package.resolved',
    'ios/Podfile.lock',
    'capacitor.config.ts',
    'package.json',
    'package-lock.json',
    '.npmrc',
    'src/native/lifecycleService.ts',
    'src/participation/drivers/capacitorPreferencesDriver.ts',
    'src/participation/defaultGuestStore.ts',
    'src/components/announcements/announcementPreferencesStorage.ts',
    'src/components/month/monthIntroStorage.ts',
    'src/shelfPersistence/defaultGuestShelfStore.ts',
    'src/readerProfile/platformStore.ts',
    'scripts/ios-simulator-smoke.py',
    'scripts/ios-simulator-snapshot.py',
    'tests/ci/test_ios_simulator_smoke.py',
    'tests/nativeLifecycle.test.ts',
    'tests/sanity/capacitorLifecycleSource.test.ts',
    'tests/sanity/lifecycleAdapter.test.ts',
    '.github/workflows/native-ios.yml',
    '.github/workflows/native-ios-runner-comparison.yml',
    'scripts/ci/build-ios-simulator.sh',
    'scripts/ci/ios-scope.mjs',
    'tests/ci/ios-scope.test.ts',
    'tests/ci/native-trigger-parity.test.ts',
    'tests/ci/draft-pr-ci-policy.test.ts',
    'tests/ci/ios-runner-comparison-policy.test.ts',
    // New CI, tooling and governance paths default to a signing-free build until classified.
    '.github/workflows/new-workflow.yml',
    '.github/actions/setup/action.yml',
    '.github/CODEOWNERS',
    '.nvmrc',
    'scripts/ci/new-tool.mjs',
    'scripts/new-script.ts',
    'scripts/newTooling/run.sh',
    'tests/ci/new-policy.test.ts',
    'index.html',
    'vite.config.ts',
    'tsconfig.app.json',
    'tailwind.config.js',
    'postcss.config.js',
    'src/config/featureFlags.ts',
    'src/components/reader.config.ts',
    'src/data/unknown-build-input.json',
    'public/config.js',
    'build/new-packaging-input',
  ]) {
    await t.test(file, t => {
      const repo = repository(t);
      const request = repo.pullRequest(() => {
        repo.write('src/components/month/MonthAgenda.tsx');
        repo.write(file);
      });
      const decision = detectIosScope(request);
      assert.equal(decision.scope, 'build');
      assert.notEqual(decision.reason, 'PR comparison could not be established');
    });
  }
});

test('native paths remain build-scoped while ordinary web bridge references stay Linux-only', async t => {
  await t.test('native file renamed to a web path', t => {
    const repo = repository(t);
    const request = repo.pullRequest(() => {
      repo.write('src/components/MonthAgenda.tsx');
      renameSync(join(repo.cwd, 'src/native/shared.ts'), join(repo.cwd, 'src/components/shared.ts'));
    });
    assert.match(detectIosScope(request).reason, /Native integration source changed/);
  });

  await t.test('existing web source imports a native adapter', t => {
    const repo = repository(t);
    const request = repo.pullRequest(() => repo.write('src/components/Bridge.ts'));
    assert.equal(detectIosScope(request).scope, 'none');
  });

  await t.test('web source mentions WKWebView', t => {
    const repo = repository(t);
    const request = repo.pullRequest(() => repo.write(
      'src/components/New.tsx',
      'window.webkit.messageHandlers.bridge.postMessage({})',
    ));
    assert.equal(detectIosScope(request).scope, 'none');
  });
});

test('scope has no 300-path cutoff and unfamiliar changes fall back to build', t => {
  const repo = repository(t);
  const request = repo.pullRequest(() => {
    for (let i = 0; i < 305; i++) repo.write('docs/examples/' + i + '.md');
    repo.write('ios/App/App/AppDelegate.swift');
  });
  assert.equal(detectIosScope(request).scope, 'build');
  assert.match(detectIosScope(request).reason, /unclassified input changed/);
});

test('both the original PR diff and the checked-out integration diff contribute to scope', t => {
  const repo = repository(t);
  const request = repo.pullRequest(() => repo.write('src/components/Web.ts'));
  repo.write('ios/App/Package.resolved');
  repo.git('add', 'ios/App/Package.resolved');
  repo.git('commit', '--amend', '--no-edit');
  assert.equal(detectIosScope({ ...request, build: repo.git('rev-parse', 'HEAD') }).scope, 'build');
});

test('unavailable, empty or ambiguous PR comparisons require a signing-free build', async t => {
  await t.test('missing metadata, nonmatching checkout and empty diff', t => {
    const repo = repository(t);
    const request = repo.pullRequest(() => {});
    for (const candidate of [
      request,
      { ...request, base: '' },
      { ...request, head: request.base },
      { ...request, build: request.head },
    ]) {
      assert.deepEqual(detectIosScope(candidate), {
        scope: 'build', reason: 'PR comparison could not be established; signing-free build required',
      });
    }
  });

  await t.test('failed Git change listing', t => {
    const repo = repository(t);
    const request = repo.pullRequest(() => repo.write('src/components/Web.ts'));
    const tree = repo.git('rev-parse', 'HEAD^{tree}');
    rmSync(join(repo.cwd, '.git/objects', tree.slice(0, 2), tree.slice(2)));
    assert.deepEqual(detectIosScope(request), {
      scope: 'build', reason: 'PR comparison could not be established; signing-free build required',
    });
  });

  await t.test('multiple possible merge bases', t => {
    const repo = repository(t);
    const request = repo.pullRequest(() => repo.write('src/components/Web.ts'));
    const tree = repo.git('rev-parse', 'HEAD^{tree}');
    const crossedHead = repo.git('commit-tree', tree, '-p', request.head, '-p', request.base, '-m', 'Second merge');
    const build = repo.git('commit-tree', tree, '-p', request.build, '-p', crossedHead, '-m', 'Synthetic merge');
    repo.git('checkout', '--detach', build);
    assert.deepEqual(detectIosScope({ ...request, base: request.build, head: crossedHead, build }), {
      scope: 'build', reason: 'PR comparison could not be established; signing-free build required',
    });
  });

  await t.test('control characters and symlinks are out of scope for a safe skip', t => {
    const repo = repository(t);
    const request = repo.pullRequest(() => repo.write('docs/ambiguous\nname.md'));
    assert.equal(detectIosScope(request).scope, 'build');

    const second = repository(t);
    const symlinkRequest = second.pullRequest(() => {
      mkdirSync(join(second.cwd, 'public'));
      symlinkSync('../src/native/shared.ts', join(second.cwd, 'public/cover.svg'));
    });
    assert.equal(detectIosScope(symlinkRequest).scope, 'build');
  });
});

test('main pushes do not trigger automatic iOS verification', async t => {
  for (const file of [
    'docs/testing/native-ci-trigger-parity.md', '.github/workflows/ci.yml',
    'src/components/month/MonthAgenda.tsx', 'public/images/reader-cover.svg',
    'ios/App/App/AppDelegate.swift', '.github/workflows/native-ios.yml',
    'src/native/lifecycleService.ts', 'package-lock.json',
  ]) {
    await t.test(file, t => {
      const repo = repository(t);
      assert.deepEqual(detectIosScope(repo.push(() => repo.write(file))), {
        scope: 'none', reason: 'Automatic iOS verification is not run after main pushes',
      });
    });
  }

  await t.test('native bridge changes also do not schedule push runtime', t => {
    const repo = repository(t);
    assert.equal(detectIosScope(repo.push(() => repo.write('src/components/Bridge.ts'))).scope, 'none');
  });

  await t.test('every commit in a multi-commit push contributes', t => {
    const repo = repository(t);
    const request = repo.push(() => {
      repo.write('ios/App/App/AppDelegate.swift');
      repo.commit('Native change');
      repo.write('docs/later.md');
    });
    assert.equal(detectIosScope(request).scope, 'none');
  });
});

test('unverifiable main push metadata does not create an automatic runtime run', async t => {
  const expected = { scope: 'none', reason: 'Automatic iOS verification is not run after main pushes' };
  await t.test('forced, missing or malformed push metadata', t => {
    const repo = repository(t);
    const request = repo.push(() => repo.write('docs/only.md'));
    assert.equal(detectIosScope(request).scope, 'none');
    for (const candidate of [
      { ...request, forced: 'true' },
      { ...request, forced: '' },
      { ...request, forced: undefined },
      { ...request, before: '0'.repeat(40) },
      { ...request, before: '' },
      { ...request, before: request.before.slice(0, 12) },
      { ...request, before: request.build },
      { ...request, build: request.before },
    ]) {
      assert.deepEqual(detectIosScope(candidate), expected);
    }
  });

  await t.test('previous main is not an ancestor of the pushed commit', t => {
    const repo = repository(t);
    const request = repo.push(() => repo.write('docs/only.md'));
    repo.git('checkout', '--detach', request.before);
    repo.write('docs/diverged.md');
    const diverged = repo.commit('Diverged main');
    repo.git('checkout', '--detach', request.build);
    assert.deepEqual(detectIosScope({ ...request, before: diverged }), expected);
  });

  await t.test('checkout does not match the pushed commit', t => {
    const repo = repository(t);
    const request = repo.push(() => repo.write('docs/only.md'));
    repo.git('checkout', '--detach', request.before);
    assert.deepEqual(detectIosScope(request), expected);
  });

  await t.test('empty push diff', t => {
    const repo = repository(t);
    const request = repo.push(() => {});
    assert.deepEqual(detectIosScope(request), expected);
  });

  await t.test('unreadable push diff', t => {
    const repo = repository(t);
    const request = repo.push(() => repo.write('docs/only.md'));
    const tree = repo.git('rev-parse', 'HEAD^{tree}');
    rmSync(join(repo.cwd, '.git/objects', tree.slice(0, 2), tree.slice(2)));
    assert.deepEqual(detectIosScope(request), expected);
  });

  await t.test('shallow checkout', t => {
    const repo = repository(t);
    const request = repo.push(() => repo.write('docs/only.md'));
    writeFileSync(join(repo.cwd, '.git/shallow'), request.before + '\n');
    assert.deepEqual(detectIosScope(request), expected);
  });
});

test('scheduled and manual runs require a pinned exact accepted main SHA', () => {
  const accepted = 'a'.repeat(40);
  assert.deepEqual(detectIosScope({ event: 'schedule', build: accepted, acceptedSha: accepted, ref: 'refs/heads/main' }),
    { scope: 'runtime', reason: `Scheduled full acceptance pinned to accepted main ${accepted}` });
  assert.deepEqual(detectIosScope({ event: 'workflow_dispatch', build: accepted, acceptedSha: accepted, ref: 'refs/heads/main' }),
    { scope: 'runtime', reason: `Manual full acceptance pinned to accepted main ${accepted}` });
  for (const candidate of [
    { event: 'schedule', build: accepted, acceptedSha: accepted, ref: 'refs/heads/other' },
    { event: 'workflow_dispatch', build: accepted, acceptedSha: 'b'.repeat(40), ref: 'refs/heads/main' },
    { event: 'workflow_dispatch', build: accepted, acceptedSha: accepted, ref: 'refs/heads/other' },
    { event: 'workflow_dispatch', build: accepted, ref: 'refs/heads/main' },
  ]) assert.equal(detectIosScope(candidate).scope, 'invalid');
  for (const event of ['merge_group', 'workflow_run', '', undefined]) {
    assert.deepEqual(detectIosScope({ event }),
      { scope: 'invalid', reason: 'Unrecognized event; no accepted-main qualification is allowed' });
  }
});

test('the production CLI requires an explicit manual accepted SHA and binds it to main', t => {
  const accepted = 'a'.repeat(40);
  const script = fileURLToPath(new URL('../../scripts/ci/ios-scope.mjs', import.meta.url));
  const output = join(mkdtempSync(join(tmpdir(), 'ios-cli-')), 'github-output');
  t.after(() => rmSync(dirname(output), { recursive: true, force: true }));

  const invoke = (event: string, ref: string, requested?: string) => {
    writeFileSync(output, '');
    const env = {
      ...process.env,
      GITHUB_EVENT_NAME: event,
      GITHUB_REF: ref,
      GITHUB_SHA: accepted,
      GITHUB_OUTPUT: output,
    };
    if (requested === undefined) delete env.ACCEPTED_SHA;
    else env.ACCEPTED_SHA = requested;
    const result = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, 'utf8');
  };

  for (const requested of [undefined, '', 'b'.repeat(40)]) {
    assert.match(invoke('workflow_dispatch', 'refs/heads/main', requested), /^scope=invalid\n/m);
  }
  assert.match(invoke('workflow_dispatch', 'refs/heads/main', accepted), /^scope=runtime\n/m);
  assert.match(invoke('workflow_dispatch', 'refs/heads/feature', accepted), /^scope=invalid\n/m);
  assert.match(invoke('schedule', 'refs/heads/main'), /^scope=runtime\n/m);
});
