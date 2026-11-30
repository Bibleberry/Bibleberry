import { expect, test, type Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import {
  buildReaderProfileStorageValue,
  currentThematicAwardId,
  currentThematicEarnedCard,
  currentMonthMultiScreenSlug,
  documentId,
  monthId,
  monthIntroKey,
  monthTitle,
  participationKey,
  readerProfileKey,
  RESTRICTED_MANUSCRIPT_SENTINEL,
  teachingSlug,
  todayDocumentId,
  todaySlug,
} from '../readerShell/fixtures/m1aGatewayFixtures.ts'
import { SyntheticGateway, unauthorizedSlug } from '../readerShell/g09-connected/g09Gateway.ts'

let server: ViteDevServer
let url: string
const link = (slug: string) => `https://reader.example.test/challenge/${slug}`
const button = (page: Page, name: string | RegExp) => page.getByRole('button', {
  name, exact: typeof name === 'string',
})
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const position = (page: Page) => page.getByRole('progressbar', { name: 'Challenge screen position' })

test.beforeAll(async () => {
  server = await createServer({
    cacheDir: 'node_modules/.vite/r06-native-back-test',
    plugins: [{
      name: 'r06-native-back-test-entry',
      configureServer(vite) {
        vite.middlewares.use((request, _response, next) => {
          if (request.url === '/') request.url = '/tests/nativeBack/index.html'
          next()
        })
      },
    }],
    define: {
      'import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_GATEWAY_ORIGIN': JSON.stringify(''),
    },
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'silent',
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Native Back harness failed to bind')
  url = `http://127.0.0.1:${address.port}/`
})

test.afterAll(async () => { await server?.close() })

test.beforeEach(async ({ page }) => {
  await new SyntheticGateway().install(page)
  await page.clock.setFixedTime(new Date('2026-11-15T12:00:00Z'))
})

async function open(page: Page, { firstUse = false, web = false } = {}) {
  await page.addInitScript(({ key, value, web }) => {
    if (window !== window.top || !/^https?:$/.test(location.protocol)) return
    if (value && !localStorage.getItem(key)) localStorage.setItem(key, value)
    if (web) window.amberBack = { platform: 'web' }
  }, { key: readerProfileKey, value: firstUse ? null : buildReaderProfileStorageValue(), web })
  await page.goto(url)
  if (!web) await page.waitForFunction(() => Boolean(window.amberBack?.emitBack))
}

async function press(page: Page, count = 1) {
  await page.evaluate(count => {
    for (let index = 0; index < count; index++) {
      window.amberBack!.emitBack!({ canGoBack: index > 0 })
    }
  }, count)
}

async function traversals(page: Page) {
  return page.evaluate(() => window.amberBack!.traversals ?? 0)
}

async function selectTab(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name, exact: true }).click()
}

async function openHistoricalMonth(page: Page) {
  await selectTab(page, 'Library')
  await button(page, 'Browse All Months').click()
  await button(page, /Open October 2026/).click()
  await expect(heading(page, 'Test month overview')).toBeVisible()
}

async function beginMonth(page: Page) {
  await button(page, 'Continue').click()
  await button(page, 'Begin the Month').click()
  await expect(heading(page, monthTitle)).toBeVisible()
}

test('browser stays inert and Android root Back leaves prior browser history untouched', async ({ page }) => {
  await open(page, { web: true })
  await expect(heading(page, 'Today')).toBeVisible()
  const browserState = await page.evaluate(() => {
    document.dispatchEvent(new Event('backbutton'))
    return { registrations: window.amberBack!.registrations, history: history.state, navigations: window.amberBack!.traversals }
  })
  expect(browserState).toMatchObject({ registrations: 0, navigations: 0 })
  expect(browserState.history.r06Navigation).toBeTruthy()

  await page.addInitScript(() => { window.amberBack = {} })
  await page.reload()
  await page.waitForFunction(() => Boolean(window.amberBack?.emitBack))
  await selectTab(page, 'More')
  const root = page.url()
  await press(page, 2)
  await expect(page).toHaveURL(root)
  await expect(heading(page, 'More')).toBeVisible()
  expect(await traversals(page)).toBe(0)
})

test('native Back uses trusted Challenge Exit and restores Month focus, scroll, and unfinished progress', async ({ page }) => {
  await open(page)
  await openHistoricalMonth(page)
  await beginMonth(page)
  const challenge = button(page, /Test Challenge 25/)
  await challenge.scrollIntoViewIfNeeded()
  await challenge.focus()
  const viewport = page.locator('.r06-viewport')
  const savedScroll = await viewport.evaluate(element => element.scrollTop)
  expect(savedScroll).toBeGreaterThan(400)
  await challenge.press('Enter')
  await button(page, 'Next').click()
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
  await press(page, 2)
  await expect(page).toHaveURL(new RegExp(`#/month/${monthId}$`))
  await expect(challenge).toBeFocused()
  await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBe(savedScroll)
  expect(await traversals(page)).toBe(1)
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.data, participationKey))
    .toMatchObject({
      completedChallenges: {},
      earnedAwards: {},
      inProgressChallenges: { [`cms:${documentId}`]: { screenId: 'step-2' } },
    })
  await challenge.press('Enter')
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
  await page.reload()
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
})

test('same-turn and later duplicate Back do not traverse twice while the first POP is pending', async ({ page }) => {
  await open(page)
  await selectTab(page, 'Library')
  const browse = button(page, 'Browse All Months')
  await browse.click()
  await expect(heading(page, 'Historical Library')).toBeVisible()

  // Hold the real traversal at the history port. The second delivery occurs in
  // a separate task after the bridge's same-turn guard has already cleared.
  await page.evaluate(() => { window.amberBack!.deferBack = true })
  await press(page, 2)
  await press(page)
  expect(await traversals(page)).toBe(1)
  await expect(heading(page, 'Historical Library')).toBeVisible()
  await page.evaluate(() => window.amberBack!.releaseBack!())
  await expect(browse).toBeFocused()
  expect(await traversals(page)).toBe(1)
  await press(page)
  expect(await traversals(page)).toBe(1)
})

test('Month Introduction and replay use their existing dismissal without saving onboarding', async ({ page }) => {
  await open(page)
  await openHistoricalMonth(page)
  await expect(button(page, 'Return to previous screen')).toBeVisible()
  await press(page)
  await expect(heading(page, 'Historical Library')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), monthIntroKey)).toBeNull()
  expect(await traversals(page)).toBe(1)

  await openHistoricalMonth(page)
  await beginMonth(page)
  const monthUrl = page.url()
  const monthIntroBefore = await page.evaluate(key => localStorage.getItem(key), monthIntroKey)
  await button(page, 'Read Monthly Introduction').click()
  await expect(button(page, 'Close introduction')).toBeVisible()
  await press(page, 2)
  await expect(heading(page, monthTitle)).toBeVisible()
  await expect(page).toHaveURL(monthUrl)
  expect(await traversals(page)).toBe(1)
  expect(await page.evaluate(key => localStorage.getItem(key), monthIntroKey)).toEqual(monthIntroBefore)

  await selectTab(page, 'More')
  const profile = await page.evaluate(key => localStorage.getItem(key), readerProfileKey)
  await button(page, 'Review Introduction').click()
  await expect(button(page, 'Skip replay and return to More')).toBeVisible()
  await press(page)
  await expect(heading(page, 'More')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), readerProfileKey)).toEqual(profile)
})

test('first-use Back leaves the pending guidance and profile alone', async ({ page }) => {
  await page.addInitScript(() => { window.amberBack = { deferLaunch: true } })
  await open(page, { firstUse: true })
  await page.waitForFunction(() => Boolean(window.amberBack?.releaseLaunch))
  await press(page)
  await expect(page.getByText('Opening Bibleberry…')).toBeVisible()
  expect(await traversals(page)).toBe(0)
  await page.evaluate(() => window.amberBack!.releaseLaunch!())
  await expect(page.getByTestId('onboarding-step-heading')).toBeVisible()
  const profile = await page.evaluate(key => localStorage.getItem(key), readerProfileKey)
  await press(page)
  await expect(page.getByTestId('onboarding-step-heading')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), readerProfileKey)).toEqual(profile)
  expect(await traversals(page)).toBe(0)
})

test('pending warm ingress blocks Back and rejected or external Challenges never inherit a return', async ({ page }) => {
  const requestStarted = Promise.withResolvers<void>()
  const releaseRequest = Promise.withResolvers<void>()
  await page.route(`**/api/challenges/${unauthorizedSlug}`, async route => {
    requestStarted.resolve()
    await releaseRequest.promise
    await route.fallback()
  })
  await open(page)
  await selectTab(page, 'Library')
  await button(page, 'Browse All Months').click()
  await expect(heading(page, 'Historical Library')).toBeVisible()
  try {
    await page.evaluate(raw => window.amberBack!.emitUrl!(raw), `${link(unauthorizedSlug)}?origin=month&yearMonth=${monthId}`)
    await requestStarted.promise
    await press(page, 2)
    await expect(heading(page, 'Historical Library')).toBeVisible()
    expect(await traversals(page)).toBe(0)
  } finally {
    releaseRequest.resolve()
  }
  await expect(heading(page, 'Challenge unavailable')).toBeVisible()
  await press(page)
  await expect(heading(page, 'Challenge unavailable')).toBeVisible()
  await expect(position(page)).toHaveCount(0)
  await expect(page.getByText(RESTRICTED_MANUSCRIPT_SENTINEL)).toHaveCount(0)
  await button(page, 'Return to Today').click()

  await page.evaluate(raw => window.amberBack!.emitUrl!(raw), `${link(todaySlug)}?origin=month&yearMonth=${monthId}`)
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
  await press(page, 2)
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
  expect(await traversals(page)).toBe(0)
  await button(page, 'Exit').click()
  await expect(heading(page, 'Today')).toBeVisible()
})

test('an earned Scripture Card closes in place and restores the opener before nested Back', async ({ page }) => {
  await open(page)
  await page.getByTestId('today-primary-cta').click()
  await button(page, 'Next').click()
  await button(page, 'Finish').click()
  await expect(heading(page, 'Today')).toBeVisible()
  await expect.poll(() => page.evaluate(key => Object.keys(
    JSON.parse(localStorage.getItem(key) ?? 'null')?.data?.earnedAwards ?? {},
  ), participationKey)).toEqual([currentThematicAwardId])

  await selectTab(page, 'Collections')
  await button(page, 'Field Notebook').click()
  await button(page, 'All Earned Cards').click()
  const opener = button(page, new RegExp(`^Open Scripture Card: ${currentThematicEarnedCard.title},`))
  await opener.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Close Scripture card' })).toBeVisible()
  const currentUrl = page.url()
  const before = await traversals(page)
  await press(page, 2)
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
  await expect(page).toHaveURL(currentUrl)
  expect(await traversals(page)).toBe(before)
  await press(page)
  await expect(heading(page, 'Collections')).toBeVisible()
  expect(await traversals(page)).toBe(before + 1)
})

test('same-turn ingress recovery wins before a queued Back can traverse', async ({ page }) => {
  await open(page)
  await selectTab(page, 'Library')
  await button(page, 'Browse All Months').click()
  await expect(heading(page, 'Historical Library')).toBeVisible()
  await page.evaluate(() => {
    window.amberBack!.emitBack!({ canGoBack: true })
    window.amberBack!.emitUrl!('invalid warm URL')
  })
  await expect(heading(page, 'Challenge unavailable')).toBeVisible()
  expect(await traversals(page)).toBe(0)
})

test('newer invalid ingress survives the actual POP from an already-issued Back', async ({ page }) => {
  await open(page)
  await selectTab(page, 'Library')
  const libraryUrl = page.url()
  await button(page, 'Browse All Months').click()
  await expect(heading(page, 'Historical Library')).toBeVisible()

  await page.evaluate(() => { window.amberBack!.deferBack = true })
  await press(page)
  await page.waitForFunction(() => Boolean(window.amberBack?.releaseBack))
  await page.evaluate(() => window.amberBack!.emitUrl!('invalid warm URL'))
  await expect(heading(page, 'Challenge unavailable')).toBeVisible()
  const recoveryUrl = page.url()

  const poppedUrl = await page.evaluate(() => new Promise<string>(resolve => {
    window.addEventListener('popstate', () => resolve(location.href), { once: true })
    window.amberBack!.releaseBack!()
  }))
  expect(poppedUrl).toBe(libraryUrl)
  await expect(page).toHaveURL(recoveryUrl)
  await expect(heading(page, 'Challenge unavailable')).toBeVisible()

  await page.goBack()
  await expect(page).toHaveURL(libraryUrl)
  await expect(button(page, 'Browse All Months')).toBeFocused()
  await page.goForward()
  await expect(page).toHaveURL(recoveryUrl)
  await expect(heading(page, 'Challenge unavailable')).toBeVisible()
  await page.reload()
  await expect(heading(page, 'Challenge unavailable')).toBeVisible()
})

for (const returnAction of ['Exit', 'Finish'] as const) {
  test(`authorized ingress keeps its external return during stale Back repair and ${returnAction}`, async ({ page }) => {
    await open(page)
    await selectTab(page, 'Library')
    const libraryUrl = page.url()
    const browse = button(page, 'Browse All Months')
    await browse.click()
    await expect(heading(page, 'Historical Library')).toBeVisible()
    const browseUrl = page.url()
    const opener = button(page, /Open October 2026/)
    await opener.focus()

    await page.evaluate(() => {
      window.amberBack!.deferBack = true
      window.amberBack!.deferRepair = true
    })
    await press(page)
    await page.waitForFunction(() => Boolean(window.amberBack?.releaseBack))
    const raw = `${link(todaySlug)}?origin=month&yearMonth=${monthId}`
    await page.evaluate(url => {
      window.amberBack!.emitUrl!(url)
      window.amberBack!.emitUrl!(url)
    }, raw)
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    await expect(page).toHaveURL(new RegExp(`#/challenge/${todaySlug}$`))
    await button(page, 'Next').click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
    await press(page, 2)
    expect(await traversals(page)).toBe(1)

    if (returnAction === 'Exit') {
      await button(page, 'Exit').click()
      await expect(heading(page, 'Today')).toBeVisible()
    }
    await page.evaluate(() => window.amberBack!.releaseBack!())
    await page.waitForFunction(() => Boolean(window.amberBack?.releaseRepair))
    await expect(page).toHaveURL(browseUrl)
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate', { state: history.state })))
    if (returnAction === 'Finish') {
      await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
      await button(page, 'Finish').click()
      await expect.poll(() => page.evaluate(key => Object.keys(
        JSON.parse(localStorage.getItem(key) ?? 'null')?.data?.earnedAwards ?? {},
      ), participationKey)).toEqual([currentThematicAwardId])
    }
    await page.evaluate(() => window.amberBack!.releaseRepair!())
    await expect(page).toHaveURL(/#\/$/)
    await expect(heading(page, 'Today')).toBeVisible()
    const participation = () => page.evaluate(key => localStorage.getItem(key), participationKey)
    const challengeId = `cms:${todayDocumentId}`
    if (returnAction === 'Exit') {
      await expect.poll(async () => JSON.parse((await participation()) ?? 'null')?.data).toMatchObject({
        completedChallenges: {},
        inProgressChallenges: { [challengeId]: { screenId: 'nov-step-2' } },
      })
    } else {
      const { completedChallenges, inProgressChallenges } = JSON.parse((await participation())!).data
      expect(Object.keys(completedChallenges)).toEqual([challengeId])
      expect(inProgressChallenges[challengeId]).toBeUndefined()
    }
    const savedParticipation = await participation()

    await page.goBack()
    await expect(page).toHaveURL(browseUrl)
    await expect(opener).toBeFocused()
    await page.goBack()
    await expect(page).toHaveURL(libraryUrl)
    await expect(browse).toBeFocused()
    await page.goForward()
    await expect(page).toHaveURL(browseUrl)
    await page.goForward()
    await expect(page).toHaveURL(/#\/$/)
    await expect(heading(page, 'Today')).toBeVisible()
    await page.reload()
    await expect(heading(page, 'Today')).toBeVisible()
    expect(await participation()).toEqual(savedParticipation)
  })
}

for (const newerIngress of ['pending Challenge', 'verified Challenge', 'invalid URL'] as const) {
  test(`during Back repair, a queued Challenge is superseded by a newer ${newerIngress}`, async ({ page }) => {
    // The initial authorized link loads the mapper before these requests. Let
    // the browser drain the authorization microtasks after each JSON body.
    await page.addInitScript(() => {
      const readJson = Response.prototype.json
      Response.prototype.json = async function () {
        const result = await readJson.call(this)
        const path = new URL(this.url, location.href).pathname
        if (path.startsWith('/api/challenges/')) {
          setTimeout(() => document.dispatchEvent(new Event(`test:read:${path}`)), 0)
        }
        return result
      }
    })
    const requestStarted = Promise.withResolvers<void>()
    const releaseRequest = Promise.withResolvers<void>()
    if (newerIngress === 'pending Challenge') {
      await page.route(`**/api/challenges/${currentMonthMultiScreenSlug}`, async route => {
        requestStarted.resolve()
        await releaseRequest.promise
        await route.fallback()
      })
    }
    const emit = (raw: string) => page.evaluate(value => window.amberBack!.emitUrl!(value), raw)
    const verify = (slug: string) => page.evaluate(({ slug, raw }) => new Promise<void>(resolve => {
      document.addEventListener(`test:read:/api/challenges/${slug}`, () => resolve(), { once: true })
      window.amberBack!.emitUrl!(raw)
    }), { slug, raw: link(slug) })
    const release = () => page.evaluate(() => window.amberBack!.releaseRepair!())
    const historyLength = () => page.evaluate(() => history.length)

    await open(page)
    await selectTab(page, 'Library')
    await button(page, 'Browse All Months').click()
    await expect(heading(page, 'Historical Library')).toBeVisible()
    const browseUrl = page.url()
    await page.evaluate(() => {
      window.amberBack!.deferBack = true
      window.amberBack!.deferRepair = true
    })
    await press(page)
    await page.waitForFunction(() => Boolean(window.amberBack?.releaseBack))
    await emit(link(teachingSlug))
    await expect(position(page)).toBeVisible()
    const initialUrl = page.url()
    const initialLength = await historyLength()
    await page.evaluate(() => window.amberBack!.releaseBack!())
    await page.waitForFunction(() => Boolean(window.amberBack?.releaseRepair))
    await expect(page).toHaveURL(browseUrl)

    try {
      await verify(todaySlug)
      // A duplicate must leave the accepted request's ownership intact.
      await emit(link(todaySlug))
      await expect(page).toHaveURL(browseUrl)

      if (newerIngress === 'pending Challenge') {
        await emit(link(currentMonthMultiScreenSlug))
        await requestStarted.promise
        await emit(link(currentMonthMultiScreenSlug))
        await release()
        await expect(page).toHaveURL(initialUrl)
        expect(await historyLength()).toBe(initialLength)
        releaseRequest.resolve()
      } else if (newerIngress === 'verified Challenge') {
        await verify(currentMonthMultiScreenSlug)
        await emit(link(currentMonthMultiScreenSlug))
        await release()
      } else {
        await emit('invalid warm URL')
        await emit('invalid warm URL')
        await release()
      }

      if (newerIngress === 'invalid URL') {
        await expect(heading(page, 'Challenge unavailable')).toBeVisible()
        expect(await historyLength()).toBe(initialLength)
        await page.goBack()
        await expect(page).toHaveURL(browseUrl)
        await page.goForward()
        await expect(heading(page, 'Challenge unavailable')).toBeVisible()
      } else {
        await expect(page).toHaveURL(new RegExp(`#/challenge/${currentMonthMultiScreenSlug}$`))
        await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 3')
        expect(await historyLength()).toBe(initialLength + 1)
        await page.goBack()
        await expect(page).toHaveURL(initialUrl)
        await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
        await page.goForward()
        await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 3')
      }
    } finally {
      releaseRequest.resolve()
    }
  })
}
