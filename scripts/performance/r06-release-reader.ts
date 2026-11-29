import assert from 'node:assert/strict';
import type { Browser, CDPSession, Locator, Page } from '@playwright/test';
import { parseParticipationEnvelope } from '../../src/participation/persistence.ts';
import {
  R06_BLOCKED_FONT_STYLESHEET,
  R06_CHALLENGE_ID,
  R06_CHALLENGE_PATH,
  R06_CHALLENGE_TITLE,
  R06_CURRENT_MONTH,
  R06_CURRENT_MONTH_TITLE,
  R06_FIXTURE_TIME,
  R06_FIXTURE_TIME_ZONE,
  R06_LONGFORM_STATEMENT_COUNT,
  R06_PARTICIPATION_KEY,
  R06_SCREEN_DEEPENING,
  r06GuestStorageSeed,
} from './r06-release-fixtures.ts';
import type { StartedR06ReleaseServer } from './r06-release-server.ts';

const ACTION_TIMEOUT_MS = 30_000;

export type R06EmulationProfile = {
  name: 'unthrottled' | 'constrained-3g' | 'budget-android-slow-3g';
  description: string;
  cpuRate: number;
  network:
    | null
    | {
        latencyMs: number;
        downloadBytesPerSec: number;
        uploadBytesPerSec: number;
        connectionType: 'cellular3g';
      };
};

export const R06_EMULATION_PROFILES: readonly R06EmulationProfile[] = [
  {
    name: 'unthrottled',
    description: 'Desktop Chromium mobile viewport (390x844, touch, DPR 1), 1x CPU, no network throttling',
    cpuRate: 1,
    network: null,
  },
  {
    name: 'constrained-3g',
    description: 'Desktop Chromium mobile viewport (390x844, touch, DPR 1), 4x CPU, 150 ms RTT, 200 KiB/s (~1,638 kbps) down / 96 KiB/s (~786 kbps) up (matches R21-1 / Birch Falcon)',
    cpuRate: 4,
    network: {
      latencyMs: 150,
      downloadBytesPerSec: 200 * 1024,
      uploadBytesPerSec: 96 * 1024,
      connectionType: 'cellular3g',
    },
  },
  {
    name: 'budget-android-slow-3g',
    description: 'Desktop Chromium mobile viewport (390x844, touch, DPR 1), 6x CPU, 300 ms RTT, 50 KiB/s (~400 kbps) down / 50 KiB/s (~400 kbps) up (budget Android + Slow 3G emulation)',
    cpuRate: 6,
    network: {
      latencyMs: 300,
      downloadBytesPerSec: 50 * 1024,
      uploadBytesPerSec: 50 * 1024,
      connectionType: 'cellular3g',
    },
  },
];

export type R06ObservedResource = {
  path: string;
  initiatorType: string;
  transferBytes: number;
  encodedBodyBytes: number;
  decodedBodyBytes: number;
  durationMs: number;
  fromCache: boolean;
};

export type R06EngineMemorySnapshot = {
  jsHeapUsedBytes: number;
  jsHeapTotalBytes: number;
  domNodes: number;
  jsEventListeners: number;
  layoutCount: number;
  recalcStyleCount: number;
  scriptDurationMs: number;
  taskDurationMs: number;
};

export type R06DocumentSnapshot = {
  documentTransferBytes: number;
  domContentLoadedMs: number;
  loadEventMs: number;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number;
  longTaskCount: number;
  longTaskDurationMs: number;
  staticAssets: R06ObservedResource[];
  apiRequests: R06ObservedResource[];
  memory: R06EngineMemorySnapshot;
};

export type R06ScrollMetrics = {
  durationMs: number;
  scrollHeightPx: number;
  viewportHeightPx: number;
  scrollDistancePx: number;
  scrollSteps: number;
  frameCount: number;
  droppedFramesOver33ms: number;
  p95FrameMs: number;
  maxFrameMs: number;
  longTaskCount: number;
  longTaskDurationMs: number;
};

export type R06BlockCoverage = {
  scriptureBlocks: number;
  richTextBlocks: number;
  statementBlocks: number;
  comparisonBlocks: number;
  visualCardsBlocks: number;
  connectedSequenceBlocks: number;
  reflectionBlocks: number;
  optionalStudyBlocks: number;
  prayerBlocks: number;
  companionLinkSections: number;
  renderedParagraphs: number;
};

export type R06ReleaseRunSample = {
  timings: {
    coldTodayMs: number;
    repeatTodayMs: number;
    todayToChallengeErrorMs: number;
    challengeRetryToRenderMs: number;
    reflectionInteractionMs: number;
    optionalStudyExpandMs: number;
    advanceScreenMs: number;
    exitToTodayMs: number;
    reloadTodayInProgressMs: number;
    resumeToSavedScreenMs: number;
    openCurrentMonthMs: number;
    todayFailureMs: number;
    todayRetryRecoveryMs: number;
  };
  coldToday: R06DocumentSnapshot;
  repeatToday: R06DocumentSnapshot;
  challengeScroll: R06ScrollMetrics;
  challengeMemory: R06EngineMemorySnapshot;
  afterResumeMemory: R06EngineMemorySnapshot;
  monthScreenMemory: R06EngineMemorySnapshot;
  blockCoverage: R06BlockCoverage;
  monthCalendarDays: number;
  persistedScreenId: string;
  externalDependencies: {
    blockedFontStylesheetRequests: number;
    blockedFontStylesheetUrl: string;
    unexpectedExternalRequests: string[];
    imageRequests: string[];
  };
  connectivityChecks: {
    challengeDropObserved: boolean;
    challengeRetryRecovered: boolean;
    todayOutageObserved: boolean;
    todayRetryRecovered: boolean;
  };
  serverRequestCount: number;
  abortedApiRequests: string[];
  consoleErrors: string[];
  pageErrors: string[];
  unexpectedRequestFailures: string[];
};

const CDP_BLOCKED_URLS = [
  'https://fonts.googleapis.com/*',
  'https://fonts.gstatic.com/*',
  'https://*.sanity.io/*',
  'https://*.supabase.co/*',
];

export async function installObservers(page: Page): Promise<void> {
  await page.addInitScript(fixedTime => {
    const NativeDate = Date;
    const timestamp = NativeDate.parse(fixedTime);
    const FixtureDate = new Proxy(NativeDate, {
      construct(target, args, newTarget) {
        return Reflect.construct(target, args.length ? args : [timestamp], newTarget);
      },
      apply() {
        return new NativeDate(timestamp).toString();
      },
      get(target, property, receiver) {
        return property === 'now' ? () => timestamp : Reflect.get(target, property, receiver);
      },
    });
    Object.defineProperty(globalThis, 'Date', { value: FixtureDate });

    const measurements = {
      longTasks: [] as number[],
      firstContentfulPaintMs: null as number | null,
      largestContentfulPaintMs: null as number | null,
      cls: 0,
    };
    Object.assign(window, { __r21R06Measurements: measurements });

    if ('PerformanceObserver' in window) {
      try {
        new PerformanceObserver(list => {
          const entry = list.getEntries().find(item => item.name === 'first-contentful-paint');
          if (entry) measurements.firstContentfulPaintMs = entry.startTime;
        }).observe({ type: 'paint', buffered: true });
      } catch {
        // Paint observer unavailable.
      }
      try {
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) measurements.longTasks.push(entry.duration);
        }).observe({ type: 'longtask', buffered: true });
      } catch {
        // Long-task observer unavailable.
      }
      try {
        new PerformanceObserver(list => {
          const entries = list.getEntries();
          const latest = entries.at(-1);
          if (latest) measurements.largestContentfulPaintMs = latest.startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        // LCP observer unavailable.
      }
      try {
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
            if (!shift.hadRecentInput && typeof shift.value === 'number') {
              measurements.cls += shift.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        // Layout-shift observer unavailable.
      }
    }
  }, R06_FIXTURE_TIME);
}

async function readCdpMemory(cdp: CDPSession): Promise<R06EngineMemorySnapshot> {
  const response = await cdp.send('Performance.getMetrics');
  const map = new Map(response.metrics.map(item => [item.name, item.value]));
  return {
    jsHeapUsedBytes: Math.round(map.get('JSHeapUsedSize') ?? 0),
    jsHeapTotalBytes: Math.round(map.get('JSHeapTotalSize') ?? 0),
    domNodes: Math.round(map.get('Nodes') ?? 0),
    jsEventListeners: Math.round(map.get('JSEventListeners') ?? 0),
    layoutCount: Math.round(map.get('LayoutCount') ?? 0),
    recalcStyleCount: Math.round(map.get('RecalcStyleCount') ?? 0),
    scriptDurationMs: Number(((map.get('ScriptDuration') ?? 0) * 1000).toFixed(2)),
    taskDurationMs: Number(((map.get('TaskDuration') ?? 0) * 1000).toFixed(2)),
  };
}

async function readDocumentSnapshot(page: Page, cdp: CDPSession): Promise<R06DocumentSnapshot> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));

  const docData = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const measurements = (window as Window & {
      __r21R06Measurements?: {
        longTasks: number[];
        firstContentfulPaintMs: number | null;
        largestContentfulPaintMs: number | null;
        cls: number;
      };
    }).__r21R06Measurements;
    if (!navigation || !measurements || !PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      throw new Error('Browser navigation or long-task observations are unavailable');
    }

    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const sameOrigin = resources
      .filter(entry => new URL(entry.name).origin === location.origin)
      .map(entry => {
        const parsed = new URL(entry.name);
        return {
          path: `${parsed.pathname}${parsed.search}`,
          initiatorType: entry.initiatorType,
          transferBytes: entry.transferSize,
          encodedBodyBytes: entry.encodedBodySize,
          decodedBodyBytes: entry.decodedBodySize,
          durationMs: Number(entry.duration.toFixed(2)),
          fromCache: entry.transferSize === 0 && entry.decodedBodySize > 0,
        };
      });

    return {
      documentTransferBytes: navigation.transferSize,
      domContentLoadedMs: Number(navigation.domContentLoadedEventEnd.toFixed(2)),
      loadEventMs: Number(navigation.loadEventEnd.toFixed(2)),
      fcpMs: measurements.firstContentfulPaintMs !== null
        ? Number(measurements.firstContentfulPaintMs.toFixed(2))
        : (performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null),
      lcpMs: measurements.largestContentfulPaintMs !== null
        ? Number(measurements.largestContentfulPaintMs.toFixed(2))
        : null,
      cls: Number(measurements.cls.toFixed(4)),
      longTaskCount: measurements.longTasks.length,
      longTaskDurationMs: Number(measurements.longTasks.reduce((sum, item) => sum + item, 0).toFixed(2)),
      staticAssets: sameOrigin.filter(item => !item.path.startsWith('/api/')),
      apiRequests: sameOrigin.filter(item => item.path.startsWith('/api/')),
    };
  });

  const memory = await readCdpMemory(cdp);
  return { ...docData, memory };
}

async function timeUntilVisible(action: () => Promise<unknown>, ready: Locator): Promise<number> {
  const started = performance.now();
  await action();
  await ready.waitFor({ state: 'visible' });
  return Number((performance.now() - started).toFixed(2));
}

async function setNetworkProfile(cdp: CDPSession, profile: R06EmulationProfile, offline = false): Promise<void> {
  if (offline) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: profile.network?.latencyMs ?? 0,
      downloadThroughput: profile.network?.downloadBytesPerSec ?? -1,
      uploadThroughput: profile.network?.uploadBytesPerSec ?? -1,
      connectionType: profile.network?.connectionType ?? 'none',
    });
    return;
  }
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: profile.network?.latencyMs ?? 0,
    downloadThroughput: profile.network?.downloadBytesPerSec ?? -1,
    uploadThroughput: profile.network?.uploadBytesPerSec ?? -1,
    connectionType: profile.network?.connectionType ?? 'wifi',
  });
}

export async function configureCdp(cdp: CDPSession, profile: R06EmulationProfile): Promise<void> {
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuRate });
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: CDP_BLOCKED_URLS });
  await setNetworkProfile(cdp, profile, false);
}

async function measureLongFormScroll(page: Page): Promise<R06ScrollMetrics> {
  const viewportMetrics = await page.evaluate(() => {
    const viewport = document.querySelector('.r06-viewport') as HTMLElement | null;
    if (!viewport) throw new Error('Expected .r06-viewport scroll container');
    viewport.scrollTop = 0;
    return {
      scrollHeightPx: viewport.scrollHeight,
      viewportHeightPx: viewport.clientHeight,
      scrollDistancePx: Math.max(0, viewport.scrollHeight - viewport.clientHeight),
    };
  });
  assert.ok(viewportMetrics.scrollDistancePx > 1500, `Expected long-form scroll distance > 1500 px, got ${viewportMetrics.scrollDistancePx}`);

  const longTasksBefore = await page.evaluate(() => {
    const m = (window as Window & { __r21R06Measurements?: { longTasks: number[] } }).__r21R06Measurements;
    return m?.longTasks.length ?? 0;
  });

  await page.evaluate(() => {
    const frames: number[] = [];
    let active = true;
    let last = performance.now();
    const step = (now: number) => {
      frames.push(now - last);
      last = now;
      if (active) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    Object.assign(window, {
      __r21StopFrameSampler: () => {
        active = false;
        return frames;
      },
    });
  });

  const scrollStart = performance.now();
  let scrollSteps = 0;
  while (scrollSteps < 60) {
    const state = await page.evaluate(() => {
      const viewport = document.querySelector('.r06-viewport') as HTMLElement;
      const before = viewport.scrollTop;
      const maxTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      if (before >= maxTop - 2) return { done: true };
      viewport.scrollTop = Math.min(maxTop, before + 420);
      return { done: viewport.scrollTop >= maxTop - 2 };
    });
    scrollSteps += 1;
    await page.waitForTimeout(32);
    if (state.done) break;
  }
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const durationMs = Number((performance.now() - scrollStart).toFixed(2));

  const frameDeltas = await page.evaluate(() => {
    const stop = (window as Window & { __r21StopFrameSampler?: () => number[] }).__r21StopFrameSampler;
    return stop ? stop() : [];
  });
  const sortedFrames = [...frameDeltas].sort((a, b) => a - b);
  const p95Index = Math.min(sortedFrames.length - 1, Math.floor(sortedFrames.length * 0.95));
  const p95FrameMs = sortedFrames.length > 0 ? Number(sortedFrames[p95Index].toFixed(2)) : 0;
  const maxFrameMs = sortedFrames.length > 0 ? Number(sortedFrames[sortedFrames.length - 1].toFixed(2)) : 0;
  const droppedFramesOver33ms = frameDeltas.filter(delta => delta > 33.34).length;

  const scrollLongTasks = await page.evaluate(previousCount => {
    const m = (window as Window & { __r21R06Measurements?: { longTasks: number[] } }).__r21R06Measurements;
    const slice = m?.longTasks.slice(previousCount) ?? [];
    return {
      count: slice.length,
      durationMs: Number(slice.reduce((sum, item) => sum + item, 0).toFixed(2)),
    };
  }, longTasksBefore);

  return {
    durationMs,
    scrollHeightPx: viewportMetrics.scrollHeightPx,
    viewportHeightPx: viewportMetrics.viewportHeightPx,
    scrollDistancePx: viewportMetrics.scrollDistancePx,
    scrollSteps,
    frameCount: frameDeltas.length,
    droppedFramesOver33ms,
    p95FrameMs,
    maxFrameMs,
    longTaskCount: scrollLongTasks.count,
    longTaskDurationMs: scrollLongTasks.durationMs,
  };
}

export async function measureR06ReleaseRun(
  browser: Browser,
  server: StartedR06ReleaseServer,
  profile: R06EmulationProfile,
): Promise<R06ReleaseRunSample> {
  server.resetRunState();
  const origin = new URL(server.baseUrl).origin;

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    timezoneId: R06_FIXTURE_TIME_ZONE,
    serviceWorkers: 'block',
    storageState: {
      cookies: [],
      origins: [{
        origin,
        localStorage: Object.entries(r06GuestStorageSeed).map(([name, value]) => ({
          name,
          value: JSON.stringify(value),
        })),
      }],
    },
  });

  try {
    const page = await context.newPage();
    page.setDefaultTimeout(ACTION_TIMEOUT_MS);
    await installObservers(page);

    const cdp = await context.newCDPSession(page);
    await configureCdp(cdp, profile);

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const unexpectedRequestFailures: string[] = [];
    const abortedApiRequests: string[] = [];
    const unexpectedExternalRequests: string[] = [];
    const imageRequests: string[] = [];
    let blockedFontStylesheetRequests = 0;
    let challengeDropObserved = false;
    let todayOutageObserved = false;

    const attachPageListeners = (targetPage: Page) => {
      targetPage.on('pageerror', error => pageErrors.push(error.message));
      targetPage.on('request', request => {
        const url = new URL(request.url());
        if (request.resourceType() === 'image') {
          imageRequests.push(`${url.origin === origin ? url.pathname : url.href}`);
        }
        if (url.origin !== origin && request.url() !== R06_BLOCKED_FONT_STYLESHEET) {
          unexpectedExternalRequests.push(`${request.method()} ${url.href}`);
        }
      });
      targetPage.on('console', message => {
        if (message.type() !== 'error') return;
        const text = message.text();
        const locUrl = message.location().url;
        if (
          locUrl === R06_BLOCKED_FONT_STYLESHEET
          || text.includes('ERR_BLOCKED_BY_CLIENT')
          || (locUrl === `${origin}${R06_CHALLENGE_PATH}` && /ERR_INTERNET_DISCONNECTED|ERR_EMPTY_RESPONSE|ERR_CONNECTION_RESET|Failed to load/i.test(text))
          || (locUrl.startsWith(`${origin}/api/months/${R06_CURRENT_MONTH}`) && text.includes('503'))
        ) {
          return;
        }
        consoleErrors.push(`${text}${locUrl ? ` (${locUrl})` : ''}`);
      });
      targetPage.on('response', response => {
        const url = new URL(response.url());
        if (response.status() === 503 && url.pathname === `/api/months/${R06_CURRENT_MONTH}`) {
          todayOutageObserved = true;
          return;
        }
        if (response.status() >= 400) {
          consoleErrors.push(`HTTP ${response.status()} for ${url.pathname}`);
        }
      });
      targetPage.on('requestfailed', request => {
        const url = request.url();
        const failure = request.failure()?.errorText ?? 'unknown';
        if (url === R06_BLOCKED_FONT_STYLESHEET) {
          blockedFontStylesheetRequests += 1;
          return;
        }
        if (url === `${origin}${R06_CHALLENGE_PATH}` && /ERR_INTERNET_DISCONNECTED|ERR_EMPTY_RESPONSE|ERR_CONNECTION_RESET|ERR_FAILED/i.test(failure)) {
          challengeDropObserved = true;
          return;
        }
        if (url.startsWith(`${origin}/api/`) && failure === 'net::ERR_ABORTED') {
          abortedApiRequests.push(`${request.method()} ${new URL(url).pathname}`);
          return;
        }
        unexpectedRequestFailures.push(`${request.method()} ${url}: ${failure}`);
      });
    };

    attachPageListeners(page);

    const openReadingBtn = page.getByTestId('today-primary-cta').filter({ hasText: 'Open Today’s Reading' });
    const resumeReadingBtn = page.getByTestId('today-primary-cta').filter({ hasText: 'Resume Today’s Reading' });
    const openingHeading = page.getByRole('heading', { name: `${R06_CHALLENGE_TITLE} — Opening`, exact: true });
    const deepeningHeading = page.getByRole('heading', { name: `${R06_CHALLENGE_TITLE} — Deepening`, exact: true });
    const challengeErrorHeading = page.getByRole('heading', { name: 'Unable to load Challenge', exact: true });
    const retryChallengeBtn = page.getByRole('button', { name: 'Retry loading Challenge', exact: true });

    // 1. Cold Today Load
    const coldTodayMs = await timeUntilVisible(
      () => page.goto(server.baseUrl, { waitUntil: 'load' }),
      openReadingBtn,
    );
    const coldToday = await readDocumentSnapshot(page, cdp);

    // 2. Repeat Today Load (warm HTTP cache on hashed /assets/*, live no-store /api/*)
    const repeatTodayMs = await timeUntilVisible(
      () => page.reload({ waitUntil: 'load' }),
      openReadingBtn,
    );
    const repeatToday = await readDocumentSnapshot(page, cdp);

    // 3. Today -> Challenge offline interruption (ERR_INTERNET_DISCONNECTED) & Retry recovery
    await setNetworkProfile(cdp, profile, true);
    const todayToChallengeErrorMs = await timeUntilVisible(
      () => openReadingBtn.click(),
      challengeErrorHeading,
    );
    await setNetworkProfile(cdp, profile, false);
    const challengeRetryToRenderMs = await timeUntilVisible(
      () => retryChallengeBtn.click(),
      openingHeading,
    );
    const challengeRetryRecovered = await openingHeading.isVisible();

    // Verify all 9 supported instructional block types (CB1–CB9) + companion links rendered
    const blockCoverage: R06BlockCoverage = await page.evaluate(() => ({
      scriptureBlocks: document.querySelectorAll('.lab-screen__blocks .cms-scripture').length,
      richTextBlocks: document.querySelectorAll('.lab-screen__blocks .lab-teaching-text').length,
      statementBlocks: document.querySelectorAll('.lab-screen__blocks .lab-statement').length,
      comparisonBlocks: document.querySelectorAll('.lab-screen__blocks .lab-contrast').length,
      visualCardsBlocks: document.querySelectorAll('.lab-screen__blocks .lab-visual-cards').length,
      connectedSequenceBlocks: document.querySelectorAll('.lab-screen__blocks .lab-sequence').length,
      reflectionBlocks: document.querySelectorAll('.lab-screen__blocks .lab-reflection').length,
      optionalStudyBlocks: document.querySelectorAll('.lab-screen__blocks .lab-optional').length,
      prayerBlocks: document.querySelectorAll('.lab-screen__blocks .lab-prayer').length,
      companionLinkSections: document.querySelectorAll('.lab-related-list').length,
      renderedParagraphs: document.querySelectorAll('.lab-screen__blocks p').length,
    }));
    assert.ok(blockCoverage.scriptureBlocks >= 1, 'CB1 scriptureBlock rendered');
    assert.ok(blockCoverage.richTextBlocks >= 1, 'CB2 richTextBlock rendered');
    assert.ok(blockCoverage.statementBlocks >= R06_LONGFORM_STATEMENT_COUNT + 1, 'CB3 statementBlock rendered');
    assert.ok(blockCoverage.comparisonBlocks >= 1, 'CB4 comparisonBlock rendered');
    assert.ok(blockCoverage.visualCardsBlocks >= 1, 'CB5 visualCardsBlock rendered');
    assert.ok(blockCoverage.connectedSequenceBlocks >= 1, 'CB6 connectedSequenceBlock rendered');
    assert.ok(blockCoverage.reflectionBlocks >= 1, 'CB7 reflectionBlock rendered');
    assert.ok(blockCoverage.optionalStudyBlocks >= 1, 'CB8 optionalStudyBlock rendered');
    assert.ok(blockCoverage.prayerBlocks >= 1, 'CB9 prayerBlock rendered');
    assert.ok(blockCoverage.companionLinkSections >= 1, 'Companion links section rendered');

    // 4. Interactive block responsiveness (Reflection choice + Optional deeper study expand)
    const reflectionChoice = page.locator('.lab-reflection__choices button').first();
    const reflectionPrompt = page.locator('.lab-reflection__prompt');
    const reflectionInteractionMs = await timeUntilVisible(
      () => reflectionChoice.click(),
      reflectionPrompt,
    );

    const optionalToggle = page.locator('.lab-optional__toggle').first();
    const optionalContent = page.locator('.lab-optional__content').first();
    const optionalStudyExpandMs = await timeUntilVisible(
      () => optionalToggle.click(),
      optionalContent,
    );

    // 5. Long-form Challenge scrolling inside .r06-viewport
    const challengeScroll = await measureLongFormScroll(page);
    const challengeMemory = await readCdpMemory(cdp);

    // 6. Reading-position persistence & resume across reload
    const advanceScreenMs = await timeUntilVisible(
      () => page.getByRole('navigation', { name: 'Challenge screen navigation' })
        .getByRole('button', { name: 'Next', exact: true })
        .click(),
      deepeningHeading,
    );

    const exitToTodayMs = await timeUntilVisible(
      () => page.getByRole('button', { name: 'Exit', exact: true }).click(),
      resumeReadingBtn,
    );

    const rawParticipation = await page.evaluate(key => localStorage.getItem(key), R06_PARTICIPATION_KEY);
    const parsedParticipation = parseParticipationEnvelope(rawParticipation);
    assert.equal(parsedParticipation.health, 'ok', 'Participation storage envelope healthy');
    const persistedScreenId = parsedParticipation.data.inProgressChallenges[R06_CHALLENGE_ID]?.screenId ?? '';
    assert.equal(persistedScreenId, R06_SCREEN_DEEPENING, 'Reading position persisted on screen 2');
    assert.deepEqual(parsedParticipation.data.completedChallenges, {}, 'No premature completions');

    const reloadTodayInProgressMs = await timeUntilVisible(
      () => page.reload({ waitUntil: 'load' }),
      resumeReadingBtn,
    );
    await page.waitForLoadState('networkidle');

    const resumeToSavedScreenMs = await timeUntilVisible(
      () => resumeReadingBtn.click(),
      deepeningHeading,
    );
    const afterResumeMemory = await readCdpMemory(cdp);

    // 7. Return to Today -> Open Current Month Screen (30-day calendar)
    await page.getByRole('button', { name: 'Exit', exact: true }).click();
    await resumeReadingBtn.waitFor({ state: 'visible' });
    await page.waitForLoadState('networkidle');

    const monthHeading = page.getByRole('heading', { name: R06_CURRENT_MONTH_TITLE, exact: true });
    const openCurrentMonthMs = await timeUntilVisible(async () => {
      await page.getByTestId('today-current-month-link').click();
      await page.getByRole('heading', { name: `Entering ${R06_CURRENT_MONTH_TITLE}`, exact: true }).waitFor();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByRole('button', { name: 'Begin the Month', exact: true }).click();
    }, monthHeading);
    await page.waitForLoadState('networkidle');
    const monthCalendarDays = await page.locator('.month-day').count();
    assert.equal(monthCalendarDays, 30, 'Rendered all 30 November calendar days');
    const monthScreenMemory = await readCdpMemory(cdp);

    // 8. Constrained connectivity: Today gateway HTTP 503 failure & Retry recovery on a clean page
    const recoveryPage = await context.newPage();
    recoveryPage.setDefaultTimeout(ACTION_TIMEOUT_MS);
    await installObservers(recoveryPage);
    const recoveryCdp = await context.newCDPSession(recoveryPage);
    await configureCdp(recoveryCdp, profile);
    attachPageListeners(recoveryPage);

    server.armTodayServiceUnavailable();
    const todayErrorHeading = recoveryPage.getByRole('heading', { name: 'Unable to load today’s teaching', exact: true });
    const todayRetryBtn = recoveryPage.getByTestId('today-retry-cta');
    const recoveredPrimaryBtn = recoveryPage.getByTestId('today-primary-cta');

    const todayFailureMs = await timeUntilVisible(
      () => recoveryPage.goto(server.baseUrl, { waitUntil: 'load' }),
      todayErrorHeading,
    );
    const todayRetryRecoveryMs = await timeUntilVisible(
      () => todayRetryBtn.click(),
      recoveredPrimaryBtn,
    );
    const todayRetryRecovered = await recoveredPrimaryBtn.isVisible();
    // Allow secondary TodayHost focus fetches to settle before closing the recovery page.
    await recoveryPage.waitForTimeout(profile.network ? 800 : 150);
    await recoveryPage.close();

    assert.deepEqual(unexpectedExternalRequests, [], 'Zero unexpected external requests');
    assert.deepEqual(pageErrors, [], 'Zero uncaught page errors');
    assert.deepEqual(consoleErrors, [], 'Zero unexpected console errors');
    assert.deepEqual(unexpectedRequestFailures, [], 'Zero unexpected request failures');
    assert.equal(challengeDropObserved, true, 'Observed injected Challenge transport drop');
    assert.equal(challengeRetryRecovered, true, 'Challenge recovered on Retry');
    assert.equal(todayOutageObserved, true, 'Observed injected Today HTTP 503 outage');
    assert.equal(todayRetryRecovered, true, 'Today recovered on Retry');

    return {
      timings: {
        coldTodayMs,
        repeatTodayMs,
        todayToChallengeErrorMs,
        challengeRetryToRenderMs,
        reflectionInteractionMs,
        optionalStudyExpandMs,
        advanceScreenMs,
        exitToTodayMs,
        reloadTodayInProgressMs,
        resumeToSavedScreenMs,
        openCurrentMonthMs,
        todayFailureMs,
        todayRetryRecoveryMs,
      },
      coldToday,
      repeatToday,
      challengeScroll,
      challengeMemory,
      afterResumeMemory,
      monthScreenMemory,
      blockCoverage,
      monthCalendarDays,
      persistedScreenId,
      externalDependencies: {
        blockedFontStylesheetRequests,
        blockedFontStylesheetUrl: R06_BLOCKED_FONT_STYLESHEET,
        unexpectedExternalRequests,
        imageRequests,
      },
      connectivityChecks: {
        challengeDropObserved,
        challengeRetryRecovered,
        todayOutageObserved,
        todayRetryRecovered,
      },
      serverRequestCount: server.getRequestLog().length,
      abortedApiRequests,
      consoleErrors,
      pageErrors,
      unexpectedRequestFailures,
    };
  } finally {
    await context.close();
  }
}
