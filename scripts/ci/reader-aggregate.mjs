import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Brisk Current (#427): fail-closed aggregate for the protected `Build reader application` check.
 *
 * The reader verification that used to run sequentially in one job now runs in parallel child
 * jobs. The aggregate job keeps the protected check name and passes only when every child that
 * the workflow declares:
 *
 * - completed with result `success` (failure, cancellation and job-level skips all fail);
 * - reported a valid scope decision (`should_run` is exactly `true` or `false`);
 * - agrees with the aggregate's own, independent scope decision for that child's target on the
 *   same checkout (`reader-core` for reader-core, `reader` for the browser lanes);
 * - verified the same exact commit as the aggregate checkout (`sha`);
 * - when applicable, reached its final `verified=true` step, which runs only after every
 *   verification step in that child succeeded.
 *
 * A scope skip is accepted only when the aggregate's classifier and every child agree that the
 * target is not applicable; it is reported as a skip, never as executed coverage. Because
 * `reader-core` is a superset of `reader`, the browser lanes may skip while reader-core executes
 * ("core-only"), but never the reverse.
 */

/** Child job ids the aggregate requires, in workflow order. ci.yml `needs` must match exactly. */
export const READER_CHILD_JOBS = [
  'reader-core',
  'reader-shell-acceptance-1',
  'reader-shell-acceptance-2',
  'reader-library-shelf',
  'reader-smoke',
];

/** Scope target each child evaluates. */
export const READER_CHILD_TARGETS = {
  'reader-core': 'reader-core',
  'reader-shell-acceptance-1': 'reader',
  'reader-shell-acceptance-2': 'reader',
  'reader-library-shelf': 'reader',
  'reader-smoke': 'reader',
};

const SHA_PATTERN = /^[0-9a-f]{40}$/;

/**
 * Evaluates child results for the aggregate.
 *
 * @param {object} input
 * @param {unknown} input.needs - Parsed `toJSON(needs)` from the workflow.
 * @param {boolean|null|undefined} input.scopeShouldRun - The aggregate's own `reader` decision.
 * @param {boolean|null|undefined} input.coreScopeShouldRun - The aggregate's own `reader-core` decision.
 * @param {string|null|undefined} input.headSha - The aggregate checkout's `git rev-parse HEAD`.
 * @param {string[]} [input.expectedChildren]
 * @returns {{ ok: boolean, mode: 'executed'|'core-only'|'skipped'|'failed', errors: string[], rows: Array<{ job: string, result: string, shouldRun: string, verified: string, sha: string }> }}
 */
export function evaluateReaderAggregate({
  needs,
  scopeShouldRun,
  coreScopeShouldRun,
  headSha,
  expectedChildren = READER_CHILD_JOBS,
}) {
  const errors = [];
  const rows = [];

  if (typeof scopeShouldRun !== 'boolean') {
    errors.push(`Aggregate scope decision is missing or invalid (${JSON.stringify(scopeShouldRun)}).`);
  }
  if (typeof coreScopeShouldRun !== 'boolean') {
    errors.push(`Aggregate reader-core scope decision is missing or invalid (${JSON.stringify(coreScopeShouldRun)}).`);
  }
  if (scopeShouldRun === true && coreScopeShouldRun === false) {
    errors.push('Classifier is inconsistent: reader applies but reader-core does not.');
  }
  if (typeof headSha !== 'string' || !SHA_PATTERN.test(headSha)) {
    errors.push(`Aggregate checkout SHA is missing or invalid (${JSON.stringify(headSha)}).`);
  }
  if (!needs || typeof needs !== 'object' || Array.isArray(needs)) {
    errors.push('Child job results (needs) are missing or malformed.');
    return { ok: false, mode: 'failed', errors, rows };
  }

  for (const job of Object.keys(needs)) {
    if (!expectedChildren.includes(job)) {
      errors.push(`Unexpected child job "${job}" is not in the reviewed aggregate list.`);
    }
  }

  const expectedFor = job => {
    const decision = (READER_CHILD_TARGETS[job] ?? 'reader') === 'reader-core' ? coreScopeShouldRun : scopeShouldRun;
    return typeof decision === 'boolean' ? String(decision) : null;
  };

  for (const job of expectedChildren) {
    const expectedShouldRun = expectedFor(job);
    const entry = needs[job];
    if (!entry || typeof entry !== 'object') {
      errors.push(`${job}: result is missing.`);
      rows.push({ job, result: 'missing', shouldRun: '', verified: '', sha: '' });
      continue;
    }
    const result = typeof entry.result === 'string' ? entry.result : '';
    const outputs = entry.outputs && typeof entry.outputs === 'object' ? entry.outputs : {};
    const shouldRun = typeof outputs.should_run === 'string' ? outputs.should_run : '';
    const verified = typeof outputs.verified === 'string' ? outputs.verified : '';
    const sha = typeof outputs.sha === 'string' ? outputs.sha : '';
    rows.push({ job, result: result || 'missing', shouldRun, verified, sha });

    if (result !== 'success') {
      errors.push(`${job}: job result is "${result || 'missing'}", not "success".`);
      continue;
    }
    if (shouldRun !== 'true' && shouldRun !== 'false') {
      errors.push(`${job}: scope output should_run is missing or invalid (${JSON.stringify(outputs.should_run)}).`);
      continue;
    }
    if (expectedShouldRun !== null && shouldRun !== expectedShouldRun) {
      errors.push(`${job}: scope decision should_run=${shouldRun} disagrees with the aggregate (should_run=${expectedShouldRun}).`);
    }
    if (!SHA_PATTERN.test(sha)) {
      errors.push(`${job}: verified commit output is missing or invalid (${JSON.stringify(outputs.sha)}).`);
    } else if (typeof headSha === 'string' && sha !== headSha) {
      errors.push(`${job}: verified commit ${sha} differs from the aggregate checkout ${headSha}.`);
    }
    if (shouldRun === 'true' && verified !== 'true') {
      errors.push(`${job}: applicable verification did not report completion (verified=${JSON.stringify(outputs.verified)}).`);
    }
    if (shouldRun === 'false' && verified === 'true') {
      errors.push(`${job}: reported verified=true for a scope skip.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, mode: 'failed', errors, rows };
  }
  const mode = scopeShouldRun ? 'executed' : coreScopeShouldRun ? 'core-only' : 'skipped';
  return { ok: true, mode, errors, rows };
}

/** Renders a Markdown step summary for the aggregate decision. */
export function renderSummary({ ok, mode, errors, rows }, headSha) {
  const title = !ok
    ? 'Reader verification failed'
    : mode === 'executed'
      ? 'Reader verification executed: every child job passed'
      : mode === 'core-only'
        ? 'Reader core executed (CI policy, unit, lint, build); browser lanes skipped by change scope'
        : 'Reader verification skipped by change scope (no executed coverage)';
  const lines = [`### ${title}`, '', `Aggregate checkout: \`${headSha || 'unknown'}\``, ''];
  lines.push('| Child job | Result | should_run | verified | Commit |', '|---|---|---|---|---|');
  for (const row of rows) {
    lines.push(`| ${row.job} | ${row.result} | ${row.shouldRun || '—'} | ${row.verified || '—'} | ${row.sha ? `\`${row.sha.slice(0, 12)}\`` : '—'} |`);
  }
  if (errors.length > 0) {
    lines.push('', '**Failures:**', ...errors.map(error => `- ${error}`));
  }
  return `${lines.join('\n')}\n`;
}

function parseScope(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

export function runCli(env = process.env) {
  let needs;
  try {
    needs = JSON.parse(env.READER_NEEDS_JSON ?? '');
  } catch {
    needs = null;
  }
  const headSha = (env.READER_HEAD_SHA ?? '').trim();
  const decision = evaluateReaderAggregate({
    needs,
    scopeShouldRun: parseScope(env.READER_SCOPE_SHOULD_RUN),
    coreScopeShouldRun: parseScope(env.READER_CORE_SCOPE_SHOULD_RUN),
    headSha,
  });

  const summary = renderSummary(decision, headSha);
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  }
  if (env.GITHUB_OUTPUT) {
    fs.appendFileSync(env.GITHUB_OUTPUT, `mode=${decision.mode}\n`);
  }
  return decision.ok ? 0 : 1;
}

const isMainModule = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  process.exitCode = runCli();
}
