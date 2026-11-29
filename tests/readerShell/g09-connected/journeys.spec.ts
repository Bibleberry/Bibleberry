import type { BrowserContext, Page } from '@playwright/test'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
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
  teachingSlug,
  todayChallenge,
  todayDocumentId,
} from '../fixtures/m1aGatewayFixtures.ts'
import {
  RESTRICTED_MANUSCRIPT_SENTINEL,
  SyntheticGateway,
  decemberChallenge,
  decemberMonthId,
  decemberTitle,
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

// The journeys build two bundles and walk the whole application in one profile.
test.describe.configure({ mode: 'serial', timeout: 240_000 })

let r06: ServedBundle
let legacy: ServedBundle

test.beforeAll(async () => {
  test.setTimeout(300_000)
  ;[r06, legacy] = await Promise.all([serveProductionBundle('r06'), serveProductionBundle('legacy')])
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
const invite = (page: Page) => page.getByTestId('today-guest-invite')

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

async function shelf(page: Page) {
  const raw = (await storage(page)).shelf
  return raw ? JSON.parse(raw) : null
}

async function noHorizontalOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1)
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
    for (const label of ['Today', 'Library', 'Collections', 'More']) {
      await expect(page.getByTestId('tutorial-step-heading')).toHaveText(label)
      await expect(page.getByTestId('tutorial-step-heading')).toBeFocused()
      await expect(nav(page).getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-current', 'page')
      if (label !== 'More') await page.getByTestId('tutorial-next-button').click()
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
    await expect(page.getByRole('heading', { name: /^Week 3 ·/ })).toBeFocused()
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

  await test.step('J5 Library: empty Shelf, bounded Foundations overview, Browse All Months, Add to Shelf and Active Focus', async () => {
    await tab(page, 'Library')
    const shelfMain = page.getByRole('main', { name: 'Shelf', exact: true })
    await expect(shelfMain).toBeVisible()
    await expect(button(page, 'Browse All Months')).toBeVisible()
    await button(page, 'Foundations').click()
    const overview = page.getByTestId('foundations-overview')
    await expect(overview).toHaveAttribute('data-availability', 'empty')
    // Owner-bounded (Bronze Galleon #319): truthful empty state, no fabricated resources or resume.
    await expect(overview.getByRole('button')).toHaveCount(1)
    await expect(overview.getByText(/Resume Reading|Begin with the First Reading/i)).toHaveCount(0)
    await page.getByTestId('foundations-back').click()
    await expect(shelfMain).toBeVisible()

    const progressBefore = await participation(page)
    await button(page, 'Browse All Months').click()
    await page.getByRole('button', { name: /Open October 2026/ }).click()
    await button(page, 'Continue').click()
    await button(page, 'Begin the Month').click()
    await expect(page.getByRole('heading', { name: monthTitle, exact: true })).toBeVisible()
    await button(page, 'Add to Shelf').click()
    await expect(button(page, 'Kept on Shelf')).toBeFocused()
    expect((await shelf(page)).state).toMatchObject({
      activeFocusMonth: null,
      months: [{ yearMonth: monthId, admissionKind: 'readerSelected', isProtected: true }],
    })

    await tab(page, 'Library')
    await tab(page, 'Library')
    await expect(shelfMain).toBeVisible()
    await page.getByRole('button', { name: 'Set October 2026 as Active Focus' }).click()
    await expect.poll(async () => (await shelf(page)).state.activeFocusMonth).toBe(monthId)
    // Browsing, adding and focusing never alter reading or award records.
    expect(await participation(page)).toEqual(progressBefore)
  })

  await test.step('J5/J4 start an Active Focus Challenge, Exit, and resume it once from Today’s single Continue Your Study', async () => {
    await page.getByRole('button', { name: /Open October 2026/ }).click()
    await page.getByRole('button', { name: /Test Challenge 25/ }).click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 1 of 2')
    await button(page, 'Next').click()
    await button(page, 'Exit').click()
    await expect(page.getByRole('heading', { name: monthTitle, exact: true })).toBeVisible()

    await tab(page, 'Today')
    await tab(page, 'Today')
    const continuation = page.getByTestId('today-continue-study')
    await expect(continuation).toHaveCount(1)
    await continuation.getByRole('button', { name: /Continue Your Study/ }).click()
    await expect(position(page)).toHaveAttribute('aria-valuetext', 'Screen 2 of 2')
    await button(page, 'Finish').click()
    await expect(todayHeading(page)).toBeVisible()
    await expect.poll(async () => Object.keys((await participation(page)).completedChallenges).sort()).toEqual(
      [`cms:${currentMonthMultiScreenDocumentId}`, `cms:${documentId}`, `cms:${todayDocumentId}`].sort(),
    )
    await expect.poll(async () => Object.keys((await participation(page)).earnedAwards).sort()).toEqual(
      [awardId, currentThematicAwardId].sort(),
    )
    // Finishing never silently changes the Shelf or Active Focus.
    expect((await shelf(page)).state.activeFocusMonth).toBe(monthId)
    await expect(page.getByTestId('today-continue-study')).toHaveCount(1)
  })

  await test.step('J6 one combined Today announcement → View Discoveries → card viewer → Return; invitation waits for it', async () => {
    const pending = Object.values((await participation(page)).earnedAwards).filter(
      (award: { hubAnnouncementAcked?: boolean }) => !award.hubAnnouncementAcked,
    )
    expect(pending).toHaveLength(2)
    // R14-6 freezes one batch per Today visit. The October award is reconciled after Finish has
    // already returned to Today, so it joins the combined batch on the next Today arrival.
    await tab(page, 'More')
    await expect(announcement(page)).toHaveCount(0)
    await tab(page, 'Today')
    await expect(announcement(page)).toHaveCount(1)
    await expect(announcement(page)).toHaveAttribute('data-award-count', '2')
    await expect(announcement(page).getByRole('heading', { name: '2 New Scripture Cards Earned' })).toBeVisible()
    // Three distinct Finishes qualify the guest invitation, but the Card announcement takes precedence.
    await expect(invite(page)).toHaveCount(0)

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
    await expect(page.getByRole('heading', { name: '3 Distinct Challenges Completed' })).toBeVisible()
    await button(page, 'All Earned Cards').click()
    await expect(page.getByText(currentThematicEarnedCard.title).first()).toBeVisible()
    await tab(page, 'Collections')
    await tab(page, 'Collections')
    await main.getByRole('button', { name: 'Saved Scripture', exact: true }).click()
    await expect(main.getByRole('heading', { name: 'No Saved Scripture yet' })).toBeVisible()
    // Only genuinely earned art was ever requested; unearned discoveries never fetch art.
    expect(artRequests.length).toBeGreaterThan(0)
    expect(new Set(artRequests)).toEqual(new Set([currentThematicEarnedCard.imageUrl]))
  })

  await test.step('J7 guest invitation after 3 distinct Finishes; Account & Progress; permanent dismissal', async () => {
    await tab(page, 'Today')
    await tab(page, 'Today')
    await expect(invite(page)).toHaveCount(1)
    await expect(invite(page)).toContainText('3 Challenges')
    await page.getByTestId('today-guest-invite-account').click()
    await expect(page.getByTestId('account-summary-completed')).toHaveText('3')
    await expect(page.getByTestId('account-status-card')).toContainText('stored only on this device')
    await page.getByTestId('account-progress-back').click()
    await expect(invite(page)).toHaveCount(1)
    await page.getByTestId('today-guest-invite-dismiss').click()
    await expect(invite(page)).toHaveCount(0)
    await expect(todayHeading(page)).toBeFocused()
    await expect.poll(async () => (await profile(page)).guestInviteDismissed).toBe(true)
  })

  await test.step('J7 More: News feature and feed, appearance preference, Introduction and Tutorial replay with zero data change', async () => {
    const before = await storage(page)
    await tab(page, 'More')
    const feature = page.getByRole('button', { name: 'Test ministry announcement' })
    await feature.focus()
    await feature.press('Enter')
    await expect(page.getByRole('heading', { name: 'Test ministry announcement', level: 1 })).toBeVisible()
    await page.getByRole('button', { name: 'Return to previous screen' }).click()
    await expect(feature).toBeFocused()
    await button(page, 'View All News').click()
    await expect(page.getByRole('heading', { name: 'Ministry News' })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible()

    // Owner-bounded appearance (Nomadic Vortex #326): saved preference vs applied palette, no invented palettes.
    await page.getByTestId('more-appearance-settings-button').click()
    await expect(page.getByTestId('appearance-mode-follow-seasons')).toBeChecked()
    await expect(page.getByTestId('appearance-mode-choose-colors')).toBeDisabled()
    await expect(page.getByTestId('appearance-applied-palette')).toHaveText('Standard Bibleberry palette')
    await page.getByTestId('appearance-settings-back').click()
    await expect(page.getByTestId('more-appearance-settings-button')).toBeFocused()

    const replayIntro = button(page, 'Review Introduction')
    await replayIntro.click()
    await expect(page.getByTestId('onboarding-step-heading')).toBeFocused()
    await expect(nav(page)).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(replayIntro).toBeFocused()

    const replayTutorial = page.getByTestId('more-app-tutorial-button')
    await replayTutorial.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('guided-app-tutorial')).toHaveAttribute('data-tutorial-mode', 'replay')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible()
    await expect(replayTutorial).toBeFocused()

    await page.getByTestId('more-account-progress-button').click()
    await expect(page.getByTestId('account-invite-dismissed-note')).toBeVisible()
    await expect(page.getByTestId('account-summary-completed')).toHaveText('3')
    await expect(page.getByRole('button', { name: /sign in|create account/i })).toHaveCount(0)
    expect(await storage(page)).toEqual(before)
  })

  const beforeRollover = await storage(page)

  await test.step('J4 rollover on gateway time: G03 admits November beside the kept Active Focus; one Continue; no data loss', async () => {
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
    await expect(relaunch.getByTestId('r06-today-authorized-date')).toHaveText('2026-12-02')
    await expect(relaunch.getByRole('heading', { name: decemberChallenge.title })).toBeVisible()
    await expect.poll(async () => (await shelf(relaunch))?.rolloverWatermark?.lastEndingYearMonth).toBe(currentMonthId)
    const rolled = await shelf(relaunch)
    expect(rolled.state.activeFocusMonth).toBe(monthId)
    expect(rolled.state.months).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ yearMonth: monthId, admissionKind: 'readerSelected', isProtected: true }),
        expect.objectContaining({ yearMonth: currentMonthId, admissionKind: 'autoAdmitted' }),
      ]),
    )
    expect(rolled.state.months).toHaveLength(2)
    // Rollover never rewrites reading, awards or preferences.
    const after = await storage(relaunch)
    expect(after.participation).toBe(beforeRollover.participation)
    expect(after.profile).toBe(beforeRollover.profile)
    // Active Focus keeps precedence: never two historical cards.
    await expect(relaunch.getByTestId('today-continue-study')).toHaveCount(1)
    await expect(announcement(relaunch)).toHaveCount(0)
    await expect(invite(relaunch)).toHaveCount(0)

    await tab(relaunch, 'Library')
    await expect(relaunch.getByRole('button', { name: /Open November 2026/ }).first()).toBeVisible()
    await expect(relaunch.getByRole('button', { name: /Open October 2026/ }).first()).toBeVisible()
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
