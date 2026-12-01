import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { requireLoopbackOrigin } from '../../src/accountIntegration/localAccountIntegration.ts'
import { SyntheticGateway } from '../readerShell/g09-connected/g09Gateway.ts'
import {
  buildCurrentMonthProgressPayload,
  currentMonthId,
  todayDocumentId,
} from '../readerShell/fixtures/m1aGatewayFixtures.ts'
import type {} from './harness/main.tsx'
import {
  acknowledgementPath,
  createAccountServiceFixture,
  fixtureCode,
  fixtureEmail,
  fixtureOtherEmail,
} from './accountServiceFixture.ts'

// The offline cases exercise the real reader and browser acknowledgement store without an API.
const readerOnly = process.env.TIMBER_READER_ONLY === '1'

let server: ViteDevServer
let origin: string
let apiOrigin: string
let mailOrigin: string
const challengeId = `cms:${todayDocumentId}`
const guestKey = 'bibleberry-reader-participation-v1'
const shelfKey = 'bibleberry-guest-shelf-v1'
const commitPath = '/rest/v1/rpc/reconcile_guest_participation'
const successText = /Your guest activity has been combined with your account/
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test.beforeAll(async () => {
  apiOrigin = requireLoopbackOrigin(readerOnly ? 'http://127.0.0.1:1' : process.env.TIMBER_API_ORIGIN ?? '')
  mailOrigin = requireLoopbackOrigin(readerOnly ? 'http://127.0.0.1:2' : process.env.TIMBER_MAIL_ORIGIN ?? '')
  const key = readerOnly ? 'sb_publishable_fixture_only' : process.env.TIMBER_PUBLISHABLE_KEY
  if (!key || !/^sb_publishable_[A-Za-z0-9_-]{8,}$/.test(key)) throw new Error('Use the guarded local browser runner.')
  server = await createServer({
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'silent',
    plugins: [{
      name: 'timber-union-test-entry',
      configureServer(vite) {
        vite.middlewares.use((request, _response, next) => {
          if (request.url === '/') request.url = '/tests/accountIntegration/harness/index.html'
          next()
        })
      },
    }],
    define: {
      TIMBER_API_ORIGIN: JSON.stringify(apiOrigin),
      TIMBER_PUBLISHABLE_KEY: JSON.stringify(key),
      'import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_GATEWAY_ORIGIN': JSON.stringify(''),
      'import.meta.env.VITE_ENABLE_RELEASE_GATEWAY_SOURCE': JSON.stringify('true'),
    },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Expected a local harness server.')
  origin = `http://127.0.0.1:${address.port}`
})

test.afterAll(async () => { await server?.close() })

async function configure(context: BrowserContext, awards = false) {
  const gateway = new SyntheticGateway()
  await context.route('**/*', route => {
    const target = new URL(route.request().url()).origin
    return target === origin || target === apiOrigin ? route.continue() : route.abort()
  })
  await gateway.install(context)
  // A clean transfer and a quarantined Card are separate journeys. Preserve the same released
  // teaching in both, with an award-free progress projection for the clean test.
  if (!awards) await context.route(`${origin}/api/months/${currentMonthId}/progress`, async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    const progress = buildCurrentMonthProgressPayload(route.request().postDataJSON().completedChallengeIds)
    await route.fulfill({ json: {
      ...progress, thematicEarnedCount: 0, thematicTotalCount: 0, discoveries: [],
    } })
  })
  await context.addInitScript(() => {
    const key = 'bibleberry-reader-profile-v1'
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({
      schemaVersion: 1,
      origin: 'defaults',
      profile: {
        introStatus: 'completed',
        tutorialStatus: 'completed',
        guestInviteDismissed: false,
        appearance: { mode: 'followSeasons', chosenPaletteId: null },
      },
    }))
  })
  return gateway
}

async function open(page: Page, mode: 'transfer' | 'readback' = 'transfer', atlas?: Window['atlasMode']) {
  await page.addInitScript(({ transfer, atlas }) => {
    window.timberTransferEnabled = transfer
    window.atlasMode = atlas
  }, { transfer: mode === 'transfer', atlas })
  await page.goto(origin)
  await expect(button(page, 'Local account proof')).toBeVisible()
}

async function participate(page: Page) {
  await page.getByTestId('today-primary-cta').click()
  await button(page, 'Save Psalm 23:1 (WEB) to Saved Scripture').click()
  await expect(button(page, 'Remove Psalm 23:1 (WEB) from Saved Scripture')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Next').click()
  await button(page, 'Finish').click()
  await expect(page.getByTestId('today-primary-status')).toHaveText('Completed')
}

async function guestState(page: Page) {
  return page.evaluate(([participation, shelf]) => ({
    participation: localStorage.getItem(participation),
    shelf: localStorage.getItem(shelf),
  }), [guestKey, shelfKey])
}

async function readMail(email: string, previousMessage?: string) {
  async function mailJson(path: string) {
    try {
      const response = await fetch(`${mailOrigin}${path}`, { redirect: 'error', signal: AbortSignal.timeout(5_000) })
      if (response.ok) return await response.json()
    } catch { /* Keep mailbox responses out of diagnostics. */ }
    throw new Error('Local Mailpit request failed.')
  }
  const search = new URLSearchParams({ query: `to:${email}` })
  const deadline = Date.now() + 15_000
  do {
    const { messages } = await mailJson(`/api/v1/search?${search}`) as {
      messages: Array<{ ID: string; To: Array<{ Address: string }>; Subject: string }>
    }
    const message = messages?.find(item => item.ID !== previousMessage && item.To.some(to => to.Address === email))
    if (message) {
      const { HTML } = await mailJson(`/api/v1/message/${encodeURIComponent(message.ID)}`) as { HTML: string }
      const code = /<strong>(\d{6})<\/strong>/.exec(HTML)?.[1]
      if (!code || /<a\b/i.test(HTML) || message.Subject !== 'Bibleberry local sign-in code') {
        throw new Error('Mailpit did not return the expected code-only template.')
      }
      return { code, id: message.ID }
    }
    await delay(250)
  } while (Date.now() < deadline)
  throw new Error('No fresh sign-in code arrived in Mailpit.')
}

async function fillPrivate(page: Page, field: string, value: string) {
  // Locator.fill includes its value in Playwright's error call log. Keep it inside the page instead.
  await page.getByRole('textbox', { name: field }).evaluate((element, input) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setValue?.call(element, input)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

async function openAccountPanel(page: Page) {
  const panel = button(page, 'Local account proof')
  if (await panel.getAttribute('aria-expanded') === 'false') await panel.click()
}

async function signIn(page: Page, email: string, options: { wrongFirst?: boolean; after?: string } = {}) {
  await openAccountPanel(page)
  const before = await guestState(page)
  if (options.after) await delay(1_100)
  await fillPrivate(page, 'Email address', email)
  await button(page, 'Request code').click()
  await expect.poll(() => page.getByRole('textbox', { name: 'Verification code' }).isVisible()).toBe(true)
  const { code, id } = await readMail(email, options.after)
  if (options.wrongFirst) {
    await fillPrivate(page, 'Verification code', code === '000000' ? '000001' : '000000')
    await button(page, 'Verify code').click()
    await expect.poll(() => page.getByText('That code is incorrect. Check it or request a new code.').isVisible()).toBe(true)
    expect(await guestState(page)).toEqual(before)
    expect(await page.evaluate(() => window.timberTest.receiptSummary())).toBeNull()
  }
  await fillPrivate(page, 'Verification code', code)
  await button(page, 'Verify code').click()
  await expect.poll(() => page.getByText('Signed in.', { exact: true }).isVisible()).toBe(true)
  return id
}

function receipt(page: Page) {
  return page.evaluate(() => window.timberTest.receiptSummary())
}

async function savedRecord(page: Page) {
  const state = await guestState(page)
  const { savedScriptures, completedChallenges, earnedAwards } = JSON.parse(state.participation ?? '{}').data
  expect(savedScriptures).toHaveLength(1)
  return { scripture: savedScriptures[0], completed: completedChallenges[challengeId].completedOn, earnedAwards }
}

async function readback(page: Page, scriptureKey: string) {
  return page.evaluate(({ challengeId, scriptureKey }) => window.timberTest.readback(challengeId, scriptureKey),
    { challengeId, scriptureKey })
}

const freshEmail = () => `timber-${randomUUID()}@example.test`

test('real OTP transfers finished reading and saved Scripture, then a separate client reads them', async ({ browser, page, context }) => {
  test.skip(readerOnly, 'Requires the guarded disposable Supabase stack.')
  await configure(context)
  await open(page)
  await participate(page)
  const before = await guestState(page)
  const { scripture, completed } = await savedRecord(page)
  const email = freshEmail()
  const firstMail = await signIn(page, email, { wrongFirst: true })

  await expect(page.getByText(successText)).toContainText('completed Challenges and Saved Scripture')
  expect(await receipt(page)).toEqual({
    status: 'committed', mode: 'newAccountTransfer', revision: 1, unresolved: 0,
    guestCleared: false, receiptMatches: true,
  })
  await page.evaluate(() => window.timberTest.retryOriginal())
  await expect.poll(() => receipt(page)).toMatchObject({ status: 'alreadyCommittedDuplicate', revision: 1 })
  await expect(page.getByText(successText)).toHaveCount(0)
  expect(await guestState(page)).toEqual(before)

  const second = await browser.newContext()
  try {
    await configure(second)
    const reader = await second.newPage()
    await open(reader, 'readback')
    const empty = await guestState(reader)
    const secondMail = await signIn(reader, email, { after: firstMail })
    expect(secondMail !== firstMail).toBe(true)
    expect(await readback(reader, scripture.key)).toMatchObject({
      status: 'found', revision: 1, completed, scripture: scripture.savedOn, earnedCards: 0,
    })
    expect(await guestState(reader)).toEqual(empty)
    expect(await receipt(reader)).toBeNull()
    await button(reader, 'Sign out').click()
    await expect(reader.getByRole('textbox', { name: 'Email address' })).toBeVisible()
    await button(reader, 'Local account proof').click()
    await signIn(reader, freshEmail())
    expect(await readback(reader, scripture.key)).toEqual({ status: 'notFound' })
    expect(await receipt(reader)).toBeNull()
  } finally {
    await second.close()
  }
})

test('existing account Shelf wins while newly finished reading and Scripture merge', async ({ browser, page, context }) => {
  test.skip(readerOnly, 'Requires the guarded disposable Supabase stack.')
  await configure(context)
  await open(page)
  expect(await page.evaluate(() => window.timberTest.selectShelfFixture('2026-10'))).toBe(true)
  const email = freshEmail()
  const firstMail = await signIn(page, email)
  await expect(page.getByText(successText)).toBeVisible()
  expect(await receipt(page)).toMatchObject({ status: 'committed', revision: 1, mode: 'newAccountTransfer' })

  const other = await browser.newContext()
  try {
    await configure(other)
    const reader = await other.newPage()
    await open(reader)
    await participate(reader)
    expect(await reader.evaluate(() => window.timberTest.selectShelfFixture('2026-09'))).toBe(true)
    const before = await guestState(reader)
    const { scripture, completed } = await savedRecord(reader)
    await signIn(reader, email, { after: firstMail })
    await expect(reader.getByText(/Your account’s existing Shelf was kept/)).toBeVisible()
    await expect(reader.getByText(successText)).toContainText('completed Challenges and Saved Scripture')
    expect(await receipt(reader)).toMatchObject({
      status: 'committed', revision: 2, mode: 'existingAccountMerge', unresolved: 0,
      guestCleared: false, receiptMatches: true,
    })
    expect(await readback(reader, scripture.key)).toMatchObject({
      status: 'found', revision: 2, completed, scripture: scripture.savedOn, shelf: ['2026-10'],
    })
    expect(await guestState(reader)).toEqual(before)
  } finally {
    await other.close()
  }
})

test('real commit with a lost response stays unverified on duplicate retry and retains guest data', async ({ page, context }) => {
  test.skip(readerOnly, 'Requires the guarded disposable Supabase stack.')
  await configure(context)
  await open(page)
  await participate(page)
  const before = await guestState(page)
  const { scripture, completed } = await savedRecord(page)
  let committed = false
  await page.route(`${apiOrigin}${commitPath}`, async route => {
    if (route.request().method() !== 'POST' || committed) return route.fallback()
    try {
      const response = await route.fetch({ maxRedirects: 0 })
      const body = await response.json()
      committed = response.ok() && body.status === 'committed'
    } catch { /* Request and response details may contain credentials. */ }
    await route.abort('failed')
  })
  await signIn(page, freshEmail())
  await expect(button(page, 'Retry guest transfer')).toBeVisible()
  expect(committed).toBe(true)
  expect(await guestState(page)).toEqual(before)
  await button(page, 'Retry guest transfer').click()
  await expect(page.getByText('We could not verify the guest transfer. You can keep reading.')).toBeVisible()
  expect(await receipt(page)).toMatchObject({ status: 'alreadyCommittedDuplicate', revision: 1, guestCleared: false })
  expect(await readback(page, scripture.key)).toMatchObject({ status: 'found', revision: 1, completed, scripture: scripture.savedOn })
  await button(page, 'Recheck guest transfer').click()
  await expect(page.getByText(successText)).toHaveCount(0)
  expect(await guestState(page)).toEqual(before)
})

test('unverified guest Card stays quarantined and the guest copy is retained', async ({ page, context }) => {
  test.skip(readerOnly, 'Requires the guarded disposable Supabase stack.')
  await configure(context, true)
  await open(page)
  await participate(page)
  await expect.poll(async () => Object.keys((await savedRecord(page)).earnedAwards).length).toBe(1)
  const before = await guestState(page)
  const { scripture, completed } = await savedRecord(page)
  await signIn(page, freshEmail())
  await expect(page.getByText('Some guest activity still needs to be reconciled. You can keep reading.')).toBeVisible()
  expect(await receipt(page)).toMatchObject({ status: 'committed', unresolved: 1, guestCleared: false, receiptMatches: true })
  expect(await readback(page, scripture.key)).toMatchObject({ status: 'found', completed, earnedCards: 0 })
  expect(await guestState(page)).toEqual(before)
  await expect(page.getByText(successText)).toHaveCount(0)
})

test('acknowledgement claims serialize across tabs, persist after reload, and are account scoped', async ({ page, context }) => {
  await configure(context)
  await open(page, 'readback')
  const tab = await context.newPage()
  await open(tab, 'readback')
  const claim = (target: Page, account: string, revision = 1) =>
    target.evaluate(({ account, revision }) => window.timberTest.claimFixture(account, revision), { account, revision })
  const results = await Promise.all([claim(page, 'fixture-account-a'), claim(tab, 'fixture-account-a')])
  expect(results.filter(Boolean)).toHaveLength(1)
  await tab.reload()
  await expect(button(tab, 'Local account proof')).toBeVisible()
  expect(await claim(tab, 'fixture-account-a')).toBe(false)
  expect(await claim(tab, 'fixture-account-b')).toBe(true)
  expect(await claim(tab, 'fixture-account-a', 2)).toBe(true)
})

test('the isolated host preserves genuine guest Finish and Scripture across reload', async ({ page, context }) => {
  await configure(context)
  await open(page)
  await participate(page)
  const before = await guestState(page)
  const { scripture, earnedAwards } = await savedRecord(page)
  expect(scripture.key).toBeTruthy()
  expect(Object.keys(earnedAwards)).toHaveLength(0)
  await page.reload()
  await expect(page.getByTestId('today-primary-status')).toHaveText('Completed')
  expect(await guestState(page)).toEqual(before)
  expect(await receipt(page)).toBeNull()
})

async function signInWithFixture(page: Page, email = fixtureEmail, wrongFirst = false) {
  await openAccountPanel(page)
  await fillPrivate(page, 'Email address', email)
  await button(page, 'Request code').click()
  await expect(page.getByRole('textbox', { name: 'Verification code' })).toBeVisible()
  if (wrongFirst) {
    await fillPrivate(page, 'Verification code', '000000')
    await button(page, 'Verify code').click()
    await expect(page.getByText('That code is incorrect. Check it or request a new code.')).toBeVisible()
    expect(await receipt(page)).toBeNull()
  }
  await fillPrivate(page, 'Verification code', fixtureCode)
  await button(page, 'Verify code').click()
  await expect(page.getByText('Signed in.', { exact: true })).toBeVisible()
}

async function signOut(page: Page) {
  await button(page, 'Sign out').click()
  await expect(page.getByRole('textbox', { name: 'Email address' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.timberTest.status())).toBe('guest')
}

async function prepareAtlas(
  context: BrowserContext,
  fixture: ReturnType<typeof createAccountServiceFixture> | undefined,
  mode: 'transfer' | 'readback',
  lifecycle: Window['atlasMode'] = 'controlled',
) {
  await configure(context)
  await fixture?.install(context, apiOrigin)
  const page = await context.newPage()
  await open(page, mode, lifecycle)
  return page
}

function advanceToRenewal(page: Page) {
  return page.evaluate(() => window.timberTest.lifecycle!.advance(window.timberTest.msUntilExpiry()! - 59_000))
}

function backgroundAndResume(page: Page) {
  return page.evaluate(() => {
    window.timberTest.lifecycle!.background()
    window.timberTest.lifecycle!.foreground()
  })
}

function probe(page: Page, revision: number, claim = false) {
  return page.evaluate(([revision, claim]) => window.timberTest.probeAcknowledgement(revision, claim),
    [revision, claim] as const)
}

test('Atlas wire proof keeps the original receipt and claims with the bearer rotated during feedback', async ({ browser, context }) => {
  const fixture = createAccountServiceFixture()
  const page = await prepareAtlas(context, fixture, 'transfer')
  await participate(page)
  const guest = await guestState(page)
  const { scripture, completed } = await savedRecord(page)
  const held = fixture.holdNext(acknowledgementPath)
  try {
    await signInWithFixture(page, fixtureEmail, true)
    await held.dispatched
    const original = await receipt(page)
    expect(original).toMatchObject({ status: 'committed', revision: 1, guestCleared: false, receiptMatches: true })

    await backgroundAndResume(page)
    await expect.poll(() => fixture.events.users).toBe(2)
    await advanceToRenewal(page)
    await expect.poll(() => fixture.events.refreshes).toBe(1)
    await expect.poll(() => page.evaluate(() => window.timberTest.msUntilExpiry())).toBe(120_000)
    expect(await receipt(page)).toEqual(original)
    expect(fixture.events.commits).toHaveLength(1)
  } finally {
    held.release()
  }
  await expect(page.getByText(successText)).toBeVisible()
  expect(fixture.events.reads).toEqual([1])
  expect(fixture.events.claims).toEqual([2])

  const second = await browser.newContext()
  try {
    const other = await prepareAtlas(second, fixture, 'readback')
    await signInWithFixture(other)
    expect(await readback(other, scripture.key)).toMatchObject({
      status: 'found', revision: 1, completed, scripture: scripture.savedOn, earnedCards: 0,
    })
    expect(await probe(other, 1)).toBe(true)
    expect(await probe(other, 1, true)).toBe(false)
    expect(await probe(other, 2, true)).toBe('rejected')
    await expect(other.getByText(successText)).toHaveCount(0)
  } finally {
    await second.close()
  }
  expect(fixture.events.unauthorized).toBe(1)
  expect(await guestState(page)).toEqual(guest)
})

test('Atlas wire proof rechecks a lost claim and recovers after a transient network error and offline expiry', async ({ context }) => {
  const fixture = createAccountServiceFixture()
  fixture.loseNextClaim()
  const page = await prepareAtlas(context, fixture, 'transfer')
  await participate(page)
  const guest = await guestState(page)
  await signInWithFixture(page)
  await expect(button(page, 'Recheck guest transfer')).toBeVisible()
  const original = await receipt(page)
  expect(original).toMatchObject({ status: 'committed', revision: 1, receiptMatches: true })
  await button(page, 'Recheck guest transfer').click()
  await expect(button(page, 'Recheck guest transfer')).toHaveCount(0)
  expect(fixture.events.reads).toEqual([1, 1])
  expect(fixture.events.claims).toEqual([1])

  fixture.failNextUser()
  await backgroundAndResume(page)
  await expect.poll(() => page.evaluate(() => window.timberTest.status())).toBe('expired')
  const { scripture } = await savedRecord(page)
  expect(await readback(page, scripture.key)).toEqual({ status: undefined })
  await page.evaluate(() => {
    window.timberTest.lifecycle!.setOnline(false)
    window.timberTest.lifecycle!.setOnline(true)
  })
  await expect.poll(() => page.evaluate(() => window.timberTest.status())).toBe('authenticated')
  await expect.poll(() => fixture.events.reads).toEqual([1, 1, 1])
  await page.evaluate(() => {
    window.timberTest.lifecycle!.setOnline(false)
    window.timberTest.lifecycle!.advance(121_000)
  })
  await expect.poll(() => page.evaluate(() => window.timberTest.status())).toBe('expired')
  expect(await readback(page, scripture.key)).toEqual({ status: undefined })
  expect(fixture.events.refreshes).toBe(0)
  await page.evaluate(() => window.timberTest.lifecycle!.setOnline(true))
  await expect.poll(() => page.evaluate(() => window.timberTest.status())).toBe('authenticated')
  await expect.poll(() => fixture.events.reads).toEqual([1, 1, 1, 2])
  expect(fixture.events.refreshes).toBe(1)
  expect(await receipt(page)).toEqual(original)
  expect(fixture.events.commits).toHaveLength(1)
  expect(fixture.events.claims).toEqual([1])
  await expect(page.getByText(successText)).toHaveCount(0)
  expect(await guestState(page)).toEqual(guest)
})

test('Atlas wire proof retries the original key and refuses evidence from a duplicate envelope', async ({ context }) => {
  const fixture = createAccountServiceFixture()
  fixture.loseNextCommit()
  const page = await prepareAtlas(context, fixture, 'transfer')
  await participate(page)
  const guest = await guestState(page)
  await signInWithFixture(page)
  await expect(button(page, 'Retry guest transfer')).toBeVisible()
  await button(page, 'Retry guest transfer').click()
  await expect(page.getByText('We could not verify the guest transfer. You can keep reading.')).toBeVisible()
  expect(await receipt(page)).toMatchObject({ status: 'alreadyCommittedDuplicate', revision: 1, guestCleared: false })
  expect(fixture.events.commits).toHaveLength(2)
  const [first, retry] = fixture.events.commits
  expect(retry.idempotencyKey).toBe(first.idempotencyKey)
  expect(retry.guestPayloadFingerprint).toBe(first.guestPayloadFingerprint)
  expect(fixture.events.claims).toEqual([])
  expect(await guestState(page)).toEqual(guest)
})

test('Atlas wire proof cancels late feedback, readback and lifecycle across installation changes', async ({ context }) => {
  const fixture = createAccountServiceFixture()
  const page = await prepareAtlas(context, fixture, 'transfer')
  await participate(page)
  const guest = await guestState(page)
  const { scripture } = await savedRecord(page)
  await page.evaluate(path => window.timberTest.heldResponse!.hold(path, true), acknowledgementPath)
  try {
    await signInWithFixture(page)
    await expect.poll(() => page.evaluate(() => window.timberTest.heldResponse!.arrived())).toBe(true)
    expect(fixture.events.claims).toEqual([1])
    await signOut(page)
    await signInWithFixture(page)
    expect(await receipt(page)).toBeNull()
  } finally {
    await page.evaluate(() => window.timberTest.heldResponse!.release())
  }
  await expect(page.getByText(successText)).toHaveCount(0)
  const readPath = '/rest/v1/rpc/get_account_participation'
  await page.evaluate(path => window.timberTest.heldResponse!.hold(path), readPath)
  const reading = readback(page, scripture.key)
  try {
    await expect.poll(() => page.evaluate(() => window.timberTest.heldResponse!.arrived())).toBe(true)
    await signOut(page)
    await signInWithFixture(page)
  } finally {
    await page.evaluate(() => window.timberTest.heldResponse!.release())
  }
  expect(await reading).toEqual({ status: undefined })
  expect(await readback(page, scripture.key)).toMatchObject({ status: 'found', revision: 1 })
  await signOut(page)
  await signInWithFixture(page, fixtureOtherEmail)
  expect(await readback(page, scripture.key)).toEqual({ status: 'notFound' })
  expect(await receipt(page)).toBeNull()

  const checking = fixture.holdNext('/auth/v1/user')
  try {
    await backgroundAndResume(page)
    await checking.dispatched
    await page.evaluate(() => window.timberTest.lifecycle!.background())
    checking.release()
    await expect.poll(() => page.evaluate(() => window.timberTest.lifecycle!.pendingTimers())).toBe(0)
    await page.evaluate(() => window.timberTest.lifecycle!.foreground())
    await expect.poll(() => fixture.events.users).toBe(6)
  } finally {
    checking.release()
  }
  await page.evaluate(() => window.timberTest.heldResponse!.hold('/auth/v1/user'))
  await backgroundAndResume(page)
  await expect.poll(() => page.evaluate(() => window.timberTest.heldResponse!.arrived())).toBe(true)
  await page.evaluate(() => {
    window.timberTest.dispose()
    window.timberTest.heldResponse!.release()
    window.timberTest.lifecycle!.foreground()
    window.timberTest.lifecycle!.advance(600_000)
  })
  await expect.poll(() => page.evaluate(() => window.timberTest.status())).toBe('guest')
  expect(await page.evaluate(() => window.timberTest.lifecycle!.pendingTimers())).toBe(0)
  expect(await readback(page, scripture.key)).toEqual({ status: undefined })
  expect(fixture.events.commits).toHaveLength(1)
  expect(fixture.events.claims).toEqual([1])
  expect(await guestState(page)).toEqual(guest)
})

test('Atlas real OTP, proactive renewal and receipt claim across independent clients', async ({ browser, context }) => {
  test.skip(readerOnly, 'Requires the guarded disposable Supabase stack.')
  const page = await prepareAtlas(context, undefined, 'transfer')
  await participate(page)
  const guest = await guestState(page)
  const { scripture, completed } = await savedRecord(page)
  let commits = 0
  page.on('request', request => {
    if (new URL(request.url()).pathname === commitPath && request.method() === 'POST') commits++
  })
  const email = freshEmail()
  const firstMail = await signIn(page, email, { wrongFirst: true })
  await expect(page.getByText(successText)).toBeVisible()
  const original = await receipt(page)
  expect(original).toMatchObject({ status: 'committed', revision: 1, guestCleared: false, receiptMatches: true })
  const reverified = page.waitForResponse(response => new URL(response.url()).pathname === '/auth/v1/user' && response.ok())
  await backgroundAndResume(page)
  await reverified
  const rotated = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token' && response.ok()
  })
  const verifiedRotation = page.waitForResponse(response => new URL(response.url()).pathname === '/auth/v1/user' && response.ok())
  await advanceToRenewal(page)
  await Promise.all([rotated, verifiedRotation])
  expect(await receipt(page)).toEqual(original)
  expect(commits).toBe(1)
  await expect(page.getByText(successText)).toBeVisible()
  expect(await guestState(page)).toEqual(guest)

  const second = await browser.newContext()
  try {
    const other = await prepareAtlas(second, undefined, 'readback', 'browser')
    await signIn(other, email, { after: firstMail })
    expect(await readback(other, scripture.key)).toMatchObject({
      status: 'found', revision: 1, completed, scripture: scripture.savedOn, earnedCards: 0,
    })
    expect(await probe(other, 1)).toBe(true)
    expect(await probe(other, 1, true)).toBe(false)
    expect(await probe(other, 2, true)).toBe('rejected')
    await expect(other.getByText(successText)).toHaveCount(0)
  } finally {
    await second.close()
  }
})

test('Atlas real claim with a lost response is acknowledged on recheck without transfer replay', async ({ context }) => {
  test.skip(readerOnly, 'Requires the guarded disposable Supabase stack.')
  const page = await prepareAtlas(context, undefined, 'transfer', 'browser')
  await participate(page)
  const guest = await guestState(page)
  let claims = 0
  let won = false
  await page.route(`${apiOrigin}${acknowledgementPath}`, async route => {
    const request = route.request()
    if (request.method() !== 'POST' || !request.postDataJSON().p_claim) return route.fallback()
    claims++
    if (claims !== 1) return route.fallback()
    try {
      const response = await route.fetch({ maxRedirects: 0 })
      won = response.ok() && await response.json() === true
    } catch { /* Keep request and response details out of diagnostics. */ }
    await route.abort('failed')
  })
  const email = freshEmail()
  const mail = await signIn(page, email)
  await expect(button(page, 'Recheck guest transfer')).toBeVisible()
  expect(won).toBe(true)
  await button(page, 'Recheck guest transfer').click()
  await expect(button(page, 'Recheck guest transfer')).toHaveCount(0)
  expect(claims).toBe(1)
  expect(await receipt(page)).toMatchObject({ status: 'committed', revision: 1, guestCleared: false })
  await expect(page.getByText(successText)).toHaveCount(0)
  await signOut(page)
  await signIn(page, email, { after: mail })
  expect(await receipt(page)).toBeNull()
  expect(claims).toBe(1)
  expect(await guestState(page)).toEqual(guest)
})
