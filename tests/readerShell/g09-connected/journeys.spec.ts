import { readFile } from 'node:fs/promises'
import type { BrowserContext, Page } from '@playwright/test'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
  SYNTHETIC_CARD_SVG,
  awardId,
  currentMonthId,
  currentMonthMultiScreenDocumentId,
  currentMonthTitle,
  currentThematicAwardId,
  currentThematicEarnedCard,
  documentId,
  monthId,
  monthIntroKey,
  monthTitle,
  navigationKey,
  participationKey,
  readerProfileKey,
  shelfKey,
  todayChallenge,
  todayDocumentId,
} from '../fixtures/m1aGatewayFixtures.ts'
import {
  RESTRICTED_MANUSCRIPT_SENTINEL,
  SyntheticGateway,
  decemberChallenge,
  unauthorizedSlug,
  unreleasedFutureSlug,
  withdrawnSlug,
} from './g09Gateway.ts'
import { serveProductionBundle, type ServedBundle } from './productionBundle.ts'

/**
 * Saffron Pavilion (Issue #328 / WP-09b): connected G09 J1–J7 acceptance on one production bundle.
 *
 * The other R06 specs prove each journey in isolation on the Vite dev server, usually from
 * seeded storage. This spec proves the merged implementations **work together**: one guest
 * browser profile starts empty and carries its own state through J1 → J7 and a monthly
 * rollover, on a production build with the staging release profile's flags. Gateway responses
 * are synthetic and gateway-shaped (see `g09Gateway.ts`); they are not Sanity or Cloudflare evidence.
 */

// Each test owns a fresh browser profile; only the built bundles are shared. A failure never skips later evidence.
test.describe.configure({ timeout: 240_000 })

let r06: ServedBundle
let legacy: ServedBundle

test.beforeAll(async () => {
  test.setTimeout(300_000)
  ;[r06, legacy] = await Promise.all([serveProductionBundle('r06'), serveProductionBundle('legacy')])
  console.log(`G09 R06 source: ${r06.source}; legacy source: ${legacy.source}`)
})

test.afterAll(async () => {
  await Promise.all([r06?.close(), legacy?.close()])
})

// ---------- shared helpers ----------

const nav = (page: Page) => page.getByRole('navigation', { name: 'Primary navigation' })
const tab = (page: Page, name: string) => nav(page).getByRole('button', { name, exact: true }).click()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const position = (page: Page) => page.getByRole('progressbar', { name: 'Challenge screen position' })
const todayHeading = (page: Page) => page.getByRole('heading', { name: 'Today', exact: true, level: 1 })
const announcement = (page: Page) => page.getByTestId('today-card-announcement')

interface StoredState {
  readonly participation: string | null
  readonly shelf: string | null
  readonly profile: string | null
  readonly monthIntro: string | null
}

async function storage(page: Page): Promise<StoredState> {
  return page.evaluate(
    keys => ({
      participation: localStorage.getItem(keys.participation),
      shelf: localStorage.getItem(keys.shelf),
      profile: localStorage.getItem(keys.profile),
      monthIntro: localStorage.getItem(keys.monthIntro),
    }),
    { participation: participationKey, shelf: shelfKey, profile: readerProfileKey, monthIntro: monthIntroKey },
  )
}

async function participation(page: Page) {
  const raw = (await storage(page)).participation
  return raw ? JSON.parse(raw).data : undefined
}

async function profile(page: Page) {
  const raw = (await storage(page)).profile
  return raw ? JSON.parse(raw).profile : undefined
}

/** The retired Shelf store must never be written by the R06 reader. */
async function shelf(page: Page) {
  return (await storage(page)).shelf
}

/** Fails the test on any uncaught page error or console error from the production bundle. */
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => {
    // Resource-load failures are checked through the gateway call log, where expected 404s are explicit.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      errors.push(`console: ${message.text()}`)
    }
  })
  return errors
}

async function startProfile(context: BrowserContext, gateway: SyntheticGateway) {
  await context.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'))
  await gateway.install(context)
}

// ---------- the continuous journey ----------

test('G09 J1→J7 continuous guest journey on one production R06 bundle, with Nov→Dec rollover and zero data loss', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  await startProfile(context, gateway)
  const errors = watchErrors(page)
  const artRequests: string[] = []
  page.on('request', request => {
    if (request.url().startsWith('https://cdn.sanity.io/')) artRequests.push(request.url())
  })
  await page.setViewportSize({ width: 375, height: 700 })

  await test.step('J1 ordinary first launch: Introduction → Guided Tutorial → Today', async () => {
    await page.goto(r06.url)
    await expect(page.getByTestId('onboarding-step-heading')).toBeVisible()
    await expect(nav(page)).toBeHidden()
    expect(await participation(page)).toBeUndefined()

    await page.getByTestId('onboarding-continue-button').click()
    await page.getByTestId('onboarding-continue-button').click()
    await page.getByTestId('onboarding-finish-button').click()

    const tutorial = page.getByTestId('guided-app-tutorial')
    await expect(tutorial).toHaveAttribute('data-tutorial-mode', 'first-use')
    for (const label of ['Today', 'Library', 'Collections', 'Settings']) {
      await expect(page.getByTestId('tutorial-step-heading')).toHaveText(label)
      await expect(page.getByTestId('tutorial-step-heading')).toBeFocused()
      await expect(nav(page).getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-current', 'page')
      if (label !== 'Settings') await page.getByTestId('tutorial-next-button').click()
    }
    await page.getByTestId('tutorial-finish-button').click()
    await expect(tutorial).toHaveCount(0)
    await expect(page.getByTestId('today-primary-cta')).toHaveText('Open Today’s Reading')
    expect(await profile(page)).toMatchObject({ introStatus: 'completed', tutorialStatus: 'completed' })
    // The interface tour awards nothing and writes no reading data.
    expect(await participation(page)).toBeUndefined()
  })

  await test.step('J1 Today → Challenge: Exit keeps position, reload restores it, explicit Finish completes once', async () => {
    await expect(page.getByRole('heading', { name: todayChallenge.title })).toBeVisible()
    await page.getByTestId('today-primary-cta').click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    await expect(nav(page)).toBeHidden()
    await button(page, 'Next').click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
    await button(page, 'Exit').click()
    await expect(todayHeading(page)).toBeVisible()
    await expect(page.getByTestId('today-primary-status')).toHaveText('In Progress')
    expect((await participation(page)).completedChallenges).toEqual({})

    await page.reload()
    await expect(page.getByTestId('today-primary-cta')).toHaveText('Resume Today’s Reading')
    await page.getByTestId('today-primary-cta').click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
    await button(page, 'Start from Beginning').click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    expect((await participation(page)).completedChallenges).toEqual({})
    await button(page, 'Next').click()
    await button(page, 'Finish').click()
    await expect(todayHeading(page)).toBeVisible()
    await expect(page.getByTestId('today-primary-status')).toHaveText('Completed')
    await expect.poll(async () => Object.keys((await participation(page)).earnedAwards ?? {})).toEqual([
      currentThematicAwardId,
    ])
    expect(Object.keys((await participation(page)).completedChallenges)).toEqual([`cms:${todayDocumentId}`])
    // The earned Card is announced on Today only, subordinate to today's teaching.
    await expect(announcement(page)).toHaveCount(1)
  })

  const viewport = page.locator('.r06-viewport')
  const monthHeading = page.getByRole('heading', { name: currentMonthTitle, exact: true })

  await test.step('J3 first intentional Month entry: one-time Introduction + Welcome, agenda, Finish returns to same Month and scroll', async () => {
    await page.getByTestId('today-current-month-link').click()
    await expect(page).toHaveURL(new RegExp(`#/month/${currentMonthId}$`))
    await expect(page.getByRole('heading', { name: 'Test month overview' })).toBeVisible()
    await expect(nav(page)).toBeHidden()
    await button(page, 'Continue').click()
    await button(page, 'Begin the Month').click()
    await expect(monthHeading).toBeVisible()
    await expect(nav(page)).toBeVisible()
    // A fresh Month entry starts at the top, with Monthly Discoveries above the weekly list (#534).
    await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBe(0)
    await expect(page.getByRole('heading', { name: /^Week 3 ·/ })).not.toBeFocused()
    expect(await page.getByRole('region', { name: 'Monthly Discoveries' }).evaluate(region =>
      Boolean(region.compareDocumentPosition(document.querySelector('[data-month-agenda]')!) & Node.DOCUMENT_POSITION_FOLLOWING),
    )).toBe(true)
    // Today's Finish already counts; the Month progress updated silently.
    await expect(page.getByLabel('Monthly completion progress')).toContainText('1 of 30')
    await expect(page.getByRole('progressbar', { name: 'November reading progress' })).toHaveAttribute('aria-valuetext', '1 of 1')
    await expect(page.getByRole('button', { name: /Upcoming November Challenge 16/ })).toHaveCount(0)
    await expect(announcement(page)).toHaveCount(0)

    const day14 = page.getByRole('button', { name: /November Challenge 14/ })
    await day14.scrollIntoViewIfNeeded()
    await day14.focus()
    const scrollTop = await viewport.evaluate(element => element.scrollTop)
    await day14.press('Enter')
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 3')
    await button(page, 'Next').click()
    await button(page, 'Next').click()
    await button(page, 'Finish').click()
    await expect(monthHeading).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Test month overview' })).toHaveCount(0)
    await expect(day14).toBeFocused()
    await expect(day14).toHaveAccessibleName(/Completed/)
    await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBe(scrollTop)
    await expect(page.getByLabel('Monthly completion progress')).toContainText('2 of 30')
    // No new award: the thematic Card was already earned, so Finish must not duplicate it.
    expect(Object.keys((await participation(page)).earnedAwards)).toEqual([currentThematicAwardId])
    await expect(announcement(page)).toHaveCount(0)
  })

  await test.step('J3 later Month entry skips the Introduction; Read Monthly Introduction replays without data change', async () => {
    await tab(page, 'Today')
    await tab(page, 'Today')
    await expect(page.getByTestId('r06-today-landing')).toBeVisible()
    const before = await storage(page)
    await page.getByTestId('today-current-month-link').click()
    await expect(monthHeading).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Test month overview' })).toHaveCount(0)
    const replay = button(page, 'Read Monthly Introduction')
    await replay.focus()
    await replay.press('Enter')
    await expect(page.getByRole('heading', { name: 'Test month overview' })).toBeVisible()
    await button(page, 'Close introduction').click()
    await expect(replay).toBeFocused()
    expect(await storage(page)).toEqual(before)
  })

  await test.step('J5 Library: Foundations and Resources destinations and newest-first past months', async () => {
    await tab(page, 'Library')
    await expect(page.getByRole('heading', { name: 'Library', exact: true, level: 1 })).toBeVisible()
    await expect(page.getByRole('main').getByText(/Shelf|Browse All Months|Past Studies|Explore Library/)).toHaveCount(0)
    await expect(page.getByRole('searchbox')).toHaveCount(0)
    await page.getByTestId('library-destination-foundations').click()
    const foundations = page.getByTestId('foundations-screen')
    await expect(foundations.getByRole('heading', { name: 'Foundations', level: 1 })).toBeVisible()
    // Owner-bounded (Bronze Galleon #319): truthful empty state, no fabricated resources or resume.
    await expect(foundations.getByRole('button')).toHaveCount(1)
    await expect(foundations.getByText(/Resume Reading|Begin with the First Reading/i)).toHaveCount(0)
    await page.getByTestId('foundations-back').click()
    await expect(page.getByTestId('library-destination-foundations')).toBeFocused()
    await page.getByTestId('library-destination-resources').click()
    await expect(page.getByTestId('resources-screen').getByRole('heading', { name: 'Resources', level: 1 })).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('library-destination-resources')).toBeFocused()

    const progressBefore = await participation(page)
    await expect(page.locator('.library-card').first()).toContainText('October 2026')
    await page.getByRole('button', { name: /October 2026/ }).click()
    await button(page, 'Continue').click()
    await button(page, 'Begin the Month').click()
    await expect(page.getByRole('heading', { name: monthTitle, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Shelf/ })).toHaveCount(0)
    // Browsing past months never alters reading or award records.
    expect(await participation(page)).toEqual(progressBefore)
  })

  await test.step('J5/J4 an interrupted historical Challenge resumes from its Month Screen; Today shows no continuation', async () => {
    await page.getByRole('button', { name: /Test Challenge 25/ }).click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    await button(page, 'Next').click()
    await button(page, 'Exit').click()
    await expect(page.getByRole('heading', { name: monthTitle, exact: true })).toBeVisible()

    await tab(page, 'Today')
    await tab(page, 'Today')
    await expect(page.getByTestId('today-continue-study')).toHaveCount(0)
    await expect(page.getByText(/Continue Your Study/)).toHaveCount(0)

    // Library opens its landing (#534); reopening October and its Challenge resumes it.
    await tab(page, 'Library')
    await expect(page.getByRole('heading', { name: 'Library', exact: true, level: 1 })).toBeVisible()
    await page.getByRole('button', { name: /October 2026/ }).click()
    await expect(page.getByRole('heading', { name: monthTitle, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Test Challenge 25/ })).toContainText('Continue')
    await page.getByRole('button', { name: /Test Challenge 25/ }).click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
    await button(page, 'Finish').click()
    await expect(page.getByRole('heading', { name: monthTitle, exact: true })).toBeVisible()
    await expect.poll(async () => Object.keys((await participation(page)).completedChallenges).sort()).toEqual(
      [`cms:${currentMonthMultiScreenDocumentId}`, `cms:${documentId}`, `cms:${todayDocumentId}`].sort(),
    )
    await expect.poll(async () => Object.keys((await participation(page)).earnedAwards).sort()).toEqual(
      [awardId, currentThematicAwardId].sort(),
    )
    expect(await shelf(page)).toBeNull()
  })

  await test.step('J6 one combined Today announcement → View Discoveries → card viewer → Return', async () => {
    const pending = Object.values((await participation(page)).earnedAwards).filter(
      (award: { hubAnnouncementAcked?: boolean }) => !award.hubAnnouncementAcked,
    )
    expect(pending).toHaveLength(2)
    // R14-6 freezes one batch per Today visit; both awards join the batch on the next Today arrival.
    await tab(page, 'Settings')
    await expect(announcement(page)).toHaveCount(0)
    await tab(page, 'Today')
    await expect(announcement(page)).toHaveCount(1)
    await expect(announcement(page)).toHaveAttribute('data-award-count', '2')
    await expect(announcement(page).getByRole('heading', { name: '2 New Scripture Cards Earned' })).toBeVisible()
    // The retired account invitation never appears, whatever the number of Finishes.
    await expect(page.getByTestId('today-guest-invite')).toHaveCount(0)

    await page.getByTestId('today-view-discoveries').click()
    const gallery = page.getByTestId('view-discoveries-gallery')
    await expect(gallery.getByRole('heading', { name: 'Your New Discoveries', level: 1 })).toBeVisible()
    await expect(gallery.locator('.notebook-card')).toHaveCount(2)
    const thumbnail = gallery.getByRole('button', { name: /Open Scripture Card: November Reading Card/ })
    await expect(thumbnail.getByRole('img')).toHaveAttribute('src', currentThematicEarnedCard.imageUrl)
    await thumbnail.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: currentThematicEarnedCard.title })
    await expect(dialog).toContainText(currentThematicEarnedCard.accessibleTranscription)
    await page.keyboard.press('Escape')
    await expect(thumbnail).toBeFocused()
    await page.getByRole('main').getByRole('button', { name: 'Return to Today' }).click()
    await expect(todayHeading(page)).toBeFocused()
    await expect(announcement(page)).toHaveCount(0)
    await expect.poll(async () =>
      Object.values((await participation(page)).earnedAwards).every(
        (award: { hubAnnouncementAcked?: boolean }) => award.hubAnnouncementAcked === true,
      ),
    ).toBe(true)
  })

  await test.step('J6 Collections: earned-only Field Notebook status and Cards; Saved Scripture independent and truthful', async () => {
    await tab(page, 'Collections')
    const main = page.getByRole('main')
    await main.getByRole('button', { name: 'Field Notebook', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Field Notebook', exact: true })).toBeVisible()
    await expect(page.getByText('3 Challenges Completed', { exact: true })).toBeVisible()
    // Earned Cards only, grouped by publication month, newest month first; no calendar, year or search.
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['November 2026', 'October 2026'])
    await expect(page.getByRole('searchbox')).toHaveCount(0)
    await expect(page.getByText(/Coming soon|Publication Months/i)).toHaveCount(0)
    await expect(page.getByText(currentThematicEarnedCard.title).first()).toBeVisible()
    await tab(page, 'Collections')
    await tab(page, 'Collections')
    await main.getByRole('button', { name: 'Saved Scripture', exact: true }).click()
    await expect(main.getByRole('heading', { name: 'No Saved Scripture yet' })).toBeVisible()
    // Only genuinely earned art was ever requested; unearned discoveries never fetch art.
    expect(artRequests.length).toBeGreaterThan(0)
    expect(new Set(artRequests)).toEqual(new Set([currentThematicEarnedCard.imageUrl]))
  })

  await test.step('J7 Library News and Settings: Introduction and Tutorial replay with zero data change; Light/Dark/System', async () => {
    const before = await storage(page)
    await tab(page, 'Library')
    await button(page, 'Ministry News').click()
    await expect(page.getByRole('heading', { name: 'Ministry News' })).toBeVisible()
    await expect(page.getByText('Test ministry announcement')).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'Library', exact: true, level: 1 })).toBeVisible()

    await tab(page, 'Settings')
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    await expect(page.getByRole('main').getByRole('button', { name: 'Ministry News' })).toHaveCount(0)
    await expect(page.getByText(/Podcasts|Appearance & Settings|Scripture Card announcements/)).toHaveCount(0)

    const replayIntro = button(page, 'Review Introduction')
    await replayIntro.click()
    await expect(page.getByTestId('onboarding-step-heading')).toBeFocused()
    await expect(nav(page)).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(replayIntro).toBeFocused()

    const replayTutorial = page.getByTestId('settings-app-tutorial-button')
    await replayTutorial.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('guided-app-tutorial')).toHaveAttribute('data-tutorial-mode', 'replay')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    await expect(replayTutorial).toBeFocused()

    await page.getByTestId('settings-account-progress-button').click()
    await expect(page.getByTestId('account-summary-completed')).toHaveText('3')
    await expect(page.getByTestId('account-status-card')).toContainText('stored only on this device')
    await expect(page.getByRole('button', { name: /sign in|create account/i })).toHaveCount(0)
    expect(await storage(page)).toEqual(before)
    await page.getByTestId('account-progress-back').click()

    // Appearance: System by default; Dark applies and persists; System restores the device setting.
    const appearance = page.getByTestId('settings-appearance')
    await expect(appearance.getByRole('radio', { name: 'System' })).toBeChecked()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await appearance.getByRole('radio', { name: 'Dark' }).check()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect.poll(async () => (await profile(page)).contrastMode).toBe('dark')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.getByTestId('settings-appearance').getByRole('radio', { name: 'Dark' })).toBeChecked()
    await page.getByTestId('settings-appearance').getByRole('radio', { name: 'System' }).check()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect.poll(async () => (await profile(page)).contrastMode).toBe('system')
    expect((await storage(page)).participation).toBe(before.participation)
  })

  const beforeRollover = await storage(page)

  await test.step('J4 rollover on gateway time: November joins the past months; no continuation; no data loss', async () => {
    gateway.phase = 'december'
    await context.clock.setFixedTime(new Date('2026-12-02T12:00:00Z'))
    // Ordinary cold relaunch in a new tab of the same profile.
    await page.close()
    const relaunch = await context.newPage()
    const relaunchErrors = watchErrors(relaunch)
    await relaunch.setViewportSize({ width: 375, height: 700 })
    await relaunch.goto(r06.url)
    await expect(relaunch.getByTestId('onboarding-step-heading')).toHaveCount(0)
    await expect(relaunch.getByTestId('guided-app-tutorial')).toHaveCount(0)
    await expect(relaunch.getByTestId('r06-today-authorized-date')).toHaveText('Wednesday | December 2, 2026')
    await expect(relaunch.getByRole('heading', { name: decemberChallenge.title })).toBeVisible()
    // Rollover never rewrites reading, awards or preferences, and never writes Shelf state.
    const after = await storage(relaunch)
    expect(after.participation).toBe(beforeRollover.participation)
    expect(after.profile).toBe(beforeRollover.profile)
    expect(after.shelf).toBeNull()
    await expect(relaunch.getByTestId('today-continue-study')).toHaveCount(0)
    await expect(announcement(relaunch)).toHaveCount(0)

    await tab(relaunch, 'Library')
    await expect(relaunch.locator('.library-card')).toHaveCount(2)
    await expect(relaunch.locator('.library-card').nth(0)).toContainText('November 2026')
    await expect(relaunch.locator('.library-card').nth(1)).toContainText('October 2026')
    await tab(relaunch, 'Collections')
    await expect(relaunch.getByRole('button', { name: /Open Scripture Card: November Reading Card/ })).toBeVisible()

    // The new current month reads and finishes normally after rollover.
    await tab(relaunch, 'Today')
    await relaunch.getByTestId('today-primary-cta').click()
    await button(relaunch, 'Next').click()
    await button(relaunch, 'Finish').click()
    await expect(todayHeading(relaunch)).toBeVisible()
    await expect(relaunch.getByTestId('today-primary-status')).toHaveText('Completed')
    expect(Object.keys((await participation(relaunch)).completedChallenges)).toHaveLength(4)
    expect(Object.keys((await participation(relaunch)).earnedAwards)).toHaveLength(2)
    expect(relaunchErrors).toEqual([])
  })

  expect(errors).toEqual([])
  // Every gateway request on the ordinary journey succeeded; nothing failed silently.
  expect(gateway.calls.filter(call => call.status !== 200)).toEqual([])
})

// ---------- J2 and release negatives on a fresh profile ----------

test('G09 J2 first-use external Challenge before onboarding, Exit/Finish → Today, and fail-closed unauthorized, embargoed, withdrawn and invalid routes', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  await startProfile(context, gateway)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 375, height: 700 })
  const sentinelAbsent = async (target: Page) => {
    expect(await target.content()).not.toContain(RESTRICTED_MANUSCRIPT_SENTINEL)
  }

  await test.step('cold authorized hash link with a forged Month origin opens teaching first; Finish → Today', async () => {
    await page.goto(`${r06.url}#/challenge/${withdrawnSlug}?origin=month&yearMonth=${monthId}`)
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    await expect(page.getByTestId('onboarding-step-heading')).toHaveCount(0)
    await expect(page.getByTestId('guided-app-tutorial')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Test month overview' })).toHaveCount(0)
    await expect(nav(page)).toBeHidden()
    await button(page, 'Next').click()
    await button(page, 'Finish').click()
    // The forged origin is ignored: an external Challenge always returns to Today.
    await expect(todayHeading(page)).toBeVisible()
    await expect(page.getByTestId('onboarding-step-heading')).toHaveCount(0)
    expect(await profile(page)).toMatchObject({ introStatus: 'pending', tutorialStatus: 'pending' })
    expect(Object.keys((await participation(page)).completedChallenges)).toEqual(['cms:november-reading-13'])
    expect((await storage(page)).monthIntro).toBeNull()
    await page.reload()
    await expect(todayHeading(page)).toBeVisible()
    await expect(page.getByTestId('onboarding-step-heading')).toHaveCount(0)
  })

  await test.step('cold path-based link (served by the SPA fallback) opens teaching; Exit → Today', async () => {
    const pathLaunch = await context.newPage()
    await pathLaunch.goto(`${r06.url}challenge/${todaySlug()}`)
    await expect(position(pathLaunch)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    await expect(pathLaunch.getByTestId('onboarding-step-heading')).toHaveCount(0)
    await button(pathLaunch, 'Exit').click()
    await expect(todayHeading(pathLaunch)).toBeVisible()
    await pathLaunch.close()
  })

  await test.step('next ordinary fresh launch re-offers the pending Introduction → Tutorial without touching reading data', async () => {
    const before = (await storage(page)).participation
    const ordinary = await context.newPage()
    await ordinary.setViewportSize({ width: 375, height: 700 })
    await ordinary.goto(r06.url)
    await expect(ordinary.getByTestId('onboarding-step-heading')).toBeVisible()
    await ordinary.getByTestId('onboarding-skip-button').click()
    await expect(ordinary.getByTestId('guided-app-tutorial')).toHaveAttribute('data-tutorial-mode', 'first-use')
    await ordinary.keyboard.press('Escape')
    await expect(ordinary.getByTestId('guided-app-tutorial')).toHaveCount(0)
    await expect(todayHeading(ordinary)).toBeVisible()
    expect(await profile(ordinary)).toMatchObject({ introStatus: 'skipped', tutorialStatus: 'skipped' })
    expect((await storage(ordinary)).participation).toBe(before)
    await ordinary.close()
  })

  const denied = async (hash: string, heading: 'Challenge unavailable' | 'Page unavailable') => {
    const before = (await storage(page)).participation
    await page.evaluate(next => { window.location.hash = next }, hash)
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    await expect(position(page)).toHaveCount(0)
    await sentinelAbsent(page)
    await button(page, 'Return to Today').click()
    await expect(todayHeading(page)).toBeVisible()
    expect((await storage(page)).participation).toBe(before)
  }

  await test.step('warm ingress fails closed with Return to Today and grants no credit', async () => {
    // Withdrawn content: the gateway-shaped body must never render.
    await denied(`#/challenge/${unauthorizedSlug}`, 'Challenge unavailable')
    // Embargoed future slot: the gateway answers a neutral 404.
    await denied(`#/challenge/${unreleasedFutureSlug}`, 'Challenge unavailable')
    // Unknown slug and malformed route.
    await denied('#/challenge/forged-entry?origin=month&yearMonth=2026-10', 'Challenge unavailable')
    await denied('#/month/2026-99', 'Page unavailable')
    // Withdrawn after it was read: the stored completion stays, the teaching is withheld.
    gateway.withdrawn.add(withdrawnSlug)
    await denied(`#/challenge/${withdrawnSlug}`, 'Challenge unavailable')
    expect(Object.keys((await participation(page)).completedChallenges)).toEqual(['cms:november-reading-13'])
  })

  await test.step('embargoed and withdrawn content never reaches the Month agenda or navigation session', async () => {
    await page.getByTestId('today-current-month-link').click()
    await button(page, 'Continue').click()
    await button(page, 'Begin the Month').click()
    await expect(page.getByRole('heading', { name: currentMonthTitle, exact: true })).toBeVisible()
    // Coming Soon slots show no Challenge button and no body.
    await expect(page.getByRole('button', { name: /Upcoming November Challenge 16/ })).toHaveCount(0)
    await sentinelAbsent(page)
    const session = await page.evaluate(key => sessionStorage.getItem(key) ?? '', navigationKey)
    expect(session).not.toContain(RESTRICTED_MANUSCRIPT_SENTINEL)
    expect(session).not.toContain('Synthetic November Day 13 teaching body.')
  })

  expect(errors).toEqual([])
})

function todaySlug() {
  return 'november-challenge-15'
}

// ---------- persistence, storage failure and idempotent Finish ----------

async function seedOnboarded(context: BrowserContext) {
  await context.addInitScript(
    ({ key, value }) => {
      if (window !== window.top || localStorage.getItem(key) !== null) return
      localStorage.setItem(key, value)
    },
    {
      key: readerProfileKey,
      value: JSON.stringify({
        schemaVersion: 1,
        origin: 'defaults',
        profile: {
          introStatus: 'completed',
          tutorialStatus: 'completed',
          guestInviteDismissed: false,
          appearance: { mode: 'followSeasons', chosenPaletteId: null },
          contrastMode: 'system',
          textScale: 'default',
          reminder: { enabled: false, time: '08:00' },
        },
      }),
    },
  )
}

test('G09 cross-cutting: storage failure stays truthful and retryable; repeated Finish never duplicates completion or Cards', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  await startProfile(context, gateway)
  await seedOnboarded(context)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto(r06.url)

  await test.step('a failed completion write keeps the reader open, records nothing, and Retry Finish saves once', async () => {
    await page.getByTestId('today-primary-cta').click()
    await button(page, 'Next').click()
    await page.evaluate(key => {
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) {
        if (name === key && Object.keys(JSON.parse(value).data.completedChallenges ?? {}).length) {
          throw new DOMException('Synthetic storage full', 'QuotaExceededError')
        }
        write.call(this, name, value)
      }
      window.addEventListener('g09-storage-recovered', () => { Storage.prototype.setItem = write }, { once: true })
    }, participationKey)
    await button(page, 'Finish').click()
    await expect(page.getByText('Unable to save completion.')).toBeVisible()
    // Truthful: nothing is claimed, both recovery choices remain operable by keyboard.
    await expect(page.getByRole('alert')).toBeFocused()
    await expect(page.getByRole('alert').getByRole('heading', { name: 'Unable to save completion.' })).toBeVisible()
    await expect(button(page, 'Retry Finish')).toBeVisible()
    await expect(button(page, 'Exit')).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(button(page, 'Retry Finish')).toBeFocused()
    expect((await participation(page)).completedChallenges).toEqual({})
    expect((await participation(page)).earnedAwards ?? {}).toEqual({})
    await page.evaluate(() => window.dispatchEvent(new Event('g09-storage-recovered')))
    await button(page, 'Retry Finish').click()
    await expect(todayHeading(page)).toBeVisible()
    await expect.poll(async () => Object.keys((await participation(page)).earnedAwards)).toEqual([currentThematicAwardId])
    expect(Object.keys((await participation(page)).completedChallenges)).toEqual([`cms:${todayDocumentId}`])
  })

  await test.step('Read Again with a rapid double Finish and a reload keeps one completion date and one award', async () => {
    const first = await participation(page)
    await page.getByTestId('today-primary-cta').click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    await button(page, 'Next').click()
    await button(page, 'Finish').dblclick()
    await expect(todayHeading(page)).toBeVisible()
    await page.reload()
    await expect(page.getByTestId('today-primary-status')).toHaveText('Completed')
    const after = await participation(page)
    expect(after.completedChallenges).toEqual(first.completedChallenges)
    expect(Object.keys(after.earnedAwards)).toEqual([currentThematicAwardId])
    expect(after.earnedAwards[currentThematicAwardId].earnedOn).toBe(first.earnedAwards[currentThematicAwardId].earnedOn)
  })

  await test.step('reading position persists across reload and a new tab, and Back/Forward restore it', async () => {
    await page.getByTestId('today-current-month-link').click()
    await button(page, 'Continue').click()
    await button(page, 'Begin the Month').click()
    const day14 = page.getByRole('button', { name: /November Challenge 14/ })
    await day14.click()
    await button(page, 'Next').click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 3')
    await page.reload()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 3')
    await page.goBack()
    await expect(page.getByRole('heading', { name: currentMonthTitle, exact: true })).toBeVisible()
    await page.goForward()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 3')
    const other = await context.newPage()
    await other.goto(r06.url)
    await other.getByTestId('today-current-month-link').click()
    await other.getByRole('button', { name: /November Challenge 14/ }).click()
    await expect(position(other)).toHaveAttribute('aria-valuetext', 'Screen 2 of 3')
    await other.close()
    expect((await participation(page)).completedChallenges[`cms:${currentMonthMultiScreenDocumentId}`]).toBeUndefined()
  })

  expect(errors).toEqual([])
})


// ---------- accessibility and responsive matrix ----------

interface SurfaceAudit {
  readonly documentOverflow: number
  readonly viewportOverflow: number
  readonly clippedRight: readonly string[]
  readonly smallButtons: readonly string[]
  readonly longestMotionSeconds: number
}

async function auditSurface(page: Page): Promise<SurfaceAudit> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const viewport = document.querySelector('.r06-viewport')
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect()
      return box.width > 0 && box.height > 0
    }
    const label = (element: Element) =>
      (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)
    let longestMotionSeconds = 0
    for (const element of document.querySelectorAll('*')) {
      const style = getComputedStyle(element)
      for (const value of [...style.transitionDuration.split(','), ...style.animationDuration.split(',')]) {
        const trimmed = value.trim()
        const seconds = parseFloat(trimmed) * (trimmed.endsWith('ms') ? 0.001 : 1)
        if (seconds > longestMotionSeconds) longestMotionSeconds = seconds
      }
    }
    return {
      documentOverflow: document.documentElement.scrollWidth - width,
      viewportOverflow: viewport ? viewport.scrollWidth - viewport.clientWidth : 0,
      clippedRight: [...document.querySelectorAll('button, a[href], h1, h2, h3, p, li')]
        .filter(element => visible(element) && element.getBoundingClientRect().right > width + 1)
        .map(label),
      smallButtons: [...document.querySelectorAll('button')]
        .filter(element => {
          const box = element.getBoundingClientRect()
          return visible(element) && (box.width < 44 || box.height < 44)
        })
        .map(element => `${label(element)} ${Math.round(element.getBoundingClientRect().width)}x${Math.round(element.getBoundingClientRect().height)}`),
      longestMotionSeconds,
    }
  })
}

for (const width of [320, 375] as const) {
  test(`G09 cross-cutting at ${width}px, 200% text and reduced motion: every journey surface reflows, keeps 44px controls, and is keyboard operable`, async ({
    page,
    context,
  }) => {
    const gateway = new SyntheticGateway()
    await startProfile(context, gateway)
    await seedOnboarded(context)
    const errors = watchErrors(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 640 })
    await page.goto(r06.url)
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)

    const audited: string[] = []
    const check = async (surface: string) => {
      const audit = await auditSurface(page)
      expect.soft(audit, `${surface} at ${width}px / 200%`).toEqual({
        documentOverflow: 0,
        viewportOverflow: 0,
        clippedRight: [],
        smallButtons: [],
        longestMotionSeconds: expect.any(Number),
      })
      expect.soft(audit.longestMotionSeconds, `${surface} motion under reduced motion`).toBeLessThanOrEqual(0.01)
      audited.push(surface)
    }

    await test.step('keyboard reaches and operates the four primary destinations with visible focus', async () => {
      await expect(page.getByTestId('today-primary-cta')).toBeVisible()
      await check('Today')
      const tabs = nav(page).getByRole('button')
      await expect(tabs).toHaveText(['Today', 'Library', 'Collections', 'Settings'])
      await tabs.nth(1).focus()
      const focusStyle = await tabs.nth(1).evaluate(element => {
        const style = getComputedStyle(element)
        return { outline: style.outlineStyle, shadow: style.boxShadow }
      })
      expect(focusStyle.outline !== 'none' || focusStyle.shadow !== 'none').toBe(true)
      await page.keyboard.press('Enter')
      await expect(page.getByRole('heading', { name: 'Library', exact: true, level: 1 })).toBeVisible()
      await expect(tabs.nth(1)).toHaveAttribute('aria-current', 'page')
      await tabs.nth(0).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('today-primary-cta')).toBeVisible()
    })

    await test.step('focused Challenge reader and Month Screen', async () => {
      await page.getByTestId('today-primary-cta').focus()
      await page.keyboard.press('Enter')
      await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
      await check('Challenge reader')
      await button(page, 'Next').focus()
      await page.keyboard.press('Enter')
      await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
      await button(page, 'Exit').focus()
      await page.keyboard.press('Enter')
      await expect(todayHeading(page)).toBeVisible()
      await page.getByTestId('today-current-month-link').click()
      await check('Monthly Introduction')
      await button(page, 'Continue').click()
      await button(page, 'Begin the Month').click()
      await expect(page.getByRole('heading', { name: currentMonthTitle, exact: true })).toBeVisible()
      await check('Month Screen')
    })

    await test.step('Library, Foundations and Resources', async () => {
      await tab(page, 'Library')
      await expect(page.getByRole('button', { name: /October 2026/ })).toBeVisible()
      await check('Library')
      await page.getByTestId('library-destination-foundations').focus()
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('foundations-screen')).toBeVisible()
      await check('Foundations')
      await page.getByTestId('foundations-back').focus()
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('library-destination-foundations')).toBeFocused()
      await page.getByTestId('library-destination-resources').click()
      await expect(page.getByTestId('resources-screen')).toBeVisible()
      await check('Resources')
      await page.getByTestId('resources-back').click()
    })

    await test.step('Collections, Field Notebook and Saved Scripture', async () => {
      await tab(page, 'Collections')
      await check('Collections')
      const notebook = page.getByRole('main').getByRole('button', { name: 'Field Notebook', exact: true })
      await notebook.focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('heading', { name: 'Field Notebook', exact: true })).toBeVisible()
      await check('Field Notebook')
      await page.goBack()
      await expect(notebook).toBeFocused()
      await page.getByRole('main').getByRole('button', { name: 'Saved Scripture', exact: true }).click()
      await check('Saved Scripture')
    })

    await test.step('Settings, News, appearance and Account & Progress', async () => {
      await tab(page, 'Settings')
      await check('Settings')
      const dark = page.getByTestId('settings-appearance').getByRole('radio', { name: 'Dark' })
      await dark.focus()
      await page.keyboard.press('Space')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await check('Settings in dark appearance')
      await tab(page, 'Library')
      await button(page, 'Ministry News').click()
      await expect(page.getByRole('heading', { name: 'Ministry News' })).toBeVisible()
      await check('News')
      await tab(page, 'Settings')
      await page.getByTestId('settings-account-progress-button').click()
      await expect(page.getByTestId('account-progress-screen')).toBeVisible()
      await check('Account & Progress')
    })

    expect(audited).toHaveLength(14)
    expect(errors).toEqual([])
  })
}

// Finding F1 (Issue #328 PR): see docs/testing/r06-connected-acceptance.md.
test('G09 F1 — completion-failure recovery moves focus, has a heading, and keeps 44px controls', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  await startProfile(context, gateway)
  await seedOnboarded(context)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto(r06.url)
  await page.getByTestId('today-primary-cta').click()
  await button(page, 'Next').click()
  await page.evaluate(key => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name === key && Object.keys(JSON.parse(value).data.completedChallenges ?? {}).length) {
        throw new DOMException('Synthetic storage full', 'QuotaExceededError')
      }
      write.call(this, name, value)
    }
  }, participationKey)
  await button(page, 'Finish').click()
  await expect(page.getByText('Unable to save completion.')).toBeVisible()
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
  await expect(page.getByRole('heading')).not.toHaveCount(0)
  for (const name of ['Retry Finish', 'Exit']) {
    const box = (await button(page, name).boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
})

test('G09 J6 Saved Scripture stays independent: recent-first records, search, and no effect on Cards or reading', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  await startProfile(context, gateway)
  await seedOnboarded(context)
  // Seeded multi-date records verify chronological recent-first ordering, Bible-book browse, and search independence.
  await context.addInitScript(key => {
    if (window !== window.top || localStorage.getItem(key) !== null) return
    localStorage.setItem(key, JSON.stringify({
      schemaVersion: 2,
      data: {
        completedChallenges: {},
        inProgressChallenges: {},
        savedChallenges: {},
        savedScriptures: [
          { reference: 'John 3:16', translation: 'WEBP', savedOn: '2026-07-15' },
          { reference: 'Psalm 23:1', translation: 'WEBP', savedOn: '2026-11-02' },
          { reference: 'Romans 8:28', translation: 'WEBP', savedOn: '2026-09-30' },
        ],
        lastOpenedChallenge: null,
        earnedAwards: {},
      },
    }))
  }, participationKey)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto(r06.url)
  const before = (await storage(page)).participation
  await tab(page, 'Collections')
  const main = page.getByRole('main')
  // Saved Scripture is never presented as an earned Card.
  await expect(main.getByRole('region', { name: 'Earned Scripture Cards', exact: true }).getByRole('img')).toHaveCount(0)
  await main.getByRole('button', { name: 'Saved Scripture', exact: true }).click()
  const references = main.locator('.saved-scripture-card__reference')
  await expect(references).toHaveText(['Psalm 23:1', 'Romans 8:28', 'John 3:16'])
  // Collections search is deferred; Bible-book browsing still narrows the list.
  await expect(main.getByRole('searchbox')).toHaveCount(0)
  await main.getByRole('button', { name: 'Browse by Bible Book', exact: true }).click()
  await main.getByRole('button', { name: 'Psalms: 1 saved reference' }).click()
  await expect(references).toHaveText(['Psalm 23:1'])
  await page.goBack()
  await main.getByRole('button', { name: 'Field Notebook', exact: true }).click()
  await expect(page.getByText('0 Challenges Completed', { exact: true })).toBeVisible()
  expect((await storage(page)).participation).toBe(before)
  expect(errors).toEqual([])
})

const shareFixture = {
  ...currentThematicEarnedCard,
  rightsStatus: 'Public domain',
  accessibleTranscription: [
    'The shepherd supplies what the flock needs and leads it to rest.',
    'Psalm 23 forms the reader in trust even when the path is difficult. This last sentence must be exported in full.',
  ].join('\n\n'),
}

const openNovemberCard = /Open (earned )?Scripture Card: November Reading Card/i
const shareNovemberCard = 'Share November Reading Card'

async function earnNovemberCard(page: Page) {
  await page.getByTestId('today-primary-cta').click()
  await button(page, 'Next').click()
  await button(page, 'Finish').click()
  await expect(todayHeading(page)).toBeVisible()
  await expect.poll(async () => Object.keys((await participation(page))?.earnedAwards ?? {})).toEqual([currentThematicAwardId])
}

// Marble Nightingale (Issue #408): a committed Card earned in R06 can be exported from each full viewer.
test('G09 J6 F3 — full earned Card shares across R06 and exports the original artwork and complete footer', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  gateway.thematicCard = shareFixture
  await startProfile(context, gateway)
  await seedOnboarded(context)
  const errors = watchErrors(page)
  const artwork = await readFile(new URL('../../cardSharing/fixtures/drifting-comet-2027-01-thematic-v1.png', import.meta.url))
  const artworkRequests: string[] = []
  await page.route(shareFixture.imageUrl, route => {
    artworkRequests.push(route.request().resourceType())
    return route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: artwork,
    })
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false })
    const textRuns: Array<{ text: string; x: number; y: number; align: CanvasTextAlign }> = []
    Object.assign(window, { f3ExportTextRuns: textRuns })
    const fillText = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      textRuns.push({ text, x, y, align: this.textAlign })
      if (maxWidth === undefined) fillText.call(this, text, x, y)
      else fillText.call(this, text, x, y, maxWidth)
    }
  })
  await page.setViewportSize({ width: 375, height: 710 })
  await page.goto(r06.url)
  await tab(page, 'Collections')
  await expect(page.getByRole('region', { name: 'Earned Scripture Cards' })).toContainText('No Scripture Cards yet.')
  await expect(button(page, shareNovemberCard)).toHaveCount(0)
  expect(artworkRequests).toEqual([])
  await tab(page, 'Today')
  await earnNovemberCard(page)

  const dialog = page.getByRole('dialog', { name: shareFixture.title })
  async function exportFromFullViewer() {
    await expect(button(page, shareNovemberCard)).toHaveCount(0)
    const trigger = page.getByRole('button', { name: openNovemberCard })
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(dialog.getByRole('button', { name: 'Close Scripture card' })).toBeFocused()
    await expect(dialog.getByRole('button', { name: /Save Psalm 23:1/ })).toBeVisible()
    await expect.poll(async () => (await participation(page)).earnedAwards[currentThematicAwardId].cardViewed).toBe(true)
    const before = await storage(page)
    const artwork = dialog.getByRole('img')
    await expect(artwork).toHaveAttribute('src', shareFixture.imageUrl)
    await expect(dialog.getByText('Bibleberry', { exact: true })).toHaveCount(0)

    const share = dialog.getByRole('button', { name: shareNovemberCard })
    await page.keyboard.press('Shift+Tab')
    await expect(share).toBeFocused()
    const downloaded = page.waitForEvent('download')
    await page.keyboard.press('Space')
    const file = await downloaded
    expect(file.suggestedFilename()).toBe('card-november-reading-bibleberry.png')
    await expect(dialog.getByRole('status')).toContainText('Download requested')
    await expect(share).toBeFocused()
    await expect(artwork).toHaveAttribute('src', shareFixture.imageUrl)
    expect(await storage(page)).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    return readFile(await file.path())
  }

  const png = await test.step('Today announcement → View Discoveries → full Card', async () => {
    await page.getByTestId('today-view-discoveries').click()
    await expect(page.getByTestId('view-discoveries-gallery')).toBeVisible()
    return exportFromFullViewer()
  })
  await button(page, 'Return to Today').click()

  await test.step('Month Screen → full Card', async () => {
    await page.getByTestId('today-current-month-link').click()
    await button(page, 'Continue').click()
    await button(page, 'Begin the Month').click()
    await expect(page.getByRole('heading', { name: currentMonthTitle, exact: true })).toBeVisible()
    await exportFromFullViewer()
  })
  await test.step('Collections preview → full Card', async () => {
    await tab(page, 'Collections')
    await exportFromFullViewer()
  })
  await test.step('Field Notebook → full Card', async () => {
    await button(page, 'Field Notebook').click()
    await exportFromFullViewer()
    await page.getByRole('button', { name: openNovemberCard }).click()
    await expect(dialog).toBeVisible()
    const share = dialog.getByRole('button', { name: shareNovemberCard })
    await page.addStyleTag({ content: '.earned-card-share-control { font-size: 200%; } .earned-card-share-control button, .earned-card-share-control__status { font-size: inherit; }' })
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 710 })
      const bounds = (await share.boundingBox())!
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
      expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    }
    await page.keyboard.press('Escape')
  })

  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const composition = await page.evaluate(async ({ source, output }) => {
    async function decode(bytes: string) {
      const image = new Image()
      image.src = 'data:image/png;base64,' + bytes
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      return { width: canvas.width, height: canvas.height, context }
    }
    const original = await decode(source)
    const exported = await decode(output)
    const sourcePixels = original.context.getImageData(0, 0, original.width, original.height).data
    const artworkPixels = exported.context.getImageData(0, 0, original.width, original.height).data
    const runs = (window as typeof window & {
      f3ExportTextRuns: Array<{ text: string; x: number; y: number; align: string }>
    }).f3ExportTextRuns
    const watermarkIndex = runs.findIndex(run => run.text === 'Bibleberry')
    const watermark = runs[watermarkIndex]
    const footer = runs.slice(0, watermarkIndex)
    const watermarkPixels = exported.context.getImageData(0, watermark.y, exported.width, exported.height - watermark.y).data
    return {
      artMatches: original.width === exported.width && sourcePixels.every((channel, index) => channel === artworkPixels[index]),
      footer: footer.map(run => run.text).join(' '),
      watermark,
      watermarkBelowFooter: watermark.y > footer.at(-1)!.y && footer.at(-1)!.y > original.height,
      watermarkIsRight: watermarkPixels.some((channel, index) => index % 4 === 0 && channel < 160)
        && watermarkPixels.every((channel, index) => index % 4 !== 0 || channel >= 160 || (index / 4) % exported.width > exported.width * 0.75),
    }
  }, { source: artwork.toString('base64'), output: png.toString('base64') })
  expect(composition.artMatches).toBe(true)
  expect(composition.footer).toContain(shareFixture.accessibleTranscription.replace(/\s+/g, ' '))
  expect(composition.footer).toContain('Psalm 23:1 (WEB · Psalms)')
  expect(composition.footer).toContain(`Attribution: ${shareFixture.attribution}`)
  expect(composition.watermark).toMatchObject({ text: 'Bibleberry', align: 'right' })
  expect(composition.watermarkBelowFooter).toBe(true)
  expect(composition.watermarkIsRight).toBe(true)
  expect(artworkRequests.filter(type => type === 'fetch')).toHaveLength(4)

  const persisted = (await storage(page)).participation
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Field Notebook', exact: true })).toBeVisible()
  expect((await storage(page)).participation).toBe(persisted)
  expect(errors).toEqual([])
})

test('G09 J6 F3 — expired browser activation, permission denial, cancellation, and artwork failure stay recoverable', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  gateway.thematicCard = shareFixture
  await startProfile(context, gateway)
  await seedOnboarded(context)
  let exportRequests = 0
  let failArtwork = false
  await page.route(shareFixture.imageUrl, async route => {
    if (route.request().resourceType() === 'fetch') {
      exportRequests++
      if (exportRequests === 1) {
        // Chromium activation expires after five seconds. Leave the browser idle during preparation.
        await new Promise(resolve => setTimeout(resolve, 6_500))
      }
      if (failArtwork) {
        await route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } })
        return
      }
    }
    await route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'access-control-allow-origin': '*' },
      body: SYNTHETIC_CARD_SVG,
    })
  })
  await page.addInitScript(() => {
    let attempt = 0
    const activations: boolean[] = []
    Object.assign(window, { f3ShareActivations: activations })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: (data: ShareData) => data.files?.[0]?.type === 'image/png',
    })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => {
        activations.push(navigator.userActivation.isActive)
        attempt++
        if (attempt === 1) throw new DOMException('Denied by synthetic Web Share', 'NotAllowedError')
        if (attempt === 2) throw new DOMException('Cancelled by synthetic Web Share', 'AbortError')
      },
    })
  })
  await page.goto(r06.url)
  await earnNovemberCard(page)
  await tab(page, 'Collections')
  await page.getByRole('button', { name: openNovemberCard }).click()
  const dialog = page.getByRole('dialog', { name: shareFixture.title })
  const share = dialog.getByRole('button', { name: shareNovemberCard })
  await expect.poll(async () => (await participation(page)).earnedAwards[currentThematicAwardId].cardViewed).toBe(true)
  const before = (await storage(page)).participation

  await share.focus()
  const prepared = page.waitForEvent('console', {
    predicate: message => message.text() === 'F3 export prepared after idle',
    timeout: 15_000,
  })
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector('.earned-card-share-control__status')?.textContent?.includes('Your card is ready')) {
        observer.disconnect()
        console.info('F3 export prepared after idle')
      }
    })
    observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  await page.keyboard.press('Enter')
  await prepared
  const continueShare = dialog.getByRole('button', { name: 'Share prepared card: November Reading Card' })
  await expect(continueShare).toBeFocused()
  await expect(dialog.getByRole('status')).toContainText('Your card is ready')
  const activations = () => page.evaluate(() =>
    (window as typeof window & { f3ShareActivations: boolean[] }).f3ShareActivations,
  )
  expect(await activations()).toEqual([])
  expect(exportRequests).toBe(1)

  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('alert')).toContainText('Sharing permission was denied')
  await expect(share).toBeFocused()
  expect(await activations()).toEqual([true])
  const downloadButton = dialog.getByRole('button', { name: 'Download card' })
  await page.keyboard.press('Tab')
  await expect(downloadButton).toBeFocused()
  const download = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  expect((await download).suggestedFilename()).toBe('card-november-reading-bibleberry.png')
  await expect(dialog.getByRole('status')).toContainText('Download requested')
  expect(exportRequests).toBe(1)

  await share.click()
  await expect(dialog.getByRole('status')).toContainText('Sharing was cancelled')
  await expect(downloadButton).toHaveCount(0)
  await share.click()
  await expect(dialog.getByRole('status')).toContainText('Shared "November Reading Card"')
  expect(await activations()).toEqual([true, true, true])

  failArtwork = true
  await share.click()
  await expect(dialog.getByRole('alert')).toContainText('illustration is unavailable (status 404)')
  expect(await activations()).toEqual([true, true, true])
  await expect(downloadButton).toHaveCount(0)
  failArtwork = false
  await share.click()
  await expect(dialog.getByRole('status')).toContainText('Shared "November Reading Card"')
  expect(await activations()).toEqual([true, true, true, true])
  expect((await storage(page)).participation).toBe(before)
})

for (const scenario of [
  { name: 'withdrawn rights', card: { ...shareFixture, rightsStatus: 'Withdrawn' }, reason: 'artwork rights are not cleared for export' },
  { name: 'share flag disabled', card: { ...shareFixture, shareEligible: false }, reason: 'marked as not eligible' },
  { name: 'missing snapshot', card: null },
  { name: 'invalid asset source', card: { ...shareFixture, imageUrl: 'https://unapproved.example/card.png' } },
]) {
  test(`G09 J6 F3 — ${scenario.name} never exports earned artwork`, async ({ page, context }) => {
    const gateway = new SyntheticGateway()
    gateway.thematicCard = scenario.card
    await startProfile(context, gateway)
    await seedOnboarded(context)
    const requests: string[] = []
    page.on('request', request => {
      if (request.url().startsWith('https://cdn.sanity.io/') || request.url().startsWith('https://unapproved.example/')) {
        requests.push(request.resourceType())
      }
    })
    await page.goto(r06.url)
    await earnNovemberCard(page)
    await tab(page, 'Collections')
    await expect(button(page, shareNovemberCard)).toHaveCount(0)
    if (scenario.reason) {
      await page.getByRole('button', { name: openNovemberCard }).click()
      const dialog = page.getByRole('dialog', { name: shareFixture.title })
      await expect(dialog.getByRole('button', { name: shareNovemberCard })).toBeDisabled()
      await expect(dialog).toContainText(scenario.reason)
      expect(requests).not.toContain('fetch')
    } else {
      await expect(page.getByRole('button', { name: openNovemberCard })).toHaveCount(0)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(requests).toEqual([])
    }
  })
}

// Cedar Dovetail (Issue #398): positive G09 regression resolving Saffron Pavilion F4 via genuine in-app R06 capture.
test('G09 J6 F4 — R06 in-app Save Scripture capture creates durable independent records with Bible-book browsing', async ({
  page,
  context,
}) => {
  const gateway = new SyntheticGateway()
  await startProfile(context, gateway)
  await seedOnboarded(context)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto(r06.url)

  // Capture Psalm 23:1 (WEB) directly inside today's R06 Challenge reader without completing the Challenge.
  await page.getByTestId('today-primary-cta').click()
  await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
  const savePsalm = page.getByRole('button', { name: 'Save Psalm 23:1 (WEB) to Saved Scripture' })
  await expect(savePsalm).toBeVisible()
  await expect(savePsalm).toHaveAttribute('aria-pressed', 'false')
  await savePsalm.click()
  const removePsalm = page.getByRole('button', { name: 'Remove Psalm 23:1 (WEB) from Saved Scripture' })
  await expect(removePsalm).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Exit').click()
  await expect(todayHeading(page)).toBeVisible()

  // Capture John 1:1 (WEB) from a historical Challenge without completing it.
  await tab(page, 'Library')
  await page.getByRole('button', { name: /October 2026/ }).click()
  await button(page, 'Continue').click()
  await button(page, 'Begin the Month').click()
  await page.getByRole('button', { name: /Test Challenge 25/ }).click()
  const saveJohn = page.getByRole('button', { name: 'Save John 1:1 (WEB) to Saved Scripture' })
  await expect(saveJohn).toBeVisible()
  await saveJohn.click()
  await expect(page.getByRole('button', { name: 'Remove John 1:1 (WEB) from Saved Scripture' })).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Exit').click()

  // Verify Saved Scripture displays genuinely captured records (recent-first default), Bible-book browse, and reload durability.
  await tab(page, 'Collections')
  const main = page.getByRole('main')
  await expect(main.getByRole('region', { name: 'Earned Scripture Cards', exact: true }).getByRole('img')).toHaveCount(0)
  await main.getByRole('button', { name: 'Saved Scripture', exact: true }).click()
  const references = main.locator('.saved-scripture-card__reference')
  await expect(references).toHaveText(['John 1:1', 'Psalm 23:1'])

  // Browse by Bible Book orders canonical books Genesis..Revelation (Psalms before John).
  await main.getByRole('button', { name: 'Browse by Bible Book', exact: true }).click()
  await expect(main.locator('.saved-scripture-book-btn__name')).toHaveText(['Psalms', 'John'])
  await main.getByRole('button', { name: 'Psalms: 1 saved reference' }).click()
  await expect(main.getByRole('heading', { name: 'Psalms', level: 2 })).toBeVisible()
  await expect(references).toHaveText(['Psalm 23:1'])
  await main.getByRole('button', { name: 'Back to Bible books' }).click()
  await expect(main.getByRole('button', { name: 'Psalms: 1 saved reference' })).toBeFocused()

  // Reload confirms durable persistence and zero completion, award, or Shelf side effects.
  await page.reload()
  await expect(main.locator('.saved-scripture-card__reference')).toHaveText(['John 1:1', 'Psalm 23:1'])
  const storedParticipation = await participation(page)
  expect(storedParticipation.completedChallenges).toEqual({})
  expect(storedParticipation.earnedAwards ?? {}).toEqual({})
  expect(storedParticipation.savedScriptures).toHaveLength(2)
  expect(await shelf(page)).toBeNull()
  expect(errors).toEqual([])
})

// ---------- feature flag off ----------

test('G09 legacy regression: the flag-off production build opens the legacy shell and never starts R06', async ({ page }) => {
  const errors = watchErrors(page)
  const apiRequests: string[] = []
  await page.route('https://**', route => route.abort())
  await page.route('**/api/**', async route => {
    apiRequests.push(new URL(route.request().url()).pathname)
    await route.fulfill({ status: 404, json: { ok: false } })
  })
  await page.addInitScript(() => {
    if (window !== window.top) return
    localStorage.setItem('bibleberry-prototype-v1', JSON.stringify({ onboarded: true, appearance: 'system' }))
  })
  await page.goto(legacy.url)
  await expect(page.getByRole('button', { name: 'Foundations', exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Archive', exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Collections', exact: true })).toHaveCount(0)
  await expect(page.getByTestId('r06-today-landing')).toHaveCount(0)
  expect(await page.evaluate(key => sessionStorage.getItem(key), navigationKey)).toBeNull()
  expect(await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [shelfKey, monthIntroKey])).toEqual([null, null])
  expect(apiRequests.filter(path => path.startsWith('/api/months'))).toEqual([])
  expect(errors).toEqual([])
})
