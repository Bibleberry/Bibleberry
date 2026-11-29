import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBaselineOptions } from '../../scripts/performance/baseline-options.ts';
import {
  R06_CHALLENGE_PATH,
  R06_CHALLENGE_SLUG,
  R06_CURRENT_MONTH,
  R06_EXPECTED_INSTRUCTIONAL_BLOCK_TYPES,
  R06_HISTORICAL_MONTH,
  R06_LONGFORM_STATEMENT_COUNT,
  R06_SCREEN_CLOSING,
  R06_SCREEN_DEEPENING,
  R06_SCREEN_OPENING,
  r06SyntheticChallenge,
  resolveR06GatewayFixture,
} from '../../scripts/performance/r06-release-fixtures.ts';
import { mapPublishedChallenge } from '../../src/cms/sanity/mapChallenge.ts';

test('r06-release scenario is selectable via CLI options while preserving prototype default', () => {
  assert.equal(parseBaselineOptions([], {}).scenario, 'prototype');
  assert.equal(parseBaselineOptions(['--scenario', 'connected'], {}).scenario, 'connected');
  assert.equal(parseBaselineOptions(['--scenario', 'r06-release'], {}).scenario, 'r06-release');
  assert.throws(() => parseBaselineOptions(['--scenario', 'r06'], {}), /Unknown performance scenario/);
});

test('synthetic R06 long-form teaching exercises all nine supported instructional blocks (CB1-CB9)', () => {
  const openingScreen = r06SyntheticChallenge.screens.find(screen => screen._key === R06_SCREEN_OPENING);
  assert.ok(openingScreen, 'Opening screen present');
  const presentTypes = new Set(openingScreen.blocks.map(block => block._type));
  for (const blockType of R06_EXPECTED_INSTRUCTIONAL_BLOCK_TYPES) {
    assert.ok(presentTypes.has(blockType), `Expected instructional block type ${blockType}`);
  }

  const mapped = mapPublishedChallenge(r06SyntheticChallenge);
  assert.equal(mapped.ok, true, 'mapPublishedChallenge accepts synthetic R06 fixture');
  if (!mapped.ok) return;

  assert.equal(mapped.challenge.screens.length, 3);
  assert.deepEqual(
    mapped.challenge.screens.map(screen => screen.id),
    [R06_SCREEN_OPENING, R06_SCREEN_DEEPENING, R06_SCREEN_CLOSING],
  );
  const mappedBlockTypes = new Set(mapped.challenge.screens[0].blocks.map(block => block.type));
  for (const mappedType of [
    'scripture',
    'teachingText',
    'statement',
    'contrast',
    'visualCards',
    'connectedSequence',
    'reflectionChoice',
    'optionalExploration',
    'prayer',
  ]) {
    assert.ok(mappedBlockTypes.has(mappedType as never), `Expected mapped block type ${mappedType}`);
  }
  const statementCount = mapped.challenge.screens[0].blocks.filter(block => block.type === 'statement').length;
  assert.equal(statementCount, R06_LONGFORM_STATEMENT_COUNT + 1);
  assert.equal(mapped.challenge.companionLinks.length, 1);
});

test('synthetic R06 gateway fixtures pass real production gateway providers and fail closed on unknown routes', async () => {
  const { createGatewayMonthProvider } = await import('../../src/cms/reader/monthProvider.ts');
  const { createGatewayLibraryMonthIndexProvider } = await import('../../src/cms/reader/libraryMonthIndexProvider.ts');
  const { createGatewayChallengeProvider } = await import('../../src/cms/reader/challengeDetailProvider.ts');
  const { createGatewayCatalogProvider } = await import('../../src/cms/reader/releasedCatalogProvider.ts');

  const fetchImpl: typeof fetch = async (input, init) => {
    const parsed = new URL(String(input), 'http://127.0.0.1:4174');
    const resolved = resolveR06GatewayFixture(
      init?.method ?? 'GET',
      parsed.pathname,
      parsed.search,
      typeof init?.body === 'string' ? init.body : null,
    );
    assert.equal(resolved.kind, 'fixture', `Expected fixture for ${parsed.pathname}${parsed.search}`);
    return Response.json(resolved.payload);
  };

  const config = { fetchImpl };
  const months = createGatewayMonthProvider(config);
  const library = createGatewayLibraryMonthIndexProvider(config);
  const catalog = createGatewayCatalogProvider(config);
  const details = createGatewayChallengeProvider(config);

  for (const month of [R06_CURRENT_MONTH, R06_HISTORICAL_MONTH]) {
    assert.equal((await months.loadMonth(month)).status, 'ready');
    assert.equal((await months.loadMonthProgress(month, [])).status, 'ready');
  }
  assert.equal((await months.loadNews()).status, 'ready');
  assert.equal((await months.loadNews({ category: 'monthlyPreview' })).status, 'ready');
  assert.equal((await library.loadHistoricalMonths({ limit: 12 })).status, 'ready');
  assert.equal((await catalog.loadReleasedCatalog()).status, 'ready');

  const detailResult = await details.loadChallenge(R06_CHALLENGE_SLUG);
  assert.equal(detailResult.status, 'ready');

  assert.equal(resolveR06GatewayFixture('GET', '/api/months/2026-12', '', null).kind, 'missing');
  assert.equal(resolveR06GatewayFixture('GET', '/api/challenges/embargoed-future', '', null).kind, 'missing');
  assert.equal(resolveR06GatewayFixture('POST', R06_CHALLENGE_PATH, '', null).kind, 'missing');
  assert.throws(
    () => resolveR06GatewayFixture('POST', `/api/months/${R06_CURRENT_MONTH}/progress`, '', '{}'),
    /completedChallengeIds/,
  );
});
