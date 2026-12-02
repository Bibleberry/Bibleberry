import { test, expect } from '../smoke/helpers/frameSafeTest'
import { createServer, type ViteDevServer } from 'vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
let viteServer: ViteDevServer | null = null
let harnessRootUrl = ''

test.describe('R08-2 Reader-facing Historical Library Catalogue', () => {
  let uncaughtErrors: Error[] = []
  let unexpectedRequests: string[] = []

  test.beforeAll(async () => {
    viteServer = await createServer({
      configFile: resolve(repositoryRoot, 'vite.config.ts'),
      root: repositoryRoot,
      server: {
        host: '127.0.0.1',
        port: 0,
        strictPort: false,
      },
      logLevel: 'silent',
    })
    await viteServer.listen()
    const address = viteServer.httpServer?.address()
    if (!address || typeof address === 'string') {
      throw new Error('Failed to start Vite dev server for Historical Library test harness')
    }
    harnessRootUrl = `http://127.0.0.1:${address.port}/tests/library/harness/index.html`
  })

  test.afterAll(async () => {
    await viteServer?.close()
    viteServer = null
  })

  test.beforeEach(async ({ page }) => {
    uncaughtErrors = []
    unexpectedRequests = []
    page.on('pageerror', err => uncaughtErrors.push(err))
    page.on('request', req => {
      const url = req.url()
      // Enforce zero direct Sanity queries from the browser
      if (url.includes('api.sanity.io')) {
        unexpectedRequests.push(url)
      }
    })


  })

  test.afterEach(() => {
    expect(uncaughtErrors).toEqual([])
    expect(unexpectedRequests).toEqual([])
  })

  test('multi-page catalogue loads newest-first, shows earlier months on request, and opens a returned month', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=multi-page`)

    await expect(page.getByRole('heading', { name: 'Past Months', level: 2 })).toBeVisible()
    await expect(page.getByRole('searchbox')).toHaveCount(0)

    const octCard = page.locator('.library-card[data-year-month="2026-10"]')
    const sepCard = page.locator('.library-card[data-year-month="2026-09"]')
    await expect(octCard).toHaveAccessibleName('October 2026: Walk in Gratitude')
    await expect(octCard.locator('img')).toHaveCount(0)
    await expect(sepCard).toHaveAccessibleName('September 2026: Steadfast Hope')

    const loadMoreBtn = page.getByRole('button', { name: 'Show Earlier Months' })
    await expect(loadMoreBtn).toBeEnabled()
    await loadMoreBtn.click()

    await expect(page.locator('.library-card[data-year-month="2026-08"]')).toHaveAccessibleName('August 2026: Abiding Peace')
    await expect(page.locator('.library-card')).toHaveCount(3)
    await expect(loadMoreBtn).toHaveCount(0)

    await octCard.click()
    await expect(page.getByTestId('last-opened-month')).toHaveText('Opened: 2026-10')
  })

  test('an empty catalogue is a calm ordinary state, not an error', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=empty`)

    await expect(page.getByTestId('library-empty')).toHaveText('No past months yet.')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.locator('.library-card')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Show Earlier Months' })).toHaveCount(0)
  })

  test('a sparse first window (items=[] with hasMore=true) keeps the continuation action', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=sparse-initial`)

    await expect(page.getByTestId('library-empty')).toHaveCount(0)
    const continuationBtn = page.getByRole('button', { name: 'Show Earlier Months' })
    await continuationBtn.click()
    await expect(page.locator('.library-card[data-year-month="2026-07"]')).toBeVisible()
    await expect(continuationBtn).toHaveCount(0)
  })

  test('an intermediate sparse page keeps earlier months and the continuation action', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=sparse-middle`)

    await expect(page.locator('.library-card[data-year-month="2026-10"]')).toBeVisible()
    const loadMoreBtn = page.getByRole('button', { name: 'Show Earlier Months' })
    await loadMoreBtn.click()
    await expect(page.locator('.library-card[data-year-month="2026-10"]')).toBeVisible()
    await loadMoreBtn.click()
    await expect(page.locator('.library-card[data-year-month="2026-08"]')).toBeVisible()
    await expect(loadMoreBtn).toHaveCount(0)
  })

  test('deduplicates overlapping months across page boundaries', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=duplicate-months`)

    await expect(page.locator('.library-card')).toHaveCount(2)
    await page.getByRole('button', { name: 'Show Earlier Months' }).click()
    const cards = page.locator('.library-card')
    await expect(cards).toHaveCount(3)
    await expect(cards.nth(0)).toHaveAttribute('data-year-month', '2026-10')
    await expect(cards.nth(1)).toHaveAttribute('data-year-month', '2026-09')
    await expect(cards.nth(2)).toHaveAttribute('data-year-month', '2026-08')
  })

  test('a request failure is an alert with a working retry, distinct from an empty catalogue', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=error-retry`)

    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Past months could not be loaded.')
    await expect(page.getByTestId('library-empty')).toHaveCount(0)
    await alert.getByRole('button', { name: 'Try Again' }).click()

    await expect(page.locator('.library-card[data-year-month="2026-10"]')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('a validation failure is an alert with retry and exposes no internal diagnostics', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=validation-error`)

    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Past months could not be loaded.')
    await expect(alert.getByRole('button', { name: 'Try Again' })).toBeVisible()
    await expect(page.getByTestId('library-empty')).toHaveCount(0)
    await expect(page.getByText('must be strictly earlier than')).toHaveCount(0)
  })

  test('keyboard: Tab reaches the first month and Enter opens it', async ({ page }) => {
    await page.goto(`${harnessRootUrl}?scenario=multi-page`)

    const openOctBtn = page.getByRole('button', { name: 'October 2026: Walk in Gratitude' })
    await expect(openOctBtn).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(openOctBtn).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('last-opened-month')).toHaveText('Opened: 2026-10')
  })
})
