import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'

const stylesheetUrl = 'https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600&family=Poppins:wght@400;500;600&display=swap'
const fontOrigin = 'https://fonts.gstatic.com'

const faces = [
  { family: 'Lora', weight: '400 600', file: 'Lora.ttf', hash: '822a6621ccbe8d97d20ac88c1c41f5615c9c2c202eaa75f272cd452aac6475a7' },
  { family: 'Poppins', weight: '400', file: 'Poppins-Regular.ttf', hash: '7e65201e9b79159e2300267cc885e16c8dcef2424cdfa09a29bfb0980a94a7ba' },
  { family: 'Poppins', weight: '500', file: 'Poppins-Medium.ttf', hash: '90373e7d838d32468438fc3e152dca0bdb12edcab99ea639f158790b1ba1fd05' },
  { family: 'Poppins', weight: '600', file: 'Poppins-SemiBold.ttf', hash: 'd3bf1bdaf0550e83da9ac0b1d1d9fe6db086835a83aa28578e609a394b9a0286' },
]

const licenses = [
  { file: 'lora-OFL.txt', hash: '1d9a970809ac804b582a6ce7f0ebc4e7fefcbfd7ff6299cad35ee656a21be716' },
  { file: 'poppins-OFL.txt', hash: '6be04893d770899a015649c7aa3b582f871b272f8747a92b78b17c3e5c8b2573' },
]

export async function readFontFixtures(directory: string) {
  const files = new Map(await Promise.all([...faces, ...licenses].map(async ({ file, hash }) => {
    const bytes = await readFile(join(directory, file)).catch((error: unknown) => {
      throw new Error(`Could not read Quartz Ridge2 fixture ${file}. See tests/readerShell/issue-419/README.md.`, { cause: error })
    })
    if (createHash('sha256').update(bytes).digest('hex') !== hash) {
      throw new Error(`SHA-256 mismatch for Quartz Ridge2 fixture ${file}`)
    }
    return [file, bytes] as const
  })))
  return faces.map(face => ({ ...face, bytes: files.get(face.file)! }))
}

export async function routeIntendedFonts(page: Page, fixtures: Awaited<ReturnType<typeof readFontFixtures>>) {
  const rules = fixtures.map(({ family, weight, file }) =>
    `@font-face { font-family: "${family}"; font-style: normal; font-weight: ${weight}; font-display: swap; src: url("${fontOrigin}/quartz-ridge2/${file}") format("truetype"); }`,
  )
  await page.route(url => url.href === stylesheetUrl, route =>
    route.fulfill({ contentType: 'text/css', body: rules.join('\n') }))
  for (const { file, bytes } of fixtures) {
    await page.route(`${fontOrigin}/quartz-ridge2/${file}`, route =>
      route.fulfill({
        contentType: 'font/ttf',
        headers: { 'access-control-allow-origin': '*' },
        body: bytes,
      }))
  }
}

export async function inspectFonts(page: Page, selector: string) {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    const { root } = await session.send('DOM.getDocument')
    const { nodeIds } = await session.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector })
    return await Promise.all(nodeIds.map(async nodeId => {
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId })
      return fonts.filter(font => font.glyphCount > 0)
    }))
  } finally {
    await session.detach()
  }
}

export async function inspectIntendedWeights(page: Page) {
  const weights = await page.evaluate(async () => {
    const group = document.createElement('div')
    group.id = 'quartz-ridge2-font-probes'
    group.setAttribute('aria-hidden', 'true')
    group.style.cssText = 'position: fixed; top: 0; left: 0; pointer-events: none'
    document.body.append(group)

    return Promise.all(['Lora', 'Poppins'].flatMap(family => [400, 500, 600].map(async weight => {
      const probe = document.createElement('span')
      probe.style.font = `${weight} 24px "${family}"`
      probe.style.fontSynthesis = 'none'
      probe.textContent = 'Quartz Ridge'
      group.append(probe)
      const loaded = await document.fonts.load(probe.style.font, probe.textContent)
      return {
        family,
        weight,
        effectiveWeight: getComputedStyle(probe).fontWeight,
        faces: loaded.map(face => ({ family: face.family.replace(/["']/g, ''), weight: face.weight, status: face.status })),
      }
    })))
  })
  try {
    const platformFonts = await inspectFonts(page, '#quartz-ridge2-font-probes > span')
    return weights.map((weight, index) => ({ ...weight, platformFonts: platformFonts[index] }))
  } finally {
    await page.locator('#quartz-ridge2-font-probes').evaluate(element => element.remove())
  }
}
