import { expect, test, type Page } from '@playwright/test'

const harness = '/tests/accountFeedback/harness/index.html'

async function releaseVerification(page: Page) {
  await page.evaluate(() => { window.dispatchEvent(new Event('release-synthetic-verification')) })
}

test('announces confirmed activity once, leaves normal focus and navigation available, and suppresses reload and replay', async ({ page }) => {
  await page.goto(`${harness}?scenario=conflict&holdVerification`)
  const status = page.getByRole('status')
  await expect(status).toHaveAttribute('aria-atomic', 'true')
  await expect(status).toBeEmpty()
  const signIn = page.getByRole('button', { name: 'Sign in with synthetic account' })
  await signIn.focus()
  await page.keyboard.press('Enter')
  await expect(status).toContainText('Finishing the guest transfer')
  await releaseVerification(page)
  await expect(status).toContainText(
    'Your guest activity has been combined with your account, including completed Challenges, Saved Scripture, earned Scripture Cards with their dates, and resumable reading.',
  )
  await expect(status).toContainText(
    'Your account’s existing Shelf was kept, while your reading history is available in Library and your saved items are available in Collections.',
  )
  expect(await status.ariaSnapshot()).toContain('- status:')
  await expect(signIn).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const name of ['Today', 'Library', 'Collections', 'More']) {
    await expect(page.getByRole('navigation').getByRole('link', { name })).toBeVisible()
  }

  await page.getByRole('button', { name: 'Replay receipt' }).click()
  await expect(status).toContainText('Finishing the guest transfer')
  await releaseVerification(page)
  await expect(status).toBeEmpty()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(status).toBeEmpty()
  await page.reload()
  await signIn.click()
  await expect(status).toContainText('Finishing the guest transfer')
  await releaseVerification(page)
  await expect(status).toBeEmpty()
  const keys = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('synthetic-439:')))
  expect(keys).toHaveLength(1)
})

test('identical Shelf selections omit precedence copy', async ({ page }) => {
  await page.goto(harness)
  const status = page.getByRole('status')
  await page.getByRole('button', { name: 'Sign in with synthetic account' }).click()
  await expect(status).toContainText('Your guest activity has been combined with your account')
  await expect(status).not.toContainText('Shelf')
  await expect(status).not.toContainText('Library')
})

test('handles failed sync with a keyboard retry, keeps focus during pending and supports normal continuation', async ({ page }) => {
  await page.goto(`${harness}?scenario=failure&holdVerification`)
  const status = page.getByRole('status')
  await page.getByRole('button', { name: 'Sign in with synthetic account' }).click()
  await expect(status).toContainText('The guest transfer could not finish')
  await expect(status).not.toContainText('has been combined')
  const retry = page.getByRole('button', { name: 'Retry guest transfer' })
  await page.getByRole('button', { name: 'Replay receipt' }).focus()
  await page.keyboard.press('Tab')
  await expect(retry).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(retry).toHaveAttribute('aria-disabled', 'true')
  await expect(retry).toBeFocused()
  await releaseVerification(page)
  await expect(status).toContainText('Your guest activity has been combined with your account')
  await expect(status).toBeFocused()
  await page.keyboard.press('Tab')
  const continueReading = page.getByRole('link', { name: 'Continue reading' })
  await expect(continueReading).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#continue$/)
})

for (const scenario of ['partial', 'unverified']) {
  test(`${scenario} transfer stays factual and recheck remains nonblocking`, async ({ page }) => {
    await page.goto(`${harness}?scenario=${scenario}`)
    await page.getByRole('button', { name: 'Sign in with synthetic account' }).click()
    const status = page.getByRole('status')
    const message = scenario === 'partial' ? 'still needs to be reconciled' : 'could not verify'
    await expect(status).toContainText(message)
    const recheck = page.getByRole('button', { name: 'Recheck guest transfer' })
    await recheck.focus()
    await page.keyboard.press('Enter')
    await expect(status).toContainText(message)
    await expect(recheck).toBeFocused()
    await expect(status).not.toContainText('has been combined')
    await expect(page.getByRole('link', { name: 'Continue reading' })).toBeVisible()
  })
}
