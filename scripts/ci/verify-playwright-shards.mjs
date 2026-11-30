import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Brisk Current (#427): proves a sharded Playwright suite still executes every discovered test.
 *
 * Each shard job runs this before its own shard. It lists the full suite and every shard on the
 * same checkout and fails unless the shards are non-empty, pairwise disjoint, and together equal
 * the full discovered list (same test ids, project for project). Listing does not launch a browser.
 */

/** Collects `projectName|testId` keys from a Playwright JSON list report. */
export function collectTestKeys(report) {
  if (!report || typeof report !== 'object' || !Array.isArray(report.suites)) {
    throw new Error('Playwright list report is malformed (no suites array).');
  }
  if (Array.isArray(report.errors) && report.errors.length > 0) {
    const messages = report.errors.map(error => error?.message ?? JSON.stringify(error));
    throw new Error(`Playwright reported discovery errors: ${messages.join('; ')}`);
  }
  const keys = [];
  const visit = suite => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        keys.push(`${test.projectName ?? ''}|${spec.id}`);
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites) visit(suite);
  return keys;
}

/**
 * Verifies that shard key lists partition the full key list.
 * @param {string[]} fullKeys
 * @param {string[][]} shardKeys - index 0 is shard 1.
 * @returns {string[]} errors (empty when the partition is exact)
 */
export function verifyPartition(fullKeys, shardKeys) {
  const errors = [];
  const full = new Set(fullKeys);
  if (full.size !== fullKeys.length) errors.push('Full test list contains duplicate test ids.');
  if (full.size === 0) errors.push('Full test list is empty.');

  const seen = new Map();
  shardKeys.forEach((keys, index) => {
    const shard = index + 1;
    if (keys.length === 0) errors.push(`Shard ${shard} contains no tests.`);
    for (const key of keys) {
      if (!full.has(key)) errors.push(`Shard ${shard} lists ${key}, which is not in the full suite.`);
      if (seen.has(key)) errors.push(`${key} is listed by shards ${seen.get(key)} and ${shard}.`);
      else seen.set(key, shard);
    }
  });
  for (const key of full) {
    if (!seen.has(key)) errors.push(`${key} is not assigned to any shard.`);
  }
  return errors;
}

function listTests(config, shard) {
  const args = ['playwright', 'test', '--config', config, '--list', '--reporter=json'];
  if (shard) args.push(`--shard=${shard}`);
  const result = spawnSync('npx', ['--no-install', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`Listing ${config}${shard ? ` shard ${shard}` : ''} failed (exit ${result.status}).\n${result.stderr}`);
  }
  return collectTestKeys(JSON.parse(result.stdout));
}

export function parseArgs(argv) {
  const args = { config: '', total: 0, shard: 0 };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--config' && i + 1 < argv.length) args.config = argv[++i];
    else if (argv[i] === '--total' && i + 1 < argv.length) args.total = Number(argv[++i]);
    else if (argv[i] === '--shard' && i + 1 < argv.length) args.shard = Number(argv[++i]);
  }
  return args;
}

export function runCli(argv = process.argv) {
  const { config, total, shard } = parseArgs(argv);
  if (!config || !Number.isInteger(total) || total < 2 || !Number.isInteger(shard) || shard < 1 || shard > total) {
    console.error('Usage: verify-playwright-shards.mjs --config <file> --total <n≥2> --shard <i>');
    return 1;
  }
  try {
    const fullKeys = listTests(config, null);
    const shardKeys = Array.from({ length: total }, (_, index) => listTests(config, `${index + 1}/${total}`));
    const errors = verifyPartition(fullKeys, shardKeys);
    console.log(`[shards] ${config}: ${fullKeys.length} tests; shard sizes ${shardKeys.map(keys => keys.length).join(' + ')}`);
    console.log(`[shards] This job runs shard ${shard}/${total} (${shardKeys[shard - 1].length} tests).`);
    if (errors.length > 0) {
      for (const error of errors) console.error(`[shards] ${error}`);
      return 1;
    }
    return 0;
  } catch (error) {
    console.error(`[shards] ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

const isMainModule = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  process.exitCode = runCli();
}
