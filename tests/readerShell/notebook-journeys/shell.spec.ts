import type { Page } from '@playwright/test'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
  awardId,
  currentFullMonthDiscovery,
  currentThematicAwardId,
  currentThematicEarnedCard,
  documentId,
  participationKey,
  teachingSlug,
  todayDocumentId,
} from '../fixtures/m1aGatewayFixtures.ts'
import { serveProductionBundle, type ServedBundle } from '../g09-connected/productionBundle.ts'
import { curatedTheme, installNotebookFixtures, novemberCard, octoberCard } from './fixtures.ts'

let bundle: ServedBundle
test.beforeAll(async () => {
  bundle = await serveProductionBundle('r06')
  console.log(`Silver Trestle R06 source: ${bundle.source}`)
})
test.afterAll(async () => {
  await bundle?.close()
})

const button = (page: Page, name: string | RegExp) => page.getByRole('button', {
  name, exact: typeof name === 'string',
})
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

async function openNotebook(page: Page) {
  await page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'Collections', exact: true }).click()
  await button(page, 'Field Notebook').click()
  await expect(heading(page, 'Field Notebook')).toBeVisible()
}

async function participation(page: Page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.data ?? { earnedAwards: {}, completedChallenges: {} }, participationKey)
}

async function finishToday(page: Page) {
  await page.getByTestId('today-primary-cta').click()
  await button(page, 'Next').click()
  await button(page, 'Finish').click()
  await expect(heading(page, 'Today')).toBeVisible()
}

function expectNoSpecialCollections(page: Page) {
  return Promise.all([
    expect(button(page, 'Foundations & Learning')).toHaveCount(0),
    expect(button(page, 'Special Experiences')).toHaveCount(0),
    expect(button(page, 'Special Collections')).toHaveCount(0),
  ])
}

test('J6 empty Notebook shows honest lifetime status and omits empty special collections', async ({ page }) => {
  const fixture = await installNotebookFixtures(page)
  await page.goto(bundle.url)
  await openNotebook(page)
  await expect(heading(page, '0 Distinct Challenges Completed')).toBeVisible()
  await expect(heading(page, 'No Earned Scripture Cards Yet')).toBeVisible()
  await expectNoSpecialCollections(page)
  await button(page, 'All Earned Cards').click()
  await expect(heading(page, 'No Earned Scripture Cards Yet')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search Your Cards' }).fill(currentFullMonthDiscovery.title)
  await expect(heading(page, 'No Matching Earned Scripture Cards')).toBeVisible()
  expect((await participation(page)).earnedAwards).toEqual({})
  expect(fixture.artRequests).toEqual([])
  expect(fixture.errors).toEqual([])
})

test('J6 explicit Finish earns one monthly Card and repeated Finish preserves the original award', async ({ page }) => {
  const fixture = await installNotebookFixtures(page)
  await page.goto(bundle.url)
  await expect(heading(page, 'Today')).toBeVisible()
  expect((await participation(page)).earnedAwards).toEqual({})
  await finishToday(page)
  await expect.poll(async () => Object.keys((await participation(page)).earnedAwards))
    .toEqual([currentThematicAwardId])
  const earned = await participation(page)
  expect(Object.keys(earned.completedChallenges)).toEqual([`cms:${todayDocumentId}`])
  await finishToday(page)
  await page.reload()
  await expect(heading(page, 'Today')).toBeVisible()
  await expect.poll(async () => (await participation(page)).earnedAwards).toEqual(earned.earnedAwards)
  expect((await participation(page)).completedChallenges).toEqual(earned.completedChallenges)

  await openNotebook(page)
  await expect(heading(page, '1 Distinct Challenge Completed')).toBeVisible()
  await expectNoSpecialCollections(page)
  await button(page, 'All Earned Cards').click()
  const gallery = page.getByRole('region', { name: 'All Earned Cards' })
  await expect(gallery.getByRole('listitem')).toHaveCount(1)
  const art = gallery.getByRole('img', { name: currentThematicEarnedCard.illustrationAlt })
  await art.scrollIntoViewIfNeeded()
  await expect(art).toHaveAttribute('src', currentThematicEarnedCard.imageUrl)
  await expect.poll(() => art.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(80)
  expect(new Set(fixture.artRequests)).toEqual(new Set([currentThematicEarnedCard.imageUrl]))
  expect(fixture.errors).toEqual([])
})

async function storage(page: Page) {
  return page.evaluate(() => ({
    local: Object.fromEntries(Object.entries(localStorage)),
    session: Object.fromEntries(Object.entries(sessionStorage)),
  }))
}

const openCard = (page: Page, title: string) => button(page, new RegExp(`^Open Scripture Card: ${title},`))

test('J6 searches earned Cards, browses publication months and restores viewer context', async ({ page }) => {
  const fixture = await installNotebookFixtures(page)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto(bundle.url)
  await finishToday(page)
  await expect.poll(async () => Object.keys((await participation(page)).earnedAwards))
    .toEqual([currentThematicAwardId])

  // Earn October after November, so a publication-date sort cannot satisfy the gallery assertion.
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'))
  fixture.setAuthorizedProgressDate('2026-11-16')
  await page.goto(`${bundle.url}#/challenge/${teachingSlug}`)
  await button(page, 'Next').click()
  await button(page, 'Finish').click()
  await expect(heading(page, 'Today')).toBeVisible()
  const awardIds = [awardId, currentThematicAwardId]
  await expect.poll(async () => Object.keys((await participation(page)).earnedAwards).sort()).toEqual(awardIds)
  const earned = await participation(page)
  expect(Object.keys(earned.completedChallenges).sort()).toEqual([`cms:${todayDocumentId}`, `cms:${documentId}`].sort())
  expect(earned.earnedAwards[awardId].earnedOn).toBe('2026-11-16')
  expect(earned.earnedAwards[currentThematicAwardId].earnedOn).toBe('2026-11-15')

  await openNotebook(page)
  await expect(heading(page, '2 Distinct Challenges Completed')).toBeVisible()
  await expect.poll(async () => (await participation(page)).notebookAcknowledgedAwardIds).toEqual(awardIds)
  expect(await participation(page)).toEqual({ ...earned, notebookAcknowledgedAwardIds: awardIds })
  const before = await storage(page)

  await test.step('Publication year gives 12 months in order and preserves the selected month', async () => {
    const year = page.getByRole('region', { name: '2026 Publication Months' })
    const months = ['January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December']
    await expect(year.locator('.notebook-month-card__name')).toHaveText(months)
    await expect(year.locator('[aria-disabled="true"]', { hasText: 'December' })).toContainText('Coming soon')
    await button(page, '2025').click()
    await expect(page.getByRole('region', { name: '2025 Publication Months' })
      .locator('.notebook-month-card__name')).toHaveText(months)
    await page.getByRole('group', { name: 'Relevant years' }).getByRole('button', { name: '2026', exact: true }).click()
    await button(page, /^November 2026: 1 earned card/).click()
    await expect(heading(page, 'November 2026')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Cards Earned for November 2026' })
      .getByRole('listitem')).toHaveCount(1)
    const trigger = openCard(page, novemberCard.title)
    await expect(trigger).toContainText('New')
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: novemberCard.title })
    await expect(dialog.getByRole('img')).toHaveAttribute('src', novemberCard.imageUrl)
    await expect(dialog).toContainText(novemberCard.scripture.reference)
    await expect(dialog).toContainText(novemberCard.accessibleTranscription)
    await expect(dialog).toContainText('Earned November 15, 2026')
    await dialog.getByRole('button', { name: 'Close Scripture card' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(heading(page, 'November 2026')).toBeVisible()
    await expect(trigger).not.toContainText('New')
    await page.getByRole('navigation', { name: 'Switch publication month' })
      .getByRole('button', { name: 'October 2026' }).click()
    await expect(heading(page, 'October 2026')).toBeVisible()
    await expect(openCard(page, octoberCard.title)).toBeVisible()
    await button(page, 'All 12 months in 2026').click()
    await expect(year.locator('.notebook-month-card__name')).toHaveText(months)
  })

  await test.step('Four independent search keys return one illustrated compact row', async () => {
    const search = page.getByRole('searchbox', { name: 'Search Your Cards' })
    const results = page.getByRole('region', { name: 'Matching Earned Cards' })
    for (const query of [novemberCard.title, novemberCard.scripture.book, novemberCard.scripture.reference, curatedTheme]) {
      await search.fill(query)
      const rows = results.getByRole('listitem')
      await expect(rows, `search: ${query}`).toHaveCount(1)
      await expect(rows).toContainText(novemberCard.title)
      await expect(rows).toContainText(novemberCard.scripture.reference)
      await expect(rows.getByRole('img')).toHaveAttribute('src', novemberCard.imageUrl)
      await expect(rows.locator('time')).toHaveCount(0)
    }
    await button(page, curatedTheme).click()
    const trigger = openCard(page, novemberCard.title)
    await trigger.click()
    await expect(page.getByRole('dialog', { name: novemberCard.title })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await expect(search).toHaveValue(curatedTheme)
    await expect(button(page, curatedTheme)).toHaveAttribute('aria-pressed', 'true')
    await expect(results.getByRole('listitem')).toHaveCount(1)
    await button(page, 'Clear').click()
    await search.fill(currentFullMonthDiscovery.title)
    await expect(heading(page, 'No Matching Earned Scripture Cards')).toBeVisible()
  })

  await test.step('All Earned sorts by persisted date and broken art leaves an honest, readable Card', async () => {
    await button(page, 'All Earned Cards').click()
    const gallery = page.getByRole('region', { name: 'All Earned Cards' })
    const rows = gallery.getByRole('listitem')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText(octoberCard.title)
    await expect(rows.nth(1)).toContainText(novemberCard.title)
    expect(await rows.locator('time').evaluateAll(dates => dates.map(date => date.getAttribute('datetime'))))
      .toEqual(['2026-11-16', '2026-11-15'])
    const trigger = openCard(page, octoberCard.title)
    await trigger.scrollIntoViewIfNeeded()
    await expect(trigger).toContainText('Illustration unavailable right now.')
    await expect(trigger).toContainText('New')
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: octoberCard.title })
    await expect(dialog.getByRole('status')).toContainText('Card illustration could not be loaded')
    await expect(dialog).toContainText(octoberCard.scripture.reference)
    await expect(dialog).toContainText(octoberCard.accessibleTranscription)
    await expect(dialog.getByRole('img')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Close Scripture card' }).click()
    await expect(trigger).toBeFocused()
    await expect(gallery.getByRole('listitem')).toHaveCount(2)
  })

  const expected = structuredClone(earned)
  expected.notebookAcknowledgedAwardIds = awardIds
  expected.earnedAwards[currentThematicAwardId].cardViewed = true
  expected.earnedAwards[awardId].cardViewed = true
  await expect.poll(() => participation(page)).toEqual(expected)
  const after = await storage(page)
  delete before.local[participationKey]
  delete after.local[participationKey]
  expect(after).toEqual(before)
  expect(new Set(fixture.artRequests)).toEqual(new Set([novemberCard.imageUrl, octoberCard.imageUrl]))
  expect(fixture.errors).toEqual([])
})

test('J6 metadata alone cannot turn a persisted record into a non-monthly award', async ({ page }) => {
  const fixture = await installNotebookFixtures(page)
  const monthly = {
    awardId: currentThematicAwardId,
    kind: 'thematic',
    publicationYearMonth: '2026-11',
    discoveryId: 'discovery:2026-11:november-reading',
    earnedOn: '2026-11-09',
    hubAnnouncementAcked: false,
    cardViewed: false,
    cardDocumentId: novemberCard.cardDocumentId,
    earnedCard: novemberCard,
  }
  // These intentionally unsupported records probe the admission boundary. They
  // are not a persisted Foundations or event fixture contract.
  const probes = [
    { kind: 'foundation', awardId: 'card:foundation:synthetic-foundation' },
    { kind: 'specialExperience', awardId: 'card:special:synthetic-event:synthetic-card', eventId: 'synthetic-event' },
  ].map(probe => ({
    ...monthly,
    ...probe,
    earnedCard: { ...novemberCard, title: probe.awardId, imageUrl: octoberCard.imageUrl },
  }))
  const earnedAwards = Object.fromEntries([monthly, ...probes].map(award => [award.awardId, award]))
  await page.addInitScript(({ key, earnedAwards }) => {
    if (localStorage.getItem(key) !== null) return
    localStorage.setItem(key, JSON.stringify({
      schemaVersion: 3,
      data: {
        completedChallenges: {},
        inProgressChallenges: {},
        savedChallenges: {},
        savedScriptures: [],
        lastOpenedChallenge: null,
        earnedAwards,
      },
    }))
  }, { key: participationKey, earnedAwards })

  await page.goto(bundle.url)
  await openNotebook(page)
  await expect(heading(page, '0 Distinct Challenges Completed')).toBeVisible()
  await expectNoSpecialCollections(page)
  await button(page, 'All Earned Cards').click()
  const gallery = page.getByRole('region', { name: 'All Earned Cards' })
  await expect(gallery.getByRole('listitem')).toHaveCount(1)
  await expect(openCard(page, novemberCard.title)).toBeVisible()
  await expect.poll(async () => (await participation(page)).notebookAcknowledgedAwardIds)
    .toEqual([currentThematicAwardId])
  expect((await participation(page)).earnedAwards).toEqual({ [currentThematicAwardId]: monthly })
  expect(new Set(fixture.artRequests)).toEqual(new Set([novemberCard.imageUrl]))
  expect(fixture.errors).toEqual([])
})
