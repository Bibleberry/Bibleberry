import { expect, test, type Page } from '@playwright/test'
import { emptyReaderParticipationData } from '../../src/participation/model.ts'
import { GUEST_PARTICIPATION_STORAGE_KEY } from '../../src/participation/defaultGuestStore.ts'
import { GUEST_SHELF_STORAGE_KEY } from '../../src/shelfPersistence/types.ts'
import {
  RESTRICTED_CARD_ART_SENTINEL,
  RESTRICTED_CARD_IMAGE_URL,
  SYNTHETIC_CARD_SVG,
} from '../readerShell/fixtures/m1aGatewayFixtures.ts'
import { accountA, accountB, accountC, accountEnvelope, award, card, completionATitle, completionBTitle,
  citation, embargoedId } from './fixtures.ts'
import type {} from './harness/main.tsx'

const harness = '/tests/accountRecovery/harness/'
const guestParticipation = '{"schemaVersion":3,"data":{"savedScriptures":[{"reference":"Guest-only Psalm"}]}}'
const guestShelf = '{"schemaVersion":1,"shelf":{"months":[{"yearMonth":"2026-06"}]}}'

async function openHarness(page: Page) {
  const externalUrls: string[] = []
  await page.route('**/*', async route => {
    const url = route.request().url()
    if (url.startsWith('http://127.0.0.1:14922/')) return route.continue()
    externalUrls.push(url)
    if (url === card.imageUrl) {
      return route.fulfill({ contentType: 'image/svg+xml', body: SYNTHETIC_CARD_SVG })
    }
    await route.abort()
  })
  await page.addInitScript(({ participationKey, shelfKey, participation, shelf }) => {
    localStorage.setItem(participationKey, participation)
    localStorage.setItem(shelfKey, shelf)
    const mutations: string[] = []
    for (const method of ['setItem', 'removeItem', 'clear'] as const) {
      const original = Storage.prototype[method]
      Object.defineProperty(Storage.prototype, method, {
        configurable: true,
        value(this: Storage, ...args: string[]) {
          mutations.push(method)
          return Reflect.apply(original, this, args)
        },
      })
    }
    Object.defineProperty(window, 'recoveryStorageMutations', { value: mutations })
  }, {
    participationKey: GUEST_PARTICIPATION_STORAGE_KEY,
    shelfKey: GUEST_SHELF_STORAGE_KEY,
    participation: guestParticipation,
    shelf: guestShelf,
  })
  await page.goto(harness)
  return externalUrls
}

async function startRead(page: Page, index: number) {
  await page.getByRole('button', { name: /^(Read|Reload) account records$/ }).click()
  await expect.poll(() => page.evaluate(() => window.recoveryFixtures.requestInfo().length)).toBe(index + 1)
}

function found(accountId = accountA, revision = 4) {
  return { status: 'found', revision, envelope: accountEnvelope(accountId, revision) }
}

async function respond(page: Page, index: number, body: unknown, status = 200) {
  await page.evaluate(({ index, body, status }) => window.recoveryFixtures.respond(index, body, status),
    { index, body, status })
}

async function expectAccountAHidden(page: Page) {
  for (const value of ['John 3:16', completionATitle, card.title, 'August 2026']) {
    await expect(page.getByText(value, { exact: false })).toHaveCount(0)
  }
  await expect(page.locator(`img[src="${card.imageUrl}"]`)).toHaveCount(0)
}

test('verified account renders existing reader views and guest data is byte-invariant across account switch', async ({ page }) => {
  const externalUrls = await openHarness(page)
  await page.getByRole('button', { name: 'Verify account A' }).click()
  await startRead(page, 0)
  const response = found()
  response.envelope.data.savedScriptures.push(citation(RESTRICTED_CARD_ART_SENTINEL, embargoedId))
  await respond(page, 0, {
    ...response,
    pendingAwardVerification: ['card:monthly:2026-11:full-month'],
    envelope: { ...response.envelope, data: { ...response.envelope.data, provisionalAwards: {
      [award.awardId]: { ...award, earnedCard: { ...card, imageUrl: RESTRICTED_CARD_IMAGE_URL } },
    } } },
  })

  await expect(page.getByRole('heading', { name: 'Saved Scripture', exact: true })).toBeVisible()
  await expect(page.getByText(completionATitle, { exact: false })).toBeVisible()
  await expect(page.getByText('reader-reported date', { exact: false })).toBeVisible()
  await expect(page.getByText('Saved reading positions are retained.', { exact: false })).toBeVisible()
  await expect(page.getByText('unknown-opaque-key')).toHaveCount(0)
  const shelf = page.getByRole('main', { name: 'Shelf' })
  await expect(shelf.getByRole('listitem')).toHaveCount(2)
  await expect(shelf.getByRole('listitem').nth(0)).toContainText('August 2026')
  await expect(shelf.getByRole('listitem').nth(0)).toContainText(/protected/i)
  await expect(shelf.getByRole('listitem').nth(1)).toContainText('October 2026')
  await expect(shelf.getByRole('region', { name: /Active Focus outside Shelf/ })).toContainText('September 2026')
  for (const button of await shelf.getByRole('button').all()) await expect(button).toBeDisabled()
  await expect(page.getByRole('button', { name: /Finish|Browse Library to Add/ })).toHaveCount(0)

  await page.getByRole('searchbox', { name: 'Search Saved Scripture' }).fill('John')
  const citationDetails = page.getByRole('button', { name: /View details for John 3:16/ })
  await citationDetails.focus()
  await page.keyboard.press('Enter')
  const details = page.getByRole('dialog')
  await expect(details).toContainText('John 3:16')
  await expect(details.getByRole('button', { includeHidden: true })).toHaveCount(2)
  await expect(details.getByRole('button', { name: /Close details/ })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(details.getByRole('button', { name: 'Done' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(citationDetails).toBeFocused()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  const opener = page.getByRole('button', { name: /Open Scripture Card: November Reading Card/ })
  await opener.click()
  const viewer = page.getByRole('dialog')
  await expect(viewer).toContainText(card.accessibleTranscription)
  await expect(viewer.getByRole('button', { name: /Share|Save Scripture/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  await expect(opener).toHaveAccessibleName(/New/)
  await expect(page.getByText(RESTRICTED_CARD_ART_SENTINEL)).toHaveCount(0)
  expect(externalUrls).toContain(card.imageUrl)
  expect(externalUrls).not.toContain(RESTRICTED_CARD_IMAGE_URL)

  // Switch while a dialog retains local state. The old dialog must unmount with the records.
  await opener.click()
  await page.evaluate(() => window.recoveryFixtures.install('B'))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectAccountAHidden(page)
  await startRead(page, 1)
  await respond(page, 1, found(accountB, 1))
  await expect(page.getByRole('heading', { name: 'Romans 8:1' })).toBeVisible()
  await expect(page.getByText(completionBTitle, { exact: false })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your Shelf is Empty' })).toBeVisible()
  await expectAccountAHidden(page)
  await page.getByRole('button', { name: 'Sign out fixture' }).click()
  await expect(page.getByText('Verified account access is unavailable.')).toBeVisible()
  await expect(page.getByText('Romans 8:1')).toHaveCount(0)
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({
    [GUEST_PARTICIPATION_STORAGE_KEY]: guestParticipation,
    [GUEST_SHELF_STORAGE_KEY]: guestShelf,
  })
  expect(await page.evaluate(() => Reflect.get(window, 'recoveryStorageMutations'))).toEqual([])
  expect(await page.evaluate(() => ({ ...sessionStorage }))).toEqual({})
  expect(await page.evaluate(() => window.recoveryFixtures.requestInfo())).toEqual(
    ['A', 'B'].map(account => ({
      path: '/rest/v1/rpc/get_account_participation',
      method: 'POST', body: '{}', aborted: false, bearer: `Bearer synthetic-recovery-account-${account}`,
    })),
  )
})

test('rapid replacement, cancellation, revision rollback, malformed and failed reads stay closed', async ({ page }) => {
  await openHarness(page)
  await page.getByRole('button', { name: 'Verify account A' }).click()
  await startRead(page, 0)
  await respond(page, 0, found())
  await expect(page.getByRole('heading', { name: 'John 3:16' })).toBeVisible()
  await startRead(page, 1)
  await page.getByRole('button', { name: 'Verify account B' }).click()
  await startRead(page, 2)
  await page.getByRole('button', { name: 'Verify account A' }).click()
  await startRead(page, 3)
  await respond(page, 1, found(accountA, 100))
  await respond(page, 2, found(accountB, 100))
  await expect(page.getByText('Reading account records…')).toBeVisible()
  await expectAccountAHidden(page)
  await page.getByRole('button', { name: 'Cancel account read' }).click()
  await respond(page, 3, found(accountA, 101))
  await expect(page.getByText('The account read was cancelled.')).toBeVisible()
  expect(await page.evaluate(() => window.recoveryFixtures.requestInfo().slice(1).map(r => r.aborted)))
    .toEqual([true, true, true])
  await expectAccountAHidden(page)
  for (const [index, body, status] of [
    [4, found(accountA, 3), 200],
    [5, { status: 'found', revision: 5, envelope: { accountId: accountA } }, 200],
    [6, null, 200],
    [7, { status: 'networkError' }, 503],
  ] as const) {
    await startRead(page, index)
    await respond(page, index, body, status)
    await expect(page.getByText('Account records could not be loaded safely.')).toBeVisible()
    await expectAccountAHidden(page)
  }
  await startRead(page, 8)
  const current = found(accountA, 5)
  await respond(page, 8, {
    ...current,
    envelope: { ...current.envelope, data: { ...current.envelope.data, shelf: undefined } },
  })
  await expect(page.getByText('No account Shelf state was recorded.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your Shelf is Empty' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'John 3:16' })).toBeVisible()
})

test('unverified, expired and denied authority hide records, while no row is a distinct state', async ({ page }) => {
  await page.clock.install()
  await openHarness(page)
  await page.evaluate(() => window.recoveryFixtures.install('A', 'client'))
  await expect(page.getByText('Verified account access is unavailable.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Read account records' })).toHaveCount(0)

  await page.evaluate(() => window.recoveryFixtures.install('A', 'serverVerified', true))
  await startRead(page, 0)
  await respond(page, 0, found())
  await expect(page.getByRole('heading', { name: 'John 3:16' })).toBeVisible()
  await page.clock.fastForward(3_000)
  await expect(page.getByText('Verified account access is unavailable.')).toBeVisible()
  await expectAccountAHidden(page)

  await page.getByRole('button', { name: 'Verify account A' }).click()
  await startRead(page, 1)
  await respond(page, 1, {}, 403)
  await expect(page.getByText('Verified account access is unavailable.')).toBeVisible()
  await expectAccountAHidden(page)

  await page.evaluate(() => window.recoveryFixtures.install('C'))
  await startRead(page, 2)
  await respond(page, 2, { status: 'notFound' })
  await expect(page.getByText('No participation records were found for this account.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your Shelf is Empty' })).toHaveCount(0)
  await expectAccountAHidden(page)

  await startRead(page, 3)
  const empty = found(accountC, 1)
  await respond(page, 3, {
    ...empty,
    envelope: { ...empty.envelope, data: { ...emptyReaderParticipationData(), shelf: { months: [], activeFocusMonth: '2026-12' } } },
  })
  await expect(page.getByRole('heading', { name: 'No Saved Scripture yet' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your Shelf is Empty' })).toBeVisible()
  await expect(page.getByText('0 Distinct Challenges Completed')).toBeVisible()
  await expectAccountAHidden(page)
})
