import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBaselineDocument } from '../../scripts/performance/compare-r21-baselines.ts';
import { R06_RELEASE_FLAGS } from '../../scripts/performance/r06-release-build.ts';
import {
  R06_BLOCKED_FONT_STYLESHEET,
  R06_FIXTURE_TIME,
  R06_FIXTURE_TIME_ZONE,
  R06_LONGFORM_STATEMENT_COUNT,
  R06_SCREEN_DEEPENING,
} from '../../scripts/performance/r06-release-fixtures.ts';
import {
  parseR06ReleaseReport,
  renderR06ReleaseMarkdown,
  sumResourceTransfers,
} from '../../scripts/performance/r06-release-report.ts';

function makeValidR06Report() {
  const memory = {
    jsHeapUsedBytes: 12_000_000,
    jsHeapTotalBytes: 20_000_000,
    domNodes: 350,
    jsEventListeners: 40,
    layoutCount: 6,
    recalcStyleCount: 12,
    scriptDurationMs: 145.5,
    taskDurationMs: 280.2,
  };
  const coldSnapshot = {
    documentTransferBytes: 650,
    domContentLoadedMs: 180,
    loadEventMs: 220,
    fcpMs: 210,
    lcpMs: 420,
    cls: 0,
    longTaskCount: 2,
    longTaskDurationMs: 140,
    staticAssets: [
      {
        path: '/assets/index-aaa.js',
        initiatorType: 'script',
        transferBytes: 78_000,
        encodedBodyBytes: 77_600,
        decodedBodyBytes: 240_500,
        durationMs: 40,
        fromCache: false,
      },
      {
        path: '/assets/R06ReaderShell-bbb.js',
        initiatorType: 'script',
        transferBytes: 151_800,
        encodedBodyBytes: 151_400,
        decodedBodyBytes: 556_800,
        durationMs: 85,
        fromCache: false,
      },
      {
        path: '/assets/index-ccc.css',
        initiatorType: 'link',
        transferBytes: 3_200,
        encodedBodyBytes: 2_890,
        decodedBodyBytes: 9_690,
        durationMs: 12,
        fromCache: false,
      },
      {
        path: '/assets/R06ReaderShell-ddd.css',
        initiatorType: 'link',
        transferBytes: 22_500,
        encodedBodyBytes: 22_100,
        decodedBodyBytes: 145_180,
        durationMs: 22,
        fromCache: false,
      },
    ],
    apiRequests: [
      {
        path: '/api/months/2026-11',
        initiatorType: 'fetch',
        transferBytes: 1_450,
        encodedBodyBytes: 1_200,
        decodedBodyBytes: 4_800,
        durationMs: 18,
        fromCache: false,
      },
    ],
    memory,
  };
  const repeatSnapshot = {
    ...coldSnapshot,
    staticAssets: coldSnapshot.staticAssets.map(asset => ({
      ...asset,
      transferBytes: 0,
      fromCache: true,
    })),
  };

  const sample = {
    timings: {
      coldTodayMs: 450,
      repeatTodayMs: 210,
      todayToChallengeErrorMs: 80,
      challengeRetryToRenderMs: 110,
      reflectionInteractionMs: 24,
      optionalStudyExpandMs: 22,
      advanceScreenMs: 35,
      exitToTodayMs: 40,
      reloadTodayInProgressMs: 220,
      resumeToSavedScreenMs: 95,
      openCurrentMonthMs: 180,
      todayFailureMs: 160,
      todayRetryRecoveryMs: 90,
    },
    coldToday: coldSnapshot,
    repeatToday: repeatSnapshot,
    challengeScroll: {
      durationMs: 650,
      scrollHeightPx: 5400,
      viewportHeightPx: 844,
      scrollDistancePx: 4556,
      scrollSteps: 12,
      frameCount: 38,
      droppedFramesOver33ms: 0,
      p95FrameMs: 17.2,
      maxFrameMs: 22.1,
      longTaskCount: 0,
      longTaskDurationMs: 0,
    },
    challengeMemory: { ...memory, jsHeapUsedBytes: 14_500_000, domNodes: 780 },
    afterResumeMemory: { ...memory, jsHeapUsedBytes: 13_200_000, domNodes: 420 },
    monthScreenMemory: { ...memory, jsHeapUsedBytes: 14_100_000, domNodes: 650 },
    blockCoverage: {
      scriptureBlocks: 1,
      richTextBlocks: 1,
      statementBlocks: R06_LONGFORM_STATEMENT_COUNT + 1,
      comparisonBlocks: 1,
      visualCardsBlocks: 1,
      connectedSequenceBlocks: 1,
      reflectionBlocks: 1,
      optionalStudyBlocks: 1,
      prayerBlocks: 1,
      companionLinkSections: 1,
      renderedParagraphs: 34,
    },
    monthCalendarDays: 30 as const,
    persistedScreenId: R06_SCREEN_DEEPENING,
    externalDependencies: {
      blockedFontStylesheetRequests: 3,
      blockedFontStylesheetUrl: R06_BLOCKED_FONT_STYLESHEET,
      unexpectedExternalRequests: [] as [],
      imageRequests: ['/favicon.svg'],
    },
    connectivityChecks: {
      challengeDropObserved: true as const,
      challengeRetryRecovered: true as const,
      todayOutageObserved: true as const,
      todayRetryRecovered: true as const,
    },
    serverRequestCount: 15,
    abortedApiRequests: [] as string[],
    consoleErrors: [] as [],
    pageErrors: [] as [],
    unexpectedRequestFailures: [] as [],
  };

  const hash = 'a'.repeat(64);
  const initialEntryAssets = [
    { file: 'assets/index-aaa.js', bytes: 240_500, gzipBytes: 77_600, brotliBytes: 66_000, sha256: hash },
    { file: 'assets/index-ccc.css', bytes: 9_690, gzipBytes: 2_890, brotliBytes: 2_400, sha256: hash },
  ];
  const allFiles = [
    ...initialEntryAssets,
    { file: 'assets/R06ReaderShell-bbb.js', bytes: 556_800, gzipBytes: 151_400, brotliBytes: 121_000, sha256: hash },
    { file: 'assets/R06ReaderShell-ddd.css', bytes: 145_180, gzipBytes: 22_100, brotliBytes: 17_500, sha256: hash },
    { file: 'index.html', bytes: 670, gzipBytes: 410, brotliBytes: 340, sha256: hash },
  ];
  const viewport = '390x844 CSS px, touch enabled, device scale factor 1' as const;

  return structuredClone({
    schemaVersion: 'r21-r06-release-v1' as const,
    scenario: 'r06-release' as const,
    scopeNotice: 'Desktop Chromium mobile-viewport emulation only.',
    measuredAt: '2026-11-28T22:00:00Z',
    gitCommitSha: 'e'.repeat(40),
    gitBranch: 'test/issue-37-willow-circuit',
    gitDirty: false,
    runtime: { nodeVersion: 'v24.22.3', browserName: 'chromium' as const, browserVersion: '156.0.8078.4' },
    host: {
      platform: 'linux',
      arch: 'x64',
      osRelease: '7.2.15',
      cpuModel: 'Test CPU',
      logicalCpuCount: 4,
      totalMemoryMb: 16384,
    },
    fixtureDate: R06_FIXTURE_TIME,
    timeZone: R06_FIXTURE_TIME_ZONE,
    httpCacheEnabled: true as const,
    buildFlags: { ...R06_RELEASE_FLAGS },
    runCountPerEnvironment: 1,
    productionBuild: {
      mode: 'production-r06-release' as const,
      channel: 'r06-staging-guest' as const,
      totalDistBytes: allFiles.reduce((s, f) => s + f.bytes, 0),
      totalDistGzipBytes: allFiles.reduce((s, f) => s + f.gzipBytes, 0),
      totalDistBrotliBytes: allFiles.reduce((s, f) => s + f.brotliBytes, 0),
      fileCount: allFiles.length,
      allFiles,
      initialEntryAssets,
      initialEntryTotals: {
        rawBytes: 250_190,
        gzipBytes: 80_490,
        brotliBytes: 68_400,
        jsRawBytes: 240_500,
        jsGzipBytes: 77_600,
        jsBrotliBytes: 66_000,
        cssRawBytes: 9_690,
        cssGzipBytes: 2_890,
        cssBrotliBytes: 2_400,
      },
      bundleAnalysis: {
        chunks: [
          {
            file: 'assets/R06ReaderShell-bbb.js',
            isEntry: false,
            isDynamicEntry: true,
            bytes: 556_800,
            gzipBytes: 151_400,
            brotliBytes: 121_000,
            imports: ['assets/index-aaa.js'],
            dynamicImports: [],
            moduleCount: 250,
            topModuleGroups: [{ group: 'node_modules/zod', renderedBytes: 260_589 }],
          },
        ],
        largeChunksOver500kB: [
          { file: 'assets/R06ReaderShell-bbb.js', bytes: 556_800, gzipBytes: 151_400, brotliBytes: 121_000 },
        ],
        rollupWarnings: [],
        guestShelfAudit: {
          hasMixedStaticDynamicWarning: false,
          shelfChunkFiles: ['assets/R06ReaderShell-bbb.js'],
          shelfModuleCount: 16,
          shelfRenderedBytes: 101_900,
          shelfModules: [{ file: 'src/shelfPersistence/store.ts', chunk: 'assets/R06ReaderShell-bbb.js', renderedBytes: 17_130 }],
        },
      },
    },
    environments: [
      {
        environment: { name: 'unthrottled' as const, viewport, cpuThrottlingRate: 1 as const, network: 'No explicit CPU/network throttling' as const },
        runs: [sample],
      },
      {
        environment: {
          name: 'constrained-3g' as const,
          viewport,
          cpuThrottlingRate: 4 as const,
          network: { latencyMs: 150 as const, downloadKbps: 1638 as const, uploadKbps: 786 as const },
        },
        runs: [sample],
      },
      {
        environment: {
          name: 'budget-android-slow-3g' as const,
          viewport,
          cpuThrottlingRate: 6 as const,
          network: { latencyMs: 300 as const, downloadKbps: 410 as const, uploadKbps: 410 as const },
        },
        runs: [sample],
      },
    ],
  });
}

test('r06-release reports round-trip through schema validation and render Markdown', () => {
  const report = parseR06ReleaseReport(makeValidR06Report());
  const coldTransfers = sumResourceTransfers(report.environments[0].runs[0].coldToday.staticAssets);
  assert.equal(coldTransfers.js, 229_800);
  assert.equal(coldTransfers.css, 25_700);

  const repeatTransfers = sumResourceTransfers(report.environments[0].runs[0].repeatToday.staticAssets);
  assert.equal(repeatTransfers.js, 0);
  assert.equal(repeatTransfers.css, 0);

  const markdown = renderR06ReleaseMarkdown(report);
  assert.match(markdown, /R21 Guest-Only R06 Release Performance Measurement/);
  assert.match(markdown, /R06ReaderShell-bbb\.js/);
  assert.match(markdown, /Mixed static\/dynamic guest Shelf Rollup warning in R06 release:\*\* NO/);
  assert.match(markdown, /Cold Today JS transfer \(B\) \| 229,800/);
  assert.match(markdown, /Repeat Today JS transfer \(B\) \| 0/);

  // Prototype perf:compare must reject r06-release reports at the schema boundary.
  assert.throws(() => parseBaselineDocument(report), /missing required "results"/);
});

test('r06-release schema rejects malformed totals, missing profiles, or failed connectivity assertions', () => {
  const corruptors: Array<(report: ReturnType<typeof makeValidR06Report>) => void> = [
    r => { r.productionBuild.totalDistBytes += 1; },
    r => { r.runCountPerEnvironment = 2; },
    r => { (r.environments as unknown[]).pop(); },
    r => { r.environments[0].runs[0].blockCoverage.optionalStudyBlocks = 0; },
    r => { (r.environments[0].runs[0].connectivityChecks as { todayRetryRecovered: boolean }).todayRetryRecovered = false; },
    r => { (r.environments[0].runs[0].pageErrors as string[]).push('Uncaught ReferenceError'); },
    r => { (r.environments[0].runs[0].externalDependencies.unexpectedExternalRequests as string[]).push('GET https://evil.test'); },
  ];

  for (const corrupt of corruptors) {
    const candidate = makeValidR06Report();
    corrupt(candidate);
    assert.throws(() => parseR06ReleaseReport(candidate));
  }
});
