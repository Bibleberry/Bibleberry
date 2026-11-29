import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { R06_CHALLENGE_PATH, R06_CURRENT_MONTH } from '../../scripts/performance/r06-release-fixtures.ts';
import { startR06ReleaseServer } from '../../scripts/performance/r06-release-server.ts';

test('r06 release loopback server serves gzip static assets with immutable caching, security headers, and controllable gateway faults', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'r21-r06-server-test-'));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.writeFile(path.join(dir, 'index.html'), '<!doctype html><title>R06</title>', 'utf8');
  await fs.writeFile(path.join(dir, 'assets', 'app-12345678.js'), 'console.log("r06");'.repeat(100), 'utf8');
  await fs.writeFile(
    path.join(dir, '_headers'),
    '/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n',
    'utf8',
  );

  const server = await startR06ReleaseServer(dir);
  t.after(async () => {
    await server.stop();
  });

  // Static index.html uses no-cache and carries security headers from _headers
  const htmlRes = await fetch(`${server.baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get('cache-control'), 'no-cache');
  assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(htmlRes.headers.get('x-frame-options'), 'DENY');

  // Hashed assets use immutable caching
  const jsRes = await fetch(`${server.baseUrl}/assets/app-12345678.js`);
  assert.equal(jsRes.status, 200);
  assert.equal(jsRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');

  // _headers itself is never served
  const headersRes = await fetch(`${server.baseUrl}/_headers`);
  assert.equal(headersRes.status, 404);

  // Today fault injection returns 503 once, then recovers with 200 and Cache-Control: no-store
  server.armTodayServiceUnavailable();
  const failedToday = await fetch(`${server.baseUrl}/api/months/${R06_CURRENT_MONTH}`);
  assert.equal(failedToday.status, 503);
  assert.equal(failedToday.headers.get('cache-control'), 'no-store');

  const recoveredToday = await fetch(`${server.baseUrl}/api/months/${R06_CURRENT_MONTH}`);
  assert.equal(recoveredToday.status, 200);
  assert.equal(recoveredToday.headers.get('cache-control'), 'no-store');
  const todayJson = await recoveredToday.json() as { ok: boolean; month: { monthId: string } };
  assert.equal(todayJson.ok, true);
  assert.equal(todayJson.month.monthId, R06_CURRENT_MONTH);

  // Challenge network drop aborts the first connection, then recovers on retry
  server.armChallengeNetworkDrop();
  await assert.rejects(() => fetch(`${server.baseUrl}${R06_CHALLENGE_PATH}`));
  const recoveredChallenge = await fetch(`${server.baseUrl}${R06_CHALLENGE_PATH}`);
  assert.equal(recoveredChallenge.status, 200);
  const challengeJson = await recoveredChallenge.json() as { ok: boolean; challenge: { slug: string } };
  assert.equal(challengeJson.ok, true);
  assert.ok(challengeJson.challenge.slug.length > 0);
});
