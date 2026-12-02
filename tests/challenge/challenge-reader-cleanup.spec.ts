import { createServer, type ViteDevServer } from 'vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../smoke/helpers/frameSafeTest'

/**
 * Initial Challenge Player reader cleanup: the authored teaching governs the page, and the
 * application controls (date, progress, Save Scripture, Save Challenge, Finish) stay quiet.
 * Runs the production player and persisted host against synthetic, clearly labeled content in
 * four Scripture compositions.
 */

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const FOCUS_PASSAGE = 'SYNTHETIC PASSAGE TEXT for Psalm 119:105.'
const TEACHING_DATE = 'Thursday, December 3, 2026'

let viteServer: ViteDevServer | null = null
let baseUrl = ''

const reader = (page: Page) => page.locator('.challenge-reader-page')
const nav = (page: Page) => page.getByRole('navigation', { name: 'Challenge screen navigation' })
const next = (page: Page) => nav(page).getByRole('button', { name: 'Next' })
const focusPanels = (page: Page) => page.getByRole('region', { name: 'Focus Scripture' })

async function open(page: Page, composition: string) {
  await page.goto(`${baseUrl}?mode=composition&case=${composition}`)
  await expect(page.locator('.lab-screen')).toBeVisible()
}

/** Text of every element the reader can actually see (screen-reader-only text excluded). */
async function visibleText(page: Page) {
  return reader(page).evaluate(root => {
    const hidden = (element: Element) => {
      const rect = element.getBoundingClientRect()
      return rect.width <= 2 || rect.height <= 2
    }
    const parts: string[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement
      if (element && node.textContent?.trim() && !hidden(element)) parts.push(node.textContent.trim())
    }
    return parts.join('\n')
  })
}

const completed = (page: Page) => page.evaluate(
  () => Object.keys(JSON.parse(localStorage.getItem('bibleberry-river-lantern-harness-v1') ?? '{}').data?.completedChallenges ?? {}),
)

async function contrastRatio(button: Locator) {
  return button.evaluate(element => {
    const toRgb = (color: string) => {
      const context = document.createElement('canvas').getContext('2d')!
      context.fillStyle = '#000'
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data
      return [r, g, b].map(channel => {
        const value = channel / 255
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
    }
    const luminance = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
    const style = getComputedStyle(element)
    const label = getComputedStyle(element.querySelector('span') ?? element)
    const [lighter, darker] = [luminance(toRgb(label.color)), luminance(toRgb(style.backgroundColor))].sort((a, b) => b - a)
    return (lighter + 0.05) / (darker + 0.05)
  })
}

test.describe('Challenge Player initial reader cleanup', () => {
  let pageErrors: Error[] = []

  test.beforeAll(async () => {
    viteServer = await createServer({
      configFile: resolve(repositoryRoot, 'vite.config.ts'),
      root: repositoryRoot,
      define: { 'import.meta.env.VITE_ENABLE_R06_SHELL': JSON.stringify('false') },
      server: { host: '127.0.0.1', port: 0, strictPort: false },
      logLevel: 'silent',
    })
    await viteServer.listen()
    const address = viteServer.httpServer?.address()
    if (!address || typeof address === 'string') throw new Error('Failed to start Vite dev server for the Challenge cleanup checks')
    baseUrl = `http://127.0.0.1:${address.port}/tests/challenge/harness/index.html`
  })

  test.afterAll(async () => {
    await viteServer?.close()
    viteServer = null
  })

  test.beforeEach(async ({ page }) => {
    pageErrors = []
    page.on('pageerror', error => pageErrors.push(error))
    await page.setViewportSize({ width: 390, height: 844 })
  })

  test.afterEach(() => {
    expect(pageErrors).toEqual([])
  })

  test('opening screen shows the authored focus Scripture once, with no repeated passage or title', async ({ page }) => {
    await open(page, 'duplicate')

    // One passage, labeled Focus Scripture, with the citation but no translation label.
    await expect(page.getByText(FOCUS_PASSAGE)).toHaveCount(1)
    await expect(focusPanels(page)).toHaveCount(1)
    await expect(focusPanels(page).locator('.section-label')).toHaveText('Focus Scripture')
    await expect(focusPanels(page).locator('cite')).toHaveText('Psalm 119:105')
    expect(await visibleText(page)).not.toContain('WEBP')

    // The authored opening heading repeats the Challenge title: the title is not shown a second time,
    // but remains the page's level-one heading for assistive technology.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lantern Composition Sample')
    const visible = await visibleText(page)
    expect(visible.match(/lantern composition sample/gi)).toHaveLength(1)
    await expect(page.locator('#cp-screen-1-title')).toHaveText('Lantern composition sample')
    await expect(page.locator('#cp-screen-1-title')).toBeFocused()

    // Authored teaching is untouched.
    await expect(reader(page)).toContainText('Synthetic opening teaching.')
  })

  test('shows the focus Scripture once, on the opening screen only, when nothing authored carries it', async ({ page }) => {
    await open(page, 'absent')

    // Opening screen: the title and summary appear once, and the focus passage stays reachable.
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lantern Composition Sample')
    await expect(page.locator('.cms-challenge-summary')).toHaveText('Synthetic composition summary.')
    await expect(focusPanels(page)).toHaveCount(1)
    await expect(page.getByText(FOCUS_PASSAGE)).toHaveCount(1)
    await expect(focusPanels(page).locator('cite')).toHaveText('Psalm 119:105')

    // It is not a persistent panel: later screens carry no Scripture, no repeated title or summary.
    for (const heading of ['Middle Heading', 'Final Heading']) {
      await next(page).click()
      await expect(page.getByRole('heading', { level: 2, name: heading })).toBeFocused()
      await expect(page.getByText(FOCUS_PASSAGE)).toHaveCount(0)
      await expect(page.locator('.scripture-panel')).toHaveCount(0)
      await expect(page.locator('.cms-challenge-summary')).toHaveCount(0)
      expect(await visibleText(page)).not.toContain('Lantern Composition Sample')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lantern Composition Sample')
    }
  })

  test('keeps the focus quotation reachable when an authored block names it but is not equivalent', async ({ page }) => {
    for (const [composition, authoredText] of [
      ['referenceOnlyBlock', null],
      ['otherTranslation', 'SYNTHETIC WEB TEXT for Psalm 119:105.'],
    ] as const) {
      await open(page, composition)

      // The provided WEBP quotation is shown once, as the Focus Scripture, with its own Save control.
      await expect(page.getByText(FOCUS_PASSAGE)).toHaveCount(1)
      await expect(focusPanels(page)).toHaveCount(1)
      await expect(focusPanels(page).locator('.section-label')).toHaveText('Focus Scripture')
      await expect(focusPanels(page).getByRole('button', { name: 'Add Psalm 119:105 to My Scripture' })).toHaveCount(1)

      // The authored block is preserved exactly as written, is not mislabeled a second Focus Scripture,
      // and keeps its own save identity (its own reference and translation).
      const blocks = page.locator('.lab-screen__blocks > *')
      await expect(blocks).toHaveCount(3)
      await expect(blocks.nth(0)).toHaveAttribute('aria-label', 'Focus Scripture')
      await expect(blocks.nth(1)).toHaveAttribute('aria-label', 'Scripture')
      await expect(blocks.nth(1).locator('.section-label')).toHaveCount(0)
      if (authoredText) await expect(blocks.nth(1)).toContainText(authoredText)
      else await expect(blocks.nth(1)).toContainText('Reference only')
      await expect(blocks.nth(2)).toContainText('Synthetic opening teaching.')
      await expect(blocks.nth(1).getByRole('button', { name: /Psalm 119:105/ })).toHaveCount(1)

      // Still once-only: later screens carry no Scripture panel.
      await next(page).click()
      await expect(page.locator('.scripture-panel')).toHaveCount(0)
    }
  })

  test('does not add the focus Scripture where the teaching placed it on a later screen', async ({ page }) => {
    await open(page, 'later')
    await expect(page.locator('.scripture-panel')).toHaveCount(0)

    await next(page).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Middle Heading' })).toBeFocused()
    await expect(focusPanels(page)).toHaveCount(1)
    await expect(page.getByText(FOCUS_PASSAGE)).toHaveCount(1)
    // Authored placement, in authored order: the passage precedes the screen's teaching.
    const blocks = page.locator('.lab-screen__blocks > *')
    await expect(blocks.nth(0)).toHaveAttribute('aria-label', 'Focus Scripture')
    await expect(blocks.nth(1)).toContainText('Synthetic middle teaching.')

    await next(page).click()
    await expect(page.locator('.scripture-panel')).toHaveCount(0)
  })

  test('shows the assigned teaching date on every screen, and no date for undated content', async ({ page }) => {
    await open(page, 'absent')
    for (let index = 0; index < 3; index += 1) {
      const date = page.locator('.challenge-player__date time')
      await expect(date).toHaveText(TEACHING_DATE)
      await expect(date).toHaveAttribute('datetime', '2026-12-03')
      // Quiet: smaller than body text, above the progress bar and the screen heading.
      const box = await date.boundingBox()
      const progress = await page.getByRole('progressbar').boundingBox()
      const heading = await page.locator('.challenge-player__screen-heading').boundingBox()
      expect(box!.y).toBeLessThan(progress!.y)
      expect(box!.y).toBeLessThan(heading!.y)
      expect(await date.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeLessThanOrEqual(13)
      if (index < 2) await next(page).click()
    }

    // The date is the teaching date, never the reader's today: it does not move with the clock.
    await page.clock.setFixedTime(new Date('2031-06-15T12:00:00Z'))
    await page.reload()
    await expect(page.locator('.challenge-player__date time')).toHaveText(TEACHING_DATE)

    // Undated content gets no date and no placeholder.
    await open(page, 'undated')
    await expect(page.locator('.challenge-player__date')).toHaveCount(0)
    await expect(page.locator('time')).toHaveCount(0)
    expect(await visibleText(page)).not.toMatch(/20\d\d/)
  })

  test('removes the progress labels and recurring disclaimer but keeps progress semantics', async ({ page }) => {
    await open(page, 'absent')
    const progressbar = page.getByRole('progressbar', { name: 'Challenge screen position' })
    for (const [index, screen] of [1, 2, 3].entries()) {
      await expect(progressbar).toHaveAttribute('aria-valuemin', '1')
      await expect(progressbar).toHaveAttribute('aria-valuemax', '3')
      await expect(progressbar).toHaveAttribute('aria-valuenow', String(screen))
      await expect(progressbar).toHaveAttribute('aria-valuetext', `Screen ${screen} of 3`)

      // The segmented bar itself is still drawn: three segments, filled up to the current screen.
      const segments = progressbar.locator('span')
      await expect(segments).toHaveCount(3)
      await expect(progressbar.locator('span.is-filled')).toHaveCount(screen)
      const box = await segments.first().boundingBox()
      expect(box!.width).toBeGreaterThan(20)
      expect(box!.height).toBeGreaterThanOrEqual(3)

      const visible = await visibleText(page)
      expect(visible).not.toMatch(/Challenge screens/i)
      expect(visible).not.toMatch(/Screen \d of \d/i)
      expect(visible).not.toMatch(/Optional studies, reflection choices/i)
      expect(visible).not.toMatch(/Revisiting does not automatically complete/i)
      await expect(page.locator('.lab-navigation-note')).toHaveCount(0)
      if (index < 2) await next(page).click()
    }
  })

  test('Save Challenge is a restrained action at the end of the final screen, with or without a Prayer', async ({ page }) => {
    for (const composition of ['absent', 'undated']) {
      await open(page, composition)
      const save = page.getByRole('button', { name: /Save Challenge|Remove Saved Challenge/ })

      // Not offered on the opening or intermediate screens, and no longer in the header.
      await expect(save).toHaveCount(0)
      await next(page).click()
      await expect(save).toHaveCount(0)
      await next(page).click()
      await expect(page.getByRole('heading', { level: 2, name: 'Final Heading' })).toBeFocused()

      // The undated composition ends with a Prayer block; the other does not. The action is present either way.
      await expect(page.locator('.lab-prayer')).toHaveCount(composition === 'undated' ? 1 : 0)
      await expect(save).toHaveCount(1)
      await expect(save).toHaveText('Save Challenge')
      await expect(save).toHaveAttribute('aria-pressed', 'false')

      // After the teaching, before the completion navigation.
      const blocksBox = await page.locator('.lab-screen').boundingBox()
      const saveBox = await save.boundingBox()
      const navBox = await nav(page).boundingBox()
      expect(saveBox!.y).toBeGreaterThanOrEqual(blocksBox!.y + blocksBox!.height - 1)
      expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(navBox!.y)
      expect(saveBox!.height).toBeGreaterThanOrEqual(44)
      // Restrained: a text action, not a bordered or filled button.
      const style = await save.evaluate(element => {
        const computed = getComputedStyle(element)
        return { border: computed.borderTopColor, width: computed.borderTopWidth, background: computed.backgroundColor }
      })
      expect(style.background).toBe('rgba(0, 0, 0, 0)')
      expect(style.border).toBe('rgba(0, 0, 0, 0)')

      // Clear saved/unsaved states, and saving never completes the Challenge.
      await save.click()
      await expect(save).toHaveAttribute('aria-pressed', 'true')
      await expect(save).toHaveText('Remove Saved Challenge')
      await expect(nav(page).getByRole('button', { name: 'Finish' })).toBeEnabled()
      await page.reload()
      await expect(page.getByRole('button', { name: 'Remove Saved Challenge' })).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: 'Remove Saved Challenge' }).click()
      await expect(page.getByRole('button', { name: 'Save Challenge' })).toHaveAttribute('aria-pressed', 'false')
    }

    // The saved/unsaved choice has exactly one control per Challenge: nothing remains in the header.
    await expect(page.locator('.lab-challenge-header button')).toHaveCount(0)
  })

  test('Finish shows a visible, high-contrast label and still completes explicitly', async ({ page }) => {
    await open(page, 'absent')
    await next(page).click()
    await next(page).click()

    const finish = nav(page).getByRole('button', { name: 'Finish', exact: true })
    await expect(finish).toBeVisible()
    await expect(finish).toHaveText('Finish')
    expect(await finish.evaluate(element => (element as HTMLElement).innerText)).toBe('Finish')
    const label = finish.locator('span')
    const labelBox = await label.boundingBox()
    expect(labelBox!.width).toBeGreaterThan(20)
    expect(await finish.evaluate(element => getComputedStyle(element).opacity)).toBe('1')
    expect(await contrastRatio(finish)).toBeGreaterThanOrEqual(4.5)
    const box = await finish.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)

    // Hover and keyboard focus keep the label legible.
    await finish.hover()
    expect(await contrastRatio(finish)).toBeGreaterThanOrEqual(4.5)
    await finish.focus()
    expect(await contrastRatio(finish)).toBeGreaterThanOrEqual(4.5)

    // Saving Scripture or the Challenge never completes it; only Finish does.
    await expect(nav(page).getByRole('button', { name: 'Finish' })).toBeEnabled()
    expect(await completed(page)).toEqual([])
    await finish.click()
    await expect.poll(() => completed(page)).toEqual(['cms:river-lantern-composition-absent'])
  })

  test('Save Scripture is a compact bookmark beside the citation with clear states and a full touch target', async ({ page }) => {
    await open(page, 'duplicate')
    const panel = focusPanels(page)
    const save = panel.getByRole('button', { name: 'Add Psalm 119:105 to My Scripture' })

    await expect(save).toHaveCount(1)
    await expect(save).toHaveAttribute('aria-pressed', 'false')
    await expect(save).toHaveText('Save')

    // Beside the citation, in the same row, with no divider between the passage and the action.
    const row = panel.locator('.scripture-block__citation-actions')
    await expect(row.locator('cite')).toHaveCount(1)
    await expect(row.getByRole('button')).toHaveCount(1)
    const citeBox = await row.locator('cite').boundingBox()
    const saveBox = await save.boundingBox()
    expect(Math.abs((citeBox!.y + citeBox!.height / 2) - (saveBox!.y + saveBox!.height / 2))).toBeLessThan(16)
    expect(saveBox!.x).toBeGreaterThan(citeBox!.x + citeBox!.width)
    expect(await panel.locator('.lab-scripture__actions').count()).toBe(0)

    // Compact and secondary: borderless and unfilled, yet a full 44px target.
    expect(saveBox!.height).toBeGreaterThanOrEqual(44)
    expect(saveBox!.width).toBeGreaterThanOrEqual(44)
    expect(saveBox!.width).toBeLessThan(140)
    const style = await save.evaluate(element => {
      const computed = getComputedStyle(element)
      return { border: computed.borderTopColor, background: computed.backgroundColor }
    })
    expect(style).toEqual({ border: 'rgba(0, 0, 0, 0)', background: 'rgba(0, 0, 0, 0)' })

    // Saved and unsaved are distinguishable by text, pressed state, and accessible name.
    await save.click()
    const saved = panel.getByRole('button', { name: 'Remove Psalm 119:105 from My Scripture' })
    await expect(saved).toHaveAttribute('aria-pressed', 'true')
    await expect(saved).toHaveText('Saved')
    await saved.click()
    await expect(panel.getByRole('button', { name: 'Add Psalm 119:105 to My Scripture' })).toHaveAttribute('aria-pressed', 'false')

    // Keyboard operation.
    await panel.getByRole('button', { name: 'Add Psalm 119:105 to My Scripture' }).focus()
    await page.keyboard.press('Enter')
    await expect(panel.getByRole('button', { name: 'Remove Psalm 119:105 from My Scripture' })).toHaveAttribute('aria-pressed', 'true')
  })
})
