import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { createGitHubClient, extractSingleFileFromZip } from '../../scripts/ci/merge-queue-batch.ts';
import { evaluateExpression, extractJobIf, truthy, type ExpressionValue } from './support/github-expression.ts';
import {
  ABORT_JOB_NAME,
  abortBatch,
  buildAuthorizedManifest,
  computeCommentBodyDigest,
  computeStateChecksum,
  COORDINATOR_WORKFLOW_PATH,
  evaluateBranchProtectionSafety,
  evaluateCheckVerification,
  evaluateHistoricalCheckDisposition,
  formatSummaryMarkdown,
  evaluateIndependentReviewComments,
  evaluatePullRequestPreflight,
  handleChecksCompleted,
  handlePullRequestClosed,
  handlePullRequestSynchronize,
  parseBatchEntries,
  parseStructuredIndependentReviewComment,
  PREFLIGHT_JOB_NAME,
  prepareAuthorizedManifest,
  RECONCILE_JOB_NAME,
  reconcileBatch,
  runPreflight,
  RUNTIME_ENVIRONMENT_NAME,
  START_JOB_NAME,
  startBatch,
  WATCHDOG_RECONCILE_JOB_NAME,
  verifyIntegrationChainFromAuthorizedHead,
  verifyIntegrationUpdateProvenance,
  type ApprovalVerificationResult,
  type AuthorizedBatchManifest,
  type BatchEntry,
  type BatchState,
  type CommitCheckProvenance,
  type CommitComparison,
  type CommitDetails,
  type GitHubBatchClient,
  type LegacyBatchStateV1,
  type MergeMethod,
  type PullRequestCommentNode,
  type PullRequestSnapshot,
  type RepositoryPolicy,
  type StoredBatchState,
} from '../../scripts/ci/merge-queue-batch-lib.ts';

const MAIN_0 = '0000000000000000000000000000000000000000';
const MAIN_1 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const MAIN_2 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const MAIN_3 = 'cccccccccccccccccccccccccccccccccccccccc';
const SHA_1 = '1111111111111111111111111111111111111111';
const SHA_2 = '2222222222222222222222222222222222222222';
const SHA_2_UPDATED = '222222222222222222222222222222222222222a';
const SHA_3 = '3333333333333333333333333333333333333333';
const SHA_3_UPDATED = '333333333333333333333333333333333333333a';

const COMMENT_ID_1 = '7230996401';
const COMMENT_ID_2 = '7230996402';
const COMMENT_ID_3 = '7230996403';

function makeApprovedReviewComment(
  prNumber: number,
  headSha: string,
  commentId = COMMENT_ID_1,
  reviewer = 'ContraPhilosophy',
  createdAt = '2026-11-27T17:00:00.000Z',
): PullRequestCommentNode {
  return {
    id: commentId,
    author: { login: reviewer },
    createdAt,
    body: [
      `**Claude Says | [Issue #367](https://github.com/Bibleberry/Bibleberry/issues/367) | PR #${prNumber} | Independent Review | exact HEAD \`${headSha}\`**`,
      '',
      '**Disposition: CODE APPROVED — bounded implementation verified.** No blocking findings.',
    ].join('\n'),
  };
}

function makePr(overrides: Partial<PullRequestSnapshot> = {}, commentId = COMMENT_ID_1): PullRequestSnapshot {
  const headRefOid = overrides.headRefOid ?? SHA_1;
  const prNumber = overrides.number ?? 180;
  return {
    id: `PR_kwDO${prNumber}`,
    number: prNumber,
    url: `https://github.com/Bibleberry/Bibleberry/pull/${prNumber}`,
    title: '[Copper Turnstile] Test PR',
    state: 'OPEN',
    isDraft: false,
    author: { login: 'ContraPhilosophy' },
    baseRefName: 'main',
    baseRepository: { nameWithOwner: 'Bibleberry/Bibleberry' },
    headRefName: `feat/test-pr-${prNumber}`,
    headRefOid,
    headRepository: { nameWithOwner: 'Bibleberry/Bibleberry' },
    isInMergeQueue: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    reviewDecision: null,
    mergeCommit: null,
    mergedAt: null,
    mergedBy: null,
    latestReviews: { nodes: [] },
    issueComments: {
      pageInfo: { hasNextPage: false },
      nodes: [makeApprovedReviewComment(prNumber, headRefOid, commentId)],
    },
    reviewThreads: { totalCount: 0, pageInfo: { hasNextPage: false }, nodes: [] },
    statusCheckRollup: {
      state: 'SUCCESS',
      contexts: {
        pageInfo: { hasNextPage: false },
        nodes: [
          {
            __typename: 'CheckRun',
            name: 'Build reader application',
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
            headSha: headRefOid,
          },
          {
            __typename: 'CheckRun',
            name: 'Verify Sanity Studio',
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
            headSha: headRefOid,
          },
        ],
      },
    },
    ...overrides,
  };
}

function makePolicy(overrides: Partial<RepositoryPolicy> = {}): RepositoryPolicy {
  return {
    defaultBranch: 'main',
    allowSquashMerge: true,
    allowMergeCommit: true,
    allowRebaseMerge: true,
    allowAutoMerge: true,
    allowUpdateBranch: false,
    protectionAccessible: true,
    strictStatusChecks: true,
    requiredStatusChecks: ['Build reader application', 'Verify Sanity Studio'],
    requiredApprovingReviewCount: 0,
    dismissStaleReviews: false,
    requiredConversationResolution: true,
    enforceAdmins: true,
    allowForcePushes: false,
    allowDeletions: false,
    hasBypassAllowances: false,
    bypassAllowanceTargets: [],
    ...overrides,
  };
}

/**
 * Builds a valid single-file ZIP archive (optionally with Deflate + streaming data-descriptor
 * where local header compressedSize=0 and real size is in the Central Directory).
 */
function buildTestZip(filename: string, content: string, deflate = true): Uint8Array {
  const nameBuf = Buffer.from(filename, 'utf8');
  const rawBuf = Buffer.from(content, 'utf8');
  const dataBuf = deflate ? deflateRawSync(rawBuf) : rawBuf;
  const method = deflate ? 8 : 0;

  // Local file header (simulate streaming ZIP: flag bit 3 set, compressedSize=0 in LFH).
  const lfh = Buffer.alloc(30);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(deflate ? 0x0008 : 0, 6);
  lfh.writeUInt16LE(method, 8);
  lfh.writeUInt32LE(deflate ? 0 : dataBuf.length, 18);
  lfh.writeUInt32LE(deflate ? 0 : rawBuf.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  lfh.writeUInt16LE(0, 28);

  const localPart = Buffer.concat([lfh, nameBuf, dataBuf]);
  const cdOffset = localPart.length;

  const cdh = Buffer.alloc(46);
  cdh.writeUInt32LE(0x02014b50, 0);
  cdh.writeUInt16LE(20, 4);
  cdh.writeUInt16LE(20, 6);
  cdh.writeUInt16LE(deflate ? 0x0008 : 0, 8);
  cdh.writeUInt16LE(method, 10);
  cdh.writeUInt32LE(dataBuf.length, 20);
  cdh.writeUInt32LE(rawBuf.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  cdh.writeUInt16LE(0, 30);
  cdh.writeUInt16LE(0, 32);
  cdh.writeUInt32LE(0, 42);
  const cdPart = Buffer.concat([cdh, nameBuf]);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdPart.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return new Uint8Array(Buffer.concat([localPart, cdPart, eocd]));
}

class MockGitHubClient implements GitHubBatchClient {
  prs = new Map<number, PullRequestSnapshot | null>();
  prSequences = new Map<number, Array<PullRequestSnapshot | null>>();
  mainSha = MAIN_0;
  policy: RepositoryPolicy = makePolicy();
  commits = new Map<string, CommitDetails>();
  comparisons = new Map<string, CommitComparison>();

  updates: Array<{ prNumber: number; expectedHeadSha: string }> = [];
  merges: Array<{ prNumber: number; expectedHeadSha: string; mergeMethod: MergeMethod }> = [];
  dequeued: string[] = [];

  updateError: Error | null = null;
  mergeError: Error | null = null;
  dequeueError: Error | null = null;
  saveErrors: Array<Error | null> = [];

  onUpdateBranch?: (prNumber: number, expectedHeadSha: string) => void;
  onMerge?: (prNumber: number, expectedHeadSha: string, mergeMethod: MergeMethod) => string;

  approvalResult: ApprovalVerificationResult = {
    ok: true,
    approvedBy: 'ContraPhilosophy',
    workflowPath: COORDINATOR_WORKFLOW_PATH,
    event: 'workflow_dispatch',
    headBranch: 'main',
    actor: 'ContraPhilosophy',
    hasStartApprovalJob: true,
  };
  approvalByRunId = new Map<string, ApprovalVerificationResult>();
  manifestsByRunId = new Map<string, AuthorizedBatchManifest | null>();
  state: StoredBatchState | null = null;
  saveCount = 0;

  async getPullRequest(_owner: string, _repo: string, prNumber: number): Promise<PullRequestSnapshot | null> {
    const seq = this.prSequences.get(prNumber);
    if (seq && seq.length > 0) {
      return seq.shift() ?? null;
    }
    return this.prs.get(prNumber) ?? null;
  }

  async getBranchHeadSha(): Promise<string> {
    return this.mainSha;
  }

  async getRepositoryPolicy(): Promise<RepositoryPolicy> {
    return this.policy;
  }

  async getCommit(_owner: string, _repo: string, sha: string): Promise<CommitDetails> {
    const found = this.commits.get(sha.toLowerCase());
    if (!found) {
      throw new Error(`Mock commit not found: ${sha}`);
    }
    return found;
  }

  async compareCommits(_owner: string, _repo: string, base: string, head: string): Promise<CommitComparison> {
    const key = `${base.toLowerCase()}...${head.toLowerCase()}`;
    const exact = this.comparisons.get(key);
    if (exact) return exact;
    return {
      status: 'ahead',
      aheadBy: 1,
      behindBy: 0,
      mergeBaseSha: base.toLowerCase(),
      totalCommits: 1,
      files: [],
    };
  }

  async updatePullRequestBranch(_owner: string, _repo: string, prNumber: number, expectedHeadSha: string) {
    this.updates.push({ prNumber, expectedHeadSha });
    if (this.updateError) {
      throw this.updateError;
    }
    if (this.onUpdateBranch) {
      this.onUpdateBranch(prNumber, expectedHeadSha);
    }
    return { message: 'Updating pull request branch.' };
  }

  async mergePullRequest(
    _owner: string,
    _repo: string,
    prNumber: number,
    expectedHeadSha: string,
    mergeMethod: MergeMethod,
  ) {
    this.merges.push({ prNumber, expectedHeadSha, mergeMethod });
    if (this.mergeError) {
      throw this.mergeError;
    }
    const sha = this.onMerge ? this.onMerge(prNumber, expectedHeadSha, mergeMethod) : MAIN_1;
    this.mainSha = sha;
    const existing = this.prs.get(prNumber);
    if (existing) {
      this.prs.set(prNumber, {
        ...existing,
        state: 'MERGED',
        mergeCommit: { oid: sha },
        mergedAt: '2026-11-27T12:05:00.000Z',
      });
    }
    return { sha, merged: true, message: 'Pull Request successfully merged' };
  }

  async dequeuePullRequest(pullRequestId: string): Promise<void> {
    if (this.dequeueError) {
      throw this.dequeueError;
    }
    this.dequeued.push(pullRequestId);
  }

  async getBatchState(): Promise<StoredBatchState | null> {
    return this.state;
  }

  async saveBatchState(_owner: string, _repo: string, state: StoredBatchState): Promise<void> {
    const nextErr = this.saveErrors.shift();
    if (nextErr) {
      throw nextErr;
    }
    this.state = state;
    this.saveCount += 1;
  }

  async verifyWorkflowApproval(
    _owner: string,
    _repo: string,
    runId: string,
  ): Promise<ApprovalVerificationResult> {
    return this.approvalByRunId.get(runId) ?? this.approvalResult;
  }

  async getAuthorizedManifest(
    _owner: string,
    _repo: string,
    runId: string,
  ): Promise<AuthorizedBatchManifest | null> {
    if (this.manifestsByRunId.has(runId)) {
      return this.manifestsByRunId.get(runId) ?? null;
    }
    return null;
  }
}

function registerManifest(
  client: MockGitHubClient,
  runId: string,
  entries: BatchEntry[],
  mergeMethod: MergeMethod = 'squash',
  integrationPolicy: 'integration-only' | 'hold-on-update' = 'integration-only',
): AuthorizedBatchManifest {
  const manifest = buildAuthorizedManifest({
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    workflowRunId: runId,
    authorizedBy: 'ContraPhilosophy',
    mergeMethod,
    integrationPolicy,
    entries,
  });
  client.manifestsByRunId.set(runId, manifest);
  return manifest;
}

function setupCleanIntegrationProvenance(
  client: MockGitHubClient,
  params: {
    mergeBaseSha: string;
    prevHeadSha: string;
    baseSha: string;
    newHeadSha: string;
    prFiles?: Array<{ filename: string; status: string; sha: string }>;
    mainFiles?: Array<{ filename: string; status: string; sha: string }>;
  },
) {
  const {
    mergeBaseSha,
    prevHeadSha,
    baseSha,
    newHeadSha,
    prFiles = [{ filename: 'src/pr-feature.ts', status: 'modified', sha: 'blob-pr-1' }],
    mainFiles = [{ filename: 'src/main-change.ts', status: 'modified', sha: 'blob-main-1' }],
  } = params;

  client.commits.set(newHeadSha.toLowerCase(), {
    sha: newHeadSha.toLowerCase(),
    parents: [prevHeadSha.toLowerCase(), baseSha.toLowerCase()],
    message: `Merge branch 'main' into feat/pr`,
  });

  client.comparisons.set(`${baseSha.toLowerCase()}...${prevHeadSha.toLowerCase()}`, {
    status: 'diverged',
    aheadBy: 1,
    behindBy: 1,
    mergeBaseSha: mergeBaseSha.toLowerCase(),
    totalCommits: 1,
    files: prFiles,
  });
  client.comparisons.set(`${mergeBaseSha.toLowerCase()}...${prevHeadSha.toLowerCase()}`, {
    status: 'ahead',
    aheadBy: 1,
    behindBy: 0,
    mergeBaseSha: mergeBaseSha.toLowerCase(),
    totalCommits: 1,
    files: prFiles,
  });
  client.comparisons.set(`${mergeBaseSha.toLowerCase()}...${baseSha.toLowerCase()}`, {
    status: 'ahead',
    aheadBy: 1,
    behindBy: 0,
    mergeBaseSha: mergeBaseSha.toLowerCase(),
    totalCommits: 1,
    files: mainFiles,
  });
  client.comparisons.set(`${prevHeadSha.toLowerCase()}...${newHeadSha.toLowerCase()}`, {
    status: 'ahead',
    aheadBy: 2,
    behindBy: 0,
    mergeBaseSha: prevHeadSha.toLowerCase(),
    totalCommits: 2,
    files: mainFiles,
  });
  client.comparisons.set(`${baseSha.toLowerCase()}...${newHeadSha.toLowerCase()}`, {
    status: 'ahead',
    aheadBy: 2,
    behindBy: 0,
    mergeBaseSha: baseSha.toLowerCase(),
    totalCommits: 2,
    files: prFiles,
  });
}

// ---------------------------------------------------------------------------
// 1. Input parsing (`PR@SHA#COMMENT_ID` & `PR@SHA`) and Dry-run (zero writes)
// ---------------------------------------------------------------------------

test('parseBatchEntries parses PR@SHA#COMMENT_ID and PR@SHA entries and rejects malformed input', () => {
  const entries = parseBatchEntries(
    `371@${SHA_1.toUpperCase()}#${COMMENT_ID_1},\n 373@${SHA_2}#${COMMENT_ID_2} 374@${SHA_3}`,
  );
  assert.deepEqual(entries, [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
    { prNumber: 373, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 },
    { prNumber: 374, expectedHeadSha: SHA_3 },
  ]);

  assert.throws(() => parseBatchEntries('   '), /empty/i);
  assert.throws(() => parseBatchEntries('371'), /Expected format/);
  assert.throws(() => parseBatchEntries(`0@${SHA_1}`), /positive integer/);
  assert.throws(() => parseBatchEntries('371@abc1234'), /40-character/);
  assert.throws(() => parseBatchEntries(`371@${SHA_1}#notanumber`), /numeric GitHub issue comment ID/);
  assert.throws(() => parseBatchEntries(`371@${SHA_1}#0`), /numeric GitHub issue comment ID/);
  assert.throws(() => parseBatchEntries(`371@${SHA_1}#1#2`), /at most one #REVIEW_COMMENT_ID/);
  assert.throws(() => parseBatchEntries(`371@${SHA_1},371@${SHA_2}`), /Duplicate PR #371/);
});

test('dry-run validates owner-attested entries with zero writes and surfaces inaccessible-protection notice', async () => {
  const client = new MockGitHubClient();
  client.policy = makePolicy({ protectionAccessible: false });
  client.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));
  client.prs.set(373, makePr({ number: 373, headRefOid: SHA_2, mergeStateStatus: 'BEHIND' }, COMMENT_ID_2));

  const outcome = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [
      { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
      { prNumber: 373, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 },
    ],
    authorizedBy: 'ContraPhilosophy',
    dryRun: true,
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.dryRun, true);
  assert.equal(outcome.action, 'dry-run');
  assert.match(outcome.protectionNotice ?? '', /403/);
  assert.equal(client.saveCount, 0);
  assert.equal(client.updates.length, 0);
  assert.equal(client.merges.length, 0);

  const preflight = await runPreflight(client, 'Bibleberry', 'Bibleberry', [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
  ]);
  assert.equal(preflight.ok, true);
  assert.equal(client.saveCount, 0);
});

// ---------------------------------------------------------------------------
// 2. Unattended 3-PR batch with single owner approval + immutable run manifest
// ---------------------------------------------------------------------------

test('unattended 3-PR batch merges current PR #1 without extra CI, then updates & merges PR #2 and PR #3 on workflow_run wakeups with verified immutable manifest', async () => {
  const client = new MockGitHubClient();
  let clockMs = Date.parse('2026-11-27T19:00:00.000Z');
  const now = () => new Date(clockMs).toISOString();

  const entries: BatchEntry[] = [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
    { prNumber: 373, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 },
    { prNumber: 374, expectedHeadSha: SHA_3, reviewCommentId: COMMENT_ID_3 },
  ];

  client.mainSha = MAIN_0;
  client.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));
  client.prs.set(373, makePr({ number: 373, headRefOid: SHA_2, mergeStateStatus: 'CLEAN' }, COMMENT_ID_2));
  client.prs.set(374, makePr({ number: 374, headRefOid: SHA_3, mergeStateStatus: 'CLEAN' }, COMMENT_ID_3));

  // Emit digest-bound immutable manifest BEFORE artifact upload (matching workflow emit-manifest step).
  const prepared = await prepareAuthorizedManifest(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries,
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '5001',
    requireWorkflowApprovalRecord: true,
    now,
  });
  assert.equal(prepared.ok, true);
  assert.ok(prepared.manifest);
  assert.ok(prepared.manifest.entries.every((e) => Boolean(e.reviewCommentDigest)));
  client.manifestsByRunId.set('5001', prepared.manifest);

  client.onMerge = (prNum) => {
    if (prNum === 371) {
      client.prs.set(373, makePr({ number: 373, headRefOid: SHA_2, mergeStateStatus: 'BEHIND' }, COMMENT_ID_2));
      client.prs.set(374, makePr({ number: 374, headRefOid: SHA_3, mergeStateStatus: 'BEHIND' }, COMMENT_ID_3));
      client.comparisons.set(`${MAIN_1}...${SHA_2}`, {
        status: 'diverged',
        aheadBy: 1,
        behindBy: 1,
        mergeBaseSha: MAIN_0,
        totalCommits: 1,
      });
      return MAIN_1;
    }
    if (prNum === 373) {
      client.comparisons.set(`${MAIN_2}...${SHA_3}`, {
        status: 'diverged',
        aheadBy: 1,
        behindBy: 2,
        mergeBaseSha: MAIN_0,
        totalCommits: 1,
      });
      return MAIN_2;
    }
    return MAIN_3;
  };

  const started = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries,
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '5001',
    requireWorkflowApprovalRecord: true,
    authorizedManifest: prepared.manifest,
    now,
  });

  assert.equal(started.ok, true);
  assert.equal(started.action, 'updating');
  assert.deepEqual(client.merges, [{ prNumber: 371, expectedHeadSha: SHA_1, mergeMethod: 'squash' }]);
  assert.deepEqual(client.updates, [{ prNumber: 373, expectedHeadSha: SHA_2 }]);
  assert.ok((client.state as BatchState).entries[1].reviewCommentDigest, 'Comment body digest must be captured at start');

  // PR #373 synchronize -> verify clean disjoint provenance -> awaiting_checks.
  setupCleanIntegrationProvenance(client, {
    mergeBaseSha: MAIN_0,
    prevHeadSha: SHA_2,
    baseSha: MAIN_1,
    newHeadSha: SHA_2_UPDATED,
    prFiles: [{ filename: 'src/pr373.ts', status: 'added', sha: 'blob-373' }],
    mainFiles: [{ filename: 'src/pr371.ts', status: 'added', sha: 'blob-371' }],
  });
  client.prs.set(
    373,
    makePr({
      number: 373,
      headRefOid: SHA_2_UPDATED,
      mergeStateStatus: 'BLOCKED',
      issueComments: {
        pageInfo: { hasNextPage: false },
        nodes: [makeApprovedReviewComment(373, SHA_2, COMMENT_ID_2)],
      },
      statusCheckRollup: {
        state: 'PENDING',
        contexts: {
          pageInfo: { hasNextPage: false },
          nodes: [{ __typename: 'CheckRun', name: 'Build reader application', status: 'IN_PROGRESS', conclusion: null, headSha: SHA_2_UPDATED }],
        },
      },
    }),
  );

  clockMs += 20_000;
  const sync373 = await handlePullRequestSynchronize(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    prNumber: 373,
    requireWorkflowApprovalRecord: true,
    now,
  });
  assert.equal(sync373.action, 'awaiting_checks');

  // Ordinary PR CI finishes -> workflow_run wakeup merges PR #373 and updates PR #374.
  client.prs.set(
    373,
    makePr({
      number: 373,
      headRefOid: SHA_2_UPDATED,
      mergeStateStatus: 'CLEAN',
      issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(373, SHA_2, COMMENT_ID_2)] },
    }),
  );
  clockMs += 180_000;
  const ci373 = await handleChecksCompleted(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    headSha: SHA_2_UPDATED,
    requireWorkflowApprovalRecord: true,
    now,
  });
  assert.equal(ci373.action, 'updating');
  assert.equal(client.merges.length, 2);
  assert.deepEqual(client.updates[1], { prNumber: 374, expectedHeadSha: SHA_3 });

  // PR #374 synchronize + CI pass -> merges automatically and completes batch unattended!
  setupCleanIntegrationProvenance(client, {
    mergeBaseSha: MAIN_0,
    prevHeadSha: SHA_3,
    baseSha: MAIN_2,
    newHeadSha: SHA_3_UPDATED,
    prFiles: [{ filename: 'src/pr374.ts', status: 'added', sha: 'blob-374' }],
    mainFiles: [
      { filename: 'src/pr371.ts', status: 'added', sha: 'blob-371' },
      { filename: 'src/pr373.ts', status: 'added', sha: 'blob-373' },
    ],
  });
  client.prs.set(
    374,
    makePr({
      number: 374,
      headRefOid: SHA_3_UPDATED,
      mergeStateStatus: 'CLEAN',
      issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(374, SHA_3, COMMENT_ID_3)] },
    }),
  );

  clockMs += 180_000;
  const completed = await handlePullRequestSynchronize(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    prNumber: 374,
    requireWorkflowApprovalRecord: true,
    now,
  });
  assert.equal(completed.action, 'completed');
  assert.deepEqual((client.state as BatchState).completedPrNumbers, [371, 373, 374]);
});

// ---------------------------------------------------------------------------
// 3. Blocker A Tests: Public-repo external APPROVED, quoted/spoofed review text,
//    shared-account attestation, digest immutability, stale/superseded evidence,
//    and actual repository disposition format
// ---------------------------------------------------------------------------

test('rejects arbitrary non-author external APPROVED reviews in public repos, quoted/fenced/prose spoofing, unattested comments, edited digests, and superseded evidence', () => {
  // 1. Strict parser checks on quoted, fenced, prose, and real repository format.
  assert.equal(
    parseStructuredIndependentReviewComment(
      `> **Claude Says | Issue #367 | PR #375 | Independent Review | exact HEAD \`${SHA_1}\`**\n> \n> **Disposition: CODE APPROVED.**`,
    ).kind,
    'none',
    'Quoted Independent Review block MUST be ignored',
  );
  assert.equal(
    parseStructuredIndependentReviewComment(
      `\`\`\`md\n**Claude Says | Issue #367 | PR #375 | Independent Review | exact HEAD \`${SHA_1}\`**\n\n**Disposition: CODE APPROVED.**\n\`\`\``,
    ).kind,
    'none',
    'Fenced code-block review MUST be ignored',
  );
  assert.equal(
    parseStructuredIndependentReviewComment(
      `Implementation summary: Independent Review will check exact HEAD \`${SHA_1}\`. Hopefully Disposition: CODE APPROVED soon!`,
    ).kind,
    'none',
    'Implementation-agent prose mentioning Independent Review + Disposition MUST be ignored',
  );
  // Real repository comment format from PR #375 (#7230996406)!
  const realParsed = parseStructuredIndependentReviewComment(
    `**Claude Says | [Issue #367](https://github.com/Bibleberry/Bibleberry/issues/367) | PR #375 | Independent Review | exact HEAD \`${SHA_1}\`**\n\n**Disposition: CODE APPROVED — bounded CI coverage repair.** No material code corrections requested.`,
  );
  assert.equal(realParsed.kind, 'approved');
  assert.equal(realParsed.prNumber, 375);
  assert.equal(realParsed.reviewedHeadSha, SHA_1);

  const negativeCases: Array<{
    name: string;
    entry: BatchEntry;
    pr: PullRequestSnapshot;
    policy?: RepositoryPolicy;
    authorizedNativeReviewers?: string[];
    expected: RegExp;
  }> = [
    {
      name: 'arbitrary external non-author APPROVED on public repo (requiredCount=0)',
      entry: { prNumber: 180, expectedHeadSha: SHA_1 },
      pr: makePr({
        number: 180,
        author: { login: 'ContraPhilosophy' },
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [] },
        latestReviews: {
          nodes: [{ state: 'APPROVED', author: { login: 'random-stranger' }, commit: { oid: SHA_1 } }],
        },
      }),
      expected: /not in authorizedNativeReviewers; public-repo non-author is not a trusted reviewer identity/,
    },
    {
      name: 'arbitrary external non-author APPROVED on public repo (requiredCount=1)',
      entry: { prNumber: 180, expectedHeadSha: SHA_1 },
      pr: makePr({
        number: 180,
        author: { login: 'ContraPhilosophy' },
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [] },
        latestReviews: {
          nodes: [{ state: 'APPROVED', author: { login: 'random-stranger' }, commit: { oid: SHA_1 } }],
        },
      }),
      policy: makePolicy({ requiredApprovingReviewCount: 1 }),
      expected: /unauthorized identity \[random-stranger\]/,
    },
    {
      name: 'unattested shared-account comment (missing #COMMENT_ID) is rejected',
      entry: { prNumber: 180, expectedHeadSha: SHA_1 },
      pr: makePr({ number: 180, headRefOid: SHA_1 }, COMMENT_ID_1),
      expected: /no owner-attested review comment ID.*specify PR@SHA#REVIEW_COMMENT_ID/,
    },
    {
      name: 'owner-attested comment ID pointing to quoted review text is rejected',
      entry: { prNumber: 180, expectedHeadSha: SHA_1, reviewCommentId: '9001' },
      pr: makePr({
        number: 180,
        issueComments: {
          pageInfo: { hasNextPage: false },
          nodes: [
            {
              id: '9001',
              author: { login: 'ContraPhilosophy' },
              createdAt: '2026-11-27T17:00:00.000Z',
              body: `> **Test | Issue #202 | PR #180 | Independent Review | exact HEAD \`${SHA_1}\`**\n> **Disposition: CODE APPROVED.**`,
            },
          ],
        },
      }),
      expected: /does not match the strict top-level Independent Review format/,
    },
    {
      name: 'owner-attested comment ID citing wrong PR number (#999 on PR #180) is rejected',
      entry: { prNumber: 180, expectedHeadSha: SHA_1, reviewCommentId: '9002' },
      pr: makePr({
        number: 180,
        issueComments: {
          pageInfo: { hasNextPage: false },
          nodes: [makeApprovedReviewComment(999, SHA_1, '9002')],
        },
      }),
      expected: /cites PR #999, not PR #180/,
    },
    {
      name: 'owner-attested comment ID citing older SHA is rejected as stale',
      entry: { prNumber: 180, expectedHeadSha: SHA_1, reviewCommentId: '9003' },
      pr: makePr({
        number: 180,
        issueComments: {
          pageInfo: { hasNextPage: false },
          nodes: [makeApprovedReviewComment(180, SHA_2, '9003')],
        },
      }),
      expected: /comment #9003 is stale/,
    },
    {
      name: 'owner-attested comment edited after authorization (digest mismatch) is rejected',
      entry: {
        prNumber: 180,
        expectedHeadSha: SHA_1,
        reviewCommentId: COMMENT_ID_1,
        reviewCommentDigest: 'deadbeef'.repeat(8),
      },
      pr: makePr({ number: 180, headRefOid: SHA_1 }, COMMENT_ID_1),
      expected: /edited after batch authorization \(comment digest mismatch\)/,
    },
    {
      name: 'chronologically later CHANGES REQUESTED supersedes attested CODE APPROVED comment',
      entry: { prNumber: 180, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
      pr: makePr({
        number: 180,
        issueComments: {
          pageInfo: { hasNextPage: false },
          nodes: [
            makeApprovedReviewComment(180, SHA_1, COMMENT_ID_1, 'ContraPhilosophy', '2026-11-27T17:00:00.000Z'),
            {
              id: '9004',
              author: { login: 'ContraPhilosophy' },
              createdAt: '2026-11-27T18:00:00.000Z',
              body: `**Copper Turnstile | Issue #202 | PR #180 | Independent re-review | exact HEAD \`${SHA_1}\`**\n\n**Disposition: CHANGES REQUESTED — defect found.**`,
            },
          ],
        },
      }),
      expected: /superseded by a later blocking disposition.*CHANGES REQUESTED/,
    },
    {
      name: 'authorized native reviewer with null commit OID is rejected',
      entry: { prNumber: 180, expectedHeadSha: SHA_1 },
      pr: makePr({
        number: 180,
        author: { login: 'ContraPhilosophy' },
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [] },
        latestReviews: {
          nodes: [{ state: 'APPROVED', author: { login: 'bibleberry-reviewer' }, commit: { oid: null } }],
        },
      }),
      authorizedNativeReviewers: ['bibleberry-reviewer'],
      expected: /missing\/null commit OID/,
    },
    {
      name: 'untrusted external commenter cannot back owner-attested comment ID',
      entry: { prNumber: 180, expectedHeadSha: SHA_1, reviewCommentId: '9005' },
      pr: makePr({
        number: 180,
        issueComments: {
          pageInfo: { hasNextPage: false },
          nodes: [makeApprovedReviewComment(180, SHA_1, '9005', 'random-public-user')],
        },
      }),
      expected: /untrusted author "random-public-user"/,
    },
    {
      name: 'zero reviews fails closed',
      entry: { prNumber: 180, expectedHeadSha: SHA_1 },
      pr: makePr({
        number: 180,
        latestReviews: { nodes: [] },
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [] },
      }),
      expected: /no authorized native review and no owner-attested review comment ID/,
    },
  ];

  for (const c of negativeCases) {
    const res = evaluatePullRequestPreflight(c.pr, c.entry, 'Bibleberry/Bibleberry', undefined, {
      policy: c.policy ?? makePolicy(),
      authorizedNativeReviewers: c.authorizedNativeReviewers,
    });
    assert.equal(res.ok, false, `${c.name} MUST fail closed`);
    assert.match(res.reasons.join(' '), c.expected, `${c.name} reason mismatch`);
  }

  // Positive: dedicated authorized native reviewer with non-null exact commit OID passes without #COMMENT_ID!
  const dedicatedNativePass = evaluatePullRequestPreflight(
    makePr({
      number: 180,
      author: { login: 'ContraPhilosophy' },
      issueComments: { pageInfo: { hasNextPage: false }, nodes: [] },
      latestReviews: {
        nodes: [{ state: 'APPROVED', author: { login: 'bibleberry-reviewer' }, commit: { oid: SHA_1 } }],
      },
    }),
    { prNumber: 180, expectedHeadSha: SHA_1 },
    'Bibleberry/Bibleberry',
    undefined,
    {
      policy: makePolicy(),
      authorizedNativeReviewers: ['bibleberry-reviewer'],
    },
  );
  assert.equal(dedicatedNativePass.ok, true);
  assert.equal(dedicatedNativePass.reviewEvidence?.source, 'native-review');

  // Positive: owner-attested comment with matching digest passes!
  const commentNode = makeApprovedReviewComment(180, SHA_1, COMMENT_ID_1);
  const attestedPass = evaluateIndependentReviewComments({
    pr: makePr({ number: 180, headRefOid: SHA_1, issueComments: { pageInfo: { hasNextPage: false }, nodes: [commentNode] } }),
    reviewedHeadSha: SHA_1,
    attestedCommentId: COMMENT_ID_1,
    expectedCommentDigest: computeCommentBodyDigest(commentNode.body),
  });
  assert.equal(attestedPass.approved, true);
  assert.equal(attestedPass.evidence?.source, 'owner-attested-comment');
});

// ---------------------------------------------------------------------------
// 4. Blocker B Tests: Substitution attack using an existing valid approved run,
//    non-start run replay, wrong workflow/branch, and ZIP manifest extraction
// ---------------------------------------------------------------------------

test('defeats entry-list substitution attack using a recomputed checksum and an existing valid approved start run', async () => {
  const client = new MockGitHubClient();

  // Original owner-approved run 5001 authorized ONLY PR #371@SHA_1#COMMENT_ID_1 (with digest bound).
  const digest1 = computeCommentBodyDigest(makeApprovedReviewComment(371, SHA_1, COMMENT_ID_1).body);
  const digest2 = computeCommentBodyDigest(makeApprovedReviewComment(999, SHA_2, COMMENT_ID_2).body);
  const originalEntries: BatchEntry[] = [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1, reviewCommentDigest: digest1 },
  ];
  registerManifest(client, '5001', originalEntries);

  // Attacker modifies MERGE_QUEUE_BATCH_STATE to substitute PR #999@SHA_2, RECOMPUTES a valid
  // stateChecksum, and points workflowRunId to the genuinely approved run 5001!
  const substitutedEntries: BatchEntry[] = [
    { prNumber: 999, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2, reviewCommentDigest: digest2 },
  ];
  client.prs.set(999, makePr({ number: 999, headRefOid: SHA_2 }, COMMENT_ID_2));
  client.state = {
    version: 2,
    revision: 1,
    batchId: 'batch-run-5001',
    stateChecksum: computeStateChecksum({
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: substitutedEntries,
      integrationPolicy: 'integration-only',
      mergeMethod: 'squash',
    }),
    status: 'running',
    createdAt: '2026-11-27T19:00:00.000Z',
    updatedAt: '2026-11-27T19:00:00.000Z',
    authorizedBy: 'ContraPhilosophy',
    approvedBy: 'ContraPhilosophy',
    integrationPolicy: 'integration-only',
    mergeMethod: 'squash',
    workflowRunId: '5001',
    entries: substitutedEntries,
    nextIndex: 0,
    activePrNumber: 999,
    activeReviewedHeadSha: SHA_2,
    activeHeadSha: SHA_2,
    integrationUpdates: [],
    completedPrNumbers: [],
    completedMerges: [],
    nextAction: 'Substituted PR #999',
  };

  const res = await reconcileBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    requireWorkflowApprovalRecord: true,
  });

  assert.equal(res.action, 'stopped');
  assert.match(res.message, /does not match immutable manifest entry.*approved start run 5001/);
  assert.equal(client.merges.length, 0, 'Substituted PR #999 MUST NEVER be merged');

  // Missing manifest artifact also fails closed!
  client.manifestsByRunId.set('5001', null);
  client.state = {
    ...(client.state as BatchState),
    status: 'running',
    entries: originalEntries,
    activePrNumber: 371,
    activeReviewedHeadSha: SHA_1,
    activeHeadSha: SHA_1,
    stateChecksum: computeStateChecksum({
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: originalEntries,
      integrationPolicy: 'integration-only',
      mergeMethod: 'squash',
    }),
  };
  const missingManifestRes = await reconcileBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(missingManifestRes.action, 'stopped');
  assert.match(missingManifestRes.message, /Missing immutable authorization manifest artifact/);
  assert.equal(client.merges.length, 0);
});

test('extractSingleFileFromZip and createGitHubClient verify owner-dispatched run metadata, job execution, and immutable ZIP manifest without environment approval', async () => {
  const manifest = buildAuthorizedManifest({
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    workflowRunId: '6001',
    authorizedBy: 'ContraPhilosophy',
    mergeMethod: 'squash',
    integrationPolicy: 'integration-only',
    entries: [{ prNumber: 375, expectedHeadSha: SHA_1, reviewCommentId: '7230996406' }],
  });

  // Verify both Deflate (streaming data-descriptor) and Store ZIP extraction!
  const deflatedZip = buildTestZip('copper-turnstile-auth-manifest.json', JSON.stringify(manifest), true);
  const storedZip = buildTestZip('copper-turnstile-auth-manifest.json', JSON.stringify(manifest), false);
  assert.deepEqual(JSON.parse(extractSingleFileFromZip(deflatedZip, 'copper-turnstile-auth-manifest.json').toString('utf8')), manifest);
  assert.deepEqual(JSON.parse(extractSingleFileFromZip(storedZip, 'copper-turnstile-auth-manifest.json').toString('utf8')), manifest);

  // Test createGitHubClient.verifyWorkflowApproval rejects non-start runs (abort/reconcile/dry-run),
  // forged actor, non-main branch, untrusted workflow path, and non-workflow_dispatch events,
  // while accepting genuine owner-authenticated start/reconcile/abort runs without /approvals!
  const originalFetch = globalThis.fetch;
  let mockRunEvent = 'workflow_dispatch';
  let mockRunBranch = 'main';
  let mockRunPath = COORDINATOR_WORKFLOW_PATH;
  let mockRunActor = 'ContraPhilosophy';
  let mockJobs: Array<{ name: string; status: string; conclusion: string | null }> = [
    { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
    { name: START_JOB_NAME, status: 'completed', conclusion: 'success' },
  ];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/actions/runs/6001')) {
      return new Response(
        JSON.stringify({
          path: mockRunPath,
          event: mockRunEvent,
          head_branch: mockRunBranch,
          run_attempt: 1,
          actor: { login: mockRunActor },
          triggering_actor: { login: mockRunActor },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        }),
        { status: 200 },
      );
    }
    if (url.includes('/actions/runs/6001/jobs')) {
      return new Response(JSON.stringify({ jobs: mockJobs }), { status: 200 });
    }
    if (url.includes('/actions/runs/6001/artifacts')) {
      return new Response(
        JSON.stringify({
          artifacts: [
            {
              id: 88,
              name: 'copper-turnstile-auth-manifest-6001',
              expired: false,
              archive_download_url: 'https://api.github.com/repos/Bibleberry/Bibleberry/actions/artifacts/88/zip',
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/actions/artifacts/88/zip')) {
      return new Response(Buffer.from(deflatedZip), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  }) as typeof fetch;

  try {
    const gh = createGitHubClient('test-token', 'read-token');

    // Genuine completed start run succeeds and downloads immutable manifest.
    const okAuth = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
        expectedPreflightJobName: PREFLIGHT_JOB_NAME,
      },
    );
    assert.equal(okAuth.ok, true);
    assert.equal(okAuth.hasExpectedJob, true);
    assert.equal(okAuth.approvedBy, 'ContraPhilosophy');

    const fetchedManifest = await gh.getAuthorizedManifest!('Bibleberry', 'Bibleberry', '6001');
    assert.deepEqual(fetchedManifest, manifest);

    // Originating start run with in-progress START_JOB_NAME succeeds only when allowInProgressJob=true.
    mockJobs = [
      { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
      { name: START_JOB_NAME, status: 'in_progress', conclusion: null },
    ];
    const inProgressStart = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
        expectedPreflightJobName: PREFLIGHT_JOB_NAME,
        allowInProgressJob: true,
      },
    );
    assert.equal(inProgressStart.ok, true);

    const continuationOnInProgress = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
        expectedPreflightJobName: PREFLIGHT_JOB_NAME,
        allowInProgressJob: false,
      },
    );
    assert.equal(continuationOnInProgress.ok, false);
    assert.match(continuationOnInProgress.reason ?? '', /did not execute "Authorize and start direct-merge batch"/);

    // Replaying an `abort` run (wrong job name) fails closed!
    mockJobs = [{ name: ABORT_JOB_NAME, status: 'in_progress', conclusion: null }];
    const abortReplay = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
      },
    );
    assert.equal(abortReplay.ok, false);
    assert.match(abortReplay.reason ?? '', /did not execute "Authorize and start direct-merge batch"/);

    // Abort and reconcile runs verify their own jobs without environment approval.
    const abortSelf = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: ABORT_JOB_NAME,
        allowInProgressJob: true,
      },
    );
    assert.equal(abortSelf.ok, true);

    mockJobs = [{ name: RECONCILE_JOB_NAME, status: 'in_progress', conclusion: null }];
    const reconcileSelf = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: RECONCILE_JOB_NAME,
        allowInProgressJob: true,
      },
    );
    assert.equal(reconcileSelf.ok, true);

    // Forged / unauthorized actor fails closed!
    mockJobs = [
      { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
      { name: START_JOB_NAME, status: 'completed', conclusion: 'success' },
    ];
    mockRunActor = 'rogue-contributor';
    const actorFail = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      { expectedHeadBranch: 'main' },
    );
    assert.equal(actorFail.ok, false);
    assert.match(actorFail.reason ?? '', /actor "rogue-contributor" is not in authorized owners/);

    // Non-main branch run fails closed!
    mockRunActor = 'ContraPhilosophy';
    mockRunBranch = 'feat/rogue';
    const branchFail = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      { expectedHeadBranch: 'main' },
    );
    assert.equal(branchFail.ok, false);
    assert.match(branchFail.reason ?? '', /head_branch was "feat\/rogue", expected "main"/);

    // Unrelated / untrusted PR workflow path fails closed!
    mockRunBranch = 'main';
    mockRunPath = '.github/workflows/other.yml';
    const pathFail = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      { expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH },
    );
    assert.equal(pathFail.ok, false);
    assert.match(pathFail.reason ?? '', /executed "\.github\/workflows\/other\.yml"/);

    // Non-workflow_dispatch event (schedule / pull_request) fails closed!
    mockRunPath = COORDINATOR_WORKFLOW_PATH;
    mockRunEvent = 'schedule';
    const eventFail = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      { expectedEvent: 'workflow_dispatch' },
    );
    assert.equal(eventFail.ok, false);
    assert.match(eventFail.reason ?? '', /event was "schedule", expected "workflow_dispatch"/);

    mockRunEvent = 'pull_request';
    const prEventFail = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '6001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      { expectedEvent: 'workflow_dispatch' },
    );
    assert.equal(prEventFail.ok, false);
    assert.match(prEventFail.reason ?? '', /event was "pull_request", expected "workflow_dispatch"/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---------------------------------------------------------------------------
// 5. Protection safety, provenance, checks, concurrent merges, legacy v1, abort
// ---------------------------------------------------------------------------

test('fails closed on inaccessible/unsafe branch protection, overlapping files, truncated compare, and bad checks', async () => {
  const unsafe = [
    makePolicy({ protectionAccessible: false }),
    makePolicy({ strictStatusChecks: false }),
    makePolicy({ enforceAdmins: false }),
    makePolicy({ requiredConversationResolution: false }),
    makePolicy({ allowForcePushes: true }),
    makePolicy({ allowDeletions: true }),
    makePolicy({ hasBypassAllowances: true, bypassAllowanceTargets: ['app:rogue'] }),
    makePolicy({ requiredStatusChecks: ['Build reader application'] }),
  ];
  for (const policy of unsafe) {
    assert.equal(evaluateBranchProtectionSafety(policy).ok, false);
  }

  // Overlapping files hold immediately under integration-only policy.
  const cOverlap = new MockGitHubClient();
  cOverlap.mainSha = MAIN_1;
  cOverlap.prs.set(373, makePr({ number: 373, headRefOid: SHA_2, mergeStateStatus: 'BEHIND' }, COMMENT_ID_2));
  cOverlap.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 1, mergeBaseSha: MAIN_0, totalCommits: 1 });
  setupCleanIntegrationProvenance(cOverlap, {
    mergeBaseSha: MAIN_0,
    prevHeadSha: SHA_2,
    baseSha: MAIN_1,
    newHeadSha: SHA_2_UPDATED,
    prFiles: [{ filename: 'src/shared.ts', status: 'modified', sha: 'blob-pr' }],
    mainFiles: [{ filename: 'src/shared.ts', status: 'modified', sha: 'blob-main' }],
  });
  cOverlap.onUpdateBranch = () => {
    cOverlap.prs.set(373, makePr({ number: 373, headRefOid: SHA_2_UPDATED, issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(373, SHA_2, COMMENT_ID_2)] } }));
  };
  const rOverlap = await startBatch(cOverlap, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 373, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 }],
    authorizedBy: 'ContraPhilosophy',
  });
  assert.equal(rOverlap.action, 'held');
  assert.equal(cOverlap.merges.length, 0);

  // Truncated compare diff (300 files) rejected.
  const cTrunc = new MockGitHubClient();
  setupCleanIntegrationProvenance(cTrunc, { mergeBaseSha: MAIN_0, prevHeadSha: SHA_2, baseSha: MAIN_1, newHeadSha: SHA_2_UPDATED });
  cTrunc.comparisons.set(`${MAIN_0}...${MAIN_1}`, { status: 'ahead', aheadBy: 1, behindBy: 0, mergeBaseSha: MAIN_0, totalCommits: 1, files: [], filesTruncated: true });
  const rTrunc = await verifyIntegrationUpdateProvenance(cTrunc, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    prNumber: 373,
    previousHeadSha: SHA_2,
    newHeadSha: SHA_2_UPDATED,
    expectedBaseSha: MAIN_1,
    currentMainSha: MAIN_1,
    requestedAt: '2026-11-27T18:00:00.000Z',
  });
  assert.equal(rTrunc.ok, false);
  assert.match(rTrunc.reason ?? '', /300-file comparison limit/);

  // Stale, canceled, skipped-only, and missing checks classified accurately.
  const staleCheck = evaluateCheckVerification({
    pr: makePr({
      statusCheckRollup: {
        state: 'SUCCESS',
        contexts: {
          pageInfo: { hasNextPage: false },
          nodes: [
            { __typename: 'CheckRun', name: 'Build reader application', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: SHA_3 },
            { __typename: 'CheckRun', name: 'Verify Sanity Studio', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: SHA_1 },
          ],
        },
      },
    }),
    candidateHeadSha: SHA_1,
    requiredChecks: ['Build reader application', 'Verify Sanity Studio'],
    protectionAccessible: true,
  });
  assert.equal(staleCheck.verdict, 'failed');
  assert.deepEqual(staleCheck.staleChecks, ['Build reader application']);
});

test('handles concurrent manual merges, interrupted merge recovery, legacy v1 preservation, and cancellation across stages', async () => {
  // Concurrent manual merge advancing main during merge -> transitions to behind update!
  const cAdv = new MockGitHubClient();
  cAdv.mainSha = MAIN_0;
  cAdv.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));
  cAdv.mergePullRequest = async (_o, _r, prNumber, expectedHeadSha, mergeMethod) => {
    cAdv.merges.push({ prNumber, expectedHeadSha, mergeMethod });
    cAdv.mainSha = MAIN_1;
    cAdv.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, mergeStateStatus: 'BEHIND' }, COMMENT_ID_1));
    cAdv.comparisons.set(`${MAIN_1}...${SHA_1}`, { status: 'diverged', aheadBy: 1, behindBy: 1, mergeBaseSha: MAIN_0 });
    throw new Error('GitHub REST HTTP 409: Base branch was modified.');
  };
  const rAdv = await startBatch(cAdv, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
  });
  assert.equal(rAdv.action, 'updating');
  assert.deepEqual(cAdv.updates, [{ prNumber: 371, expectedHeadSha: SHA_1 }]);

  // External manual merge outside merging stage stops instead of counting as verified batch completion.
  const cExt = new MockGitHubClient();
  const extCommentDigest = computeCommentBodyDigest(makeApprovedReviewComment(371, SHA_1, COMMENT_ID_1).body);
  const extEntries: BatchEntry[] = [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1, reviewCommentDigest: extCommentDigest },
  ];
  cExt.state = {
    version: 2,
    revision: 2,
    batchId: 'batch-ext',
    stateChecksum: computeStateChecksum({
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: extEntries,
      integrationPolicy: 'integration-only',
      mergeMethod: 'squash',
    }),
    status: 'awaiting_checks',
    createdAt: '2026-11-27T18:00:00.000Z',
    updatedAt: '2026-11-27T18:01:00.000Z',
    authorizedBy: 'ContraPhilosophy',
    integrationPolicy: 'integration-only',
    mergeMethod: 'squash',
    entries: extEntries,
    nextIndex: 0,
    activePrNumber: 371,
    activeReviewedHeadSha: SHA_1,
    activeHeadSha: SHA_1,
    integrationUpdates: [],
    completedPrNumbers: [],
    completedMerges: [],
    nextAction: 'Waiting',
  };
  cExt.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, state: 'MERGED', mergeCommit: { oid: MAIN_2 } }, COMMENT_ID_1));
  const rExt = await handlePullRequestClosed(cExt, { owner: 'Bibleberry', repo: 'Bibleberry', prNumber: 371, merged: true });
  assert.equal(rExt.action, 'stopped');
  assert.match(rExt.message, /unverified manual merge/);

  // Legacy v1 active batch preserved & safely aborted with dequeuePullRequest.
  const cLeg = new MockGitHubClient();
  const legacy: LegacyBatchStateV1 = {
    version: 1,
    revision: 3,
    batchId: 'batch-v1',
    status: 'enqueuing',
    createdAt: '2026-11-17T12:00:00.000Z',
    updatedAt: '2026-11-17T12:00:00.000Z',
    authorizedBy: 'ContraPhilosophy',
    entries: [{ prNumber: 180, expectedHeadSha: SHA_1 }],
    nextIndex: 0,
    activePrNumber: 180,
    activeHeadSha: SHA_1,
    completedPrNumbers: [],
  };
  cLeg.state = legacy;
  cLeg.prs.set(180, makePr({ id: 'PR_180', number: 180, headRefOid: SHA_1, isInMergeQueue: true }));
  const abLeg = await abortBatch(cLeg, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    actor: 'ContraPhilosophy',
    reason: 'Retire legacy v1',
    workflowRunId: '777',
  });
  assert.equal(abLeg.aborted, true);
  assert.deepEqual(cLeg.dequeued, ['PR_180']);
});

// ---------------------------------------------------------------------------
// 6. Workflow Trust Boundary, Environment Isolation, Manifest Upload & Wakeup
// ---------------------------------------------------------------------------

test('workflow enforces default-branch control plane, main-only runtime environment, immutable manifest upload, workflow_run wakeup, and zero untrusted interpolation', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/merge-queue-batch.yml', import.meta.url),
    'utf8',
  );

  assert.match(workflow, /^permissions: \{\}\s*$/m);
  assert.doesNotMatch(workflow, /^ {2}pull_request:/m);
  assert.doesNotMatch(workflow, /^ {2}check_suite:/m);
  assert.doesNotMatch(workflow, /^ {2}merge_group:/m);
  assert.match(workflow, /^ {2}pull_request_target:\s*\n(?:\s*#.*\n)*\s*types: \[closed, synchronize\]\s*\n\s*branches: \[main\]/m);
  assert.match(workflow, /^ {2}workflow_run:\s*\n/m);

  // Immutable start-run authorization manifest emitted with live tokens BEFORE upload-artifact and bound into start.
  assert.match(workflow, /scripts\/ci\/merge-queue-batch\.ts emit-manifest/);
  assert.match(workflow, /MANIFEST_PATH: \$\{\{ runner\.temp \}\}\/copper-turnstile-auth-manifest\.json/);
  assert.match(workflow, /uses: actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(workflow, /name: copper-turnstile-auth-manifest-\$\{\{ github\.run_id \}\}/);

  // Uses shared .nvmrc Node version pinning from accepted #375 across all 7 setup-node steps.
  assert.equal((workflow.match(/node-version-file: \.nvmrc/g) ?? []).length, 7);
  assert.doesNotMatch(workflow, /node-version:\s*['"]?\d+/);

  // Never lists coordinator itself in workflow_run and never downloads untrusted PR workflow artifacts.
  const workflowRunSection = workflow.slice(workflow.indexOf('  workflow_run:'), workflow.indexOf('  schedule:'));
  assert.doesNotMatch(workflowRunSection, /Copper Turnstile|Merge Queue Batch/);
  assert.doesNotMatch(workflow, /download-artifact/i);

  // All 5 runtime jobs use main-only copper-turnstile-runtime; owner-authenticated workflow_dispatch on main is the single approval (no merge-queue-approval gate).
  assert.equal((workflow.match(/environment: copper-turnstile-runtime/g) ?? []).length, 5);
  assert.equal((workflow.match(/environment: merge-queue-approval/g) ?? []).length, 0);
  assert.match(workflow, /authorize-and-start:\s*\n\s*name: Authorize and start direct-merge batch\s*\n\s*needs: \[preflight\]\s*\n\s*if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.action == 'start' && github\.ref == 'refs\/heads\/main' && github\.actor == 'ContraPhilosophy' && github\.triggering_actor == 'ContraPhilosophy' && github\.run_attempt == 1 \}\}/);
  assert.match(workflow, /reconcile:\s*\n\s*name: Reconcile interrupted batch state\s*\n\s*if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.action == 'reconcile' && github\.ref == 'refs\/heads\/main' && github\.actor == 'ContraPhilosophy' && github\.triggering_actor == 'ContraPhilosophy' && github\.run_attempt == 1 \}\}/);
  assert.match(workflow, /abort:\s*\n\s*name: Cancel active or held batch\s*\n\s*if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.action == 'abort' && github\.ref == 'refs\/heads\/main' && github\.actor == 'ContraPhilosophy' && github\.triggering_actor == 'ContraPhilosophy' && github\.run_attempt == 1 \}\}/);
  assert.equal((workflow.match(/uses: actions\/checkout@[0-9a-f]{40}/g) ?? []).length, 7);
  assert.equal((workflow.match(/ref: \$\{\{ github\.event\.repository\.default_branch \}\}/g) ?? []).length, 7);
  assert.equal((workflow.match(/persist-credentials: false/g) ?? []).length, 7);
  assert.equal((workflow.match(/uses: actions\/create-github-app-token@[0-9a-f]{40}/g) ?? []).length, 5);

  assert.doesNotMatch(workflow, /github\.event\.pull_request\.(?:title|body|head\.ref|head\.label)/);
  assert.doesNotMatch(workflow, /github\.event\.workflow_run\.(?:display_title|head_commit\.message)/);
});

// ---------------------------------------------------------------------------
// 7. Complete Authorization Integrity Tests:
//    - reviewCommentDigest bound in immutable start manifest (changed/removed digest)
//    - forged activeHeadSha + provenanceVerified / overlappingFiles attacks
//    - genuine multi-step mechanical integration chain acceptance
//    - #375 / #377 required-check reconciliation
// ---------------------------------------------------------------------------

test('binds reviewCommentDigest into immutable start manifest before upload and defeats removed or replaced digest attacks on start and continuation', async () => {
  const client = new MockGitHubClient();
  client.mainSha = MAIN_0;
  const origComment = makeApprovedReviewComment(371, SHA_1, COMMENT_ID_1);
  const origDigest = computeCommentBodyDigest(origComment.body);
  client.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));

  // 1. prepareAuthorizedManifest captures exact reviewCommentDigest into immutable manifest BEFORE upload.
  const prepared = await prepareAuthorizedManifest(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '7001',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.manifest?.entries[0].reviewCommentDigest, origDigest);
  client.manifestsByRunId.set('7001', prepared.manifest!);

  // 2. Manifest missing reviewCommentDigest for an attested reviewCommentId MUST fail closed at startBatch.
  const digestlessManifest = buildAuthorizedManifest({
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    workflowRunId: '7002',
    authorizedBy: 'ContraPhilosophy',
    mergeMethod: 'squash',
    integrationPolicy: 'integration-only',
    entries: [{ prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
  });
  const startMissingDigest = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '7002',
    requireWorkflowApprovalRecord: true,
    authorizedManifest: digestlessManifest,
  });
  assert.equal(startMissingDigest.ok, false);
  assert.match(startMissingDigest.error ?? '', /missing a valid 64-char SHA-256 reviewCommentDigest/);
  assert.equal(client.merges.length, 0);

  // 3. Comment edited between emit-manifest and startBatch MUST fail closed on start!
  const editedBody = `${origComment.body}\n(Edited after manifest preparation)`;
  const editedDigest = computeCommentBodyDigest(editedBody);
  client.prs.set(
    371,
    makePr({
      number: 371,
      headRefOid: SHA_1,
      issueComments: {
        pageInfo: { hasNextPage: false },
        nodes: [{ ...origComment, body: editedBody }],
      },
    }),
  );
  const startEdited = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '7001',
    requireWorkflowApprovalRecord: true,
    authorizedManifest: prepared.manifest,
  });
  assert.equal(startEdited.ok, false);
  assert.match(startEdited.preflightResults[0]?.reasons.join(' ') ?? '', /comment digest mismatch/);
  assert.equal(client.merges.length, 0);

  // 4. Continuation attack A: Attacker REMOVES reviewCommentDigest from mutable state and recomputes stateChecksum.
  const removedDigestEntries: BatchEntry[] = [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
  ];
  client.state = {
    version: 2,
    revision: 1,
    batchId: 'batch-run-7001',
    stateChecksum: computeStateChecksum({
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: removedDigestEntries,
      integrationPolicy: 'integration-only',
      mergeMethod: 'squash',
    }),
    status: 'running',
    createdAt: '2026-11-27T19:00:00.000Z',
    updatedAt: '2026-11-27T19:00:00.000Z',
    authorizedBy: 'ContraPhilosophy',
    approvedBy: 'ContraPhilosophy',
    integrationPolicy: 'integration-only',
    mergeMethod: 'squash',
    workflowRunId: '7001',
    entries: removedDigestEntries,
    nextIndex: 0,
    activePrNumber: 371,
    activeReviewedHeadSha: SHA_1,
    activeHeadSha: SHA_1,
    integrationUpdates: [],
    completedPrNumbers: [],
    completedMerges: [],
    nextAction: 'Removed digest attack',
  };
  const removedRes = await reconcileBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(removedRes.action, 'stopped');
  assert.match(removedRes.message, /missing a valid 64-char SHA-256 reviewCommentDigest/);
  assert.equal(client.merges.length, 0);

  // 5. Continuation attack B: Attacker REPLACES reviewCommentDigest in mutable state with the edited comment's
  //    new digest AND recomputes stateChecksum — immutable manifest catches the digest mismatch!
  const replacedDigestEntries: BatchEntry[] = [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1, reviewCommentDigest: editedDigest },
  ];
  client.state = {
    ...(client.state as BatchState),
    status: 'running',
    entries: replacedDigestEntries,
    stateChecksum: computeStateChecksum({
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: replacedDigestEntries,
      integrationPolicy: 'integration-only',
      mergeMethod: 'squash',
    }),
  };
  const replacedRes = await reconcileBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(replacedRes.action, 'stopped');
  assert.match(replacedRes.message, /does not match immutable manifest entry \(including reviewCommentDigest\)/);
  assert.equal(client.merges.length, 0);
});

test('defeats forged activeHeadSha and provenanceVerified mutable-state attacks while accepting genuine multi-step mechanical integration chains', async () => {
  const SHA_EVIL = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
  const ROGUE_BASE = 'dddddddddddddddddddddddddddddddddddddddd';
  const SHA_2_STEP2 = '222222222222222222222222222222222222222b';
  const comment2 = makeApprovedReviewComment(373, SHA_2, COMMENT_ID_2);
  const digest2 = computeCommentBodyDigest(comment2.body);
  const validEntries: BatchEntry[] = [
    { prNumber: 373, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2, reviewCommentDigest: digest2 },
  ];

  function makeForgedContinuationState(
    client: MockGitHubClient,
    runId: string,
    forgedActiveHeadSha: string,
    extra: Partial<BatchState> = {},
  ): BatchState {
    registerManifest(client, runId, validEntries);
    return {
      version: 2,
      revision: 3,
      batchId: `batch-run-${runId}`,
      stateChecksum: computeStateChecksum({
        owner: 'Bibleberry',
        repo: 'Bibleberry',
        entries: validEntries,
        integrationPolicy: 'integration-only',
        mergeMethod: 'squash',
      }),
      status: 'awaiting_checks',
      createdAt: '2026-11-27T19:00:00.000Z',
      updatedAt: '2026-11-27T19:05:00.000Z',
      authorizedBy: 'ContraPhilosophy',
      approvedBy: 'ContraPhilosophy',
      integrationPolicy: 'integration-only',
      mergeMethod: 'squash',
      workflowRunId: runId,
      entries: validEntries,
      nextIndex: 0,
      activePrNumber: 373,
      activeReviewedHeadSha: SHA_2,
      activeHeadSha: forgedActiveHeadSha,
      observedMainSha: MAIN_1,
      awaitingChecksSince: '2026-11-27T19:01:00.000Z',
      integrationUpdates: [
        {
          prNumber: 373,
          fromHeadSha: SHA_2,
          toHeadSha: forgedActiveHeadSha,
          mergedBaseSha: MAIN_1,
          mergeBaseSha: MAIN_0,
          requestedAt: '2026-11-27T19:00:30.000Z',
          verifiedAt: '2026-11-27T19:01:00.000Z',
          overlappingFiles: [],
          provenanceVerified: true,
        },
      ],
      completedPrNumbers: [],
      completedMerges: [],
      nextAction: 'Forged provenance awaiting checks',
      ...extra,
    };
  }

  // Attack 1: Forged activeHeadSha is a 1-parent unreviewed commit pushed on top of SHA_2.
  {
    const client = new MockGitHubClient();
    client.mainSha = MAIN_1;
    client.commits.set(SHA_EVIL, { sha: SHA_EVIL, parents: [SHA_2], message: 'Unreviewed backdoor commit' });
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_EVIL,
        mergeStateStatus: 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [comment2] },
      }),
    );
    client.state = makeForgedContinuationState(client, '8001', SHA_EVIL);
    const res = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      headSha: SHA_EVIL,
      requireWorkflowApprovalRecord: true,
    });
    assert.equal(res.action, 'stopped');
    assert.match(res.message, /failed independent Git integration-chain verification.*1 parent\(s\)/);
    assert.equal(client.merges.length, 0);
  }

  // Attack 2: Forged activeHeadSha is a 2-parent merge whose second parent is NOT on accepted main.
  {
    const client = new MockGitHubClient();
    client.mainSha = MAIN_1;
    client.commits.set(SHA_EVIL, {
      sha: SHA_EVIL,
      parents: [SHA_2, ROGUE_BASE],
      message: 'Merge rogue branch into PR',
    });
    client.comparisons.set(`${ROGUE_BASE}...${MAIN_1}`, {
      status: 'diverged',
      aheadBy: 1,
      behindBy: 1,
      mergeBaseSha: MAIN_0,
      totalCommits: 1,
    });
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_EVIL,
        mergeStateStatus: 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [comment2] },
      }),
    );
    client.state = makeForgedContinuationState(client, '8002', SHA_EVIL);
    const res = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      headSha: SHA_EVIL,
      requireWorkflowApprovalRecord: true,
    });
    assert.equal(res.action, 'stopped');
    assert.match(res.message, /not an accepted commit on main/);
    assert.equal(client.merges.length, 0);
  }

  // Attack 3: Forged activeHeadSha is a 2-parent evil merge [SHA_2, MAIN_1] that altered a reviewed PR blob.
  {
    const client = new MockGitHubClient();
    client.mainSha = MAIN_1;
    setupCleanIntegrationProvenance(client, {
      mergeBaseSha: MAIN_0,
      prevHeadSha: SHA_2,
      baseSha: MAIN_1,
      newHeadSha: SHA_EVIL,
      prFiles: [{ filename: 'src/pr373.ts', status: 'modified', sha: 'blob-reviewed-373' }],
      mainFiles: [{ filename: 'src/main-change.ts', status: 'modified', sha: 'blob-main-1' }],
    });
    // Tamper the PR file blob inside the merge commit!
    client.comparisons.set(`${MAIN_1}...${SHA_EVIL}`, {
      status: 'ahead',
      aheadBy: 2,
      behindBy: 0,
      mergeBaseSha: MAIN_1,
      totalCommits: 2,
      files: [{ filename: 'src/pr373.ts', status: 'modified', sha: 'blob-EVIL-TAMPERED' }],
    });
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_EVIL,
        mergeStateStatus: 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [comment2] },
      }),
    );
    client.state = makeForgedContinuationState(client, '8003', SHA_EVIL);
    const res = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      headSha: SHA_EVIL,
      requireWorkflowApprovalRecord: true,
    });
    assert.equal(res.action, 'stopped');
    assert.match(res.message, /altered reviewed PR file "src\/pr373\.ts"/);
    assert.equal(client.merges.length, 0);
  }

  // Attack 4: Real 2-parent merge with OVERLAPPING file `src/shared.ts`, while forged state asserts `overlappingFiles: []`.
  {
    const client = new MockGitHubClient();
    client.mainSha = MAIN_1;
    setupCleanIntegrationProvenance(client, {
      mergeBaseSha: MAIN_0,
      prevHeadSha: SHA_2,
      baseSha: MAIN_1,
      newHeadSha: SHA_2_UPDATED,
      prFiles: [{ filename: 'src/shared.ts', status: 'modified', sha: 'blob-pr-shared' }],
      mainFiles: [{ filename: 'src/shared.ts', status: 'modified', sha: 'blob-main-shared' }],
    });
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_2_UPDATED,
        mergeStateStatus: 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [comment2] },
      }),
    );
    client.state = makeForgedContinuationState(client, '8004', SHA_2_UPDATED);
    const res = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      headSha: SHA_2_UPDATED,
      requireWorkflowApprovalRecord: true,
    });
    assert.equal(res.action, 'held');
    assert.match(res.message, /modified file\(s\) also changed on main \(src\/shared\.ts\)/);
    assert.equal(client.merges.length, 0);
  }

  // Attack 5: Forged `status: 'updating'` with tampered `pendingOperation.expectedHeadSha` = unreviewed SHA_EVIL,
  //           followed by a clean update-branch merge on top of SHA_EVIL — full chain back to immutable SHA_2 fails!
  {
    const client = new MockGitHubClient();
    client.mainSha = MAIN_1;
    client.commits.set(SHA_EVIL, { sha: SHA_EVIL, parents: [SHA_2], message: 'Unreviewed commit' });
    setupCleanIntegrationProvenance(client, {
      mergeBaseSha: MAIN_0,
      prevHeadSha: SHA_EVIL,
      baseSha: MAIN_1,
      newHeadSha: SHA_2_UPDATED,
    });
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_2_UPDATED,
        mergeStateStatus: 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [comment2] },
      }),
    );
    client.state = makeForgedContinuationState(client, '8005', SHA_EVIL, {
      status: 'updating',
      pendingOperation: {
        type: 'update-branch',
        prNumber: 373,
        expectedHeadSha: SHA_EVIL,
        observedMainSha: MAIN_1,
        startedAt: '2026-11-27T19:00:30.000Z',
      },
    });
    const res = await handlePullRequestSynchronize(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      prNumber: 373,
      requireWorkflowApprovalRecord: true,
    });
    assert.equal(res.action, 'stopped');
    assert.match(res.message, /Rejected post-update commit.*1 parent\(s\)/);
    assert.equal(client.merges.length, 0);
  }

  // Attack 6: Forged `status: 'merging'` with `pendingOperation.expectedHeadSha` = unreviewed SHA_EVIL
  //           on an already-MERGED PR MUST NOT be accepted as verified coordinator completion!
  {
    const client = new MockGitHubClient();
    client.mainSha = MAIN_2;
    client.commits.set(SHA_EVIL, { sha: SHA_EVIL, parents: [SHA_2], message: 'Unreviewed manual commit' });
    client.prs.set(
      373,
      makePr({
        number: 373,
        state: 'MERGED',
        headRefOid: SHA_EVIL,
        mergeCommit: { oid: MAIN_2 },
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [comment2] },
      }),
    );
    client.state = makeForgedContinuationState(client, '8007', SHA_EVIL, {
      status: 'merging',
      pendingOperation: {
        type: 'merge',
        prNumber: 373,
        expectedHeadSha: SHA_EVIL,
        observedMainSha: MAIN_1,
        startedAt: '2026-11-27T19:01:00.000Z',
      },
    });
    const res = await reconcileBatch(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      requireWorkflowApprovalRecord: true,
    });
    assert.equal(res.action, 'stopped');
    assert.match(res.message, /failed independent integration-chain verification.*1 parent\(s\)/);
  }

  // Genuine acceptance: 2-step mechanical integration chain (SHA_2 -> SHA_2_UPDATED [+MAIN_1] -> SHA_2_STEP2 [+MAIN_2])
  // with disjoint files and unaltered blobs is independently proven from immutable SHA_2 and merges unattended!
  {
    const client = new MockGitHubClient();
    client.mainSha = MAIN_2;

    // Step 1: SHA_2 + MAIN_1 -> SHA_2_UPDATED (disjoint: src/pr373.ts vs src/main1.ts).
    setupCleanIntegrationProvenance(client, {
      mergeBaseSha: MAIN_0,
      prevHeadSha: SHA_2,
      baseSha: MAIN_1,
      newHeadSha: SHA_2_UPDATED,
      prFiles: [{ filename: 'src/pr373.ts', status: 'added', sha: 'blob-373' }],
      mainFiles: [{ filename: 'src/main1.ts', status: 'added', sha: 'blob-main-1' }],
    });
    // MAIN_1 is a strict ancestor of current MAIN_2.
    client.comparisons.set(`${MAIN_1}...${MAIN_2}`, {
      status: 'ahead',
      aheadBy: 1,
      behindBy: 0,
      mergeBaseSha: MAIN_1,
      totalCommits: 1,
      files: [{ filename: 'src/main2.ts', status: 'added', sha: 'blob-main-2' }],
    });
    // Step 2: SHA_2_UPDATED + MAIN_2 -> SHA_2_STEP2 (disjoint: src/pr373.ts vs src/main2.ts).
    client.commits.set(SHA_2_STEP2, {
      sha: SHA_2_STEP2,
      parents: [SHA_2_UPDATED, MAIN_2],
      message: "Merge branch 'main' into feat/pr-373 (step 2)",
    });
    client.comparisons.set(`${MAIN_2}...${SHA_2_UPDATED}`, {
      status: 'diverged',
      aheadBy: 2,
      behindBy: 1,
      mergeBaseSha: MAIN_1,
      totalCommits: 2,
      files: [{ filename: 'src/pr373.ts', status: 'added', sha: 'blob-373' }],
    });
    client.comparisons.set(`${SHA_2_UPDATED}...${SHA_2_STEP2}`, {
      status: 'ahead',
      aheadBy: 2,
      behindBy: 0,
      mergeBaseSha: SHA_2_UPDATED,
      totalCommits: 2,
      files: [{ filename: 'src/main2.ts', status: 'added', sha: 'blob-main-2' }],
    });
    client.comparisons.set(`${MAIN_2}...${SHA_2_STEP2}`, {
      status: 'ahead',
      aheadBy: 3,
      behindBy: 0,
      mergeBaseSha: MAIN_2,
      totalCommits: 3,
      files: [{ filename: 'src/pr373.ts', status: 'added', sha: 'blob-373' }],
    });

    // Direct unit check on verifyIntegrationChainFromAuthorizedHead:
    const directChain = await verifyIntegrationChainFromAuthorizedHead(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      prNumber: 373,
      authorizedHeadSha: SHA_2,
      candidateHeadSha: SHA_2_STEP2,
      currentMainSha: MAIN_2,
    });
    assert.equal(directChain.ok, true);
    assert.equal(directChain.steps.length, 2);
    assert.deepEqual(directChain.overlappingFiles, []);

    // End-to-end unattended merge on workflow_run wakeup (even with empty mutable integrationUpdates):
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_2_STEP2,
        mergeStateStatus: 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [comment2] },
      }),
    );
    client.state = makeForgedContinuationState(client, '8006', SHA_2_STEP2, {
      observedMainSha: MAIN_2,
      integrationUpdates: [],
    });
    const res = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      headSha: SHA_2_STEP2,
      requireWorkflowApprovalRecord: true,
    });
    assert.equal(res.action, 'completed');
    assert.deepEqual(client.merges, [{ prNumber: 373, expectedHeadSha: SHA_2_STEP2, mergeMethod: 'squash' }]);
  }
});

test('reconciles #375 newly accepted CI jobs and #377 required-check configuration fail-closed without deadlocking scope-guarded SUCCESS skips', () => {
  const policyWith377 = makePolicy({
    requiredStatusChecks: [
      'Build reader application',
      'Verify Sanity Studio',
      'Reader browser suites (Chromium)',
      'Build and verify R06 release artifact',
    ],
  });

  // Missing either #377 check fails closed once configured on main protection!
  const missingBrowser = evaluatePullRequestPreflight(
    makePr({ number: 380, headRefOid: SHA_1 }, COMMENT_ID_1),
    { prNumber: 380, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
    'Bibleberry/Bibleberry',
    undefined,
    { policy: policyWith377 },
  );
  assert.equal(missingBrowser.ok, false);
  assert.match(missingBrowser.reasons.join(' '), /Required check "Reader browser suites \(Chromium\)" is missing/);
  assert.match(missingBrowser.reasons.join(' '), /Required check "Build and verify R06 release artifact" is missing/);

  // Passing (including scope-guarded SUCCESS conclusions from ci.yml) passes cleanly!
  const allFourPassing = evaluatePullRequestPreflight(
    makePr(
      {
        number: 380,
        headRefOid: SHA_1,
        statusCheckRollup: {
          state: 'SUCCESS',
          contexts: {
            pageInfo: { hasNextPage: false },
            nodes: [
              { __typename: 'CheckRun', name: 'Build reader application', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: SHA_1 },
              { __typename: 'CheckRun', name: 'Verify Sanity Studio', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: SHA_1 },
              { __typename: 'CheckRun', name: 'Reader browser suites (Chromium)', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: SHA_1 },
              { __typename: 'CheckRun', name: 'Build and verify R06 release artifact', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: SHA_1 },
            ],
          },
        },
      },
      COMMENT_ID_1,
    ),
    { prNumber: 380, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
    'Bibleberry/Bibleberry',
    undefined,
    { policy: policyWith377 },
  );
  assert.equal(allFourPassing.ok, true);
});

test('single-approval dispatch rejects forged actor/ref/workflow, stale or altered entries, replay, and changed HEAD', async () => {
  const client = new MockGitHubClient();
  client.mainSha = MAIN_0;
  client.prs.set(390, makePr({ number: 390, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));

  // 1. Forged non-owner actor fails closed on startBatch, reconcileBatch, and abortBatch.
  const forgedStart = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 390, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'rogue-actor',
    workflowRunId: '8001',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(forgedStart.ok, false);
  assert.match(forgedStart.error ?? '', /not in authorized owners/);

  const forgedReconcile = await reconcileBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    requireWorkflowApprovalRecord: true,
    requireApproval: { actor: 'rogue-actor', workflowRunId: '8001' },
  });
  assert.equal(forgedReconcile.action, 'stopped');
  assert.match(forgedReconcile.message, /not in authorized owners/);

  const forgedAbort = await abortBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    actor: 'rogue-actor',
    workflowRunId: '8001',
  });
  assert.equal(forgedAbort.aborted, false);
  assert.match(forgedAbort.message, /not in authorized owners/);

  // 2. Forged ref / untrusted PR workflow / replay failure reported by verifyWorkflowApproval stops startBatch.
  client.approvalByRunId.set('8002', {
    ok: false,
    reason: 'Workflow run 8002 head_branch was "feat/untrusted-pr", expected "main".',
  });
  const forgedRef = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 390, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '8002',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(forgedRef.ok, false);
  assert.match(forgedRef.error ?? '', /head_branch was "feat\/untrusted-pr"/);

  // 3. Altered entry (SHA mismatch between start request and immutable manifest) fails closed.
  const validPrepared = await prepareAuthorizedManifest(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 390, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '8003',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(validPrepared.ok, true);
  client.manifestsByRunId.set('8003', validPrepared.manifest!);

  const alteredEntryStart = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 390, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '8003',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(alteredEntryStart.ok, false);
  assert.match(alteredEntryStart.error ?? '', /does not match immutable manifest entry/i);

  // 4. Stale/changed HEAD on PR after start (non-merge commit) is rejected on continuation without merging.
  client.prs.set(390, makePr({ number: 390, headRefOid: SHA_1, mergeStateStatus: 'BEHIND' }, COMMENT_ID_1));
  const started = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 390, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '8003',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(started.ok, true);
  assert.equal(started.state?.status, 'updating');

  // Simulate an unexpected non-merge commit pushed to PR #390 (changed HEAD != reviewed SHA_1).
  client.commits.set(SHA_2, {
    sha: SHA_2,
    parents: [SHA_1],
    message: 'Unreviewed extra commit',
    files: [{ filename: 'src/unreviewed.ts', status: 'modified', blobSha: 'deadbeef' }],
  });
  const pr390 = client.prs.get(390)!;
  pr390.headRefOid = SHA_2;
  const syncRejected = await handlePullRequestSynchronize(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    prNumber: 390,
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(syncRejected.action, 'stopped');
  assert.equal(client.merges.length, 0);
});

test('verifies interrupted start reconciliation, rerun/triggering_actor rejection, and migration of prior-mechanism batches', async () => {
  // 1. Interrupted start job: reconcileBatch succeeds when start job failed/cancelled after persisting manifest+state,
  //    while non-reconcile continuation and skipped-job replay still fail closed.
  const originalFetch = globalThis.fetch;
  let mockRunAttempt = 1;
  const mockActor = 'ContraPhilosophy';
  let mockTriggeringActor = 'ContraPhilosophy';
  let mockJobs: Array<{ name: string; status: string; conclusion: string | null }> = [
    { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
    { name: START_JOB_NAME, status: 'completed', conclusion: 'failure' },
  ];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/actions/runs/9001')) {
      return new Response(
        JSON.stringify({
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: mockRunAttempt,
          actor: { login: mockActor },
          triggering_actor: { login: mockTriggeringActor },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        }),
        { status: 200 },
      );
    }
    if (url.includes('/actions/runs/9001/jobs')) {
      return new Response(JSON.stringify({ jobs: mockJobs }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  }) as typeof fetch;

  try {
    const gh = createGitHubClient('test-token', 'read-token');

    // Interrupted start job allowed for reconcile (`allowInterruptedJob: true`).
    const interruptedForReconcile = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '9001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
        expectedPreflightJobName: PREFLIGHT_JOB_NAME,
        allowInterruptedJob: true,
      },
    );
    assert.equal(interruptedForReconcile.ok, true);

    // Non-reconcile continuation (`allowInterruptedJob: false`) rejects interrupted start job.
    const interruptedForContinuation = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '9001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
        expectedPreflightJobName: PREFLIGHT_JOB_NAME,
        allowInterruptedJob: false,
      },
    );
    assert.equal(interruptedForContinuation.ok, false);

    // Skipped start job (e.g., abort/dry-run/failed-preflight run) is rejected EVEN with allowInterruptedJob=true.
    mockJobs = [
      { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
      { name: START_JOB_NAME, status: 'completed', conclusion: 'skipped' },
    ];
    const skippedReplay = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '9001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
        expectedPreflightJobName: PREFLIGHT_JOB_NAME,
        allowInterruptedJob: true,
      },
    );
    assert.equal(skippedReplay.ok, false);

    // 2. Rerun protection: run_attempt > 1 and unauthorized triggering_actor fail closed even when actor is ContraPhilosophy.
    mockJobs = [
      { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
      { name: START_JOB_NAME, status: 'completed', conclusion: 'success' },
    ];
    mockRunAttempt = 2;
    const rerunAttemptFail = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '9001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
      },
    );
    assert.equal(rerunAttemptFail.ok, false);
    assert.match(rerunAttemptFail.reason ?? '', /run_attempt was 2/);

    mockRunAttempt = 1;
    mockTriggeringActor = 'rogue-maintainer';
    const triggeringActorFail = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '9001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
      },
    );
    assert.equal(triggeringActorFail.ok, false);
    assert.match(triggeringActorFail.reason ?? '', /triggering_actor "rogue-maintainer"/);

    // 3. Safe migration: a prior-mechanism run (having approve-start + authorize-and-start) still verifies cleanly.
    mockTriggeringActor = 'ContraPhilosophy';
    mockJobs = [
      { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
      { name: 'Owner approval gate for batch start', status: 'completed', conclusion: 'success' },
      { name: START_JOB_NAME, status: 'completed', conclusion: 'success' },
    ];
    const priorMechanismRun = await gh.verifyWorkflowApproval!(
      'Bibleberry',
      'Bibleberry',
      '9001',
      RUNTIME_ENVIRONMENT_NAME,
      ['ContraPhilosophy'],
      {
        expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
        expectedEvent: 'workflow_dispatch',
        expectedHeadBranch: 'main',
        expectedJobName: START_JOB_NAME,
        expectedPreflightJobName: PREFLIGHT_JOB_NAME,
      },
    );
    assert.equal(priorMechanismRun.ok, true);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Also verify reconcileBatch end-to-end with MockGitHubClient recovers an interrupted start batch.
  const client = new MockGitHubClient();
  client.mainSha = MAIN_0;
  client.prs.set(391, makePr({ number: 391, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));
  const prepared = await prepareAuthorizedManifest(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: [{ prNumber: 391, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 }],
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '9002',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(prepared.ok, true);
  client.manifestsByRunId.set('9002', prepared.manifest!);
  const entriesWithDigest = prepared.manifest!.entries;
  const checksum = computeStateChecksum({
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries: entriesWithDigest,
    integrationPolicy: 'integration-only',
    mergeMethod: 'squash',
  });
  await client.saveBatchState('Bibleberry', 'Bibleberry', {
    version: 2,
    batchId: 'batch-interrupted-9002',
    revision: 1,
    status: 'running',
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    authorizedBy: 'ContraPhilosophy',
    approvedBy: 'ContraPhilosophy',
    workflowRunId: '9002',
    mergeMethod: 'squash',
    integrationPolicy: 'integration-only',
    maxIntegrationUpdatesPerPr: 2,
    createdAt: '2026-11-29T15:00:00.000Z',
    updatedAt: '2026-11-29T15:00:00.000Z',
    entries: entriesWithDigest,
    stateChecksum: checksum,
    nextIndex: 0,
    activePrNumber: 391,
    activeReviewedHeadSha: SHA_1,
    activeHeadSha: SHA_1,
    integrationUpdates: [],
    pendingOperation: null,
    completedPrNumbers: [],
    completedMerges: [],
    nextAction: 'Interrupted after persisting authorized batch',
  });
  const recovered = await reconcileBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    reconcileRunId: '9003',
    requireWorkflowApprovalRecord: true,
  });
  assert.equal(recovered.action, 'completed');
  assert.equal(client.merges.length, 1);
});

test('verifyWorkflowApproval rejects omitted/null/malformed required metadata (repository, triggering_actor, run_attempt, actor)', async () => {
  const originalFetch = globalThis.fetch;
  let runPayload: Record<string, unknown> = {};

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/actions/runs/9100')) {
      return new Response(JSON.stringify(runPayload), { status: 200 });
    }
    if (url.includes('/actions/runs/9100/jobs')) {
      return new Response(
        JSON.stringify({
          jobs: [
            { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
            { name: START_JOB_NAME, status: 'completed', conclusion: 'success' },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  }) as typeof fetch;

  try {
    const gh = createGitHubClient('test-token', 'read-token');
    const expectations = {
      expectedWorkflowPath: COORDINATOR_WORKFLOW_PATH,
      expectedEvent: 'workflow_dispatch',
      expectedHeadBranch: 'main',
      expectedJobName: START_JOB_NAME,
      expectedPreflightJobName: PREFLIGHT_JOB_NAME,
    };

    const invalidPayloads: Array<{ label: string; payload: Record<string, unknown>; pattern: RegExp }> = [
      {
        label: 'omitted repository',
        payload: {
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: 1,
          actor: { login: 'ContraPhilosophy' },
          triggering_actor: { login: 'ContraPhilosophy' },
        },
        pattern: /repository "missing"/,
      },
      {
        label: 'omitted triggering_actor',
        payload: {
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: 1,
          actor: { login: 'ContraPhilosophy' },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        },
        pattern: /triggering_actor "missing"/,
      },
      {
        label: 'null triggering_actor',
        payload: {
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: 1,
          actor: { login: 'ContraPhilosophy' },
          triggering_actor: null,
          repository: { full_name: 'Bibleberry/Bibleberry' },
        },
        pattern: /triggering_actor "missing"/,
      },
      {
        label: 'omitted run_attempt',
        payload: {
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          actor: { login: 'ContraPhilosophy' },
          triggering_actor: { login: 'ContraPhilosophy' },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        },
        pattern: /run_attempt was missing/,
      },
      {
        label: 'string run_attempt',
        payload: {
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: '1',
          actor: { login: 'ContraPhilosophy' },
          triggering_actor: { login: 'ContraPhilosophy' },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        },
        pattern: /run_attempt was 1/,
      },
      {
        label: 'non-integer run_attempt',
        payload: {
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: 1.5,
          actor: { login: 'ContraPhilosophy' },
          triggering_actor: { login: 'ContraPhilosophy' },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        },
        pattern: /run_attempt was 1\.5/,
      },
      {
        label: 'omitted actor',
        payload: {
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: 1,
          triggering_actor: { login: 'ContraPhilosophy' },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        },
        pattern: /actor "missing"/,
      },
    ];

    for (const testCase of invalidPayloads) {
      runPayload = testCase.payload;
      const res = await gh.verifyWorkflowApproval!(
        'Bibleberry',
        'Bibleberry',
        '9100',
        RUNTIME_ENVIRONMENT_NAME,
        ['ContraPhilosophy'],
        expectations,
      );
      assert.equal(res.ok, false, `Expected ${testCase.label} to fail closed`);
      assert.match(res.reason ?? '', testCase.pattern, `Unexpected reason for ${testCase.label}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('interrupted start -> reconcile -> awaiting_checks -> ordinary checks/advance continuation completes multi-PR batch with live run verification', async () => {
  const ENTRY_1_MERGED_HEAD = '1212121212121212121212121212121212121212';
  const manifest = buildAuthorizedManifest({
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    workflowRunId: '9201',
    authorizedBy: 'ContraPhilosophy',
    mergeMethod: 'squash',
    integrationPolicy: 'integration-only',
    entries: [
      {
        prNumber: 401,
        expectedHeadSha: SHA_1,
        reviewCommentId: COMMENT_ID_1,
        reviewCommentDigest: computeCommentBodyDigest(makeApprovedReviewComment(401, SHA_1, COMMENT_ID_1).body),
      },
      {
        prNumber: 402,
        expectedHeadSha: SHA_2,
        reviewCommentId: COMMENT_ID_2,
        reviewCommentDigest: computeCommentBodyDigest(makeApprovedReviewComment(402, SHA_2, COMMENT_ID_2).body),
      },
    ],
  });
  const manifestZip = buildTestZip('copper-turnstile-auth-manifest.json', JSON.stringify(manifest), true);

  const originalFetch = globalThis.fetch;
  let recoveryRunEvent: 'schedule' | 'workflow_dispatch' = 'schedule';
  const recoveryPhases = new Map<string, 'in_progress' | 'success' | 'cancelled'>([
    ['9202', 'in_progress'],
    ['9203', 'in_progress'],
  ]);
  let skippedFirst = true;
  let wrongJob = false;
  let staleRecovery = false;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/actions/runs/9201')) {
      return new Response(
        JSON.stringify({
          path: COORDINATOR_WORKFLOW_PATH,
          event: 'workflow_dispatch',
          head_branch: 'main',
          run_attempt: 1,
          actor: { login: 'ContraPhilosophy' },
          triggering_actor: { login: 'ContraPhilosophy' },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        }),
        { status: 200 },
      );
    }
    if (url.includes('/actions/runs/9201/jobs')) {
      return new Response(
        JSON.stringify({
          jobs: [
            { name: PREFLIGHT_JOB_NAME, status: 'completed', conclusion: 'success' },
            {
              name: START_JOB_NAME,
              status: 'completed',
              conclusion: 'cancelled',
              completed_at: '2026-11-29T15:01:00Z',
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.includes('/actions/runs/9201/artifacts')) {
      return new Response(
        JSON.stringify({
          artifacts: [
            {
              id: 9201,
              name: 'copper-turnstile-auth-manifest-9201',
              expired: false,
              archive_download_url: 'https://api.github.com/repos/Bibleberry/Bibleberry/actions/artifacts/9201/zip',
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/actions/artifacts/9201/zip')) {
      return new Response(Buffer.from(manifestZip), { status: 200 });
    }
    if (/\/actions\/runs\/920[23]$/.test(url)) {
      return new Response(
        JSON.stringify({
          path: COORDINATOR_WORKFLOW_PATH,
          event: recoveryRunEvent,
          head_branch: 'main',
          run_attempt: 1,
          actor: { login: 'ContraPhilosophy' },
          triggering_actor: { login: 'ContraPhilosophy' },
          repository: { full_name: 'Bibleberry/Bibleberry' },
        }),
        { status: 200 },
      );
    }
    const recoveryRun = /\/actions\/runs\/(920[23])\/jobs/.exec(url);
    if (recoveryRun) {
      const recoveryPhase = recoveryPhases.get(recoveryRun[1]);
      const scheduled = recoveryRunEvent === 'schedule';
      const inProgress = recoveryPhase === 'in_progress';
      const status = inProgress ? 'in_progress' : 'completed';
      const conclusion = inProgress ? null : recoveryPhase;
      const executedJob = {
        name: wrongJob ? ABORT_JOB_NAME : scheduled ? WATCHDOG_RECONCILE_JOB_NAME : RECONCILE_JOB_NAME,
        status,
        conclusion,
        started_at: staleRecovery ? '2026-11-29T14:00:00Z' : '2026-11-29T15:04:00Z',
        completed_at: inProgress ? null : '2026-11-29T15:06:00Z',
        steps: [{
          name: scheduled ? 'Reconcile active batch state' : 'Reconcile batch state with live GitHub PRs',
          status,
          conclusion,
        }],
      };
      const skippedJob = {
        name: scheduled ? RECONCILE_JOB_NAME : WATCHDOG_RECONCILE_JOB_NAME,
        status: 'completed',
        conclusion: 'skipped',
      };
      return new Response(JSON.stringify({
        jobs: skippedFirst ? [skippedJob, executedJob] : [executedJob, skippedJob],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  }) as typeof fetch;

  try {
    const gh = createGitHubClient('test-token', 'read-token');
    const client = new MockGitHubClient();
    // Wire actual GitHub API verification semantics into MockGitHubClient!
    client.verifyWorkflowApproval = gh.verifyWorkflowApproval!;
    client.getAuthorizedManifest = gh.getAuthorizedManifest!;

    client.mainSha = MAIN_1;
    setupCleanIntegrationProvenance(client, {
      prevHeadSha: SHA_1,
      baseSha: MAIN_1,
      newHeadSha: ENTRY_1_MERGED_HEAD,
      mergeBaseSha: MAIN_0,
      prFiles: [{ filename: 'src/pr401.ts', status: 'modified', sha: 'pr401-blob' }],
      mainFiles: [{ filename: 'docs/main-only.md', status: 'modified', sha: 'main-blob-1' }],
    });

    // PR 401 is awaiting CI on ENTRY_1_MERGED_HEAD after originating start run 9201 crashed!
    const pr401 = makePr(
      {
        number: 401,
        headRefOid: ENTRY_1_MERGED_HEAD,
        mergeStateStatus: 'BLOCKED',
        statusCheckRollup: {
          state: 'PENDING',
          contexts: {
            pageInfo: { hasNextPage: false },
            nodes: [
              {
                __typename: 'CheckRun',
                name: 'Build reader application',
                status: 'IN_PROGRESS',
                conclusion: null,
                headSha: ENTRY_1_MERGED_HEAD,
              },
              {
                __typename: 'CheckRun',
                name: 'Verify Sanity Studio',
                status: 'COMPLETED',
                conclusion: 'SUCCESS',
                headSha: ENTRY_1_MERGED_HEAD,
              },
            ],
          },
        },
      },
      COMMENT_ID_1,
    );
    pr401.issueComments.nodes = [makeApprovedReviewComment(401, SHA_1, COMMENT_ID_1)];
    client.prs.set(401, pr401);

    const pr402 = makePr({ number: 402, headRefOid: SHA_2, mergeStateStatus: 'BEHIND' }, COMMENT_ID_2);
    pr402.issueComments.nodes = [makeApprovedReviewComment(402, SHA_2, COMMENT_ID_2)];
    client.prs.set(402, pr402);

    const checksum = computeStateChecksum({
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: manifest.entries,
      integrationPolicy: 'integration-only',
      mergeMethod: 'squash',
    });

    await client.saveBatchState('Bibleberry', 'Bibleberry', {
      version: 2,
      batchId: 'batch-interrupted-9201',
      revision: 1,
      status: 'awaiting_checks',
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      authorizedBy: 'ContraPhilosophy',
      approvedBy: 'ContraPhilosophy',
      workflowRunId: '9201',
      mergeMethod: 'squash',
      integrationPolicy: 'integration-only',
      maxIntegrationUpdatesPerPr: 2,
      createdAt: '2026-11-29T15:00:00.000Z',
      updatedAt: '2026-11-29T15:00:00.000Z',
      entries: manifest.entries,
      stateChecksum: checksum,
      nextIndex: 0,
      activePrNumber: 401,
      activeReviewedHeadSha: SHA_1,
      activeHeadSha: ENTRY_1_MERGED_HEAD,
      observedMainSha: MAIN_1,
      awaitingChecksSince: '2026-11-29T15:00:00.000Z',
      integrationUpdates: [],
      pendingOperation: null,
      completedPrNumbers: [],
      completedMerges: [],
      nextAction: 'Awaiting checks after interrupted start',
    });

    const initialState = await client.getBatchState('Bibleberry', 'Bibleberry');
    const fixedNow = () => '2026-11-29T15:05:00.000Z';
    const runtime = { owner: 'Bibleberry', repo: 'Bibleberry', requireWorkflowApprovalRecord: true, now: fixedNow };
    const checks = () => handleChecksCompleted(client, { ...runtime, headSha: ENTRY_1_MERGED_HEAD });

    // The ordinary wakeups leave the original persisted state eligible for watchdog recovery.
    const preReconcileChecks = await checks();
    assert.equal(preReconcileChecks.action, 'waiting');
    assert.match(preReconcileChecks.message, /waiting for verified reconciliation/);
    assert.equal((await handlePullRequestClosed(client, { ...runtime, prNumber: 499, merged: true })).action, 'waiting');
    assert.deepEqual(await client.getBatchState('Bibleberry', 'Bibleberry'), initialState);
    assert.equal(client.merges.length, 0);
    assert.equal(client.updates.length, 0);

    wrongJob = true;
    const wrongAction = await reconcileBatch(client, { ...runtime, reconcileRunId: '9202' });
    assert.match(wrongAction.message, /failed live reconcile-recovery verification/);
    wrongJob = false;
    staleRecovery = true;
    const staleAction = await reconcileBatch(client, { ...runtime, reconcileRunId: '9202' });
    assert.match(staleAction.message, /recovery evidence does not match the job execution window/);
    staleRecovery = false;
    assert.deepEqual(await client.getBatchState('Bibleberry', 'Bibleberry'), initialState);

    const reconciled = await reconcileBatch(client, { ...runtime, reconcileRunId: '9202' });
    assert.equal(reconciled.action, 'awaiting_checks');
    assert.equal((reconciled.state as BatchState).reconcileRecovery?.startRunId, '9201');
    assert.equal((reconciled.state as BatchState).reconcileRecovery?.reconcileRunId, '9202');

    // An in-progress or interrupted recovery cannot authorize an ordinary wakeup.
    assert.equal((await checks()).action, 'waiting');
    recoveryPhases.set('9202', 'cancelled');
    assert.equal((await checks()).action, 'waiting');
    assert.deepEqual(await client.getBatchState('Bibleberry', 'Bibleberry'), reconciled.state);
    assert.equal(client.merges.length, 0);
    assert.equal(client.updates.length, 0);

    // A verified retry replaces the interrupted receipt. A completed scheduled job
    // remains verifiable whichever order GitHub returns the jobs in.
    const retried = await reconcileBatch(client, { ...runtime, reconcileRunId: '9203' });
    assert.equal(retried.action, 'awaiting_checks');
    assert.equal((retried.state as BatchState).reconcileRecovery?.reconcileRunId, '9203');
    recoveryPhases.set('9203', 'success');
    for (const order of [true, false]) {
      skippedFirst = order;
      assert.equal((await checks()).action, 'awaiting_checks');
    }

    // Fresh CI for the first PR advances the same batch and starts the next PR.
    pr401.mergeStateStatus = 'CLEAN';
    pr401.statusCheckRollup!.state = 'SUCCESS';
    pr401.statusCheckRollup!.contexts.nodes[0].status = 'COMPLETED';
    pr401.statusCheckRollup!.contexts.nodes[0].conclusion = 'SUCCESS';

    const afterPr1Checks = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      headSha: ENTRY_1_MERGED_HEAD,
      requireWorkflowApprovalRecord: true,
      now: fixedNow,
    });
    assert.equal(afterPr1Checks.action, 'updating');
    assert.equal(client.merges.length, 1);
    assert.equal(client.merges[0].prNumber, 401);
    assert.equal(client.updates.length, 1);
    assert.equal(client.updates[0].prNumber, 402);

    // 3. If reconcileRecovery.reconcileRunId is omitted, continuation fails closed instead of skipping verification!
    const savedBeforeTamper = await client.getBatchState('Bibleberry', 'Bibleberry');
    assert.ok(savedBeforeTamper);
    await client.saveBatchState('Bibleberry', 'Bibleberry', {
      ...savedBeforeTamper,
      reconcileRecovery: {
        startRunId: '9201',
        recoveredAt: fixedNow(),
      },
    });
    const missingRecoveryIdChecks = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      requireWorkflowApprovalRecord: true,
      now: fixedNow,
    });
    assert.equal(missingRecoveryIdChecks.action, 'stopped');
    assert.match(missingRecoveryIdChecks.message, /without a verifiable reconcileRunId/);

    // 4. If reconcileRecovery.reconcileRunId is forged (e.g. an abort run), continuation fails closed!
    await client.saveBatchState('Bibleberry', 'Bibleberry', savedBeforeTamper);
    recoveryRunEvent = 'workflow_dispatch';
    wrongJob = true;
    const forgedRecoveryChecks = await handleChecksCompleted(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      requireWorkflowApprovalRecord: true,
      now: fixedNow,
    });
    assert.equal(forgedRecoveryChecks.action, 'stopped');
    assert.match(forgedRecoveryChecks.message, /failed live reconcile-recovery verification/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('getPullRequest retries transient UNKNOWN mergeability with bounded backoff and still fails closed if unresolved', async () => {
  const originalFetch = globalThis.fetch;
  let graphqlCalls = 0;
  let mergeableSequence: Array<'UNKNOWN' | 'MERGEABLE' | 'CONFLICTING'> = ['UNKNOWN', 'UNKNOWN', 'MERGEABLE'];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith('/graphql')) {
      const idx = Math.min(graphqlCalls, mergeableSequence.length - 1);
      graphqlCalls += 1;
      const mergeable = mergeableSequence[idx];
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              pullRequest: {
                id: 'PR_kwDO_410',
                number: 410,
                url: 'https://github.com/Bibleberry/Bibleberry/pull/410',
                title: 'PR 410',
                state: 'OPEN',
                isDraft: false,
                baseRefName: 'main',
                headRefName: 'feat/pr-410',
                headRefOid: SHA_1,
                mergeable,
                mergeStateStatus: mergeable === 'MERGEABLE' ? 'CLEAN' : 'UNKNOWN',
                isInMergeQueue: false,
                author: { login: 'ContraPhilosophy' },
                reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] },
                reviews: { pageInfo: { hasNextPage: false }, nodes: [] },
                statusCheckRollup: { state: 'SUCCESS', contexts: { pageInfo: { hasNextPage: false }, nodes: [] } },
              },
            },
          },
        }),
        { status: 200 },
      );
    }
    if (url.includes('/issues/410/comments')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  }) as typeof fetch;

  try {
    const gh = createGitHubClient('test-token', 'read-token', {
      unknownMergeableRetryDelaysMs: [0, 0, 0],
    });

    // Transient UNKNOWN -> MERGEABLE resolves within 3 retries.
    const resolved = await gh.getPullRequest('Bibleberry', 'Bibleberry', 410);
    assert.equal(resolved?.mergeable, 'MERGEABLE');
    assert.equal(graphqlCalls, 3);

    // Persistent UNKNOWN remains UNKNOWN after bounded retries (preflight still fails closed).
    graphqlCalls = 0;
    mergeableSequence = ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN'];
    const unresolved = await gh.getPullRequest('Bibleberry', 'Bibleberry', 410);
    assert.equal(unresolved?.mergeable, 'UNKNOWN');
    assert.equal(graphqlCalls, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---------------------------------------------------------------------------
// Distant Ember (#435): integration-only disposition for proven historical check evidence
// ---------------------------------------------------------------------------

const IDENTITY_CHECK = 'Verify PR codename and originating Issue';
const IDENTITY_PATH = '.github/workflows/pr-assignment-identity.yml';
const CI_PATH = '.github/workflows/ci.yml';
const CI_WORKFLOW_ID = 403171933;
const IDENTITY_WORKFLOW_ID = 427183967;
const HIST_REQUIRED = ['Build reader application', 'Verify Sanity Studio'];

interface HistRunSpec {
  id: number;
  name: string;
  conclusion: string | null;
  status?: string;
  workflowRunId: number;
  workflowId: number;
  workflowPath: string;
  event?: string;
  createdAt: string;
  workflowRunConclusion: string | null;
  workflowState: string;
  presentOnMain?: boolean | null;
  appSlug?: string;
  headSha?: string;
}

function histProvenance(
  sha: string,
  runs: HistRunSpec[],
  overrides: Partial<CommitCheckProvenance> = {},
): CommitCheckProvenance {
  return {
    headSha: sha,
    observedMainSha: MAIN_1,
    complete: true,
    errors: [],
    checkRuns: runs.map((r) => ({
      checkRunId: r.id,
      name: r.name,
      headSha: r.headSha ?? sha,
      status: r.status ?? 'completed',
      conclusion: r.conclusion,
      checkSuiteId: r.workflowRunId + 1,
      appSlug: r.appSlug ?? 'github-actions',
      workflowRunId: r.workflowRunId,
      workflowId: r.workflowId,
      workflowPath: r.workflowPath,
      workflowEvent: r.event ?? 'pull_request',
      workflowRunCreatedAt: r.createdAt,
      workflowRunConclusion: r.workflowRunConclusion,
      workflowState: r.workflowState,
      workflowPathPresentOnMain: r.workflowState === 'deleted' ? (r.presentOnMain === undefined ? false : r.presentOnMain) : null,
    })),
    ...overrides,
  };
}

/** Current successful CI run carrying both required checks (workflow 403171933, active). */
function currentCiRuns(createdAt = '2026-11-29T22:42:03Z', runId = 9000): HistRunSpec[] {
  return HIST_REQUIRED.map((name, i) => ({
    id: runId * 10 + i,
    name,
    conclusion: 'success',
    workflowRunId: runId,
    workflowId: CI_WORKFLOW_ID,
    workflowPath: CI_PATH,
    createdAt,
    workflowRunConclusion: 'success',
    workflowState: 'active',
  }));
}

/** #425-shaped evidence: deleted identity workflow failed; current required CI passed. */
function retiredIdentityRuns(overrides: Partial<HistRunSpec> = {}): HistRunSpec[] {
  return [
    ...currentCiRuns(),
    {
      id: 8001,
      name: IDENTITY_CHECK,
      conclusion: 'failure',
      workflowRunId: 8000,
      workflowId: IDENTITY_WORKFLOW_ID,
      workflowPath: IDENTITY_PATH,
      event: 'pull_request_target',
      createdAt: '2026-11-29T17:29:56Z',
      workflowRunConclusion: 'failure',
      workflowState: 'deleted',
      ...overrides,
    },
  ];
}

/** #405-shaped evidence: cancelled CI run superseded ~1s later by a successful run of the same workflow/event. */
function supersededCancelRuns(): HistRunSpec[] {
  return [
    ...HIST_REQUIRED.map((name, i) => ({
      id: 7000 + i,
      name,
      conclusion: 'cancelled',
      workflowRunId: 700,
      workflowId: CI_WORKFLOW_ID,
      workflowPath: CI_PATH,
      createdAt: '2026-11-29T14:44:05Z',
      workflowRunConclusion: 'cancelled',
      workflowState: 'active',
    })),
    ...currentCiRuns('2026-11-29T14:44:06Z', 701),
  ];
}

function rollupFrom(sha: string, runs: HistRunSpec[], state = 'FAILURE'): PullRequestSnapshot['statusCheckRollup'] {
  return {
    state,
    contexts: {
      pageInfo: { hasNextPage: false },
      nodes: runs.map((r) => ({
        __typename: 'CheckRun',
        name: r.name,
        status: (r.status ?? 'completed').toUpperCase(),
        conclusion: r.conclusion ? r.conclusion.toUpperCase() : null,
        startedAt: r.createdAt,
        // Superseded executions complete before their successors in these fixtures.
        completedAt: r.createdAt,
        headSha: r.headSha ?? sha,
      })),
    },
  };
}

function histPr(
  prNumber: number,
  sha: string,
  runs: HistRunSpec[],
  commentId: string,
  overrides: Partial<PullRequestSnapshot> = {},
): PullRequestSnapshot {
  return makePr(
    {
      number: prNumber,
      headRefOid: sha,
      mergeStateStatus: 'BEHIND',
      statusCheckRollup: rollupFrom(sha, runs),
      ...overrides,
    },
    commentId,
  );
}

class ProvenanceMockClient extends MockGitHubClient {
  provenance = new Map<string, CommitCheckProvenance>();
  provenanceError: Error | null = null;
  provenanceReads: string[] = [];

  async getCommitCheckProvenance(
    _owner: string,
    _repo: string,
    headSha: string,
    observedMainSha: string,
  ): Promise<CommitCheckProvenance> {
    this.provenanceReads.push(headSha.toLowerCase());
    if (this.provenanceError) throw this.provenanceError;
    const found = this.provenance.get(headSha.toLowerCase());
    if (!found) throw new Error(`Mock provenance not found for ${headSha}`);
    return { ...found, observedMainSha: observedMainSha.toLowerCase() };
  }
}

function dispose(
  pr: PullRequestSnapshot,
  provenance: CommitCheckProvenance | null,
  opts: Partial<{
    reviewedHeadSha: string;
    candidateHeadSha: string;
    behindMain: boolean;
    requiredChecks: string[];
    protectionAccessible: boolean;
    requireVerifiedProtection: boolean;
  }> = {},
) {
  const candidate = opts.candidateHeadSha ?? pr.headRefOid;
  const requiredChecks = opts.requiredChecks ?? HIST_REQUIRED;
  const verification = evaluateCheckVerification({
    pr,
    candidateHeadSha: candidate,
    requiredChecks,
    protectionAccessible: opts.protectionAccessible ?? true,
  });
  return {
    verification,
    disposition: evaluateHistoricalCheckDisposition({
      pr,
      verification,
      reviewedHeadSha: opts.reviewedHeadSha ?? pr.headRefOid,
      candidateHeadSha: candidate,
      behindMain: opts.behindMain ?? true,
      requiredChecks,
      provenance,
      protectionAccessible: opts.protectionAccessible ?? true,
      requireVerifiedProtection: opts.requireVerifiedProtection ?? true,
    }),
  };
}

test('Distant Ember evaluator: proven retired and superseded historical evidence is integration-only eligible, never a passing verdict', () => {
  // Retired identity failure alone (#425).
  const retiredRuns = retiredIdentityRuns();
  const retiredPr = histPr(425, SHA_2, retiredRuns, COMMENT_ID_2);
  const retired = dispose(retiredPr, histProvenance(SHA_2, retiredRuns));
  assert.equal(retired.verification.verdict, 'failed', 'strict verdict is unchanged');
  assert.deepEqual(retired.verification.failingChecks, [IDENTITY_CHECK]);
  assert.equal(retired.disposition.eligible, true, retired.disposition.reasons.join(' '));
  assert.equal(retired.disposition.conditional, false);
  assert.deepEqual(retired.disposition.retiredChecks, [IDENTITY_CHECK]);
  assert.deepEqual(retired.disposition.supersededChecks, []);

  // Superseded cancellations with rollup-only FAILURE (#405).
  const cancelRuns = supersededCancelRuns();
  const cancelPr = histPr(405, SHA_2, cancelRuns, COMMENT_ID_2);
  const cancel = dispose(cancelPr, histProvenance(SHA_2, cancelRuns));
  assert.equal(cancel.verification.verdict, 'failed');
  assert.deepEqual(cancel.verification.failingChecks, []);
  assert.deepEqual(cancel.verification.canceledChecks, []);
  assert.match(cancel.verification.reasons.join(' '), /statusCheckRollup state is FAILURE/);
  assert.equal(cancel.disposition.eligible, true, cancel.disposition.reasons.join(' '));
  assert.deepEqual(cancel.disposition.supersededChecks, [...HIST_REQUIRED].sort());

  // Superseded failures of a still-active workflow followed by success (#402, pre-retirement).
  const identityActive: HistRunSpec[] = [
    ...currentCiRuns(),
    ...[6000, 6001].map((wr, i) => ({
      id: wr * 10,
      name: IDENTITY_CHECK,
      conclusion: 'failure',
      workflowRunId: wr,
      workflowId: IDENTITY_WORKFLOW_ID,
      workflowPath: IDENTITY_PATH,
      event: 'pull_request_target',
      createdAt: `2026-11-29T13:4${6 + i}:33Z`,
      workflowRunConclusion: 'failure',
      workflowState: 'active',
    })),
    {
      id: 60020,
      name: IDENTITY_CHECK,
      conclusion: 'success',
      workflowRunId: 6002,
      workflowId: IDENTITY_WORKFLOW_ID,
      workflowPath: IDENTITY_PATH,
      event: 'pull_request_target',
      createdAt: '2026-11-29T14:13:49Z',
      workflowRunConclusion: 'success',
      workflowState: 'active',
    },
  ];
  const supersededPr = histPr(402, SHA_2, identityActive, COMMENT_ID_2);
  const superseded = dispose(supersededPr, histProvenance(SHA_2, identityActive));
  assert.equal(superseded.disposition.eligible, true, superseded.disposition.reasons.join(' '));
  assert.deepEqual(superseded.disposition.supersededChecks, [IDENTITY_CHECK]);

  // Read-only preflight without protection read: eligible only conditionally.
  const conditional = dispose(retiredPr, histProvenance(SHA_2, retiredRuns), {
    protectionAccessible: false,
    requireVerifiedProtection: false,
  });
  assert.equal(conditional.disposition.eligible, true);
  assert.equal(conditional.disposition.conditional, true);
});

test('Distant Ember evaluator rejects current, required, same-name active, unrelated optional, ambiguous, and non-historical evidence', () => {
  const runs = retiredIdentityRuns();
  const pr = histPr(425, SHA_2, runs, COMMENT_ID_2);
  const goodProv = histProvenance(SHA_2, runs);
  const expectBlocked = (label: string, result: ReturnType<typeof dispose>, pattern: RegExp) => {
    assert.equal(result.disposition.eligible, false, `${label} must block`);
    assert.match(result.disposition.reasons.join(' '), pattern, label);
  };

  // Identical name still required -> block.
  expectBlocked(
    'retired name still required',
    dispose(pr, goodProv, { requiredChecks: [...HIST_REQUIRED, IDENTITY_CHECK] }),
    /required/i,
  );

  // Identical name also produced by a live workflow -> block (bare name is never retirement proof).
  const sameNameLive: HistRunSpec[] = [
    ...runs,
    {
      id: 5501,
      name: IDENTITY_CHECK,
      conclusion: 'success',
      workflowRunId: 5500,
      workflowId: 999,
      workflowPath: '.github/workflows/identity-v2.yml',
      createdAt: '2026-11-29T17:30:00Z',
      workflowRunConclusion: 'success',
      workflowState: 'active',
    },
  ];
  expectBlocked(
    'same name active',
    dispose(histPr(425, SHA_2, sameNameLive, COMMENT_ID_2), histProvenance(SHA_2, sameNameLive)),
    /also produced by live workflow/,
  );

  // Workflow reported deleted but file still present (or unproven) on main -> block.
  for (const presentOnMain of [true, null]) {
    const r = retiredIdentityRuns({ presentOnMain });
    expectBlocked(`deleted but presentOnMain=${presentOnMain}`, dispose(histPr(425, SHA_2, r, COMMENT_ID_2), histProvenance(SHA_2, r)), /absence on main/);
  }

  // Workflow listed active (e.g. file retired but GitHub state still active) -> not retirement.
  const listedActive = retiredIdentityRuns({ workflowState: 'active' });
  expectBlocked(
    'failure from workflow still listed active',
    dispose(histPr(425, SHA_2, listedActive, COMMENT_ID_2), histProvenance(SHA_2, listedActive)),
    /not superseded/,
  );

  // Unrelated live optional failure -> never silently passes.
  const optionalFailure: HistRunSpec[] = [
    ...currentCiRuns(),
    {
      id: 4401,
      name: 'Native Android debug APK',
      conclusion: 'failure',
      workflowRunId: 4400,
      workflowId: 413907255,
      workflowPath: '.github/workflows/native-android.yml',
      createdAt: '2026-11-29T22:42:05Z',
      workflowRunConclusion: 'failure',
      workflowState: 'active',
    },
  ];
  expectBlocked(
    'unrelated live optional failure',
    dispose(histPr(425, SHA_2, optionalFailure, COMMENT_ID_2), histProvenance(SHA_2, optionalFailure)),
    /Native Android debug APK.*not superseded/,
  );

  // Later run of same workflow exists but failed overall, or lacks the check name -> block.
  const laterFailed = supersededCancelRuns().map((r) =>
    r.workflowRunId === 701 ? { ...r, workflowRunConclusion: 'failure' } : r,
  );
  expectBlocked('superseding run not successful', dispose(histPr(405, SHA_2, laterFailed, COMMENT_ID_2), histProvenance(SHA_2, laterFailed)), /not superseded/);
  const missingName = supersededCancelRuns().filter((r) => !(r.workflowRunId === 701 && r.name === 'Verify Sanity Studio'));
  {
    const r = dispose(histPr(405, SHA_2, missingName, COMMENT_ID_2), histProvenance(SHA_2, missingName));
    assert.equal(r.disposition.eligible, false, 'required check whose only execution was cancelled must block');
  }

  // Missing / incomplete / ambiguous provenance and inventory disagreement -> block.
  expectBlocked('null provenance', dispose(pr, null), /provenance is unavailable/);
  expectBlocked('incomplete inventory', dispose(pr, histProvenance(SHA_2, runs, { complete: false })), /incomplete/);
  expectBlocked(
    'ambiguous suite mapping',
    dispose(pr, histProvenance(SHA_2, runs, { errors: ['Check suite 1 maps to 2 workflow runs (expected exactly 1).'] })),
    /ambiguous/,
  );
  expectBlocked('wrong-SHA provenance', dispose(pr, histProvenance(SHA_3, runs)), /Provenance was read for/);
  expectBlocked('REST/rollup disagreement', dispose(pr, histProvenance(SHA_2, currentCiRuns())), /disagree/);
  const noWorkflow = retiredIdentityRuns({ appSlug: 'some-external-app' });
  expectBlocked('non-Actions provenance', dispose(histPr(425, SHA_2, noWorkflow, COMMENT_ID_2), histProvenance(SHA_2, noWorkflow)), /without verifiable GitHub Actions/);

  // Pending current check -> verdict pending (not applicable); cancelled current required check -> block.
  const pendingRuns = [...retiredIdentityRuns(), { ...currentCiRuns()[0], id: 9999, workflowRunId: 9100, status: 'in_progress', conclusion: null, createdAt: '2026-11-29T23:00:00Z' }];
  expectBlocked('pending current check', dispose(histPr(425, SHA_2, pendingRuns, COMMENT_ID_2), histProvenance(SHA_2, pendingRuns)), /verdict is pending|pending/);
  const cancelledRequired = currentCiRuns().map((r) => ({ ...r, conclusion: 'cancelled', workflowRunConclusion: 'cancelled' }));
  expectBlocked(
    'cancelled current required check',
    dispose(histPr(425, SHA_2, cancelledRequired, COMMENT_ID_2), histProvenance(SHA_2, cancelledRequired)),
    /Required check/,
  );

  // Stale evidence from another commit -> block.
  const staleRuns = retiredIdentityRuns().map((r) => (r.name === 'Verify Sanity Studio' ? { ...r, headSha: SHA_3 } : r));
  expectBlocked('stale check', dispose(histPr(425, SHA_2, staleRuns, COMMENT_ID_2), histProvenance(SHA_2, retiredIdentityRuns())), /stale|bound to/);

  // Aggregate failure due to another cause: rollup FAILURE but nothing attributable, or commit status failure.
  const allGreen = currentCiRuns();
  expectBlocked(
    'unattributable aggregate failure',
    dispose(histPr(425, SHA_2, allGreen, COMMENT_ID_2), histProvenance(SHA_2, allGreen)),
    /not attributable/,
  );
  const withStatus = histPr(425, SHA_2, runs, COMMENT_ID_2);
  withStatus.statusCheckRollup!.contexts.nodes.push({ __typename: 'StatusContext', context: 'ci/external', state: 'FAILURE' });
  expectBlocked('commit status failure', dispose(withStatus, goodProv), /commit status|missing|failed in the rollup/i);
  expectBlocked(
    'rollup ERROR',
    dispose(histPr(425, SHA_2, runs, COMMENT_ID_2, { statusCheckRollup: rollupFrom(SHA_2, runs, 'ERROR') }), goodProv),
    /Aggregate rollup is ERROR/,
  );

  // Current-head (not behind), integration SHA, and unverifiable protection in privileged path -> block.
  expectBlocked('current-head candidate', dispose(pr, goodProv, { behindMain: false }), /not behind main/);
  expectBlocked('integration SHA', dispose(pr, goodProv, { reviewedHeadSha: SHA_1 }), /immutable reviewed SHA/);
  expectBlocked(
    'inaccessible protection in privileged path',
    dispose(pr, goodProv, { protectionAccessible: false, requireVerifiedProtection: true }),
    /protection could not be verified/,
  );
});

test('Distant Ember read-only preflight reports conditional integration-only eligibility with zero writes and fails closed otherwise', async () => {
  const runs = retiredIdentityRuns();
  const client = new ProvenanceMockClient();
  client.mainSha = MAIN_1;
  client.policy = makePolicy({ protectionAccessible: false });
  client.prs.set(425, histPr(425, SHA_2, runs, COMMENT_ID_2));
  client.provenance.set(SHA_2, histProvenance(SHA_2, runs));
  client.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 13, mergeBaseSha: MAIN_0, totalCommits: 1 });

  const entries: BatchEntry[] = [{ prNumber: 425, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 }];
  const preflight = await runPreflight(client, 'Bibleberry', 'Bibleberry', entries);
  assert.equal(preflight.ok, true, preflight.results[0].reasons.join(' '));
  assert.equal(preflight.results[0].historicalDisposition?.eligible, true);
  assert.equal(preflight.results[0].historicalDisposition?.conditional, true);
  assert.equal(preflight.results[0].verification?.verdict, 'failed', 'strict verdict for the reviewed SHA stays failed');
  const summary = formatSummaryMarkdown({ title: 'Copper Turnstile Preflight (Read-Only)', preflightResults: preflight.results });
  assert.match(summary, /PASS \(integration only\)/);
  assert.match(summary, /retired workflow: Verify PR codename and originating Issue/);
  assert.match(summary, /conditional on runtime branch-protection verification/);
  assert.equal(client.saveCount, 0);
  assert.equal(client.updates.length, 0);
  assert.equal(client.merges.length, 0);

  // Dry-run through startBatch: still zero writes.
  const dry = await startBatch(client, { owner: 'Bibleberry', repo: 'Bibleberry', entries, authorizedBy: 'ContraPhilosophy', dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(client.saveCount + client.updates.length + client.merges.length, 0);

  // Current-head candidate (not behind by Git compare) fails with an actionable diagnostic.
  client.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'ahead', aheadBy: 1, behindBy: 0, mergeBaseSha: MAIN_1, totalCommits: 1 });
  const current = await runPreflight(client, 'Bibleberry', 'Bibleberry', entries);
  assert.equal(current.ok, false);
  assert.match(current.results[0].reasons.join(' '), /failed on 2222.*Integration-only disposition unavailable: .*not behind main/s);

  // Provenance read failure (e.g. 403 without actions: read) fails closed.
  client.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 13, mergeBaseSha: MAIN_0, totalCommits: 1 });
  client.provenanceError = new Error('GitHub REST HTTP 403 (GET /repos/x/y/actions/runs): Resource not accessible by integration');
  const denied = await runPreflight(client, 'Bibleberry', 'Bibleberry', entries);
  assert.equal(denied.ok, false);
  assert.match(denied.results[0].reasons.join(' '), /Unable to read REST check\/workflow provenance: .*403/);
  client.provenanceError = null;

  // Stale approval (review comment for a different SHA) and unauthorized revision never reach the disposition.
  client.prs.set(
    425,
    histPr(425, SHA_2, runs, COMMENT_ID_2, {
      issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(425, SHA_3, COMMENT_ID_2)] },
    }),
  );
  const reads = client.provenanceReads.length;
  const stale = await runPreflight(client, 'Bibleberry', 'Bibleberry', entries);
  assert.equal(stale.ok, false);
  assert.equal(stale.results[0].historicalDisposition, undefined);
  assert.equal(client.provenanceReads.length, reads, 'structural/review failures are never re-dispositioned');

  client.prs.set(425, histPr(425, SHA_3, runs, COMMENT_ID_2));
  const revised = await runPreflight(client, 'Bibleberry', 'Bibleberry', entries);
  assert.equal(revised.ok, false);
  assert.match(revised.results[0].reasons.join(' '), /does not match authorized SHA/);
  assert.equal(client.provenanceReads.length, reads);
});

function setupHistoricalBatch(provenanceForSha2: CommitCheckProvenance) {
  const client = new ProvenanceMockClient();
  let clockMs = Date.parse('2026-11-30T02:00:00.000Z');
  const now = () => new Date(clockMs).toISOString();
  const tick = (ms: number) => {
    clockMs += ms;
  };
  const runs = retiredIdentityRuns();
  client.mainSha = MAIN_0;
  client.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));
  client.prs.set(425, histPr(425, SHA_2, runs, COMMENT_ID_2));
  client.provenance.set(SHA_2, provenanceForSha2);
  client.comparisons.set(`${MAIN_0}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 13, mergeBaseSha: MAIN_3, totalCommits: 1 });
  client.onMerge = (prNum) => {
    if (prNum === 371) {
      client.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 14, mergeBaseSha: MAIN_0, totalCommits: 1 });
      return MAIN_1;
    }
    return MAIN_2;
  };
  const entries: BatchEntry[] = [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
    { prNumber: 425, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 },
  ];
  return { client, now, tick, runs, entries };
}

test('Distant Ember full path: single-approval start, integration-only update of reviewed SHA, fresh exact-HEAD CI, then protected merge of the integration SHA', async () => {
  const { client, now, tick, runs, entries } = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));

  const prepared = await prepareAuthorizedManifest(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries,
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '6101',
    requireWorkflowApprovalRecord: true,
    now,
  });
  assert.equal(prepared.ok, true, prepared.error);
  assert.equal(prepared.preflightResults[1].historicalDisposition?.eligible, true);
  assert.equal(prepared.preflightResults[1].historicalDisposition?.conditional, false, 'privileged path verified protection');
  client.manifestsByRunId.set('6101', prepared.manifest!);

  const started = await startBatch(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries,
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '6101',
    requireWorkflowApprovalRecord: true,
    authorizedManifest: prepared.manifest,
    now,
  });
  assert.equal(started.ok, true, started.message);
  assert.equal(started.action, 'updating');
  assert.deepEqual(client.merges, [{ prNumber: 371, expectedHeadSha: SHA_1, mergeMethod: 'squash' }]);
  assert.deepEqual(client.updates, [{ prNumber: 425, expectedHeadSha: SHA_2 }], 'only the ordinary update-branch write on the reviewed SHA');
  assert.match((client.state as BatchState).nextAction, /integration only: retired workflow: Verify PR codename/);
  assert.ok(client.provenanceReads.filter((s) => s === SHA_2).length >= 2, 'privileged path re-read provenance before the write');

  // Synchronize: integration SHA with fresh (pending) CI; the retired workflow no longer exists.
  setupCleanIntegrationProvenance(client, {
    mergeBaseSha: MAIN_0,
    prevHeadSha: SHA_2,
    baseSha: MAIN_1,
    newHeadSha: SHA_2_UPDATED,
    prFiles: [{ filename: 'docs/governance/librarian.md', status: 'added', sha: 'blob-425' }],
    mainFiles: [{ filename: 'src/pr371.ts', status: 'added', sha: 'blob-371' }],
  });
  const reviewNodes = { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(425, SHA_2, COMMENT_ID_2)] };
  client.prs.set(
    425,
    makePr({
      number: 425,
      headRefOid: SHA_2_UPDATED,
      mergeStateStatus: 'BLOCKED',
      issueComments: reviewNodes,
      statusCheckRollup: {
        state: 'PENDING',
        contexts: {
          pageInfo: { hasNextPage: false },
          nodes: [{ __typename: 'CheckRun', name: 'Build reader application', status: 'IN_PROGRESS', conclusion: null, headSha: SHA_2_UPDATED }],
        },
      },
    }),
  );
  tick(20_000);
  const sync = await handlePullRequestSynchronize(client, { owner: 'Bibleberry', repo: 'Bibleberry', prNumber: 425, requireWorkflowApprovalRecord: true, now });
  assert.equal(sync.action, 'awaiting_checks');
  assert.equal(client.merges.length, 1, 'never merges while fresh CI is pending');

  // A FAILURE rollup on the integration SHA is never re-dispositioned, even if it looks historical.
  const freshFailure = makePr({
    number: 425,
    headRefOid: SHA_2_UPDATED,
    mergeStateStatus: 'CLEAN',
    issueComments: reviewNodes,
    statusCheckRollup: rollupFrom(SHA_2_UPDATED, supersededCancelRuns().map((r) => ({ ...r, headSha: SHA_2_UPDATED }))),
  });
  client.provenance.set(SHA_2_UPDATED, histProvenance(SHA_2_UPDATED, supersededCancelRuns()));
  const snapshot = structuredClone(client.state);
  client.prs.set(425, freshFailure);
  tick(120_000);
  const strictStop = await handleChecksCompleted(client, { owner: 'Bibleberry', repo: 'Bibleberry', headSha: SHA_2_UPDATED, requireWorkflowApprovalRecord: true, now });
  assert.equal(strictStop.action, 'stopped');
  assert.match(strictStop.message, /statusCheckRollup state is FAILURE, expected SUCCESS/);
  assert.equal(client.merges.length, 1);

  // Restore the awaiting state and deliver genuine fresh exact-HEAD SUCCESS -> protected merge of the integration SHA.
  client.state = snapshot;
  client.prs.set(425, makePr({ number: 425, headRefOid: SHA_2_UPDATED, mergeStateStatus: 'CLEAN', issueComments: reviewNodes }));
  tick(60_000);
  const done = await handleChecksCompleted(client, { owner: 'Bibleberry', repo: 'Bibleberry', headSha: SHA_2_UPDATED, requireWorkflowApprovalRecord: true, now });
  assert.equal(done.action, 'completed', done.message);
  assert.deepEqual(client.merges[1], { prNumber: 425, expectedHeadSha: SHA_2_UPDATED, mergeMethod: 'squash' });
  assert.ok(client.merges.every((m) => m.expectedHeadSha !== SHA_2), 'reviewed SHA with historical failure is never merged as-is');
  const finalState = client.state as BatchState;
  const record = finalState.completedMerges.find((m) => m.prNumber === 425);
  assert.equal(record?.viaIntegrationUpdate, true);
  assert.equal(record?.reviewedHeadSha, SHA_2);
  assert.equal(finalState.lastVerification?.verdict, 'passed');
  void runs;
});

test('Distant Ember privileged path re-verifies before writes: ambiguous or newly failing evidence, inaccessible protection, and overlap all stop or hold', async () => {
  // (a) Preflight saw eligible evidence, but at the advance step provenance turned ambiguous -> stop, no update.
  {
    const { client, now, entries } = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));
    const originalMerge = client.onMerge!;
    client.onMerge = (prNum, sha, method) => {
      client.provenance.set(SHA_2, histProvenance(SHA_2, retiredIdentityRuns(), { errors: ['Workflow 427183967 state is unavailable.'] }));
      return originalMerge(prNum, sha, method);
    };
    const started = await startBatch(client, { owner: 'Bibleberry', repo: 'Bibleberry', entries, authorizedBy: 'ContraPhilosophy', now });
    assert.equal(started.action, 'stopped');
    assert.match(started.message, /Integration-only disposition unavailable: Provenance is ambiguous/);
    assert.deepEqual(client.updates, []);
    assert.equal(client.merges.length, 1, 'already-completed merge #371 is preserved and reported');
  }

  // (b) A live failure appears on the reviewed SHA after preflight -> stop, no update.
  {
    const { client, now, entries } = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));
    const originalMerge = client.onMerge!;
    client.onMerge = (prNum, sha, method) => {
      const runs: HistRunSpec[] = [
        ...retiredIdentityRuns(),
        { id: 4401, name: 'Native Android debug APK', conclusion: 'failure', workflowRunId: 4400, workflowId: 413907255, workflowPath: '.github/workflows/native-android.yml', createdAt: '2026-11-30T02:00:01Z', workflowRunConclusion: 'failure', workflowState: 'active' },
      ];
      client.prs.set(425, histPr(425, SHA_2, runs, COMMENT_ID_2));
      client.provenance.set(SHA_2, histProvenance(SHA_2, runs));
      return originalMerge(prNum, sha, method);
    };
    const started = await startBatch(client, { owner: 'Bibleberry', repo: 'Bibleberry', entries, authorizedBy: 'ContraPhilosophy', now });
    assert.equal(started.action, 'stopped');
    assert.match(started.message, /Native Android debug APK/);
    assert.deepEqual(client.updates, []);
  }

  // (c) Inaccessible protection at authorization -> policy error, zero writes.
  {
    const { client, now, entries } = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));
    client.policy = makePolicy({ protectionAccessible: false });
    const prepared = await prepareAuthorizedManifest(client, { owner: 'Bibleberry', repo: 'Bibleberry', entries, authorizedBy: 'ContraPhilosophy', workflowRunId: '6102', now });
    assert.equal(prepared.ok, false);
    assert.match(prepared.error ?? '', /inaccessible/);
    const started = await startBatch(client, { owner: 'Bibleberry', repo: 'Bibleberry', entries, authorizedBy: 'ContraPhilosophy', now });
    assert.equal(started.ok, false);
    assert.equal(client.saveCount + client.updates.length + client.merges.length, 0);
  }

  // (d) Integration overlaps files changed on main -> HOLD for fresh Independent Review, no merge.
  {
    const { client, now } = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));
    client.mainSha = MAIN_1;
    client.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 1, mergeBaseSha: MAIN_0, totalCommits: 1 });
    setupCleanIntegrationProvenance(client, {
      mergeBaseSha: MAIN_0,
      prevHeadSha: SHA_2,
      baseSha: MAIN_1,
      newHeadSha: SHA_2_UPDATED,
      prFiles: [{ filename: 'docs/shared.md', status: 'modified', sha: 'blob-pr' }],
      mainFiles: [{ filename: 'docs/shared.md', status: 'modified', sha: 'blob-main' }],
    });
    client.onUpdateBranch = () => {
      client.prs.set(425, makePr({ number: 425, headRefOid: SHA_2_UPDATED, issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(425, SHA_2, COMMENT_ID_2)] } }));
    };
    const held = await startBatch(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: [{ prNumber: 425, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 }],
      authorizedBy: 'ContraPhilosophy',
      now,
    });
    assert.equal(held.action, 'held');
    assert.deepEqual(client.updates, [{ prNumber: 425, expectedHeadSha: SHA_2 }]);
    assert.equal(client.merges.length, 0);
  }

  // (e) Current-head candidate with historical failure at the merge step -> strict stop, never merged.
  {
    const { client, now } = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));
    client.comparisons.set(`${MAIN_0}...${SHA_2}`, { status: 'ahead', aheadBy: 1, behindBy: 0, mergeBaseSha: MAIN_0, totalCommits: 1 });
    client.prs.set(425, histPr(425, SHA_2, retiredIdentityRuns(), COMMENT_ID_2, { mergeStateStatus: 'BLOCKED' }));
    const r = await startBatch(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries: [{ prNumber: 425, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 }],
      authorizedBy: 'ContraPhilosophy',
      now,
    });
    assert.equal(r.ok, false);
    assert.equal(client.saveCount + client.updates.length + client.merges.length, 0);
  }
});

test('Distant Ember preserves interruption recovery: indeterminate update-branch response keeps write-ahead state and resumes without duplicate writes', async () => {
  const { client, now, tick } = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));
  client.mainSha = MAIN_1;
  client.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 1, mergeBaseSha: MAIN_0, totalCommits: 1 });
  client.updateError = new Error('fetch failed: socket hang up');
  const entries: BatchEntry[] = [{ prNumber: 425, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 }];
  const started = await startBatch(client, { owner: 'Bibleberry', repo: 'Bibleberry', entries, authorizedBy: 'ContraPhilosophy', now });
  assert.equal(started.action, 'updating');
  assert.equal((client.state as BatchState).status, 'updating');
  assert.equal((client.state as BatchState).pendingOperation?.type, 'update-branch');
  assert.equal(client.updates.length, 1);

  // GitHub actually applied the update; synchronize recovers the write-ahead state.
  client.updateError = null;
  setupCleanIntegrationProvenance(client, { mergeBaseSha: MAIN_0, prevHeadSha: SHA_2, baseSha: MAIN_1, newHeadSha: SHA_2_UPDATED });
  const reviewNodes = { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(425, SHA_2, COMMENT_ID_2)] };
  client.prs.set(425, makePr({ number: 425, headRefOid: SHA_2_UPDATED, mergeStateStatus: 'CLEAN', issueComments: reviewNodes }));
  tick(30_000);
  const resumed = await handlePullRequestSynchronize(client, { owner: 'Bibleberry', repo: 'Bibleberry', prNumber: 425, now });
  assert.equal(resumed.action, 'completed', resumed.message);
  assert.equal(client.updates.length, 1, 'no duplicate update-branch write');
  assert.deepEqual(client.merges, [{ prNumber: 425, expectedHeadSha: SHA_2_UPDATED, mergeMethod: 'squash' }]);
});

test('Distant Ember createGitHubClient.getCommitCheckProvenance maps REST check suites to workflow state and main-tree presence, recording ambiguity', async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  let suiteRunCount = 1;
  let totalCount = 3;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requested.push(`${init?.method ?? 'GET'} ${url}`);
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    assert.equal(auth, 'Bearer read-token', 'provenance reads use the read-only job token');
    if (url.includes(`/commits/${SHA_2}/check-runs`)) {
      return new Response(
        JSON.stringify({
          total_count: totalCount,
          check_runs: [
            { id: 1, name: 'Build reader application', head_sha: SHA_2, status: 'completed', conclusion: 'success', check_suite: { id: 11 }, app: { slug: 'github-actions' } },
            { id: 2, name: 'Verify Sanity Studio', head_sha: SHA_2, status: 'completed', conclusion: 'success', check_suite: { id: 11 }, app: { slug: 'github-actions' } },
            { id: 3, name: IDENTITY_CHECK, head_sha: SHA_2, status: 'completed', conclusion: 'failure', check_suite: { id: 22 }, app: { slug: 'github-actions' } },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.includes('/actions/runs?check_suite_id=11')) {
      return new Response(JSON.stringify({ workflow_runs: [{ id: 110, workflow_id: CI_WORKFLOW_ID, path: CI_PATH, event: 'pull_request', head_sha: SHA_2, created_at: '2026-11-29T22:42:03Z', conclusion: 'success', check_suite_id: 11 }] }), { status: 200 });
    }
    if (url.includes('/actions/runs?check_suite_id=22')) {
      const run = { id: 220, workflow_id: IDENTITY_WORKFLOW_ID, path: IDENTITY_PATH, event: 'pull_request_target', head_sha: SHA_2, created_at: '2026-11-29T17:29:56Z', conclusion: 'failure', check_suite_id: 22 };
      return new Response(JSON.stringify({ workflow_runs: Array.from({ length: suiteRunCount }, () => run) }), { status: 200 });
    }
    if (url.endsWith(`/actions/workflows/${CI_WORKFLOW_ID}`)) {
      return new Response(JSON.stringify({ state: 'active' }), { status: 200 });
    }
    if (url.endsWith(`/actions/workflows/${IDENTITY_WORKFLOW_ID}`)) {
      return new Response(JSON.stringify({ state: 'deleted' }), { status: 200 });
    }
    if (url.includes('/contents/.github/workflows/pr-assignment-identity.yml')) {
      assert.match(url, new RegExp(`ref=${MAIN_1}$`));
      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    }
    return new Response(JSON.stringify({ message: `unexpected ${url}` }), { status: 500 });
  }) as typeof fetch;

  try {
    const gh = createGitHubClient('app-token', 'read-token');
    const prov = await gh.getCommitCheckProvenance!('Bibleberry', 'Bibleberry', SHA_2, MAIN_1);
    assert.equal(prov.complete, true);
    assert.deepEqual(prov.errors, []);
    const identity = prov.checkRuns.find((r) => r.name === IDENTITY_CHECK)!;
    assert.equal(identity.workflowState, 'deleted');
    assert.equal(identity.workflowPathPresentOnMain, false);
    assert.equal(identity.workflowEvent, 'pull_request_target');
    const ci = prov.checkRuns.find((r) => r.name === 'Build reader application')!;
    assert.equal(ci.workflowState, 'active');
    assert.equal(ci.workflowPathPresentOnMain, null, 'presence is only read for deleted workflows');
    assert.ok(requested.every((r) => r.startsWith('GET ')), 'zero writes');

    // Feed the real mapping into the evaluator end to end.
    const runs = retiredIdentityRuns();
    const pr = histPr(425, SHA_2, runs, COMMENT_ID_2);
    assert.equal(dispose(pr, prov).disposition.eligible, true);

    // Incomplete inventory and ambiguous suite->run mapping are surfaced, and the evaluator blocks.
    totalCount = 4;
    suiteRunCount = 2;
    const ambiguous = await gh.getCommitCheckProvenance!('Bibleberry', 'Bibleberry', SHA_2, MAIN_1);
    assert.equal(ambiguous.complete, false);
    assert.match(ambiguous.errors.join(' '), /maps to 2 workflow runs/);
    assert.equal(dispose(pr, ambiguous).disposition.eligible, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---------------------------------------------------------------------------
// Patient Quill #448: job-level admission prefilter for irrelevant wakeups.
// The workflow's actual `if:` conditions are evaluated against every state the real
// coordinator persists (serialized exactly like createGitHubClient.saveBatchState, via
// JSON.stringify). Every prefilter skip must be an event the runtime handler would also
// ignore with zero writes. This is mocked evidence, not hosted operational evidence.
// ---------------------------------------------------------------------------

const QUILL_WORKFLOW = readFileSync(new URL('../../.github/workflows/merge-queue-batch.yml', import.meta.url), 'utf8');
const QUILL_JOB_IDS = ['preflight', 'authorize-and-start', 'advance-or-stop', 'reconcile-watchdog', 'status', 'reconcile', 'abort'];

/** The accepted (pre-#448) advance-or-stop admission gate, verbatim from main 830115bf. */
const PRE_QUILL_ADVANCE_IF = [
  "github.ref == 'refs/heads/main' &&",
  "(github.event_name == 'pull_request_target' || github.event_name == 'workflow_run') &&",
  "vars.MERGE_QUEUE_BATCH_STATE != '' &&",
  `(contains(vars.MERGE_QUEUE_BATCH_STATE, '"status":"running"') ||`,
  `contains(vars.MERGE_QUEUE_BATCH_STATE, '"status":"updating"') ||`,
  `contains(vars.MERGE_QUEUE_BATCH_STATE, '"status":"awaiting_checks"') ||`,
  `contains(vars.MERGE_QUEUE_BATCH_STATE, '"status":"merging"') ||`,
  `contains(vars.MERGE_QUEUE_BATCH_STATE, '"status":"enqueuing"'))`,
].join('\n');

const UNRELATED_SHA_A = 'dddddddddddddddddddddddddddddddddddddddd';
const UNRELATED_SHA_B = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const UNRELATED_SHA_C = 'ffffffffffffffffffffffffffffffffffffffff';

type QuillEvent =
  | { kind: 'workflow_run'; headSha: string | null; conclusion?: string; sourceEvent?: string; workflow?: string }
  | { kind: 'synchronize'; prNumber: number }
  | { kind: 'closed'; prNumber: number; merged: boolean }
  | { kind: 'schedule' };

function quillGithubContext(event: QuillEvent, ref = 'refs/heads/main'): ExpressionValue {
  const base = { ref, actor: 'ContraPhilosophy', triggering_actor: 'ContraPhilosophy', run_attempt: 1 };
  if (event.kind === 'workflow_run') {
    return {
      ...base,
      event_name: 'workflow_run',
      event: {
        action: 'completed',
        workflow_run: {
          name: event.workflow ?? 'Bibleberry CI',
          head_sha: event.headSha,
          conclusion: event.conclusion ?? 'success',
          event: event.sourceEvent ?? 'pull_request',
        },
      },
    };
  }
  if (event.kind === 'synchronize' || event.kind === 'closed') {
    return {
      ...base,
      event_name: 'pull_request_target',
      event: {
        action: event.kind,
        pull_request: { number: event.prNumber, merged: event.kind === 'closed' ? event.merged : false },
      },
    };
  }
  return { ...base, event_name: 'schedule', event: { schedule: '*/15 * * * *' } };
}

function quillContexts(stateJson: string, event: QuillEvent, ref?: string): Record<string, ExpressionValue> {
  return { github: quillGithubContext(event, ref), vars: { MERGE_QUEUE_BATCH_STATE: stateJson }, inputs: {} };
}

function quillAdmits(condition: string, stateJson: string, event: QuillEvent, ref?: string): boolean {
  return truthy(evaluateExpression(condition, quillContexts(stateJson, event, ref)));
}

/** Jobs that would start for this event under the given `vars` snapshot. */
function quillAdmittedJobs(stateJson: string, event: QuillEvent, ref?: string): string[] {
  return QUILL_JOB_IDS.filter((id) => quillAdmits(extractJobIf(QUILL_WORKFLOW, id), stateJson, event, ref));
}

/** Mirrors the advance-or-stop / reconcile-watchdog step routing to the runtime handlers. */
async function quillDispatch(client: MockGitHubClient, event: QuillEvent, now?: () => string) {
  const common = { owner: 'Bibleberry', repo: 'Bibleberry', requireWorkflowApprovalRecord: true, now };
  if (event.kind === 'workflow_run') {
    return handleChecksCompleted(client, { ...common, headSha: event.headSha ?? undefined });
  }
  if (event.kind === 'synchronize') return handlePullRequestSynchronize(client, { ...common, prNumber: event.prNumber });
  if (event.kind === 'closed') {
    return handlePullRequestClosed(client, { ...common, prNumber: event.prNumber, merged: event.merged });
  }
  return reconcileBatch(client, common);
}

/**
 * Full admission plus execution pipeline: the job `if:` sees the (possibly stale) `vars`
 * snapshot, and the admitted job's runtime handler reads the live state.
 */
async function quillDeliver(client: MockGitHubClient, snapshot: string, event: QuillEvent, now?: () => string) {
  const jobs = quillAdmittedJobs(snapshot, event);
  assert.ok(jobs.length <= 1, `at most one coordinator job per wakeup (got ${jobs.join(', ')})`);
  if (jobs.length === 0) return { job: null, outcome: null };
  return { job: jobs[0], outcome: await quillDispatch(client, event, now) };
}

function recordSnapshots(client: MockGitHubClient): string[] {
  const snapshots: string[] = [];
  const save = client.saveBatchState.bind(client);
  client.saveBatchState = async (owner: string, repo: string, state: StoredBatchState) => {
    await save(owner, repo, state);
    snapshots.push(JSON.stringify(state));
  };
  return snapshots;
}

function latest(snapshots: string[]): string {
  assert.ok(snapshots.length > 0);
  return snapshots[snapshots.length - 1];
}

/** The three-PR batch from the unattended-batch test, with every persisted state recorded. */
async function setupQuillThreePrBatch() {
  const client = new MockGitHubClient();
  const snapshots = recordSnapshots(client);
  let clockMs = Date.parse('2026-11-30T03:00:00.000Z');
  const now = () => new Date(clockMs).toISOString();
  const tick = (ms: number) => {
    clockMs += ms;
  };
  const entries: BatchEntry[] = [
    { prNumber: 371, expectedHeadSha: SHA_1, reviewCommentId: COMMENT_ID_1 },
    { prNumber: 373, expectedHeadSha: SHA_2, reviewCommentId: COMMENT_ID_2 },
    { prNumber: 374, expectedHeadSha: SHA_3, reviewCommentId: COMMENT_ID_3 },
  ];
  client.mainSha = MAIN_0;
  client.prs.set(371, makePr({ number: 371, headRefOid: SHA_1, mergeStateStatus: 'CLEAN' }, COMMENT_ID_1));
  client.prs.set(373, makePr({ number: 373, headRefOid: SHA_2, mergeStateStatus: 'CLEAN' }, COMMENT_ID_2));
  client.prs.set(374, makePr({ number: 374, headRefOid: SHA_3, mergeStateStatus: 'CLEAN' }, COMMENT_ID_3));
  const prepared = await prepareAuthorizedManifest(client, {
    owner: 'Bibleberry',
    repo: 'Bibleberry',
    entries,
    authorizedBy: 'ContraPhilosophy',
    workflowRunId: '4481',
    requireWorkflowApprovalRecord: true,
    now,
  });
  assert.equal(prepared.ok, true, prepared.error);
  client.manifestsByRunId.set('4481', prepared.manifest!);
  client.onMerge = (prNum) => {
    if (prNum === 371) {
      client.prs.set(373, makePr({ number: 373, headRefOid: SHA_2, mergeStateStatus: 'BEHIND' }, COMMENT_ID_2));
      client.prs.set(374, makePr({ number: 374, headRefOid: SHA_3, mergeStateStatus: 'BEHIND' }, COMMENT_ID_3));
      client.comparisons.set(`${MAIN_1}...${SHA_2}`, { status: 'diverged', aheadBy: 1, behindBy: 1, mergeBaseSha: MAIN_0, totalCommits: 1 });
      return MAIN_1;
    }
    if (prNum === 373) {
      client.comparisons.set(`${MAIN_2}...${SHA_3}`, { status: 'diverged', aheadBy: 1, behindBy: 2, mergeBaseSha: MAIN_0, totalCommits: 1 });
      return MAIN_2;
    }
    return MAIN_3;
  };
  const start = async () => {
    const started = await startBatch(client, {
      owner: 'Bibleberry',
      repo: 'Bibleberry',
      entries,
      authorizedBy: 'ContraPhilosophy',
      workflowRunId: '4481',
      requireWorkflowApprovalRecord: true,
      authorizedManifest: prepared.manifest,
      now,
    });
    assert.equal(started.ok, true, started.message);
    assert.equal(started.action, 'updating');
    return started;
  };
  /** GitHub applied the coordinator's update-branch for #373; fresh CI is still pending. */
  const integrate373 = () => {
    setupCleanIntegrationProvenance(client, {
      mergeBaseSha: MAIN_0,
      prevHeadSha: SHA_2,
      baseSha: MAIN_1,
      newHeadSha: SHA_2_UPDATED,
      prFiles: [{ filename: 'src/pr373.ts', status: 'added', sha: 'blob-373' }],
      mainFiles: [{ filename: 'src/pr371.ts', status: 'added', sha: 'blob-371' }],
    });
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_2_UPDATED,
        mergeStateStatus: 'BLOCKED',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(373, SHA_2, COMMENT_ID_2)] },
        statusCheckRollup: {
          state: 'PENDING',
          contexts: {
            pageInfo: { hasNextPage: false },
            nodes: [{ __typename: 'CheckRun', name: 'Build reader application', status: 'IN_PROGRESS', conclusion: null, headSha: SHA_2_UPDATED }],
          },
        },
      }),
    );
  };
  const finish373Ci = (rollup?: PullRequestSnapshot['statusCheckRollup']) => {
    client.prs.set(
      373,
      makePr({
        number: 373,
        headRefOid: SHA_2_UPDATED,
        mergeStateStatus: rollup ? 'BLOCKED' : 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(373, SHA_2, COMMENT_ID_2)] },
        ...(rollup ? { statusCheckRollup: rollup } : {}),
      }),
    );
  };
  /** GitHub applied the update-branch for #374 and its fresh CI already passed. */
  const integrate374Green = () => {
    setupCleanIntegrationProvenance(client, {
      mergeBaseSha: MAIN_0,
      prevHeadSha: SHA_3,
      baseSha: MAIN_2,
      newHeadSha: SHA_3_UPDATED,
      prFiles: [{ filename: 'src/pr374.ts', status: 'added', sha: 'blob-374' }],
      mainFiles: [
        { filename: 'src/pr371.ts', status: 'added', sha: 'blob-371' },
        { filename: 'src/pr373.ts', status: 'added', sha: 'blob-373' },
      ],
    });
    client.prs.set(
      374,
      makePr({
        number: 374,
        headRefOid: SHA_3_UPDATED,
        mergeStateStatus: 'CLEAN',
        issueComments: { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(374, SHA_3, COMMENT_ID_3)] },
      }),
    );
  };
  return { client, snapshots, now, tick, start, integrate373, finish373Ci, integrate374Green };
}

/** Unrelated development activity observed during batch-run-46335768636 (#448). */
function quillNoise(): QuillEvent[] {
  return [
    { kind: 'workflow_run', headSha: UNRELATED_SHA_A, conclusion: 'success' },
    { kind: 'workflow_run', headSha: UNRELATED_SHA_A, conclusion: 'cancelled', workflow: 'Native iOS simulator build' },
    { kind: 'workflow_run', headSha: UNRELATED_SHA_B, conclusion: 'failure', workflow: 'Native Android debug build' },
    { kind: 'workflow_run', headSha: UNRELATED_SHA_C, conclusion: 'skipped', workflow: 'Collections Browser Tests' },
    { kind: 'workflow_run', headSha: MAIN_1, conclusion: 'success', sourceEvent: 'push' },
    { kind: 'synchronize', prNumber: 443 },
    { kind: 'synchronize', prNumber: 413 },
    { kind: 'synchronize', prNumber: 442 },
  ];
}

/** Every event worth probing against a persisted state, including near-miss PR numbers and SHAs. */
function quillEventUniverse(stateJson: string): QuillEvent[] {
  const parsed = JSON.parse(stateJson) as Partial<BatchState>;
  const shas = new Set<string>([UNRELATED_SHA_A, MAIN_0, MAIN_1, MAIN_2, MAIN_3, SHA_1, SHA_2, SHA_2_UPDATED, SHA_3, SHA_3_UPDATED]);
  for (const sha of [parsed.activeHeadSha, parsed.activeReviewedHeadSha, ...(parsed.entries ?? []).map((e) => e.expectedHeadSha)]) {
    if (sha) {
      shas.add(sha);
      shas.add(sha.toUpperCase());
    }
  }
  const prs = new Set<number>([1, 3, 37, 371, 373, 374, 425, 443, 3730, 3731]);
  for (const n of [parsed.activePrNumber, ...(parsed.entries ?? []).map((e) => e.prNumber)]) {
    if (typeof n === 'number') prs.add(n);
  }
  const events: QuillEvent[] = [{ kind: 'workflow_run', headSha: null }, { kind: 'workflow_run', headSha: '' }, { kind: 'schedule' }];
  for (const sha of shas) {
    for (const conclusion of ['success', 'failure', 'cancelled', 'skipped']) {
      events.push({ kind: 'workflow_run', headSha: sha, conclusion });
    }
  }
  for (const prNumber of prs) {
    events.push({ kind: 'synchronize', prNumber }, { kind: 'closed', prNumber, merged: true }, { kind: 'closed', prNumber, merged: false });
  }
  return events;
}

/**
 * Soundness: the new gate never admits more than the accepted gate, only skips events in a
 * v2 awaiting_checks state, and every skip is ignored by the runtime handler with zero writes.
 */
async function assertPrefilterSound(stateJson: string): Promise<number> {
  const advanceIf = extractJobIf(QUILL_WORKFLOW, 'advance-or-stop');
  let skipped = 0;
  for (const event of quillEventUniverse(stateJson)) {
    const before = quillAdmits(PRE_QUILL_ADVANCE_IF, stateJson, event);
    const after = quillAdmits(advanceIf, stateJson, event);
    assert.ok(!after || before, `prefilter must never widen admission: ${JSON.stringify(event)}`);
    if (!before || after) continue;
    skipped += 1;
    const parsed = JSON.parse(stateJson) as BatchState;
    assert.equal(parsed.version, 2);
    assert.equal(parsed.status, 'awaiting_checks', 'skips happen only in the well-understood awaiting_checks state');
    assert.ok(event.kind === 'workflow_run' || event.kind === 'synchronize', `never skips ${event.kind}`);
    const probe = new MockGitHubClient();
    probe.state = parsed;
    const outcome = await quillDispatch(probe, event);
    assert.equal(outcome.action, 'ignored', `runtime must also ignore skipped ${JSON.stringify(event)} (${outcome.message})`);
    assert.equal(probe.saveCount, 0);
    assert.equal(probe.updates.length + probe.merges.length, 0);
  }
  return skipped;
}

test('Patient Quill evaluator models GitHub expression semantics the admission gate depends on', () => {
  const ctx = { github: { event: { pull_request: { number: 373 }, workflow_run: { head_sha: null } } }, vars: { S: '{"activePrNumber":373}' } };
  assert.equal(evaluateExpression("contains('ABCdef', 'cde')", ctx), true, 'contains ignores case');
  assert.equal(evaluateExpression("format('{0}}}', 7)", ctx), '7}', '}} escapes a closing brace');
  assert.equal(evaluateExpression("format('{{{0}}}', 7)", ctx), '{7}');
  assert.throws(() => evaluateExpression("format('{0}}', 7)", ctx), /Invalid format string/);
  assert.equal(evaluateExpression("format('\"activePrNumber\":{0},', github.event.pull_request.number)", ctx), '"activePrNumber":373,');
  assert.equal(evaluateExpression("github.event.workflow_run.head_sha != ''", ctx), false, "null == '' under numeric coercion");
  assert.equal(evaluateExpression('github.event.missing.number > 0', ctx), false);
  assert.equal(evaluateExpression("GITHUB.EVENT.PULL_REQUEST.NUMBER == '373'", ctx), true, 'case-insensitive contexts, loose equality');
  assert.equal(evaluateExpression("'a' && ''", ctx), '');
  assert.equal(evaluateExpression("'' || 'b'", ctx), 'b');
  assert.equal(evaluateExpression("!contains(vars.S, format('\"activePrNumber\":{0}}}', 373))", ctx), false);
  assert.throws(() => evaluateExpression("fromJSON(vars.S).activePrNumber == 373", ctx), /Unsupported expression function fromjson/);

  // The extracted gates are exactly what GitHub parses: every job has one, and the advance gate
  // uses only error-free functions, never conclusion, and never fromJSON.
  for (const id of QUILL_JOB_IDS) assert.ok(extractJobIf(QUILL_WORKFLOW, id).length > 0, id);
  const advanceIf = extractJobIf(QUILL_WORKFLOW, 'advance-or-stop');
  assert.ok(advanceIf.startsWith(PRE_QUILL_ADVANCE_IF), 'accepted gate is preserved verbatim as the leading conjunct');
  assert.doesNotMatch(advanceIf, /conclusion|fromJSON|toJSON|hashFiles|\.action == 'closed'/i);
  assert.deepEqual([...new Set(advanceIf.match(/[A-Za-z]+(?=\()/g))].sort(), ['contains', 'format']);
});

test('Patient Quill admission: real awaiting_checks state admits candidate CI and active sync, skips unrelated CI and sync before any runner', async () => {
  const batch = await setupQuillThreePrBatch();
  await batch.start();
  batch.integrate373();
  batch.tick(20_000);
  const sync373 = await quillDeliver(batch.client, latest(batch.snapshots), { kind: 'synchronize', prNumber: 373 }, batch.now);
  assert.equal(sync373.job, 'advance-or-stop', 'coordinator-authored synchronize of the active PR is admitted');
  assert.equal(sync373.outcome?.action, 'awaiting_checks');
  const awaiting = latest(batch.snapshots);
  assert.match(awaiting, /"status":"awaiting_checks"/);
  assert.match(awaiting, new RegExp(`"activeHeadSha":"${SHA_2_UPDATED}"`));

  // Clearly irrelevant wakeups never allocate a runner, credential or writer-queue slot.
  for (const event of quillNoise()) {
    assert.deepEqual(quillAdmittedJobs(awaiting, event), [], `skipped: ${JSON.stringify(event)}`);
    assert.equal(quillAdmits(PRE_QUILL_ADVANCE_IF, awaiting, event), true, `previously admitted: ${JSON.stringify(event)}`);
  }
  // Near-miss PR numbers and the batch's own non-active PRs are not the active PR.
  for (const prNumber of [37, 3730, 3, 371, 374]) {
    assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'synchronize', prNumber }), []);
  }
  // Candidate CI is admitted regardless of conclusion and letter case.
  for (const conclusion of ['success', 'failure', 'cancelled', 'skipped', 'timed_out']) {
    assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED, conclusion }), ['advance-or-stop']);
  }
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED.toUpperCase() }), ['advance-or-stop']);
  // Matching is exact: an abbreviated candidate SHA is not the candidate (the runtime ignores it too).
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED.slice(0, 12) }), []);
  // Missing head_sha cannot prove irrelevance; PR closed is never prefiltered.
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'workflow_run', headSha: null }), ['advance-or-stop']);
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'workflow_run', headSha: '' }), ['advance-or-stop']);
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'closed', prNumber: 443, merged: true }), ['advance-or-stop']);
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'closed', prNumber: 443, merged: false }), ['advance-or-stop']);
  // Non-main refs and the watchdog keep their existing gates.
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED }, 'refs/heads/feat/x'), []);
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'schedule' }), ['reconcile-watchdog']);

  // Each skip is one the runtime would ignore with zero writes.
  assert.ok((await assertPrefilterSound(awaiting)) > 0);

  // The relevant final CI completion still advances: merge #373, integrate #374.
  batch.finish373Ci();
  batch.tick(180_000);
  const ci = await quillDeliver(batch.client, awaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED }, batch.now);
  assert.equal(ci.job, 'advance-or-stop');
  assert.equal(ci.outcome?.action, 'updating', ci.outcome?.message);
  assert.equal(batch.client.merges.length, 2);
  assert.deepEqual(batch.client.updates[1], { prNumber: 374, expectedHeadSha: SHA_3 });
});

test('Patient Quill sweep: every state persisted through a complete batch, including recovery and Distant Ember paths, skips only runtime-ignored wakeups', async () => {
  const batch = await setupQuillThreePrBatch();
  await batch.start();
  batch.integrate373();
  await quillDeliver(batch.client, latest(batch.snapshots), { kind: 'synchronize', prNumber: 373 }, batch.now);
  batch.finish373Ci();
  batch.tick(180_000);
  await quillDeliver(batch.client, latest(batch.snapshots), { kind: 'workflow_run', headSha: SHA_2_UPDATED }, batch.now);
  batch.integrate374Green();
  batch.tick(180_000);
  const done = await quillDeliver(batch.client, latest(batch.snapshots), { kind: 'synchronize', prNumber: 374 }, batch.now);
  assert.equal(done.outcome?.action, 'completed', done.outcome?.message);
  assert.deepEqual((batch.client.state as BatchState).completedPrNumbers, [371, 373, 374]);

  // Distant Ember: integration-only advancement of a historically blocked reviewed SHA.
  const hist = setupHistoricalBatch(histProvenance(SHA_2, retiredIdentityRuns()));
  const histSnapshots = recordSnapshots(hist.client);
  const histPrepared = await prepareAuthorizedManifest(hist.client, {
    owner: 'Bibleberry', repo: 'Bibleberry', entries: hist.entries, authorizedBy: 'ContraPhilosophy', workflowRunId: '4482', requireWorkflowApprovalRecord: true, now: hist.now,
  });
  hist.client.manifestsByRunId.set('4482', histPrepared.manifest!);
  const histStarted = await startBatch(hist.client, {
    owner: 'Bibleberry', repo: 'Bibleberry', entries: hist.entries, authorizedBy: 'ContraPhilosophy', workflowRunId: '4482', requireWorkflowApprovalRecord: true, authorizedManifest: histPrepared.manifest, now: hist.now,
  });
  assert.equal(histStarted.action, 'updating', histStarted.message);
  setupCleanIntegrationProvenance(hist.client, { mergeBaseSha: MAIN_0, prevHeadSha: SHA_2, baseSha: MAIN_1, newHeadSha: SHA_2_UPDATED });
  const histReview = { pageInfo: { hasNextPage: false }, nodes: [makeApprovedReviewComment(425, SHA_2, COMMENT_ID_2)] };
  hist.client.prs.set(425, makePr({
    number: 425, headRefOid: SHA_2_UPDATED, mergeStateStatus: 'BLOCKED', issueComments: histReview,
    statusCheckRollup: { state: 'PENDING', contexts: { pageInfo: { hasNextPage: false }, nodes: [{ __typename: 'CheckRun', name: 'Build reader application', status: 'IN_PROGRESS', conclusion: null, headSha: SHA_2_UPDATED }] } },
  }));
  hist.tick(20_000);
  await quillDeliver(hist.client, latest(histSnapshots), { kind: 'synchronize', prNumber: 425 }, hist.now);
  const histAwaiting = latest(histSnapshots);
  assert.match(histAwaiting, /"status":"awaiting_checks"/);
  // Late or re-run checks on the immutable reviewed SHA are not the integration candidate.
  assert.deepEqual(quillAdmittedJobs(histAwaiting, { kind: 'workflow_run', headSha: SHA_2, conclusion: 'failure' }), []);
  hist.client.prs.set(425, makePr({ number: 425, headRefOid: SHA_2_UPDATED, mergeStateStatus: 'CLEAN', issueComments: histReview }));
  hist.tick(60_000);
  const histDone = await quillDeliver(hist.client, histAwaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED }, hist.now);
  assert.equal(histDone.job, 'advance-or-stop');
  assert.equal(histDone.outcome?.action, 'completed', histDone.outcome?.message);
  assert.deepEqual(hist.client.merges[1], { prNumber: 425, expectedHeadSha: SHA_2_UPDATED, mergeMethod: 'squash' });

  // Interrupted merge: indeterminate merge response leaves write-ahead `merging` state.
  const interrupted = await setupQuillThreePrBatch();
  await interrupted.start();
  interrupted.integrate373();
  await quillDeliver(interrupted.client, latest(interrupted.snapshots), { kind: 'synchronize', prNumber: 373 }, interrupted.now);
  interrupted.finish373Ci();
  interrupted.client.mergeError = new Error('fetch failed: socket hang up');
  interrupted.tick(180_000);
  await quillDeliver(interrupted.client, latest(interrupted.snapshots), { kind: 'workflow_run', headSha: SHA_2_UPDATED }, interrupted.now);
  const merging = latest(interrupted.snapshots);
  assert.match(merging, /"status":"merging"/);
  assert.match(merging, /"pendingOperation":\{"type":"merge"/);
  for (const event of [...quillNoise(), { kind: 'workflow_run', headSha: SHA_2_UPDATED } as QuillEvent]) {
    assert.deepEqual(quillAdmittedJobs(merging, event), ['advance-or-stop'], `interrupted states admit everything: ${JSON.stringify(event)}`);
  }
  assert.deepEqual(quillAdmittedJobs(merging, { kind: 'schedule' }), ['reconcile-watchdog']);

  const all = [...batch.snapshots, ...histSnapshots, ...interrupted.snapshots];
  const statuses = new Set(all.map((s) => (JSON.parse(s) as BatchState).status));
  for (const status of ['running', 'updating', 'awaiting_checks', 'merging', 'completed']) {
    assert.ok(statuses.has(status as BatchState['status']), `sweep covers ${status}`);
  }
  let skippedTotal = 0;
  for (const snapshot of all) {
    // Schema guard: the prefilter's string fragments are exact only while these keys stay unique.
    for (const key of ['"version":', '"status":', '"activePrNumber":', '"activeHeadSha":']) {
      assert.equal(snapshot.split(key).length - 1, 1, `${key} must occur exactly once in persisted state`);
    }
    skippedTotal += await assertPrefilterSound(snapshot);
  }
  assert.ok(skippedTotal > 0);
});

test('Patient Quill stale snapshot across a candidate transition can only defer a wakeup to the unfiltered watchdog, never lose it', async () => {
  const batch = await setupQuillThreePrBatch();
  await batch.start();
  batch.integrate373();
  await quillDeliver(batch.client, latest(batch.snapshots), { kind: 'synchronize', prNumber: 373 }, batch.now);
  const staleAwaiting373 = latest(batch.snapshots);
  batch.finish373Ci();
  batch.tick(180_000);
  const ci373 = await quillDeliver(batch.client, staleAwaiting373, { kind: 'workflow_run', headSha: SHA_2_UPDATED }, batch.now);
  assert.equal(ci373.outcome?.action, 'updating');
  assert.equal((batch.client.state as BatchState).activePrNumber, 374);

  // Worst case: GitHub hands the next wakeups a snapshot that still shows #373 awaiting checks.
  batch.integrate374Green();
  batch.tick(30_000);
  const savesBefore = batch.client.saveCount;
  assert.equal((await quillDeliver(batch.client, staleAwaiting373, { kind: 'synchronize', prNumber: 374 }, batch.now)).job, null);
  assert.equal((await quillDeliver(batch.client, staleAwaiting373, { kind: 'workflow_run', headSha: SHA_3_UPDATED }, batch.now)).job, null);
  assert.equal(batch.client.saveCount, savesBefore, 'a skipped wakeup never touches state');
  assert.equal(batch.client.merges.length, 2);

  // A current snapshot admits the same wakeups.
  const fresh = latest(batch.snapshots);
  assert.deepEqual(quillAdmittedJobs(fresh, { kind: 'synchronize', prNumber: 374 }), ['advance-or-stop']);
  assert.deepEqual(quillAdmittedJobs(fresh, { kind: 'workflow_run', headSha: SHA_3_UPDATED }), ['advance-or-stop']);

  // The watchdog gate has no prefilter, so even the stale snapshot admits it, and the runtime
  // reads live state and finishes the batch through the unchanged verification path.
  batch.tick(15 * 60_000);
  const watchdog = await quillDeliver(batch.client, staleAwaiting373, { kind: 'schedule' }, batch.now);
  assert.equal(watchdog.job, 'reconcile-watchdog');
  assert.equal(watchdog.outcome?.action, 'completed', watchdog.outcome?.message);
  assert.deepEqual(batch.client.merges[2], { prNumber: 374, expectedHeadSha: SHA_3_UPDATED, mergeMethod: 'squash' });
});

test('Patient Quill rapid, duplicate, out-of-order and failing wakeups stay serialized and keep existing failure handling', async () => {
  const batch = await setupQuillThreePrBatch();
  await batch.start();
  batch.integrate373();
  await quillDeliver(batch.client, latest(batch.snapshots), { kind: 'synchronize', prNumber: 373 }, batch.now);
  const awaiting = latest(batch.snapshots);

  // Burst of noise in shuffled order with the relevant event in the middle: exactly one admission.
  const burst: QuillEvent[] = [...quillNoise(), { kind: 'workflow_run', headSha: SHA_2_UPDATED, conclusion: 'failure' }, ...quillNoise().reverse()];
  const admitted = burst.filter((event) => quillAdmittedJobs(awaiting, event).length > 0);
  assert.deepEqual(admitted, [{ kind: 'workflow_run', headSha: SHA_2_UPDATED, conclusion: 'failure' }]);
  assert.equal(burst.filter((event) => quillAdmits(PRE_QUILL_ADVANCE_IF, awaiting, event)).length, burst.length, 'accepted gate admitted the whole burst');

  // Relevant failed CI is admitted and the unchanged runtime stops the batch fail-closed.
  batch.finish373Ci({
    state: 'FAILURE',
    contexts: {
      pageInfo: { hasNextPage: false },
      nodes: [{ __typename: 'CheckRun', name: 'Build reader application', status: 'COMPLETED', conclusion: 'FAILURE', headSha: SHA_2_UPDATED }],
    },
  });
  batch.tick(60_000);
  const failed = await quillDeliver(batch.client, awaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED, conclusion: 'failure' }, batch.now);
  assert.equal(failed.job, 'advance-or-stop');
  assert.equal(failed.outcome?.action, 'stopped', failed.outcome?.message);
  assert.equal(batch.client.merges.length, 1, 'failing candidate is never merged');

  // A duplicate wakeup delivered later still runs (snapshot showed the candidate) and is a no-op.
  const savesAfterStop = batch.client.saveCount;
  const duplicate = await quillDeliver(batch.client, awaiting, { kind: 'workflow_run', headSha: SHA_2_UPDATED }, batch.now);
  assert.equal(duplicate.job, 'advance-or-stop');
  assert.equal(duplicate.outcome?.action, 'ignored');
  assert.equal(batch.client.saveCount, savesAfterStop);
  // Once the stopped state is published, nothing is admitted at all (idle zero runners).
  const stopped = latest(batch.snapshots);
  assert.match(stopped, /"status":"stopped"/);
  for (const event of [...quillNoise(), { kind: 'schedule' } as QuillEvent, { kind: 'workflow_run', headSha: SHA_2_UPDATED } as QuillEvent]) {
    assert.deepEqual(quillAdmittedJobs(stopped, event), []);
  }

  // Serialization and trust boundaries of the admitted job are unchanged.
  const advanceBlock = QUILL_WORKFLOW.slice(QUILL_WORKFLOW.indexOf('  advance-or-stop:'), QUILL_WORKFLOW.indexOf('  reconcile-watchdog:'));
  assert.match(advanceBlock, /concurrency:\n {6}# [^\n]*\n {6}group: merge-queue-batch-writer\n {6}cancel-in-progress: false\n {6}queue: max\n/);
  assert.match(advanceBlock, /environment: copper-turnstile-runtime/);
  assert.equal((QUILL_WORKFLOW.match(/group: merge-queue-batch-writer/g) ?? []).length, 5);
  assert.equal((QUILL_WORKFLOW.match(/cancel-in-progress: true/g) ?? []).length, 0);
  assert.equal(
    extractJobIf(QUILL_WORKFLOW, 'reconcile-watchdog'),
    PRE_QUILL_ADVANCE_IF.replace(
      "(github.event_name == 'pull_request_target' || github.event_name == 'workflow_run') &&",
      "github.event_name == 'schedule' &&",
    ),
    'watchdog keeps the unfiltered active-status gate',
  );
});

test('Patient Quill missing, malformed, ambiguous, held and legacy state is handled conservatively', async () => {
  const unrelatedCi: QuillEvent = { kind: 'workflow_run', headSha: UNRELATED_SHA_A };
  const unrelatedSync: QuillEvent = { kind: 'synchronize', prNumber: 443 };
  const probes: QuillEvent[] = [unrelatedCi, unrelatedSync, { kind: 'closed', prNumber: 443, merged: true }];

  // No batch: no runner for any wakeup or watchdog tick (Velvet Meteor #243 unchanged).
  for (const event of [...probes, { kind: 'schedule' } as QuillEvent]) assert.deepEqual(quillAdmittedJobs('', event), []);

  const v2 = (fields: Record<string, unknown>) => JSON.stringify({ version: 2, revision: 4, batchId: 'batch-q', status: 'awaiting_checks', ...fields });
  const cases: Array<{ name: string; json: string }> = [
    { name: 'null activeHeadSha and activePrNumber', json: v2({ activePrNumber: null, activeHeadSha: null }) },
    { name: 'empty activeHeadSha', json: v2({ activePrNumber: null, activeHeadSha: '' }) },
    { name: 'missing active fields', json: v2({}) },
    { name: 'unknown schema version', json: JSON.stringify({ version: 3, status: 'awaiting_checks', activePrNumber: 373, activeHeadSha: SHA_2_UPDATED }) },
    { name: 'no version field', json: JSON.stringify({ status: 'awaiting_checks', activePrNumber: 373, activeHeadSha: SHA_2_UPDATED }) },
    { name: 'truncated JSON', json: '{"version":2,"revision":4,"status":"awaiting_checks","activePr' },
    { name: 'non-JSON text', json: 'awaiting_checks' },
    {
      name: 'legacy v1 running',
      json: JSON.stringify({
        version: 1, revision: 3, batchId: 'batch-v1', status: 'running', createdAt: '2026-11-17T12:00:00.000Z', updatedAt: '2026-11-17T12:00:00.000Z',
        authorizedBy: 'ContraPhilosophy', entries: [{ prNumber: 180, expectedHeadSha: SHA_1 }], nextIndex: 0, activePrNumber: 180, activeHeadSha: SHA_1, completedPrNumbers: [],
      } satisfies LegacyBatchStateV1),
    },
  ];
  for (const { name, json } of cases) {
    for (const event of probes) {
      assert.equal(
        quillAdmits(extractJobIf(QUILL_WORKFLOW, 'advance-or-stop'), json, event),
        quillAdmits(PRE_QUILL_ADVANCE_IF, json, event),
        `${name}: unprovable state keeps the accepted admission for ${JSON.stringify(event)}`,
      );
    }
    assert.ok(quillAdmits(extractJobIf(QUILL_WORKFLOW, 'advance-or-stop'), json, unrelatedCi) || !json.includes('awaiting_checks"'), name);
  }
  // A numeric activePrNumber with an empty activeHeadSha proves only the synchronize skip,
  // and the runtime agrees.
  const numericPrOnly = v2({ activePrNumber: 0, activeHeadSha: '' });
  assert.deepEqual(quillAdmittedJobs(numericPrOnly, unrelatedCi), ['advance-or-stop']);
  assert.deepEqual(quillAdmittedJobs(numericPrOnly, unrelatedSync), []);
  for (const json of [...cases.map((c) => c.json), numericPrOnly]) {
    try {
      JSON.parse(json);
    } catch {
      continue;
    }
    await assertPrefilterSound(json);
  }
  // Ambiguous serialization (extra whitespace) never proves irrelevance either.
  const pretty = JSON.stringify(JSON.parse(v2({ activePrNumber: 373, activeHeadSha: SHA_2_UPDATED })), null, 2);
  for (const event of probes) {
    assert.equal(quillAdmits(extractJobIf(QUILL_WORKFLOW, 'advance-or-stop'), pretty, event), quillAdmits(PRE_QUILL_ADVANCE_IF, pretty, event));
  }
  // HELD batches are excluded by the accepted gate, as before.
  const held = v2({ status: 'held', activePrNumber: 373, activeHeadSha: SHA_2_UPDATED });
  for (const event of [...probes, { kind: 'schedule' } as QuillEvent]) assert.deepEqual(quillAdmittedJobs(held, event), []);

  // Every probe is evaluated eagerly, so no state or event value can raise an expression error.
  for (const json of [...cases.map((c) => c.json), pretty, held, '{"version":2,"status":"awaiting_checks","activePrNumber":"}{0}","activeHeadSha":"{0}"}']) {
    for (const event of [...probes, { kind: 'workflow_run', headSha: null } as QuillEvent, { kind: 'workflow_run', headSha: '{0}}' } as QuillEvent]) {
      assert.doesNotThrow(() => quillAdmittedJobs(json, event));
    }
  }
});

test('Patient Quill unrelated merge into main while awaiting checks is still admitted and reconciled', async () => {
  const batch = await setupQuillThreePrBatch();
  await batch.start();
  batch.integrate373();
  await quillDeliver(batch.client, latest(batch.snapshots), { kind: 'synchronize', prNumber: 373 }, batch.now);
  const awaiting = latest(batch.snapshots);

  // PR #443 merges outside the batch, so main advances beneath the active candidate.
  batch.client.mainSha = MAIN_3;
  batch.tick(30_000);
  const closed = await quillDeliver(batch.client, awaiting, { kind: 'closed', prNumber: 443, merged: true }, batch.now);
  assert.equal(closed.job, 'advance-or-stop');
  assert.notEqual(closed.outcome?.action, 'ignored', 'unrelated merges keep driving live reconciliation');
  // The CI completion for the new main push is skipped; the closed event already reconciled.
  assert.deepEqual(quillAdmittedJobs(awaiting, { kind: 'workflow_run', headSha: MAIN_3, sourceEvent: 'push' }), []);
});
