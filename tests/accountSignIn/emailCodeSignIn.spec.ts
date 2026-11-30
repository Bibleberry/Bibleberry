import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createServer } from 'vite'
import type { ViteDevServer } from 'vite'
import type { AuthUnauthorizedReason } from '../../src/accountAuth/types.ts'
import type {} from './harness/main.tsx'

let server: ViteDevServer
let origin: string

test.beforeAll(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('Expected loopback harness server')
  origin = `http://127.0.0.1:${address.port}`
})

test.afterAll(async () => { await server?.close() })

async function openHarness(page: Page, query = '') {
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort())
  await page.goto(`${origin}/tests/accountSignIn/harness/index.html${query}`)
  await expect(emailInput(page)).toBeVisible()
}

const emailInput = (page: Page) => page.getByRole('textbox', { name: 'Email address' })
const codeInput = (page: Page) => page.getByRole('textbox', { name: 'Verification code' })
const status = (page: Page, message: string) => page.getByRole('status').filter({ hasText: message })
const failure = (reason: AuthUnauthorizedReason) =>
  ({ status: 'unauthorized' as const, reason, message: 'raw provider marker private@example.test' })

async function requestCode(page: Page) {
  await emailInput(page).fill('reader@example.test')
  await emailInput(page).press('Enter')
  await expect(status(page, 'Requesting a code')).toBeVisible()
}

async function finishRequest(page: Page, index = 0, destination = 'r***@example.test') {
  await page.evaluate(({ index, destination }) => window.emailSignInHarness.finishRequest(index, {
    status: 'challengeRequired',
    challenge: { method: 'emailOtp', challengeId: `private-challenge-${index}`, maskedDestination: destination },
  }), { index, destination })
  await expect(codeInput(page)).toBeFocused()
}

async function submitCode(page: Page, code = '012345') {
  await codeInput(page).fill(code)
  await codeInput(page).press('Enter')
  await expect(status(page, 'Verifying code')).toBeVisible()
}

test('optional keyboard flow validates email and code, guards duplicate actions and displays only safe status', async ({ page }) => {
  await openHarness(page)
  await expect(status(page, 'Guest mode.')).toBeVisible()
  await expect(page.getByText('Sign-in is optional. You can continue as a guest.')).toBeVisible()
  expect(await page.evaluate(() => window.emailSignInHarness.calls())).toEqual({
    submittedEmails: [],
    verificationInputs: [],
  })

  await page.keyboard.press('Tab')
  await expect(emailInput(page)).toBeFocused()
  await emailInput(page).fill('invalid')
  await emailInput(page).press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.')
  await expect(emailInput(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(emailInput(page)).toHaveAccessibleDescription(/Enter a valid email address/)

  await requestCode(page)
  await emailInput(page).press('Enter')
  await expect(page.getByRole('button', { name: 'Request code' })).toHaveAttribute('aria-disabled', 'true')
  expect(await page.evaluate(() => window.emailSignInHarness.calls().submittedEmails)).toEqual(['reader@example.test'])

  await finishRequest(page)
  await expect(codeInput(page)).toHaveAccessibleDescription('Enter the six-digit code for r***@example.test.')
  await expect(codeInput(page)).toHaveAttribute('inputmode', 'numeric')
  await expect(codeInput(page)).toHaveAttribute('autocomplete', 'one-time-code')
  for (const code of ['12345', '0123456', '12x345']) {
    await codeInput(page).fill(code)
    await codeInput(page).press('Enter')
    await expect(page.getByRole('alert')).toHaveText('Enter the six digits from your email.')
    await expect(codeInput(page)).toHaveAccessibleDescription(/Enter the six digits from your email/)
  }

  await submitCode(page)
  await codeInput(page).press('Enter')
  expect(await page.evaluate(() => window.emailSignInHarness.calls().verificationInputs)).toEqual([
    { challengeId: 'private-challenge-0', code: '012345' },
  ])
  await page.evaluate(() => window.emailSignInHarness.finishVerification(0, 'authenticated'))
  await expect(status(page, 'Signed in. Progress sync has not started.')).toBeFocused()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(/synthetic-private|550e8400|private-challenge|reader@example/)
  await page.evaluate(() => window.emailSignInHarness.signOut())
  await expect(emailInput(page)).toBeFocused()
  await expect(emailInput(page)).toHaveValue('')
})

test('handles request and verification failures with safe retry and an explicit fresh code', async ({ page }) => {
  await openHarness(page)
  await requestCode(page)
  await page.evaluate(result => window.emailSignInHarness.finishRequest(0, result), failure('rateLimited'))
  await expect(page.getByRole('alert')).toContainText('Too many attempts')
  await expect(emailInput(page)).toHaveValue('reader@example.test')

  await emailInput(page).press('Enter')
  await page.evaluate(() => window.emailSignInHarness.finishRequest(1, {
    status: 'networkError', retryable: true, message: 'raw provider marker',
  }))
  await expect(page.getByRole('alert')).toContainText('Could not connect')
  await emailInput(page).press('Enter')
  await finishRequest(page, 2, 'unmasked@example.test')
  await expect(codeInput(page)).toHaveAccessibleDescription('Enter the six-digit code for your email address.')

  await submitCode(page)
  await page.evaluate(result => window.emailSignInHarness.finishVerification(0, result), failure('invalidOtpCode'))
  await expect(page.getByRole('alert')).toContainText('That code is incorrect')
  await expect(codeInput(page)).toBeFocused()
  await expect(codeInput(page)).toHaveAttribute('aria-invalid', 'true')

  await submitCode(page, '234567')
  await page.evaluate(() => window.emailSignInHarness.finishVerification(1, {
    status: 'networkError', retryable: true, message: 'raw provider marker',
  }))
  await expect(page.getByRole('alert')).toContainText('Could not connect')
  await codeInput(page).press('Enter')
  await page.evaluate(result => window.emailSignInHarness.finishVerification(2, result), failure('rateLimited'))
  await expect(page.getByRole('alert')).toContainText('Too many attempts')
  await codeInput(page).press('Enter')
  await page.evaluate(result => window.emailSignInHarness.finishVerification(3, result), failure('challengeExpired'))
  await expect(page.getByRole('alert')).toHaveText('That code has expired. Request a new code.')
  await expect(emailInput(page)).toBeFocused()

  await emailInput(page).press('Enter')
  await finishRequest(page, 3)
  await expect(codeInput(page)).toHaveValue('')
  await page.getByRole('button', { name: 'Request new code' }).click()
  await finishRequest(page, 4)
  await submitCode(page)
  expect(await page.evaluate(() => window.emailSignInHarness.calls().verificationInputs.at(-1)?.challengeId))
    .toBe('private-challenge-4')
  await page.evaluate(() => window.emailSignInHarness.finishVerification(4, 'unverified'))
  await expect(page.getByRole('alert')).toContainText('Could not verify your session')
  await expect(status(page, 'Signed in.')).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(/raw provider marker|private@example|unmasked@example/)
})

test('cancels a pending request and ignores its late response after a fresh attempt', async ({ page }) => {
  await openHarness(page)
  await requestCode(page)
  await page.getByRole('button', { name: 'Cancel sign-in' }).click()
  await expect(emailInput(page)).toBeFocused()
  await expect(emailInput(page)).toHaveValue('')
  await expect(status(page, 'Sign-in cancelled')).toBeVisible()
  expect(await page.evaluate(() => window.emailSignInHarness.aborted('request', 0))).toBe(true)

  await requestCode(page)
  await page.evaluate(() => window.emailSignInHarness.finishRequest(0, {
    status: 'challengeRequired',
    challenge: { method: 'emailOtp', challengeId: 'stale', maskedDestination: 's***@example.test' },
  }))
  await expect(status(page, 'Requesting a code')).toBeVisible()
  await finishRequest(page, 1)
  await codeInput(page).press('Escape')
  await expect(emailInput(page)).toBeFocused()
  await expect(status(page, 'Sign-in cancelled')).toBeVisible()
})

test('unmount aborts verification and a late success cannot sign in on remount', async ({ page }) => {
  await openHarness(page)
  await requestCode(page)
  await finishRequest(page)
  await submitCode(page)
  await page.evaluate(() => window.emailSignInHarness.mount(false))
  await expect(page.getByRole('heading', { name: 'Sign in with email' })).toHaveCount(0)
  expect(await page.evaluate(() => window.emailSignInHarness.aborted('verify', 0))).toBe(true)
  await page.evaluate(() => {
    window.emailSignInHarness.finishVerification(0, 'authenticated')
    window.emailSignInHarness.mount()
  })
  await expect(emailInput(page)).toHaveValue('')
  await expect(status(page, 'Signed in.')).toHaveCount(0)
  expect(await page.evaluate(() => window.emailSignInHarness.state())).toBe('guest')
})

test('unmount discards an outstanding challenge and remount starts with a blank email form', async ({ page }) => {
  await openHarness(page)
  await requestCode(page)
  await finishRequest(page)
  await codeInput(page).fill('012345')
  await page.evaluate(() => window.emailSignInHarness.mount(false))
  await expect(codeInput(page)).toHaveCount(0)
  expect(await page.evaluate(() => window.emailSignInHarness.state())).toBe('guest')
  await page.evaluate(() => window.emailSignInHarness.mount())
  await expect(emailInput(page)).toHaveValue('')
})

test('controller session expiry is distinct from code expiry and allows fresh sign-in', async ({ page }) => {
  await openHarness(page)
  await page.evaluate(() => window.emailSignInHarness.restore())
  await expect(status(page, 'Your session has ended.')).toBeVisible()
  await requestCode(page)
  await finishRequest(page)
  await expect(status(page, 'Signed in.')).toHaveCount(0)
})

for (const [mode, message] of [
  ['fail', 'Progress sync could not be completed.'],
  ['unverified', 'Progress sync could not be verified.'],
  ['unresolved', 'Progress sync could not be verified.'],
  ['verified', 'Progress sync completed.'],
  ['duplicate', 'Progress sync completed.'],
]) {
  test(`auth and progress status stay distinct with ${mode} sync evidence`, async ({ page }) => {
    await openHarness(page, `?sync=${mode}`)
    await requestCode(page)
    await finishRequest(page)
    await submitCode(page)
    await page.evaluate(() => window.emailSignInHarness.finishVerification(0, 'authenticated'))
    if (mode === 'fail') {
      await expect(status(page, 'Signed in. Progress sync is in progress.')).toBeVisible()
      await page.evaluate(() => window.emailSignInHarness.failSync())
    }
    await expect(status(page, `Signed in. ${message}`)).toBeVisible()
    await expect(page.locator('main')).not.toContainText('raw provider marker')
  })
}

for (const width of [320, 375]) {
  test(`reflows with 200% text at ${width}px across the keyboard flow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 })
    await openHarness(page)
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    expect(await fits()).toBe(true)
    await requestCode(page)
    await finishRequest(page, 0, `r***@${'a'.repeat(63)}.example.test`)
    await codeInput(page).press('Enter')
    await expect(page.getByRole('alert')).toBeVisible()
    expect(await fits()).toBe(true)
    await expect(codeInput(page)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Verify code' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Request new code' })).toBeFocused()
    await page.keyboard.press('Tab')
    const cancel = page.getByRole('button', { name: 'Cancel sign-in' })
    await expect(cancel).toBeFocused()
    expect(await cancel.evaluate(element => getComputedStyle(element).outlineStyle)).not.toBe('none')
    await page.keyboard.press('Enter')
    await expect(emailInput(page)).toBeFocused()
  })
}
