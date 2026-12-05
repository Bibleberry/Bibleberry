import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import type { Page } from '@playwright/test'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
  buildDefaultCurrentMonthPayload,
  buildLibraryMonthsPayload,
  buildReaderProfileStorageValue,
  currentMonthId,
  participationKey,
  readerProfileKey,
} from '../fixtures/m1aGatewayFixtures.ts'

const slug = 'synthetic-how-to-study'
const documentId = 'foundation-synthetic-how-to-study'
const progressKey = 'bibleberry-foundations-progress-v1'

const paragraph = (key: string, text: string) => ({
  _key: key,
  _type: 'block',
  style: 'normal',
  markDefs: [],
  children: [{ _key: `${key}-span`, _type: 'span', marks: [], text }],
})

const scripture = (key: string, reference = 'Psalm 119:105') => ({
  _key: key,
  _type: 'scriptureReference',
  reference,
  translation: 'WEBP',
  textStatus: 'provided',
  passage: 'Synthetic Scripture-shaped placeholder text for interface verification.',
  practiceStatus: 'notConfigured',
})

const reading = {
  _id: documentId,
  _type: 'foundationReading',
  title: 'Synthetic How to Study the Bible',
  slug,
  sortOrder: 1,
  publicationStatus: 'released',
  summary: 'Synthetic verification reading. Not ministry teaching.',
  primaryScripture: scripture('primary')._key
    ? { ...scripture('primary'), _key: undefined }
    : scripture('primary'),
  screens: [
    {
      _key: 'screen-01',
      _type: 'challengeScreen',
      screenLabel: 'Screen one',
      heading: 'Scripture block',
      blocks: [{
        _key: 'block-scripture',
        _type: 'scriptureBlock',
        scripture: { ...scripture('scripture'), _key: undefined },
      }],
    },
    {
      _key: 'screen-02', _type: 'challengeScreen', heading: 'Rich text block',
      blocks: [{ _key: 'block-rich-text', _type: 'richTextBlock', body: [paragraph('rich-1', 'Synthetic teaching text rendered from Portable Text.')] }],
    },
    {
      _key: 'screen-03', _type: 'challengeScreen', heading: 'Statement block',
      blocks: [{ _key: 'block-statement', _type: 'statementBlock', label: 'Synthetic emphasis', text: 'Synthetic statement for layout verification.' }],
    },
    {
      _key: 'screen-04', _type: 'challengeScreen', heading: 'Comparison block',
      blocks: [{
        _key: 'block-comparison', _type: 'comparisonBlock',
        left: { title: 'Synthetic left', body: [paragraph('left-1', 'Synthetic left-side text.')] },
        right: { title: 'Synthetic right', body: [paragraph('right-1', 'Synthetic right-side text.')] },
        footer: 'Synthetic comparison footer.',
      }],
    },
    {
      _key: 'screen-05', _type: 'challengeScreen', heading: 'Visual cards block',
      blocks: [{
        _key: 'block-cards', _type: 'visualCardsBlock',
        cards: [
          { _key: 'card-1', _type: 'visualCard', title: 'First synthetic card', body: 'Synthetic card body.' },
          { _key: 'card-2', _type: 'visualCard', title: 'Second synthetic card', body: 'Synthetic card body.' },
        ],
      }],
    },
    {
      _key: 'screen-06', _type: 'challengeScreen', heading: 'Connected sequence block',
      blocks: [{
        _key: 'block-sequence', _type: 'connectedSequenceBlock',
        steps: [
          { _key: 'step-1', _type: 'sequenceStep', title: 'Synthetic step one', body: 'Synthetic first step.' },
          { _key: 'step-2', _type: 'sequenceStep', title: 'Synthetic step two', body: 'Synthetic second step.' },
        ],
        cycle: true,
        returnCaption: 'Synthetic return.',
        conclusion: 'Synthetic sequence conclusion.',
      }],
    },
    {
      _key: 'screen-07', _type: 'challengeScreen', heading: 'Reflection block',
      blocks: [{
        _key: 'block-reflection', _type: 'reflectionBlock',
        question: 'Synthetic optional reflection?',
        choices: [
          { _key: 'choice-1', _type: 'reflectionChoice', label: 'First choice', prompt: 'Synthetic first prompt.' },
          { _key: 'choice-2', _type: 'reflectionChoice', label: 'Second choice', prompt: 'Synthetic second prompt.' },
        ],
      }],
    },
    {
      _key: 'screen-08', _type: 'challengeScreen', heading: 'Optional study block',
      blocks: [{
        _key: 'block-study', _type: 'optionalStudyBlock',
        title: 'Expand synthetic study',
        body: [paragraph('study-1', 'Synthetic optional deeper-study text.')],
        scriptures: [scripture('study-scripture', 'Psalm 119:11')],
      }],
    },
    {
      _key: 'screen-09', _type: 'challengeScreen', heading: 'Prayer block',
      blocks: [{ _key: 'block-prayer', _type: 'prayerBlock', paragraphs: ['Synthetic prayer paragraph.'] }],
    },
  ],
  companionLinks: [],
}

const list = {
  ok: true,
  serverContext: { authorizedLocalDate: '2026-11-10', effectiveTimeZone: 'America/New_York' },
  readings: [{
    _id: documentId,
    _type: 'foundationReading',
    title: reading.title,
    slug,
    sortOrder: 1,
    summary: reading.summary,
  }],
}

let server: ViteDevServer

async function setupGateway(page: Page, detailStatus = 200) {
  await page.route('https://**', route => route.abort())
  await page.route(`**/api/months/${currentMonthId}`, route =>
    route.fulfill({ json: buildDefaultCurrentMonthPayload() }),
  )
  await page.route('**/api/library/months**', route =>
    route.fulfill({ json: buildLibraryMonthsPayload() }),
  )
  await page.route('**/api/news**', route => route.fulfill({ json: { ok: true, articles: [] } }))
  await page.route('**/api/foundations', route => route.fulfill({ json: list }))
  await page.route(`**/api/foundations/${slug}`, route =>
    detailStatus === 200
      ? route.fulfill({ json: { ok: true, serverContext: list.serverContext, reading } })
      : route.fulfill({ status: detailStatus, json: { ok: false, error: { kind: 'notFound', message: 'Not found' } } }),
  )
}

function primaryNav(page: Page) {
  return page.getByRole('navigation', { name: 'Primary navigation' })
}

async function openFoundations(page: Page) {
  await primaryNav(page).getByRole('button', { name: 'Library', exact: true }).click()
  await page.getByTestId('library-destination-foundations').click()
  await expect(page.getByTestId('foundations-screen')).toBeVisible()
}

test.beforeAll(async () => {
  server = await createServer({
    define: {
      'import.meta.env.VITE_ENABLE_R06_SHELL': JSON.stringify('true'),
      'import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_GATEWAY_ORIGIN': JSON.stringify(''),
    },
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'silent',
  })
  await server.listen()
})

test.afterAll(async () => server?.close())

test.beforeEach(async ({ page }) => {
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Reader server did not bind')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'))
  await page.addInitScript(
    ({ profileKey, profile }) => localStorage.setItem(profileKey, profile),
    { profileKey: readerProfileKey, profile: buildReaderProfileStorageValue() },
  )
  await setupGateway(page)
  await page.goto(`http://127.0.0.1:${address.port}/`)
})

test('reads, saves Scripture, exits, reload-resumes, finishes and keeps monthly participation isolated', async ({ page }) => {
  const evidence = resolve(process.cwd(), 'tests/readerShell/foundations/evidence')
  await mkdir(evidence, { recursive: true })
  await openFoundations(page)
  await expect(page.getByTestId('foundations-primary-reading-action')).toHaveText('Begin with the First Reading')
  await page.getByTestId('foundations-primary-reading-action').click()
  await expect(primaryNav(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Synthetic How to Study the Bible' })).toBeVisible()

  const screenshot = async (index: number, name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({ path: `${evidence}/block-${String(index).padStart(2, '0')}-${name}.png`, fullPage: false })
  }

  await page.getByRole('button', { name: /Save Psalm 119:105 \(WEBP\) to Saved Scripture/ }).click()
  await screenshot(1, 'scripture-saved')
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}').data?.savedScriptures?.length ?? 0, participationKey)).toBe(1)

  await page.getByRole('button', { name: 'Next', exact: true }).focus()
  await page.keyboard.press('Enter')
  await screenshot(2, 'rich-text')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await screenshot(3, 'statement')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await screenshot(4, 'comparison')
  await page.getByRole('button', { name: 'Exit', exact: true }).click()

  await expect(page.getByTestId('foundations-screen')).toBeVisible()
  await expect(page.getByTestId('foundations-primary-reading-action')).toHaveText('Resume Reading')
  await page.reload()
  await expect(page.getByTestId('foundations-screen')).toBeVisible()
  await page.getByTestId('foundations-primary-reading-action').click()
  await expect(page.getByRole('heading', { name: 'Comparison block' })).toBeVisible()
  await page.getByRole('button', { name: 'Next', exact: true }).click()

  await screenshot(5, 'visual-cards')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await screenshot(6, 'connected-sequence')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: 'Second choice' }).click()
  await expect(page.getByText('Synthetic second prompt.')).toBeVisible()
  await screenshot(7, 'reflection-selected')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: /Expand synthetic study/ }).click()
  await expect(page.getByText('Synthetic optional deeper-study text.')).toBeVisible()
  await screenshot(8, 'optional-study-expanded')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await screenshot(9, 'prayer')
  await page.getByRole('button', { name: 'Finish', exact: true }).click()

  await expect(page.getByTestId('foundations-screen')).toBeVisible()
  const progress = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}'), progressKey)
  expect(progress.readings[documentId].completed).toBe(true)
  const participation = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}').data, participationKey)
  expect(participation.completedChallenges[`cms:${documentId}`]).toBeUndefined()
  expect(participation.earnedAwards).toEqual({})
  await expect(page.getByTestId('foundations-primary-reading-action')).toHaveText('Begin with the First Reading')
})

test('a denied Foundation detail reloads back to an honest unavailable state', async ({ page }) => {
  await openFoundations(page)
  await page.unroute(`**/api/foundations/${slug}`)
  await page.route(`**/api/foundations/${slug}`, route => route.fulfill({ status: 404, json: { ok: false } }))
  await page.getByTestId('foundations-primary-reading-action').click()
  await expect(page.getByRole('heading', { name: 'Foundation Reading unavailable' })).toBeVisible()
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(page.getByTestId('foundations-screen')).toBeVisible()
})

test('failed Finish persistence releases the player latch so retry completes durably', async ({ page }) => {
  const participationBefore = await page.evaluate(key => localStorage.getItem(key), participationKey)
  await openFoundations(page)
  await page.getByTestId('foundations-primary-reading-action').click()
  for (let index = 0; index < reading.screens.length - 1; index += 1) {
    await page.getByRole('button', { name: 'Next', exact: true }).click()
  }

  await page.evaluate(({ key, readingDocumentId }) => {
    const original = Storage.prototype.setItem
    let rejectNextCompletion = true
    Storage.prototype.setItem = function setItem(storageKey, value) {
      if (
        rejectNextCompletion &&
        storageKey === key &&
        JSON.parse(value).readings[readingDocumentId]?.completed === true
      ) {
        rejectNextCompletion = false
        throw new DOMException('Synthetic Foundation progress write failure', 'QuotaExceededError')
      }
      return original.call(this, storageKey, value)
    }
  }, { key: progressKey, readingDocumentId: documentId })

  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Reading progress could not be saved')
  await expect(page.getByTestId('foundations-screen')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Finish', exact: true })).toBeEnabled()

  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByTestId('foundations-screen')).toBeVisible()
  const progress = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}'), progressKey)
  expect(progress.readings[documentId].completed).toBe(true)
  const participationAfter = await page.evaluate(key => localStorage.getItem(key), participationKey)
  expect(participationAfter).toBe(participationBefore)
})

test('an unavailable initial progress write is reported without claiming durable resume', async ({ page }) => {
  await page.evaluate(key => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function setItem(storageKey, value) {
      if (storageKey === key) {
        throw new DOMException('Synthetic unavailable Foundation storage', 'SecurityError')
      }
      return original.call(this, storageKey, value)
    }
  }, progressKey)

  await openFoundations(page)
  await page.getByTestId('foundations-primary-reading-action').click()
  await expect(page.getByRole('alert')).toContainText('Resume and completion are not durable')
  expect(await page.evaluate(key => localStorage.getItem(key), progressKey)).toBeNull()
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(page.getByTestId('foundations-primary-reading-action')).toHaveText('Begin with the First Reading')
})
