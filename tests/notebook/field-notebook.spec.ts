import { test, expect } from '../smoke/helpers/frameSafeTest'
import { createServer, type ViteDevServer } from 'vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PARTICIPATION_STORAGE_KEY = 'bibleberry-reader-participation-v1'
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW0cAAAAASUVORK5CYII=',
  'base64',
)

let viteServer: ViteDevServer | null = null
let baseUrl = ''

test.describe('R14-7 Field Notebook Earned-Only Collection', () => {
  let uncaughtErrors: Error[] = []
  let apiRequestUrls: string[] = []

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
      throw new Error('Failed to start Vite dev server for Field Notebook harness')
    }
    baseUrl = `http://127.0.0.1:${address.port}/tests/notebook/harness/index.html`
  })

  test.afterAll(async () => {
    await viteServer?.close()
    viteServer = null
  })

  test.beforeEach(async ({ page }) => {
    uncaughtErrors = []
    apiRequestUrls = []
    page.on('pageerror', err => uncaughtErrors.push(err))
    await page.route('**/api/**', route => {
      apiRequestUrls.push(route.request().url())
      return route.abort()
    })
    await page.route('https://cdn.sanity.io/images/**', route =>
      route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG_BUFFER }),
    )
  })

  test.afterEach(() => {
    expect(uncaughtErrors).toEqual([])
    expect(apiRequestUrls).toEqual([])
  })

  test('renders an honest empty state, then groups earned Cards by publication month newest first, with viewer focus and flag isolation', async ({ page }) => {
    await page.goto(baseUrl)
    await expect(page.getByRole('heading', { name: 'Field Notebook', exact: true })).toBeVisible()

    // 1. Empty collection: no calendar, placeholders, year controls or search.
    await expect(page.getByText('0 Challenges Completed', { exact: true })).toBeVisible()
    await expect(page.getByText('No Scripture Cards yet.')).toBeVisible()
    await expect(page.getByText('Special Experiences')).toHaveCount(0)
    await expect(page.getByText(/Coming soon|Publication Months|All Earned Cards|By Year/i)).toHaveCount(0)
    await expect(page.getByRole('searchbox')).toHaveCount(0)

    // 2. Earn awards while the Notebook is already open; a reread counts once.
    await page.getByRole('button', { name: 'Seed Earned Awards & Completions' }).click()
    await expect(page.getByText('2 Challenges Completed', { exact: true })).toBeVisible()

    // 3. Only months with earned Cards, newest first; late-earned February 2024 stays under its publication month.
    const monthHeadings = page.locator('.notebook-cards-header h2')
    await expect(monthHeadings).toHaveText(['November 2026', 'January 2026', 'December 2025', 'February 2024'])
    await expect(page.locator('.notebook-card__title')).toHaveText([
      'A Light for the Path',
      'Full-Month Scripture Card',
      'New Every Morning',
      'Prince of Peace',
      'Spring of Living Water',
    ])
    const february = page.getByRole('region', { name: 'February 2024', exact: true })
    await expect(february.getByText('Published February 2024')).toBeVisible()
    await expect(february.getByText('Earned November 12, 2026')).toBeVisible()
    await expect(page.getByText('Card snapshot unavailable — your earned award record is preserved.')).toBeVisible()

    // 4. Open A Light for the Path in EarnedScriptureCardViewer, verify focus restoration & flags
    const lightTrigger = page.getByRole('button', { name: /Open Scripture Card: A Light for the Path/i })
    await lightTrigger.focus()
    await lightTrigger.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('A Light for the Path')
    await expect(dialog).toContainText('Psalm 119:105')
    await expect(dialog).toContainText('Your word is a lamp to my feet')

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(lightTrigger).toBeFocused()

    // Verify ONLY light-path has cardViewed: true and hubAnnouncementAcked remains false across all awards
    const storedAwards = await page.evaluate(storageKey => {
      return JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')?.data?.earnedAwards
    }, PARTICIPATION_STORAGE_KEY)
    expect(storedAwards['card:monthly:2026-11:light-path'].cardViewed).toBe(true)
    expect(storedAwards['card:monthly:2026-11:light-path'].hubAnnouncementAcked).toBe(false)
    expect(storedAwards['card:monthly:2026-11:light-path'].earnedOn).toBe('2026-11-08')
    expect(storedAwards['card:monthly:2024-02:living-water'].cardViewed).toBe(false)
    expect(storedAwards['card:monthly:2024-02:living-water'].hubAnnouncementAcked).toBe(false)
    const readNotebookAcknowledgements = () => page.evaluate(storageKey =>
      JSON.parse(localStorage.getItem(storageKey) ?? 'null')?.data?.notebookAcknowledgedAwardIds ?? [],
    PARTICIPATION_STORAGE_KEY)
    expect(await readNotebookAcknowledgements()).toEqual([])

    // 5. Reentering acknowledges the awards globally and preserves each Card's marker.
    await page.reload()
    await expect(page.getByText('2 Challenges Completed', { exact: true })).toBeVisible()
    await expect.poll(readNotebookAcknowledgements).toEqual(Object.keys(storedAwards).sort())
    await expect(page.locator('.notebook-card__title')).toHaveCount(5)
    await expect(page.getByRole('button', { name: /Open Scripture Card: A Light for the Path/i })).not.toContainText('New')
    await expect(page.getByRole('button', { name: /Open Scripture Card: Spring of Living Water/i })).toContainText('New')
  })

  test('handles inaccessible Card images cleanly and avoids overflow at 375px large-text reduced-motion', async ({ page }) => {
    await page.route('https://cdn.sanity.io/images/**', route =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }),
    )
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 375, height: 812 })

    await page.goto(`${baseUrl}?large=1`)
    await page.getByRole('button', { name: 'Seed Earned Awards & Completions' }).click()

    await expect(page.locator('.notebook-card__media-fallback').first()).toContainText(
      'Illustration unavailable right now.',
    )

    // Opening the card still opens EarnedScriptureCardViewer with accessible transcription fallback
    await page.getByRole('button', { name: /Open Scripture Card: Spring of Living Water/i }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Whoever drinks of the water that I will give him')
    await dialog.getByRole('button', { name: /Close Scripture card/i }).click()
    await expect(dialog).toHaveCount(0)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    )
    expect(overflow).toBe(false)
  })
})
