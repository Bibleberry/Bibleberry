import type { Page } from '@playwright/test'
import { expect, test } from '../../smoke/helpers/frameSafeTest.ts'
import {
  currentFullMonthDiscovery,
  currentThematicAwardId,
  currentThematicEarnedCard,
  participationKey,
  todayDocumentId,
} from '../fixtures/m1aGatewayFixtures.ts'
import { serveProductionBundle, type ServedBundle } from '../g09-connected/productionBundle.ts'
import { installNotebookFixtures } from './fixtures.ts'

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
