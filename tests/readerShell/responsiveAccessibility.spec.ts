import { createServer } from 'vite'
import type { Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { verifyArtifact } from '../../scripts/release/r06-preflight.mjs'
import { expect, test } from '../smoke/helpers/frameSafeTest.ts'
import * as fixtures from './fixtures/m1aGatewayFixtures.ts'
import { serveProductionBundle, type ServedBundle } from './g09-connected/productionBundle.ts'
import { inspectFonts, inspectIntendedWeights, readFontFixtures, routeIntendedFonts } from './issue-419/fontFixtures.ts'

async function startReader() {
  const vite = await createServer({
    cacheDir: 'node_modules/.vite/reader-shell-responsive-accessibility',
    define: {
      'import.meta.env.VITE_ENABLE_R06_SHELL': JSON.stringify('true'),
      'import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_ENABLE_FIELD_NOTEBOOK': JSON.stringify('false'),
      'import.meta.env.VITE_ENABLE_SAVED_SCRIPTURE': JSON.stringify('false'),
    },
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'silent',
  })
  await vite.listen()
  const address = vite.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Reader test server did not bind a port')
  return { vite, url: `http://127.0.0.1:${address.port}/` }
}

async function mockGateway(page: Page) {
  await page.route(fixtures.currentThematicCardImageUrl, route => route.fulfill({
    status: 200,
    contentType: 'image/svg+xml',
    body: fixtures.SYNTHETIC_CARD_SVG,
  }))
  await page.route(`**/api/challenges/${fixtures.teachingSlug}`, route =>
    route.fulfill({ json: { ok: true, challenge: fixtures.challenge } }),
  )
  await page.route(`**/api/challenges/${fixtures.todaySlug}`, route =>
    route.fulfill({ json: { ok: true, challenge: fixtures.todayChallenge } }),
  )
  await page.route(`**/api/challenges/${fixtures.currentMonthMultiScreenSlug}`, route =>
    route.fulfill({ json: { ok: true, challenge: fixtures.currentMonthMultiScreenChallenge } }),
  )
  await page.route('**/api/challenges', route => route.fulfill({
    json: {
      ok: true,
      challenges: [fixtures.challenge, fixtures.todayChallenge, fixtures.currentMonthMultiScreenChallenge],
    },
  }))
  await page.route('**/api/library/months**', route =>
    route.fulfill({ json: fixtures.buildLibraryMonthsPayload() }),
  )
  await page.route('**/api/news**', route => {
    const category = new URL(route.request().url()).searchParams.get('category')
    return route.fulfill({ json: fixtures.buildNewsPayload(category) })
  })
  await page.route(`**/api/months/${fixtures.monthId}`, route =>
    route.fulfill({ json: fixtures.buildDefaultHistoricalMonthPayload() }),
  )
  await page.route(`**/api/months/${fixtures.currentMonthId}`, route =>
    route.fulfill({ json: fixtures.buildDefaultCurrentMonthPayload() }),
  )
  await page.route(`**/api/months/${fixtures.currentMonthId}/progress`, route => {
    const ids = route.request().postDataJSON().completedChallengeIds as string[]
    return route.fulfill({ json: fixtures.buildCurrentMonthProgressPayload(ids) })
  })
  await page.route(`**/api/months/${fixtures.monthId}/progress`, route => {
    const ids = route.request().postDataJSON().completedChallengeIds as string[]
    return route.fulfill({ json: fixtures.buildHistoricalMonthProgressPayload(ids) })
  })
}

function primaryNav(page: Page) {
  return page.getByRole('navigation', { name: 'Primary navigation' })
}

async function useMonospaceFallback(page: Page) {
  await primaryNav(page).evaluate(element => {
    for (const button of element.querySelectorAll('button')) {
      button.style.setProperty('font-family', 'monospace', 'important')
    }
  })
}

function readTabLayout(page: Page) {
  return primaryNav(page).getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const range = document.createRange()
    // Measure the visible label; each tab also carries a decorative icon.
    range.selectNodeContents(button.querySelector('span') ?? button)
    const text = range.getBoundingClientRect()
    const { top, right, bottom, left, width, height } = button.getBoundingClientRect()
    const { fontSize, fontWeight } = getComputedStyle(button)
    return {
      fontSize, fontWeight,
      textLines: range.getClientRects().length,
      textFits: text.left >= left && text.right <= right && text.top >= top && text.bottom <= bottom,
      top, right, bottom, left, width, height,
    }
  }))
}

async function seedDiscoveries(page: Page) {
  await page.addInitScript(({ key, data }: { key: string; data: object }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ schemaVersion: 3, data }))
  }, {
    key: fixtures.participationKey,
    data: {
      earnedAwards: {
        [fixtures.currentThematicAwardId]: {
          earnedOn: fixtures.serverContext.authorizedLocalDate,
          earnedCard: fixtures.currentThematicEarnedCard,
        },
        [fixtures.currentFullMonthAwardId]: { earnedOn: fixtures.serverContext.authorizedLocalDate },
      },
    },
  })
}

const devTest = test.extend<object, { readerUrl: string }>({
  // Playwright requires a destructured fixture argument even without dependencies.
  // eslint-disable-next-line no-empty-pattern
  readerUrl: [async ({}, provide) => {
    await mkdir('test-results/issue-355', { recursive: true })
    await mkdir('test-results/issue-419', { recursive: true })
    const { vite, url } = await startReader()
    try {
      await provide(url)
    } finally {
      await vite.close()
    }
  }, { scope: 'worker' }],
})
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'))
  await page.route('https://**', route => route.abort())
  await page.addInitScript(({ key, value }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, value)
  }, { key: fixtures.readerProfileKey, value: fixtures.buildReaderProfileStorageValue() })
})

for (const { width, height } of [
  { width: 320, height: 568 }, { width: 375, height: 667 }, { width: 768, height: 1024 }, { width: 1280, height: 800 },
]) {
  devTest(`R06 keeps primary navigation anchored and never scrolls the document past it at ${width}px`, async ({ page, readerUrl }) => {
    await page.setViewportSize({ width, height })
    await mockGateway(page)
    await page.goto(readerUrl)
    const nav = primaryNav(page)
    const viewport = page.locator('.r06-viewport')

    async function expectAnchoredAfterScrollingToEnd(destination: string) {
      await viewport.evaluate(element => { element.scrollTop = element.scrollHeight })
      await viewport.hover()
      await page.mouse.wheel(0, 2000)
      await page.keyboard.press('End')
      const geometry = await page.evaluate(() => ({
        windowScroll: window.scrollY,
        documentOverflow: document.scrollingElement!.scrollHeight - window.innerHeight,
        innerHeight: window.innerHeight,
      }))
      const navBounds = (await nav.boundingBox())!
      expect(geometry.windowScroll, `${destination} window scroll`).toBe(0)
      expect(geometry.documentOverflow, `${destination} document overflow`).toBeLessThanOrEqual(0)
      if (width < 768) expect(navBounds.y + navBounds.height, `${destination} nav bottom`).toBe(geometry.innerHeight)
      else expect(navBounds.y, `${destination} rail top`).toBe(0)
      await expect(nav).toBeInViewport({ ratio: 1 })
    }

    await expect(page.getByTestId('today-current-month-link')).toBeVisible()
    await expectAnchoredAfterScrollingToEnd('Today')
    await page.getByTestId('today-current-month-link').click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Begin the Month' }).click()
    await expect(page.getByRole('region', { name: 'Monthly Discoveries' })).toBeVisible()
    await expectAnchoredAfterScrollingToEnd('Month')
    for (const tab of ['Library', 'Collections', 'Settings']) {
      await nav.getByRole('button', { name: tab }).click()
      await expect(page.getByRole('heading', { level: 1, name: tab })).toBeVisible()
      await expectAnchoredAfterScrollingToEnd(tab)
    }
  })
}

for (const width of [320, 375]) {
  devTest(`R06 navigation keeps its 2×2 large-text layout with a wide local fallback at ${width}px`, async ({ page, readerUrl }) => {
    await page.setViewportSize({ width, height: 640 })
    await mockGateway(page)
    await page.goto(readerUrl)

    const nav = primaryNav(page)
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await useMonospaceFallback(page)

    const layout = await nav.getByRole('button').evaluateAll(buttons => buttons.map(button => {
      const { top, height, width, left, right } = button.getBoundingClientRect()
      const text = document.createRange()
      text.selectNodeContents(button)
      const bounds = text.getBoundingClientRect()
      return {
        label: button.textContent,
        top,
        height,
        width,
        textLines: text.getClientRects().length,
        textFits: bounds.left >= left && bounds.right <= right && bounds.top >= top && bounds.bottom <= top + height,
      }
    }))
    const rows = [...new Set(layout.map(button => button.top))]
    const viewport = page.locator('.r06-viewport')
    const viewportBounds = (await viewport.boundingBox())!
    const navBounds = (await nav.boundingBox())!

    console.log(`Quartz Ridge ${width}px wide fallback`, JSON.stringify({
      rows: rows.length,
      buttons: layout,
      readerHeight: viewportBounds.height,
      navHeight: navBounds.height,
      documentWidth: await page.evaluate(() => document.documentElement.scrollWidth),
    }))
    await page.screenshot({ path: `test-results/issue-419/fallback-${width}px-200-percent.png`, fullPage: true })

    expect(rows).toHaveLength(2)
    expect(layout.every(button => button.width >= 44 && button.height >= 44 && button.textFits)).toBe(true)
    expect(viewportBounds.height).toBeGreaterThanOrEqual(640 * 0.75)
    expect(viewportBounds.y + viewportBounds.height).toBe(navBounds.y)
    expect(navBounds.y + navBounds.height).toBe(640)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })

  devTest(`R06 navigation and shared buttons reflow at ${width}px with normal and 200% text`, async ({ page, readerUrl }) => {
    await page.setViewportSize({ width, height: 640 })
    await mockGateway(page)
    await page.goto(readerUrl)

    const nav = primaryNav(page)
    const tabs = nav.getByRole('button')
    await expect(tabs).toHaveText(['Today', 'Library', 'Collections', 'Settings'])
    await expect(tabs.nth(0)).toHaveAttribute('aria-current', 'page')
    const primaryAction = page.getByTestId('today-primary-cta')
    await expect(primaryAction).toBeVisible()
    expect(await primaryAction.evaluate(element => getComputedStyle(element).fontSize)).toBe('13px')

    const defaultLayout = await readTabLayout(page)
    expect(defaultLayout.map(button => button.fontSize)).toEqual(Array(4).fill('16px'))
    expect(defaultLayout.map(button => button.textLines)).toEqual([1, 1, 1, 1])
    expect(new Set(defaultLayout.map(button => button.top)).size).toBe(1)
    expect(defaultLayout.every(button => button.textFits && button.width >= 44 && button.height >= 44)).toBe(true)
    for (let index = 1; index < defaultLayout.length; index += 1) {
      expect(defaultLayout[index].left).toBeGreaterThan(defaultLayout[index - 1].right)
    }
    await expect(nav).toHaveCSS('flex-wrap', 'wrap')
    await expect(nav.locator('svg')).toHaveCount(4)
    for (const icon of await nav.locator('svg').all()) await expect(icon).toBeVisible()
    await page.screenshot({ path: `test-results/issue-355/after-navigation-${width}px-normal.png`, fullPage: true })

    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    expect(await primaryAction.evaluate(element => getComputedStyle(element).fontSize)).toBe('26px')
    const largeTextLayout = await readTabLayout(page)
    expect(largeTextLayout.map(button => button.fontSize)).toEqual(Array(4).fill('32px'))
    expect(largeTextLayout.map(button => button.textLines)).toEqual([1, 1, 1, 1])
    expect(largeTextLayout.every(button => button.textFits && button.width >= 44 && button.height >= 44)).toBe(true)
    const [today, library, collections, settings] = largeTextLayout
    expect(today.top).toBe(library.top)
    expect(collections.top).toBeGreaterThan(library.bottom)
    expect(library.left).toBeGreaterThan(today.right)
    if (width >= 375) {
      expect(collections.top).toBe(settings.top)
      expect(settings.left).toBeGreaterThan(collections.right)
    } else {
      // At 320px “Collections” and “Settings” cannot share one row at 200% text.
      expect(settings.top).toBeGreaterThan(collections.bottom)
    }
    // Decorative tab icons give way to the labels when text is enlarged on a phone.
    expect(await nav.locator('svg').evaluateAll(icons => icons.map(icon => getComputedStyle(icon).display)))
      .toEqual(Array(4).fill('none'))

    const viewport = page.locator('.r06-viewport')
    const readerBounds = (await viewport.boundingBox())!
    const navBounds = (await nav.boundingBox())!
    const viewportHeight = page.viewportSize()!.height
    expect(readerBounds.height).toBeGreaterThanOrEqual(viewportHeight * 0.75)
    expect(readerBounds.y + readerBounds.height).toBe(navBounds.y)
    expect(navBounds.y + navBounds.height).toBe(viewportHeight)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(await viewport.evaluate(element => element.scrollWidth)).toBe(width)
    await page.screenshot({ path: `test-results/issue-355/after-navigation-${width}px-200-percent.png`, fullPage: true })
    await viewport.evaluate(element => { element.scrollTop = 100 })
    await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBe(100)
    expect(await nav.boundingBox()).toEqual(navBounds)

    const labels = ['Today', 'Library', 'Collections', 'Settings']
    await tabs.nth(0).focus()
    for (let index = 0; index < labels.length; index += 1) {
      await expect(tabs.nth(index)).toBeFocused()
      if (index < labels.length - 1) await page.keyboard.press('Tab')
    }
    await tabs.nth(0).focus()
    await page.keyboard.press('Tab')
    await expect(tabs.nth(1)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(tabs.nth(1)).toHaveAttribute('aria-current', 'page')
    for (const label of labels) {
      const destination = nav.getByRole('button', { name: label, exact: true })
      await destination.click()
      await expect(destination).toHaveAttribute('aria-current', 'page')
    }
    if (width === 320) {
      await nav.getByRole('button', { name: 'Collections', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Collections', exact: true })).toBeVisible()
      await page.screenshot({ path: 'test-results/issue-355/incidental-collections-heading-320px-200-percent.png', fullPage: true })
    }
  })

  devTest(`R06 Today discovery actions and gallery stay usable at ${width}px and 200% text`, async ({ page, readerUrl }) => {
    await page.setViewportSize({ width, height: 640 })
    await mockGateway(page)
    await seedDiscoveries(page)
    await page.goto(readerUrl)
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })

    const notice = page.getByTestId('today-card-announcement')
    await expect(notice).toBeVisible()
    await expect(notice.getByRole('heading', { name: '2 New Scripture Cards Earned' })).toBeVisible()
    const viewDiscoveries = notice.getByTestId('today-view-discoveries')
    const dismiss = notice.getByTestId('today-dismiss-announcement')
    expect(await viewDiscoveries.evaluate(element => getComputedStyle(element).fontSize)).toBe('26px')
    expect(await dismiss.evaluate(element => getComputedStyle(element).fontSize)).toBe('26px')
    expect(await viewDiscoveries.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await dismiss.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: `test-results/issue-355/after-announcement-${width}px-200-percent.png`, fullPage: true })
    await viewDiscoveries.focus()
    await expect(viewDiscoveries).toBeFocused()
    await page.keyboard.press('Enter')

    const gallery = page.getByTestId('view-discoveries-gallery')
    await expect(gallery.getByRole('heading', { name: 'Your New Discoveries', level: 1 })).toBeVisible()
    await expect(gallery.locator('.notebook-card')).toHaveCount(2)
    const returnToToday = gallery.getByRole('button', { name: 'Return to Today' })
    const browseNotebook = gallery.getByRole('button', { name: 'Browse Full Field Notebook' })
    expect(await returnToToday.evaluate(element => getComputedStyle(element).fontSize)).toBe('26px')
    expect(await browseNotebook.evaluate(element => getComputedStyle(element).fontSize)).toBe('26px')
    expect(await returnToToday.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await browseNotebook.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: `test-results/issue-355/after-gallery-${width}px-200-percent.png`, fullPage: true })

    const thumbnail = gallery.getByRole('button', { name: /Open Scripture Card: November Reading Card/ })
    await thumbnail.focus()
    await page.keyboard.press('Enter')
    const card = page.getByRole('dialog', { name: fixtures.currentThematicEarnedCard.title })
    await expect(card).toBeVisible()
    const close = card.getByRole('button', { name: 'Close Scripture card', exact: true })
    const share = card.getByRole('button', { name: `Share ${fixtures.currentThematicEarnedCard.title}`, exact: true })
    expect(await close.evaluate(element => getComputedStyle(element).fontSize)).toBe('24px')
    expect(await share.evaluate(element => getComputedStyle(element).fontSize)).toBe('24px')
    expect(await share.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await card.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await expect(thumbnail).toBeFocused()

    await returnToToday.click()
    await expect(page.getByRole('heading', { name: 'Today', exact: true, level: 1 })).toBeFocused()
    await expect(notice).toHaveCount(0)
  })
}

devTest('R06 desktop navigation stays in a sidebar beside the reader', async ({ page, readerUrl }) => {
  await page.setViewportSize({ width: 1024, height: 640 })
  await mockGateway(page)
  await page.goto(readerUrl)

  const nav = primaryNav(page)
  await expect(nav).toHaveCSS('display', 'grid')
  const tabs = nav.getByRole('button')
  await expect(tabs).toHaveText(['Today', 'Library', 'Collections', 'Settings'])
  const navBounds = (await nav.boundingBox())!
  const readerBounds = (await page.locator('.r06-viewport').boundingBox())!
  expect(navBounds.x + navBounds.width).toBe(readerBounds.x)
  expect(navBounds.y).toBe(readerBounds.y)
  expect(navBounds.height).toBe(readerBounds.height)
  const positions = await tabs.evaluateAll(buttons => buttons.map(button => {
    const { left, top, bottom } = button.getBoundingClientRect()
    return { left, top, bottom }
  }))
  expect(new Set(positions.map(button => button.left)).size).toBe(1)
  for (let index = 1; index < positions.length; index += 1) {
    expect(positions[index].top).toBeGreaterThan(positions[index - 1].bottom)
  }
})

test.describe('Quartz Ridge2 canonical artifact', () => {
  const fixtureDir = process.env.R06_QUARTZ_FONT_FIXTURE
  const sourceSha = process.env.R06_QUARTZ_SOURCE_SHA
  const manifestSha = process.env.R06_QUARTZ_MANIFEST_SHA256
  const artifactDist = process.env.R06_G09_ARTIFACT_DIR
  test.skip(![fixtureDir, sourceSha, manifestSha].some(value => value !== undefined),
    'Opt in with a verified artifact and pinned offline fonts. See issue-419/README.md.')

  let bundle: ServedBundle
  let fonts: Awaited<ReturnType<typeof readFontFixtures>>
  test.beforeAll(async () => {
    if (!fixtureDir || !artifactDist || !sourceSha || !manifestSha) {
      throw new Error('Quartz Ridge2 requires R06_QUARTZ_FONT_FIXTURE, R06_G09_ARTIFACT_DIR, R06_QUARTZ_SOURCE_SHA and R06_QUARTZ_MANIFEST_SHA256.')
    }
    const dist = resolve(artifactDist)
    const root = dirname(dist)
    if (dist !== resolve(root, 'dist')) throw new Error('R06_G09_ARTIFACT_DIR must point to the verified artifact’s dist directory.')
    const { manifest } = await verifyArtifact(root, sourceSha, manifestSha)
    fonts = await readFontFixtures(fixtureDir)
    bundle = await serveProductionBundle('r06')
    console.log('Quartz Ridge2 artifact', JSON.stringify({
      sourceSha, manifestSha, artifactSha: manifest.artifactSha256,
      fonts: Object.fromEntries(fonts.map(({ file, hash }) => [file, hash])),
    }))
  })

  test.afterAll(async () => { await bundle?.close() })

  for (const width of [320, 375]) {
    for (const font of ['intended', 'system', 'monospace']) {
      test(`${width}px, ${font} fonts at normal and 200% text`, async ({ page, browserName }, info) => {
        expect(browserName).toBe('chromium')
        await page.setViewportSize({ width, height: 640 })
        await page.route(requestUrl => requestUrl.origin !== new URL(bundle.url).origin, route => route.abort())
        await mockGateway(page)
        if (font === 'intended') await routeIntendedFonts(page, fonts)
        await page.goto(bundle.url)

        const nav = primaryNav(page)
        const tabs = nav.getByRole('button')
        const labels = ['Today', 'Library', 'Collections', 'Settings']
        await expect(tabs).toHaveText(labels)
        for (const [index, label] of labels.entries()) {
          await expect(tabs.nth(index)).toHaveAccessibleName(label)
        }
        await expect(tabs.first()).toHaveAttribute('aria-current', 'page')
        const cta = page.getByTestId('today-primary-cta')
        await expect(cta).toBeVisible()
        if (font === 'monospace') {
          await nav.evaluate(element => {
            // Chromium gives generic monospace a smaller default size. Keep the same root-relative size.
            element.style.fontFamily = 'monospace'
            element.style.fontSize = '1rem'
          })
          await expect(tabs.first()).toHaveCSS('font-family', 'monospace')
        }

        if (font === 'intended') {
          await expect(page.locator('#google-fonts')).toHaveAttribute('media', 'all')
          const weights = await inspectIntendedWeights(page)
          await info.attach('browser font weight evidence', { body: JSON.stringify(weights, null, 2), contentType: 'application/json' })
          for (const { family, weight, effectiveWeight, faces, platformFonts } of weights) {
            expect(effectiveWeight).toBe(String(weight))
            expect(faces).toEqual([{ family, weight: family === 'Lora' ? '400 600' : String(weight), status: 'loaded' }])
            const postScriptName = family === 'Lora' ? 'Lora-Regular' : `Poppins-${({ 400: 'Regular', 500: 'Medium', 600: 'SemiBold' })[weight]}`
            expect(platformFonts).toEqual([expect.objectContaining({
              familyName: family === 'Lora' ? 'Lora' : expect.stringMatching(/^Poppins(?: Medium| SemiBold)?$/),
              postScriptName, isCustomFont: true,
            })])
          }
        }

        const viewport = page.locator('.r06-viewport')
        for (const scale of [100, 200]) {
          if (scale === 200) await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
          const layout = await readTabLayout(page)
          const navFonts = await inspectFonts(page, '.r06-primary-nav button')
          expect(navFonts).toHaveLength(labels.length)
          for (const [index, renderedFonts] of navFonts.entries()) {
            expect(renderedFonts).toHaveLength(1)
            if (font === 'intended') {
              expect(renderedFonts[0]).toMatchObject({
                familyName: expect.stringMatching(/^Poppins(?: SemiBold)?$/), isCustomFont: true,
                postScriptName: index === 0 ? 'Poppins-SemiBold' : 'Poppins-Regular',
              })
            } else {
              expect(renderedFonts[0].isCustomFont).toBe(false)
            }
          }
          const reader = (await viewport.boundingBox())!
          const bar = (await nav.boundingBox())!
          const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth)
          const readerWidth = await viewport.evaluate(element => element.scrollWidth)
          const measurement = { width, font, scale, layout, reader, bar, documentWidth, readerWidth, navFonts }
          await info.attach(`${scale}% geometry and rendered fonts`, {
            body: JSON.stringify(measurement, null, 2), contentType: 'application/json',
          })
          await info.attach(`${scale}% navigation`, { body: await page.screenshot(), contentType: 'image/png' })

          expect.soft(layout.map(button => button.fontSize)).toEqual(Array(4).fill(scale === 200 ? '32px' : '16px'))
          expect.soft(layout.map(button => button.fontWeight)).toEqual(['600', '400', '400', '400'])
          expect.soft(layout.every(button => button.textFits && button.textLines === 1 && button.width >= 44 && button.height >= 44)).toBe(true)
          const rows = [...Map.groupBy(layout, button => button.top).values()]
          expect.soft(rows.map(row => row.length), `${width}px ${font} at ${scale}%: tabs per row`)
            .toEqual(scale === 200 ? [2, 2] : [4])
          for (const [index, row] of rows.entries()) {
            for (let column = 1; column < row.length; column += 1) {
              expect.soft(row[column].left).toBeGreaterThan(row[column - 1].right)
            }
            if (index > 0) {
              expect.soft(row[0].top).toBeGreaterThan(Math.max(...rows[index - 1].map(button => button.bottom)))
            }
          }
          expect.soft(reader.height).toBeGreaterThanOrEqual(640 * 0.75)
          expect.soft(reader.y + reader.height).toBe(bar.y)
          expect.soft(bar.y + bar.height).toBe(640)
          expect.soft(documentWidth).toBe(width)
          expect.soft(readerWidth).toBe(width)
        }

        const bar = await nav.boundingBox()
        await cta.focus()
        await viewport.evaluate(element => { element.scrollTop = 100 })
        const scrollTop = () => viewport.evaluate(element => element.scrollTop)
        await expect.poll(scrollTop).toBe(100)
        expect(await nav.boundingBox()).toEqual(bar)

        await tabs.first().focus()
        for (let index = 1; index < labels.length; index += 1) {
          await page.keyboard.press('Tab')
          await expect(tabs.nth(index)).toBeFocused()
          await expect(tabs.nth(index)).toHaveCSS('outline-style', 'solid')
          await expect(tabs.nth(index)).toHaveCSS('outline-width', '2px')
          await expect(tabs.nth(index)).toHaveCSS('outline-offset', '-2px')
        }
        await info.attach('200% keyboard focus', { body: await page.screenshot(), contentType: 'image/png' })

        await page.keyboard.press('Enter')
        await expect(tabs.last()).toHaveAttribute('aria-current', 'page')
        await expect(page.getByRole('heading', { name: 'Settings', exact: true, level: 1 })).toBeVisible()
        for (const index of [1, 2, 0]) {
          await tabs.nth(index).click()
          await expect(tabs.nth(index)).toHaveAttribute('aria-current', 'page')
          await expect(page.getByRole('heading', { name: labels[index], exact: true, level: 1 })).toBeVisible()
        }
        // Choosing Today opens its landing at the top; Back restores the earlier position.
        await expect.poll(scrollTop).toBe(0)
        await page.goBack()
        await page.goBack()
        await page.goBack()
        await page.goBack()
        await expect(tabs.first()).toHaveAttribute('aria-current', 'page')
        await expect(cta).toBeFocused()
        await expect.poll(scrollTop).toBe(100)
        expect(await nav.boundingBox()).toEqual(bar)
      })
    }
  }
})
