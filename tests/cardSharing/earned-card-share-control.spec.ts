import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'
import { expect, test } from '../smoke/helpers/frameSafeTest'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW0cAAAAASUVORK5CYII=',
  'base64',
)

let viteServer: ViteDevServer | null = null
let baseUrl = ''

test.describe('Earned Scripture Card sharing control and canvas export', () => {
  let pageErrors: Error[] = []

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
      throw new Error('Failed to start Vite dev server for card sharing harness')
    }
    baseUrl = `http://127.0.0.1:${address.port}/tests/cardSharing/harness/index.html`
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

  test('shares via Web Share with export-only attribution strip, preserves full text, and supports repeated sharing without award mutation', async ({
    page,
  }) => {
    await page.route('https://cdn.sanity.io/images/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: TINY_PNG_BUFFER,
      }),
    )

    await page.addInitScript(() => {
      const capturedShares: Array<{
        title?: string
        text?: string
        fileName?: string
        fileSize?: number
      }> = []
      ;(window as unknown as { __capturedShares?: unknown[] }).__capturedShares = capturedShares

      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: (data?: ShareData) => Array.isArray(data?.files) && data.files.length > 0,
      })
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data?: ShareData) => {
          const file = data?.files?.[0]
          capturedShares.push({
            title: data?.title,
            text: data?.text,
            fileName: file?.name,
            fileSize: file?.size,
          })
        },
      })
    })

    await page.goto(baseUrl)
    await page.getByRole('button', { name: 'Seed shareable earned card' }).click()

    const shareButton = page.getByRole('button', { name: 'Share Lamp to My Feet' })
    await expect(shareButton).toBeEnabled()

    await shareButton.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status')).toContainText('Shared "Lamp to My Feet"')
    await expect(shareButton).toBeFocused()

    // Repeat share to verify idempotency and unchanged award flags
    await shareButton.click()
    await expect(page.getByRole('status')).toContainText('Shared "Lamp to My Feet"')
    await expect.poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __capturedShares: readonly unknown[]
            }
          ).__capturedShares.length,
      ),
    ).toBe(2)

    const capturedShares = await page.evaluate(
      () =>
        (
          window as unknown as {
            __capturedShares: Array<{
              title?: string
              text?: string
              fileName?: string
              fileSize?: number
            }>
          }
        ).__capturedShares,
    )

    expect(capturedShares).toHaveLength(2)
    expect(capturedShares[0].title).toBe('Lamp to My Feet')
    expect(capturedShares[0].fileName).toBe('card-2026-11-light-path-bibleberry.png')
    expect(capturedShares[0].fileSize).toBeGreaterThan(0)
    expect(capturedShares[0].text).toContain('Complete theological explanation preserved in full.')
    expect(capturedShares[0].text).toContain('Psalm 119:105 (WEBP · Psalms)')
    expect(capturedShares[0].text).toContain('Attribution: Alexis Waid / Bibleberry')
    expect(capturedShares[0].text).toContain('Shared from Bibleberry')

    const outcomeText = await page.getByTestId('share-outcome').textContent()
    const outcome = JSON.parse(outcomeText || '{}') as {
      status: string
      payload?: { exportedWidth: number; exportedHeight: number }
    }
    expect(outcome.status).toBe('shared')
    expect(outcome.payload?.exportedHeight).toBeGreaterThan(1)

    const flags = JSON.parse((await page.getByTestId('award-flags').textContent()) || '{}')
    expect(flags).toEqual({
      earnedCount: 1,
      cardViewed: false,
      hubAnnouncementAcked: false,
      earnedOn: '2026-11-09',
      imageUrl: 'https://cdn.sanity.io/images/80016lrq/staging/card-light-path.png',
    })
  })

  test('falls back to file download when Web Share is unavailable and surfaces copy control', async ({
    page,
  }) => {
    const artwork = await readFile(resolve(repositoryRoot, 'docs/testing/assets/drifting-comet-2027-01-thematic-v1.png'))
    await page.route('https://cdn.sanity.io/images/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: artwork,
      }),
    )

    await page.addInitScript(() => {
      const textRuns: Array<{ text: string; x: number; y: number; align: CanvasTextAlign }> = []
      Object.assign(window, { cardExportTextRuns: textRuns })
      const fillText = CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
        textRuns.push({ text, x, y, align: this.textAlign })
        if (maxWidth === undefined) fillText.call(this, text, x, y)
        else fillText.call(this, text, x, y, maxWidth)
      }
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: () => false,
      })
    })

    await page.goto(baseUrl)
    await page.getByRole('button', { name: 'Seed shareable earned card' }).click()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Share Lamp to My Feet' }).click()
    const download = await downloadPromise

    expect(download.suggestedFilename()).toBe('card-2026-11-light-path-bibleberry.png')
    await expect(page.getByRole('status')).toContainText(
      'Download requested for card-2026-11-light-path-bibleberry.png with the original illustration, complete Scripture reference, explanation, and attribution.',
    )
    await expect(page.getByRole('button', { name: 'Copy card text' })).toBeVisible()

    const downloadedPath = await download.path()
    expect(downloadedPath).toBeTruthy()
    const downloadedBytes = await readFile(downloadedPath!)
    expect(downloadedBytes.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
    const composition = await page.evaluate(async ({ original, exported }) => {
      async function decodePng(bytes: string) {
        const image = new Image()
        image.src = 'data:image/png;base64,' + bytes
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        return { canvas, context }
      }
      const source = await decodePng(original)
      const output = await decodePng(exported)
      const { width, height } = source.canvas
      const sourcePixels = source.context.getImageData(0, 0, width, height).data
      const outputPixels = output.context.getImageData(0, 0, width, height).data
      const runs = (window as unknown as {
        cardExportTextRuns: Array<{ text: string; x: number; y: number; align: CanvasTextAlign }>
      }).cardExportTextRuns
      const mark = runs.at(-1)!
      const watermarkRow = output.context.getImageData(0, mark.y, width, output.canvas.height - mark.y)
      const markedX: number[] = []
      for (let index = 0; index < watermarkRow.data.length; index += 4) {
        if (watermarkRow.data[index] < 160) markedX.push((index / 4) % width)
      }
      return {
        sourceWidth: width,
        outputWidth: output.canvas.width,
        artMatches: sourcePixels.every((channel, index) => channel === outputPixels[index]),
        footerText: runs.slice(0, -1).map(run => run.text).join(' '),
        watermark: mark,
        watermarkInkOnlyOnRight: markedX.length > 0 && markedX.every(x => x > width * 0.75 && x < mark.x),
        watermarkBelowAttribution: mark.y > runs.at(-2)!.y && runs.at(-2)!.y > height,
      }
    }, { original: artwork.toString('base64'), exported: downloadedBytes.toString('base64') })
    expect(composition.outputWidth).toBe(composition.sourceWidth)
    expect(composition.artMatches).toBe(true)
    expect(composition.footerText).toContain('Your word is a lamp to my feet, and a light for my path. Complete theological explanation preserved in full.')
    expect(composition.footerText).toContain('Psalm 119:105 (WEBP · Psalms)')
    expect(composition.footerText).toContain('Attribution: Alexis Waid / Bibleberry')
    expect(composition.watermark).toMatchObject({ text: 'Bibleberry', align: 'right' })
    expect(composition.watermarkBelowAttribution).toBe(true)
    expect(composition.watermarkInkOnlyOnRight).toBe(true)
  })

  test('handles user cancellation, unavailable image asset, and rights-rejected cards cleanly', async ({
    page,
  }) => {
    let artworkRequests = 0
    page.on('request', request => {
      if (request.url().startsWith('https://cdn.sanity.io/images/')) artworkRequests++
    })
    await page.route('https://cdn.sanity.io/images/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: TINY_PNG_BUFFER,
      }),
    )

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: () => true,
      })
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => {
          throw new DOMException('Share cancelled', 'AbortError')
        },
      })
    })

    await page.goto(baseUrl)
    await page.getByRole('button', { name: 'Seed shareable earned card' }).click()
    await page.getByRole('button', { name: 'Share Lamp to My Feet' }).click()
    await expect(page.getByRole('status')).toContainText('Sharing was cancelled')

    // Now simulate unavailable asset (404)
    await page.unroute('https://cdn.sanity.io/images/**')
    await page.route('https://cdn.sanity.io/images/**', route =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }),
    )
    await page.getByRole('button', { name: 'Share Lamp to My Feet' }).click()
    await expect(page.getByRole('alert')).toContainText('unavailable (status 404)')

    // Non-shareable and unverified-rights cards disable the Share button with clear reason
    await page.getByRole('button', { name: 'Seed non-shareable card' }).click()
    await expect(page.getByRole('button', { name: 'Share Lamp to My Feet' })).toBeDisabled()
    await expect(page.getByText('marked as not eligible for sharing')).toBeVisible()

    await page.getByRole('button', { name: 'Seed unverified-rights card' }).click()
    await expect(page.getByRole('button', { name: 'Share Lamp to My Feet' })).toBeDisabled()
    await expect(page.getByText('artwork rights are not cleared for export')).toBeVisible()

    await page.getByRole('button', { name: 'Seed pending-rights card' }).click()
    await expect(page.getByRole('button', { name: 'Share Lamp to My Feet' })).toBeDisabled()
    await expect(page.getByText('artwork rights are not cleared for export')).toBeVisible()
    expect(artworkRequests).toBe(2)
  })

  test('keeps keyboard focus during export and reports permission denial without false success', async ({ page }) => {
    const artwork = 'https://cdn.sanity.io/images/**'
    let releaseImage!: () => void
    const waitForImage = new Promise<void>(resolveImage => { releaseImage = resolveImage })
    let artworkRequests = 0
    await page.route(artwork, async route => {
      artworkRequests++
      await waitForImage
      await route.fulfill({
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: TINY_PNG_BUFFER,
      })
    })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => { throw new DOMException('Sharing denied', 'NotAllowedError') },
      })
    })
    await page.goto(baseUrl)
    await page.getByRole('button', { name: 'Seed shareable earned card' }).click()
    const share = page.getByRole('button', { name: 'Share Lamp to My Feet' })
    try {
      await share.focus()
      await page.keyboard.press('Enter')
      await expect(share).toHaveAttribute('aria-busy', 'true')
      await expect(share).toBeFocused()
      await expect(page.getByRole('status')).toContainText('Preparing card for sharing')
      await page.keyboard.press('Enter')
    } finally {
      releaseImage()
    }
    await expect(page.getByRole('alert')).toContainText('Sharing permission was denied')
    await expect(share).toBeFocused()
    await expect(share).toBeEnabled()
    expect(artworkRequests).toBe(1)
  })

  test('does not fetch a redirected asset or offer a share or download', async ({ page }) => {
    let redirectedRequests = 0
    await page.route('https://unapproved.example/card.png', route => {
      redirectedRequests++
      return route.abort()
    })
    await page.route('https://cdn.sanity.io/images/**', route =>
      route.fulfill({
        status: 302,
        headers: {
          location: 'https://unapproved.example/card.png',
          'access-control-allow-origin': '*',
        },
      }),
    )
    let downloads = 0
    page.on('download', () => { downloads++ })
    await page.goto(baseUrl)
    await page.getByRole('button', { name: 'Seed shareable earned card' }).click()
    await page.getByRole('button', { name: 'Share Lamp to My Feet' }).click()
    await expect(page.getByRole('alert')).toContainText('Unable to load the Scripture Card illustration')
    expect(redirectedRequests).toBe(0)
    expect(downloads).toBe(0)
  })

  test('keeps the share target usable at 320px and 375px with doubled text', async ({ page }) => {
    await page.goto(baseUrl)
    await page.getByRole('button', { name: 'Seed shareable earned card' }).click()
    const control = page.getByRole('region', { name: 'Earned card share control' })
    const share = control.getByRole('button', { name: 'Share Lamp to My Feet' })
    await share.evaluate(button => {
      button.style.fontSize = parseFloat(getComputedStyle(button).fontSize) * 2 + 'px'
    })
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 700 })
      const target = await share.boundingBox()
      expect(target).not.toBeNull()
      expect(target!.width).toBeGreaterThanOrEqual(44)
      expect(target!.height).toBeGreaterThanOrEqual(44)
      expect(target!.x).toBeGreaterThanOrEqual(0)
      expect(target!.x + target!.width).toBeLessThanOrEqual(width)
      expect(await share.evaluate(button => button.scrollWidth <= button.clientWidth)).toBe(true)
    }
  })
})
