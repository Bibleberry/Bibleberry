import { mkdir } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page } from '../../smoke/helpers/frameSafeTest.ts'
import * as fixtures from '../fixtures/m1aGatewayFixtures.ts'
import { SyntheticGateway } from '../g09-connected/g09Gateway.ts'
import { serveProductionBundle, type ServedBundle } from '../g09-connected/productionBundle.ts'

const evidenceDir = 'tests/readerShell/tablet-composition/evidence'
const artifactDir = process.env.R06_G09_ARTIFACT_DIR

let r06: ServedBundle

test.describe.configure({ timeout: 180_000 })

test.beforeAll(async () => {
  test.setTimeout(300_000)
  if (!artifactDir) await mkdir(evidenceDir, { recursive: true })
  r06 = await serveProductionBundle('r06')
  if (artifactDir && !r06.source.startsWith('artifact ')) {
    throw new Error(`Expected the configured prebuilt R06 artifact; got ${r06.source}`)
  }
  console.log(`Tablet R06 source: ${r06.source}`)
})

test.afterAll(async () => { await r06?.close() })

const nav = (page: Page) => page.getByRole('navigation', { name: 'Primary navigation' })
const navButton = (page: Page, name: string) => nav(page).getByRole('button', { name, exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const viewport = (page: Page) => page.locator('.r06-viewport')

async function prepare(context: BrowserContext, page: Page, gateway = new SyntheticGateway()) {
  await context.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'))
  await gateway.install(context)
  await page.route('https://**', route => route.abort())
  await page.addInitScript(({ key, value }) => {
    if (window === window.top && localStorage.getItem(key) === null) localStorage.setItem(key, value)
  }, { key: fixtures.readerProfileKey, value: fixtures.buildReaderProfileStorageValue() })
  await page.goto(r06.url)
  await expect(page.getByTestId('r06-today-landing')).toBeVisible()
}

async function measureComposition(page: Page) {
  return page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.r06-shell')!
    const contentViewport = document.querySelector<HTMLElement>('.r06-viewport')!
    const main = contentViewport.querySelector<HTMLElement>('[role="main"]')
      ?? contentViewport.querySelector<HTMLElement>('main')!
    const readingColumn = contentViewport.querySelector<HTMLElement>('.r06-landing') ?? main
    const navigation = document.querySelector<HTMLElement>('.r06-primary-nav')!
    const box = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return {
        x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        paddingLeft: parseFloat(style.paddingLeft), paddingRight: parseFloat(style.paddingRight),
      }
    }
    return {
      viewport: { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth },
      shell: box(shell),
      content: box(contentViewport),
      contentScrollHeight: contentViewport.scrollHeight,
      main: box(main),
      readingColumn: box(readingColumn),
      navigation: box(navigation),
      navTargets: [...navigation.querySelectorAll('button')].map(element => {
        const rect = element.getBoundingClientRect()
        return { label: element.textContent?.trim(), x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      }),
    }
  })
}

async function saveEvidence(page: Page, name: string) {
  const path = artifactDir ? test.info().outputPath(`${name}.png`) : `${evidenceDir}/${name}.png`
  await page.screenshot({ path, fullPage: true })
}

for (const orientation of [
  { name: 'portrait', width: 768, height: 1024 },
  { name: 'landscape', width: 1024, height: 768 },
]) {
  test(`${orientation.name}: centered reading composition, persistent navigation, targets and no clipping`, async ({ page, context }) => {
    await page.setViewportSize({ width: orientation.width, height: orientation.height })
    await prepare(context, page)

    const navElement = nav(page)
    await expect(navElement).toBeVisible()
    await expect(navElement.getByRole('button')).toHaveText(['Today', 'Library', 'Collections', 'Settings'])
    const metrics = await measureComposition(page)
    console.log(`TABLET_LAYOUT ${orientation.name} ${JSON.stringify(metrics)}`)
    expect(metrics.viewport.documentWidth, 'document should not overflow horizontally').toBeLessThanOrEqual(orientation.width)
    expect(metrics.navTargets).toHaveLength(4)
    expect(metrics.navTargets.every(target => target.width >= 44 && target.height >= 44)).toBe(true)
    expect(metrics.readingColumn.paddingLeft).toBeGreaterThanOrEqual(16)
    expect(metrics.readingColumn.paddingRight).toBeGreaterThanOrEqual(16)
    const contentCenter = metrics.content.x + metrics.content.width / 2
    const readingCenter = metrics.readingColumn.x + metrics.readingColumn.width / 2
    expect(Math.abs(contentCenter - readingCenter), 'reading column should center inside the content viewport').toBeLessThanOrEqual(1)

    await navButton(page, 'Library').click()
    await expect(page.getByRole('heading', { name: 'Library', exact: true, level: 1 })).toBeVisible()
    await expect(navButton(page, 'Library')).toHaveAttribute('aria-current', 'page')
    await navButton(page, 'Collections').click()
    await expect(page.getByRole('heading', { name: 'Collections', exact: true })).toBeVisible()
    await navButton(page, 'Settings').click()
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    await navButton(page, 'Today').click()
    await expect(page.getByTestId('r06-today-landing')).toBeVisible()

    await viewport(page).evaluate(element => { element.scrollTop = element.scrollHeight })
    await expect(navElement).toBeVisible()
    await saveEvidence(page, `${orientation.name}-today`)
  })
}

test('200% text reflows on both tablet viewports without clipping or overflow', async ({ page, context }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await prepare(context, page)
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  const metrics = await measureComposition(page)
  console.log(`TABLET_LAYOUT portrait-200-percent ${JSON.stringify(metrics)}`)
  expect(metrics.viewport.documentWidth).toBeLessThanOrEqual(768)
  expect(metrics.navTargets.every(target => target.width >= 44 && target.height >= 44)).toBe(true)
  await navButton(page, 'Library').click()
  await expect(page.getByRole('heading', { name: 'Library', exact: true, level: 1 })).toBeVisible()
  await saveEvidence(page, 'portrait-200-percent-library')
  await page.getByRole('button', { name: 'Resources', exact: true }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Resources', exact: true })).toBeVisible()
  await viewport(page).evaluate(element => { element.scrollTop = element.scrollHeight })
  // The simplified Library may fit at this size; its last section must still be reachable and unclipped.
  await expect(page.locator('.library-catalogue')).toBeInViewport()
  expect(await viewport(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await saveEvidence(page, 'portrait-200-percent-library-scrolled')

  await viewport(page).evaluate(element => { element.scrollTop = 0 })
  await page.setViewportSize({ width: 1024, height: 768 })
  const landscapeMetrics = await measureComposition(page)
  console.log(`TABLET_LAYOUT landscape-200-percent ${JSON.stringify(landscapeMetrics)}`)
  expect(landscapeMetrics.viewport.documentWidth).toBeLessThanOrEqual(1024)
  await expect(navButton(page, 'Library')).toBeVisible()
  await saveEvidence(page, 'landscape-200-percent-library')
})

test('Today → Month → Challenge → return preserves context and reading position through orientation changes', async ({ page, context }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await prepare(context, page)
  const currentMonthLink = page.getByTestId('today-current-month-link')
  await currentMonthLink.click()
  await expect(page.getByRole('heading', { name: 'Test month overview' })).toBeVisible()
  await button(page, 'Continue').click()
  await button(page, 'Begin the Month').click()
  const monthHeading = page.getByRole('heading', { name: fixtures.currentMonthTitle, exact: true })
  await expect(monthHeading).toBeVisible()
  const challengeRow = page.getByRole('button', { name: /November Challenge 14/ })
  await challengeRow.scrollIntoViewIfNeeded()
  await challengeRow.focus()
  const monthScrollTop = await viewport(page).evaluate(element => element.scrollTop)
  await page.keyboard.press('Enter')
  const position = page.getByRole('progressbar', { name: 'Challenge screen position' })
  await expect(position).toHaveAttribute('aria-valuetext', 'Screen 1 of 3')
  await button(page, 'Next').click()
  await expect(position).toHaveAttribute('aria-valuetext', 'Screen 2 of 3')

  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(position).toHaveAttribute('aria-valuetext', 'Screen 2 of 3')
  await expect(page.getByRole('heading', { name: 'November Day 14 screen 2' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024)
  await saveEvidence(page, 'landscape-challenge-screen-2')
  await button(page, 'Exit').click()
  await expect(monthHeading).toBeVisible()
  await expect(challengeRow).toBeFocused()
  await expect.poll(() => viewport(page).evaluate(element => element.scrollTop)).toBe(monthScrollTop)

  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(monthHeading).toBeVisible()
  await expect(challengeRow).toBeFocused()
  await expect.poll(() => viewport(page).evaluate(element => element.scrollTop)).toBe(monthScrollTop)
  await saveEvidence(page, 'portrait-month-restored')
})

test('Monthly introduction overlay closes and restores focus to its replay control', async ({ page, context }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await prepare(context, page)
  await page.getByTestId('today-current-month-link').click()
  await expect(page.getByRole('heading', { name: 'Test month overview' })).toBeVisible()
  await button(page, 'Continue').click()
  await button(page, 'Begin the Month').click()
  await expect(page.getByRole('heading', { name: fixtures.currentMonthTitle, exact: true })).toBeVisible()
  await navButton(page, 'Today').click()
  await navButton(page, 'Today').click()
  await expect(page.getByTestId('r06-today-landing')).toBeVisible()
  await page.getByTestId('today-current-month-link').click()
  await expect(page.getByRole('heading', { name: fixtures.currentMonthTitle, exact: true })).toBeVisible()

  const replay = button(page, 'Read Monthly Introduction')
  await replay.focus()
  await replay.press('Enter')
  await expect(page.getByRole('heading', { name: 'Test month overview' })).toBeVisible()
  await button(page, 'Close introduction').click()
  await expect(replay).toBeFocused()
  await saveEvidence(page, 'portrait-month-introduction-restored')
})

test('keyboard focus, reduced motion and modal dismissal restore the invoking control', async ({ page, context }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await context.addInitScript(({ key, value }) => {
    if (window === window.top && localStorage.getItem(key) === null) localStorage.setItem(key, value)
  }, {
    key: fixtures.participationKey,
    value: JSON.stringify({
      schemaVersion: 3,
      data: {
        earnedAwards: {
          [fixtures.currentThematicAwardId]: {
            awardId: fixtures.currentThematicAwardId,
            earnedOn: fixtures.serverContext.authorizedLocalDate,
            publicationYearMonth: fixtures.currentMonthId,
            discoveryId: `discovery:${fixtures.currentMonthId}:november-reading`,
            hubAnnouncementAcked: true,
            earnedCard: fixtures.currentThematicEarnedCard,
          },
        },
      },
    }),
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await prepare(context, page)
  await navButton(page, 'Library').focus()
  await saveEvidence(page, 'landscape-library-keyboard-focus')
  const focusOutline = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement!)
    return { outlineStyle: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth) }
  })
  expect(focusOutline.outlineStyle).not.toBe('none')
  expect(focusOutline.outlineWidth).toBeGreaterThan(0)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main').getByRole('heading', { name: 'Library', exact: true })).toBeVisible()
  await navButton(page, 'Today').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('r06-today-landing')).toBeVisible()

  await navButton(page, 'Collections').click()
  const thumbnail = page.getByRole('button', { name: /Open Scripture Card: November Reading Card/ })
  await expect(thumbnail).toBeVisible()
  await thumbnail.focus()
  await page.keyboard.press('Enter')
  const viewer = page.getByRole('dialog', { name: fixtures.currentThematicEarnedCard.title })
  await expect(viewer).toBeVisible()
  await saveEvidence(page, 'landscape-scripture-card-viewer')
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(thumbnail).toBeFocused()

  const motion = await page.locator('*').evaluateAll(elements => elements.map(element => {
    const style = getComputedStyle(element)
    return { animationDuration: style.animationDuration, transitionDuration: style.transitionDuration }
  }))
  const nonReduced = motion.filter(item => [item.animationDuration, item.transitionDuration]
    .some(duration => duration.split(',').some(value => parseFloat(value) > 0.01)))
  expect(nonReduced).toEqual([])
})
