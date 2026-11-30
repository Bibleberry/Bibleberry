import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'
import {
  R06_BLOCKED_FONT_STYLESHEET, R06_CHALLENGE_TITLE, R06_FIXTURE_TIME_ZONE, r06GuestStorageSeed,
} from '../../../scripts/performance/r06-release-fixtures.ts'
import { configureCdp, installObservers, R06_EMULATION_PROFILES } from '../../../scripts/performance/r06-release-reader.ts'
import { startR06ReleaseServer } from '../../../scripts/performance/r06-release-server.ts'

const [output, guestBefore, legacyBefore, guestAfter, legacyAfter] = process.argv.slice(2)
assert.ok(output && guestBefore && legacyBefore && Boolean(guestAfter) === Boolean(legacyAfter),
  'Pass an output directory, guest and legacy baseline dist paths, and optionally both candidate dist paths.')

const fontDirectory = process.env.CSS_COMPARE_FONT_FIXTURE
const fontAssets = ['Lora.ttf', 'Poppins-Regular.ttf', 'Poppins-Medium.ttf', 'Poppins-SemiBold.ttf']
const fontOrigin = 'https://fonts.gstatic.com'
const fontStylesheet = [
  ['Lora', '400 600', fontAssets[0]],
  ['Poppins', '400', fontAssets[1]],
  ['Poppins', '500', fontAssets[2]],
  ['Poppins', '600', fontAssets[3]],
].map(([family, weight, file]) => (
  `@font-face { font-family: ${family}; font-weight: ${weight}; src: url(${fontOrigin}/${file}) format('truetype'); }`
)).join('\n')

async function installFontFixture(page: Page, directory: string) {
  await page.route('https://**/*', async route => {
    const url = new URL(route.request().url())
    if (url.href === R06_BLOCKED_FONT_STYLESHEET) {
      await route.fulfill({ contentType: 'text/css', body: fontStylesheet })
      return
    }
    const file = basename(url.pathname)
    if (url.origin === fontOrigin && fontAssets.includes(file)) {
      await route.fulfill({
        contentType: 'font/ttf',
        headers: { 'access-control-allow-origin': '*' },
        body: await readFile(join(directory, file)),
      })
      return
    }
    await route.abort()
  })
}

const styleProperties = [
  'display', 'position', 'visibility', 'overflow-x', 'overflow-y',
  'grid-template-columns', 'padding', 'margin', 'border', 'gap', 'width', 'height', 'min-height',
  'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-wrap',
  'color', 'background-color', 'outline', 'outline-offset', 'transition-duration', 'animation-duration',
]

async function capture(page: Page, path: string, name: string) {
  await page.mouse.move(0, 0)
  await page.evaluate(async () => {
    await document.fonts.ready
    // Route effects and the existing reduced-motion transitions may still be
    // settling on the first frame after the new screen becomes visible.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.allSettled(document.getAnimations()
      .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map(animation => animation.finished))
  })
  const state = await page.evaluate(properties => {
    // Chromium can serialize an equivalent finished color as either OKLCH or
    // OKLab depending on whether its compositor handled a transition.
    const normalizeColor = (value: string) => value.replace(
      /(oklab|oklch)\(([-.\d]+) ([-.\d]+) ([-.\d]+)([^)]*)\)/g,
      (_match, space, lightness, second, third, alpha) => {
        let a = Number(second)
        let b = Number(third)
        if (space === 'oklch') {
          const angle = b * Math.PI / 180
          b = a * Math.sin(angle)
          a *= Math.cos(angle)
        }
        return `oklab(${Number(lightness).toFixed(5)} ${a.toFixed(5)} ${b.toFixed(5)}${alpha})`
      },
    )
    return [...document.querySelectorAll('body, #root *')].flatMap(element => {
      const { x, y, width, height } = element.getBoundingClientRect()
      if (width === 0 && height === 0) return []
      const style = getComputedStyle(element)
      return [{
        element: element.tagName,
        className: element.getAttribute('class'),
        box: [x, y, width, height],
        style: properties.map(property => normalizeColor(style.getPropertyValue(property))),
      }]
    })
  }, styleProperties)
  const file = join(path, name + '.png')
  const screenshot = await page.screenshot({ path: file, animations: 'disabled' })
  return { state, file, pngSha256: createHash('sha256').update(screenshot).digest('hex') }
}

async function comparePixels(browser: Browser, files: string[]) {
  const images = await Promise.all(files.map(async file => (await readFile(file)).toString('base64')))
  const page = await browser.newPage()
  try {
    return await page.evaluate(async encoded => {
      const bitmaps = await Promise.all(encoded.map(value => fetch('data:image/png;base64,' + value)
        .then(response => response.blob()).then(blob => createImageBitmap(blob))))
      const [before, after] = bitmaps
      if (before.width !== after.width || before.height !== after.height) {
        throw new Error('Screenshot dimensions differ.')
      }
      const pixels = bitmaps.map(bitmap => {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const context = canvas.getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        return context.getImageData(0, 0, bitmap.width, bitmap.height).data
      })
      let changed = 0
      let maximumChannelDelta = 0
      for (let i = 0; i < pixels[0].length; i += 4) {
        const delta = Math.max(...[0, 1, 2, 3].map(channel => Math.abs(pixels[0][i + channel] - pixels[1][i + channel])))
        if (delta > 0) changed += 1
        maximumChannelDelta = Math.max(maximumChannelDelta, delta)
      }
      return { changed, maximumChannelDelta }
    }, images)
  } finally {
    await page.close()
  }
}

async function cssResources(page: Page) {
  return page.evaluate(() => performance.getEntriesByType('resource').flatMap(entry => {
    const resource = entry as PerformanceResourceTiming
    const url = new URL(resource.name)
    if (url.origin !== location.origin || !url.pathname.endsWith('.css')) return []
    return [{ asset: url.pathname, raw: resource.decodedBodySize, gzip: resource.encodedBodySize, transfer: resource.transferSize }]
  }))
}

async function visit(browser: Browser, artifact: string, path: string, guest: boolean, width: number, dark: boolean) {
  const server = await startR06ReleaseServer(resolve(artifact))
  const storage = guest
    ? r06GuestStorageSeed
    : { 'bibleberry-prototype-v1': { onboarded: true, appearance: 'system' } }
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    timezoneId: R06_FIXTURE_TIME_ZONE,
    deviceScaleFactor: 1,
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    storageState: {
      cookies: [],
      origins: [{
        origin: server.baseUrl,
        localStorage: Object.entries(storage).map(([name, value]) => ({ name, value: JSON.stringify(value) })),
      }],
    },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const label = (guest ? 'guest' : 'legacy') + '-' + width
  const snapshots: Record<string, Awaited<ReturnType<typeof capture>>> = {}
  const snapshot = async (name: string) => { snapshots[name] = await capture(page, path, label + '-' + name) }
  try {
    await installObservers(page)
    await page.addInitScript(selector => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector(selector)) return
        const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/"]')]
        document.documentElement.dataset.initialAppCss = String(links.length > 0 && links.every(link => link.sheet))
        observer.disconnect()
      })
      observer.observe(document, { childList: true, subtree: true })
    }, guest ? '[data-testid="today-primary-cta"]' : '.app-shell')
    if (fontDirectory) await installFontFixture(page, fontDirectory)
    else await configureCdp(await context.newCDPSession(page), R06_EMULATION_PROFILES[0])
    await page.coverage.startCSSCoverage()
    await page.goto(server.baseUrl)
    if (fontDirectory) {
      await page.locator('#google-fonts[media="all"]').waitFor({ state: 'attached' })
      const loaded = await page.evaluate(async () => Promise.all(
        ['Lora', 'Poppins'].flatMap(family => [400, 500, 600].map(async weight => {
          const faces = await document.fonts.load(`${weight} 18px ${family}`, 'Bibleberry')
          return faces.some(face => face.status === 'loaded')
        })),
      ))
      assert.ok(loaded.every(Boolean), 'Expected real Lora and Poppins faces at all three weights.')
    }
    const nav = guest ? page.getByRole('navigation', { name: 'Primary navigation' }) : page
    const tab = (name: string) => nav.getByRole('button', { name, exact: true }).filter({ visible: true })
    const cta = guest ? page.getByTestId('today-primary-cta') : tab('Foundations')
    await cta.waitFor()
    assert.equal(await page.locator('html').getAttribute('data-initial-app-css'), 'true')
    const initialTheme = await page.locator('html').getAttribute('data-theme')
    if (guest && dark) {
      // The canonical guest shell does not apply the legacy theme attribute.
      // Use the existing dark-token selector to check the CSS under that palette.
      await page.locator('html').evaluate(element => element.setAttribute('data-theme', 'dark'))
    }
    await snapshot('today')
    const startup = await cssResources(page)
    assert.ok(startup.length && startup.every(resource => resource.raw > resource.gzip && resource.gzip > 0))
    const coverage = (await page.coverage.stopCSSCoverage()).filter(entry => entry.url.startsWith(server.baseUrl + '/assets/')).map(entry => ({
      asset: new URL(entry.url).pathname,
      raw: Buffer.byteLength(entry.text),
      used: entry.ranges.reduce((total, { start, end }) => total + Buffer.byteLength(entry.text.slice(start, end)), 0),
    }))
    assert.ok(coverage.some(entry => entry.used > 0))

    if (guest) {
      await cta.click()
      await page.getByRole('heading', { name: R06_CHALLENGE_TITLE + ' — Opening', exact: true }).waitFor()
      for (const selector of [
        '.cms-scripture', '.lab-teaching-text', '.lab-statement', '.lab-contrast', '.lab-visual-cards',
        '.lab-sequence', '.lab-reflection', '.lab-optional', '.lab-prayer',
      ]) {
        assert.ok(await page.locator('.lab-screen__blocks ' + selector).count(), selector)
      }
      await snapshot('challenge-opening')
      await page.locator('.lab-reflection__choices button').first().click()
      await page.locator('.lab-reflection__prompt').waitFor()
      await page.locator('.lab-optional__toggle').first().click()
      await page.locator('.lab-optional__content').waitFor()
      await snapshot('challenge-expanded')
      const next = page.getByRole('navigation', { name: 'Challenge screen navigation' })
        .getByRole('button', { name: 'Next', exact: true })
      for (const screen of ['Deepening', 'Closing']) {
        await next.click()
        await page.getByRole('heading', { name: R06_CHALLENGE_TITLE + ' — ' + screen, exact: true }).waitFor()
        await snapshot('challenge-' + screen.toLowerCase())
      }
      await page.getByRole('button', { name: 'Exit', exact: true }).click()
      await cta.waitFor()
      await tab('Library').click()
      await page.getByRole('main', { name: 'Shelf', exact: true }).waitFor()
      await snapshot('library')
      await tab('Collections').click()
      await page.getByRole('heading', { name: 'Collections', exact: true }).waitFor()
      await snapshot('collections')
    } else {
      await cta.click()
      await page.locator('.foundation-list').waitFor()
      await snapshot('foundations')
      await tab('Archive').click()
      await page.locator('.archive-list').waitFor()
      await snapshot('archive')
      await page.locator('.archive-row').first().click()
      await page.locator('.teaching__body').waitFor()
      await snapshot('teaching')
    }
    await tab('More').click()
    await (guest ? page.getByRole('heading', { name: 'More', exact: true }) : page.locator('.more-page h1')).waitFor()
    await snapshot('more')
    assert.deepEqual(errors, [])
    return { startup, coverage, initialTheme, throughMore: await cssResources(page), snapshots }
  } finally {
    await context.close()
    await server.stop()
  }
}

async function run(browser: Browser, name: string, guest: string, legacy: string) {
  const path = join(output, name)
  await mkdir(path, { recursive: true })
  const profiles = {
    guestPhone: await visit(browser, guest, path, true, 390, false),
    guestTabletDark: await visit(browser, guest, path, true, 820, true),
    legacyPhone: await visit(browser, legacy, path, false, 375, false),
    legacyDesktopDark: await visit(browser, legacy, path, false, 1280, true),
  }
  await writeFile(join(path, 'measurements.json'), JSON.stringify({ browser: browser.version(), profiles }, null, 2) + '\n')
  for (const [profile, { startup, coverage, initialTheme, snapshots }] of Object.entries(profiles)) {
    console.log(name, profile, JSON.stringify({
      startup, coverage, initialTheme,
      screenshots: Object.fromEntries(Object.entries(snapshots).map(([id, snapshot]) => [id, snapshot.pngSha256])),
    }))
  }
  return profiles
}

const browser = await chromium.launch()
try {
  const baseline = await run(browser, 'before', guestBefore, legacyBefore)
  if (guestAfter && legacyAfter) {
    const candidate = await run(browser, 'after', guestAfter, legacyAfter)
    for (const profile of Object.keys(baseline) as Array<keyof typeof baseline>) {
      assert.equal(candidate[profile].initialTheme, baseline[profile].initialTheme, profile + ' initial theme')
      for (const [screen, expected] of Object.entries(baseline[profile].snapshots)) {
        const actual = candidate[profile].snapshots[screen]
        assert.deepEqual(actual?.state, expected.state, profile + ' ' + screen + ' computed style / geometry')
        if (actual.pngSha256 !== expected.pngSha256) {
          const diff = await comparePixels(browser, [expected.file, actual.file])
          console.log(profile, screen, 'screenshot comparison', diff)
          // A few antialiased corner pixels may round by one 8-bit channel value.
          assert.ok(diff.changed <= 20 && diff.maximumChannelDelta <= 1, profile + ' ' + screen + ' screenshot')
        }
      }
      const deferred = ({ throughMore, startup }: (typeof baseline)[typeof profile]) =>
        throughMore.filter(resource => !startup.some(initial => initial.asset === resource.asset))
      assert.deepEqual(deferred(candidate[profile]), deferred(baseline[profile]), profile + ' deferred CSS')
    }
    const before = baseline.guestPhone.startup.reduce((bytes, resource) => bytes + resource.gzip, 0)
    const after = candidate.guestPhone.startup.reduce((bytes, resource) => bytes + resource.gzip, 0)
    assert.ok(after < before, 'Expected a smaller real gzip CSS transfer on guest Today.')
    console.log('Browser parity passed. Guest Today gzip CSS:', before, '→', after)
  }
} finally {
  await browser.close()
}
