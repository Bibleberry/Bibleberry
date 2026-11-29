import { z } from 'zod';
import { R06_RELEASE_FLAGS } from './r06-release-build.ts';
import {
  R06_BLOCKED_FONT_STYLESHEET,
  R06_FIXTURE_TIME,
  R06_FIXTURE_TIME_ZONE,
  R06_LONGFORM_STATEMENT_COUNT,
  R06_SCREEN_DEEPENING,
} from './r06-release-fixtures.ts';

const count = z.number().int().nonnegative();
const nonNeg = z.number().nonnegative();
const positive = z.number().positive();

const buildFileSchema = z.object({
  file: z.string().min(1),
  bytes: count,
  gzipBytes: count,
  brotliBytes: count,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

const chunkAuditSchema = z.object({
  file: z.string().min(1),
  isEntry: z.boolean(),
  isDynamicEntry: z.boolean(),
  bytes: count,
  gzipBytes: count,
  brotliBytes: count,
  imports: z.array(z.string()),
  dynamicImports: z.array(z.string()),
  moduleCount: count,
  topModuleGroups: z.array(z.object({
    group: z.string().min(1),
    renderedBytes: count,
  })),
});

const observedResourceSchema = z.object({
  path: z.string().startsWith('/'),
  initiatorType: z.string(),
  transferBytes: count,
  encodedBodyBytes: count,
  decodedBodyBytes: count,
  durationMs: nonNeg,
  fromCache: z.boolean(),
});

const memorySnapshotSchema = z.object({
  jsHeapUsedBytes: count,
  jsHeapTotalBytes: count,
  domNodes: count,
  jsEventListeners: count,
  layoutCount: count,
  recalcStyleCount: count,
  scriptDurationMs: nonNeg,
  taskDurationMs: nonNeg,
});

const documentSnapshotSchema = z.object({
  documentTransferBytes: count,
  domContentLoadedMs: nonNeg,
  loadEventMs: nonNeg,
  fcpMs: positive.nullable(),
  lcpMs: positive.nullable(),
  cls: nonNeg,
  longTaskCount: count,
  longTaskDurationMs: nonNeg,
  staticAssets: z.array(observedResourceSchema).min(1),
  apiRequests: z.array(observedResourceSchema).min(1),
  memory: memorySnapshotSchema,
});

const scrollMetricsSchema = z.object({
  durationMs: positive,
  scrollHeightPx: z.number().int().gt(1500),
  viewportHeightPx: z.number().int().positive(),
  scrollDistancePx: z.number().int().gt(1500),
  scrollSteps: z.number().int().positive(),
  frameCount: z.number().int().positive(),
  droppedFramesOver33ms: count,
  p95FrameMs: nonNeg,
  maxFrameMs: nonNeg,
  longTaskCount: count,
  longTaskDurationMs: nonNeg,
});

const timingKeys = [
  'coldTodayMs',
  'repeatTodayMs',
  'todayToChallengeErrorMs',
  'challengeRetryToRenderMs',
  'reflectionInteractionMs',
  'optionalStudyExpandMs',
  'advanceScreenMs',
  'exitToTodayMs',
  'reloadTodayInProgressMs',
  'resumeToSavedScreenMs',
  'openCurrentMonthMs',
  'todayFailureMs',
  'todayRetryRecoveryMs',
] as const;

const sampleSchema = z.object({
  timings: z.record(z.enum(timingKeys), positive),
  coldToday: documentSnapshotSchema,
  repeatToday: documentSnapshotSchema,
  challengeScroll: scrollMetricsSchema,
  challengeMemory: memorySnapshotSchema,
  afterResumeMemory: memorySnapshotSchema,
  monthScreenMemory: memorySnapshotSchema,
  blockCoverage: z.object({
    scriptureBlocks: z.number().int().min(1),
    richTextBlocks: z.number().int().min(1),
    statementBlocks: z.number().int().min(R06_LONGFORM_STATEMENT_COUNT + 1),
    comparisonBlocks: z.number().int().min(1),
    visualCardsBlocks: z.number().int().min(1),
    connectedSequenceBlocks: z.number().int().min(1),
    reflectionBlocks: z.number().int().min(1),
    optionalStudyBlocks: z.number().int().min(1),
    prayerBlocks: z.number().int().min(1),
    companionLinkSections: z.number().int().min(1),
    renderedParagraphs: z.number().int().min(20),
  }),
  monthCalendarDays: z.literal(30),
  persistedScreenId: z.literal(R06_SCREEN_DEEPENING),
  externalDependencies: z.object({
    blockedFontStylesheetRequests: z.number().int().positive(),
    blockedFontStylesheetUrl: z.literal(R06_BLOCKED_FONT_STYLESHEET),
    unexpectedExternalRequests: z.tuple([]),
    imageRequests: z.array(z.string()),
  }),
  connectivityChecks: z.object({
    challengeDropObserved: z.literal(true),
    challengeRetryRecovered: z.literal(true),
    todayOutageObserved: z.literal(true),
    todayRetryRecovered: z.literal(true),
  }),
  serverRequestCount: z.number().int().positive(),
  abortedApiRequests: z.array(z.string()),
  consoleErrors: z.tuple([]),
  pageErrors: z.tuple([]),
  unexpectedRequestFailures: z.tuple([]),
});

const viewportSpec = z.literal('390x844 CSS px, touch enabled, device scale factor 1');

const r06ReleaseReportSchema = z.object({
  schemaVersion: z.literal('r21-r06-release-v1'),
  scenario: z.literal('r06-release'),
  scopeNotice: z.string().min(1),
  measuredAt: z.iso.datetime(),
  gitCommitSha: z.string().regex(/^[a-f0-9]{40}$/),
  gitBranch: z.string().min(1),
  gitDirty: z.boolean(),
  runtime: z.object({
    nodeVersion: z.string().min(1),
    browserName: z.literal('chromium'),
    browserVersion: z.string().min(1),
  }),
  host: z.object({
    platform: z.string().min(1),
    arch: z.string().min(1),
    osRelease: z.string().min(1),
    cpuModel: z.string().min(1),
    logicalCpuCount: z.number().int().positive(),
    totalMemoryMb: z.number().int().positive(),
  }),
  fixtureDate: z.literal(R06_FIXTURE_TIME),
  timeZone: z.literal(R06_FIXTURE_TIME_ZONE),
  httpCacheEnabled: z.literal(true),
  buildFlags: z.record(z.enum(Object.keys(R06_RELEASE_FLAGS)), z.string()),
  runCountPerEnvironment: z.number().int().positive(),
  productionBuild: z.object({
    mode: z.literal('production-r06-release'),
    channel: z.literal('r06-staging-guest'),
    totalDistBytes: count,
    totalDistGzipBytes: count,
    totalDistBrotliBytes: count,
    fileCount: z.number().int().positive(),
    allFiles: z.array(buildFileSchema).min(1),
    initialEntryAssets: z.array(buildFileSchema).min(2),
    initialEntryTotals: z.object({
      rawBytes: count,
      gzipBytes: count,
      brotliBytes: count,
      jsRawBytes: count,
      jsGzipBytes: count,
      jsBrotliBytes: count,
      cssRawBytes: count,
      cssGzipBytes: count,
      cssBrotliBytes: count,
    }),
    bundleAnalysis: z.object({
      chunks: z.array(chunkAuditSchema).min(1),
      largeChunksOver500kB: z.array(z.object({
        file: z.string().min(1),
        bytes: count,
        gzipBytes: count,
        brotliBytes: count,
      })),
      rollupWarnings: z.array(z.string()),
      guestShelfAudit: z.object({
        hasMixedStaticDynamicWarning: z.boolean(),
        shelfChunkFiles: z.array(z.string()),
        shelfModuleCount: count,
        shelfRenderedBytes: count,
        shelfModules: z.array(z.object({
          file: z.string().min(1),
          chunk: z.string().min(1),
          renderedBytes: count,
        })),
      }),
    }),
  }),
  environments: z.tuple([
    z.object({
      environment: z.object({
        name: z.literal('unthrottled'),
        viewport: viewportSpec,
        cpuThrottlingRate: z.literal(1),
        network: z.literal('No explicit CPU/network throttling'),
      }),
      runs: z.array(sampleSchema).min(1),
    }),
    z.object({
      environment: z.object({
        name: z.literal('constrained-3g'),
        viewport: viewportSpec,
        cpuThrottlingRate: z.literal(4),
        network: z.object({
          latencyMs: z.literal(150),
          downloadKbps: z.literal(1638),
          uploadKbps: z.literal(786),
        }),
      }),
      runs: z.array(sampleSchema).min(1),
    }),
    z.object({
      environment: z.object({
        name: z.literal('budget-android-slow-3g'),
        viewport: viewportSpec,
        cpuThrottlingRate: z.literal(6),
        network: z.object({
          latencyMs: z.literal(300),
          downloadKbps: z.literal(410),
          uploadKbps: z.literal(410),
        }),
      }),
      runs: z.array(sampleSchema).min(1),
    }),
  ]),
});

export type R06ReleaseReport = z.infer<typeof r06ReleaseReportSchema>;

export function parseR06ReleaseReport(raw: unknown): R06ReleaseReport {
  const report = r06ReleaseReportSchema.parse(raw);
  const { allFiles, fileCount, totalDistBytes, totalDistGzipBytes, totalDistBrotliBytes } = report.productionBuild;
  if (
    allFiles.length !== fileCount
    || totalDistBytes !== allFiles.reduce((sum, file) => sum + file.bytes, 0)
    || totalDistGzipBytes !== allFiles.reduce((sum, file) => sum + file.gzipBytes, 0)
    || totalDistBrotliBytes !== allFiles.reduce((sum, file) => sum + file.brotliBytes, 0)
  ) {
    throw new Error('R06 production build totals do not match its asset inventory');
  }
  for (const env of report.environments) {
    if (env.runs.length !== report.runCountPerEnvironment) {
      throw new Error(`Sample count mismatch for ${env.environment.name}`);
    }
  }
  return report;
}

export function sumResourceTransfers(resources: ReadonlyArray<{ path: string; transferBytes: number }>) {
  const totals = { js: 0, css: 0, other: 0, total: 0 };
  for (const resource of resources) {
    totals.total += resource.transferBytes;
    if (resource.path.endsWith('.js')) totals.js += resource.transferBytes;
    else if (resource.path.endsWith('.css')) totals.css += resource.transferBytes;
    else totals.other += resource.transferBytes;
  }
  return totals;
}

function formatRange(values: Array<number | null>, decimals = 1): string {
  const sorted = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return `unavailable (0/${values.length})`;
  const mid = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  const fmt = (n: number) => decimals === 0 ? Math.round(n).toLocaleString('en-US') : n.toFixed(decimals);
  return `${fmt(mid)} (${fmt(sorted[0])}–${fmt(sorted[sorted.length - 1])})`;
}

export function renderR06ReleaseMarkdown(report: R06ReleaseReport): string {
  const [unthrottled, constrained3g, budgetSlow3g] = report.environments;
  const build = report.productionBuild;
  const lines: string[] = [
    '# R21 Guest-Only R06 Release Performance Measurement',
    '',
    `- **Measured:** ${report.measuredAt}`,
    `- **Candidate commit:** \`${report.gitCommitSha}\` (branch \`${report.gitBranch}\`, ${report.gitDirty ? 'dirty' : 'clean'})`,
    `- **Runtime:** Node ${report.runtime.nodeVersion}, Chromium ${report.runtime.browserVersion}`,
    `- **Host:** ${report.host.platform} ${report.host.osRelease} (${report.host.arch}), ${report.host.cpuModel}, ${report.host.logicalCpuCount} logical CPUs, ${report.host.totalMemoryMb} MiB RAM`,
    `- **Samples per profile:** ${report.runCountPerEnvironment}`,
    `- **Scope notice:** ${report.scopeNotice}`,
    '',
    '## Production R06 Release Asset Footprint',
    '',
    '| File | Raw bytes | Gzip bytes | Brotli bytes |',
    '| --- | ---: | ---: | ---: |',
  ];

  for (const file of build.allFiles) {
    lines.push(
      `| \`${file.file}\` | ${file.bytes.toLocaleString('en-US')} | ${file.gzipBytes.toLocaleString('en-US')} | ${file.brotliBytes.toLocaleString('en-US')} |`,
    );
  }
  lines.push(
    `| **Total \`dist/\` (${build.fileCount} files)** | **${build.totalDistBytes.toLocaleString('en-US')}** | **${build.totalDistGzipBytes.toLocaleString('en-US')}** | **${build.totalDistBrotliBytes.toLocaleString('en-US')}** |`,
    '',
    `- **Large chunks (> 500 kB raw):** ${build.bundleAnalysis.largeChunksOver500kB.length > 0 ? build.bundleAnalysis.largeChunksOver500kB.map(c => `\`${c.file}\` (${c.bytes.toLocaleString('en-US')} B raw / ${c.gzipBytes.toLocaleString('en-US')} B gzip / ${c.brotliBytes.toLocaleString('en-US')} B brotli)`).join(', ') : 'None'}`,
    `- **Mixed static/dynamic guest Shelf Rollup warning in R06 release:** ${build.bundleAnalysis.guestShelfAudit.hasMixedStaticDynamicWarning ? 'YES' : 'NO'} (${build.bundleAnalysis.guestShelfAudit.shelfModuleCount} Shelf modules, ${build.bundleAnalysis.guestShelfAudit.shelfRenderedBytes.toLocaleString('en-US')} rendered bytes in ${build.bundleAnalysis.guestShelfAudit.shelfChunkFiles.map(f => `\`${f}\``).join(', ')})`,
    '',
    '## Measured Emulation Timings & Engine Metrics (Median, Min–Max)',
    '',
    '| Measurement | Unthrottled (1× CPU) | Constrained 3G (4× CPU, 150 ms, 1,638/786 kbps) | Budget Android Slow 3G (6× CPU, 300 ms, 410/410 kbps) |',
    '| --- | ---: | ---: | ---: |',
  );

  const addRow = (
    label: string,
    select: (run: R06ReleaseReport['environments'][number]['runs'][number]) => number | null,
    decimals = 1,
  ) => {
    lines.push(
      `| ${label} | ${formatRange(unthrottled.runs.map(select), decimals)} | ${formatRange(constrained3g.runs.map(select), decimals)} | ${formatRange(budgetSlow3g.runs.map(select), decimals)} |`,
    );
  };

  addRow('Cold Today → usable CTA (ms)', r => r.timings.coldTodayMs);
  addRow('Cold Today FCP (ms)', r => r.coldToday.fcpMs);
  addRow('Cold Today LCP (ms)', r => r.coldToday.lcpMs);
  addRow('Cold Today long tasks (count)', r => r.coldToday.longTaskCount, 0);
  addRow('Cold Today long-task total (ms)', r => r.coldToday.longTaskDurationMs);
  addRow('Cold Today JS transfer (B)', r => sumResourceTransfers(r.coldToday.staticAssets).js, 0);
  addRow('Cold Today CSS transfer (B)', r => sumResourceTransfers(r.coldToday.staticAssets).css, 0);
  addRow('Cold Today API transfer (B)', r => sumResourceTransfers(r.coldToday.apiRequests).total, 0);
  addRow('Repeat Today (warm cache) → usable CTA (ms)', r => r.timings.repeatTodayMs);
  addRow('Repeat Today FCP (ms)', r => r.repeatToday.fcpMs);
  addRow('Repeat Today JS transfer (B)', r => sumResourceTransfers(r.repeatToday.staticAssets).js, 0);
  addRow('Repeat Today CSS transfer (B)', r => sumResourceTransfers(r.repeatToday.staticAssets).css, 0);
  addRow('Today → Challenge network-drop error (ms)', r => r.timings.todayToChallengeErrorMs);
  addRow('Challenge Retry → CB1–CB9 Opening visible (ms)', r => r.timings.challengeRetryToRenderMs);
  addRow('Reflection choice interaction (ms)', r => r.timings.reflectionInteractionMs);
  addRow('Optional deeper study expand (ms)', r => r.timings.optionalStudyExpandMs);
  addRow('Long-form Challenge scroll duration (ms)', r => r.challengeScroll.durationMs);
  addRow('Scroll p95 frame time (ms)', r => r.challengeScroll.p95FrameMs);
  addRow('Scroll dropped frames > 33.3 ms (count)', r => r.challengeScroll.droppedFramesOver33ms, 0);
  addRow('Scroll long tasks (count)', r => r.challengeScroll.longTaskCount, 0);
  addRow('Advance Screen 1 → Screen 2 (ms)', r => r.timings.advanceScreenMs);
  addRow('Exit Challenge → Today Resume CTA (ms)', r => r.timings.exitToTodayMs);
  addRow('Reload Today with in-progress state (ms)', r => r.timings.reloadTodayInProgressMs);
  addRow('Today Resume CTA → saved Screen 2 (ms)', r => r.timings.resumeToSavedScreenMs);
  addRow('Today → 30-day November Month Screen (ms)', r => r.timings.openCurrentMonthMs);
  addRow('Today HTTP 503 failure alert (ms)', r => r.timings.todayFailureMs);
  addRow('Today Retry recovery (ms)', r => r.timings.todayRetryRecoveryMs);
  addRow('Cold Today V8 JS heap used (B)', r => r.coldToday.memory.jsHeapUsedBytes, 0);
  addRow('Long-form Challenge V8 JS heap used (B)', r => r.challengeMemory.jsHeapUsedBytes, 0);
  addRow('Month Screen V8 JS heap used (B)', r => r.monthScreenMemory.jsHeapUsedBytes, 0);
  addRow('Cold Today live DOM nodes', r => r.coldToday.memory.domNodes, 0);
  addRow('Long-form Challenge live DOM nodes', r => r.challengeMemory.domNodes, 0);
  addRow('Month Screen live DOM nodes', r => r.monthScreenMemory.domNodes, 0);

  return `${lines.join('\n')}\n`;
}
