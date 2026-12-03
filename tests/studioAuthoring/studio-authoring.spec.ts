import {expect, test} from '@playwright/test'
import {createServer, type ViteDevServer} from 'vite'

let server: ViteDevServer
let url: string
const harness = 'studio/tests/authoringHarness/index.html'

test.beforeAll(async () => {
  server = await createServer({
    configFile: false,
    logLevel: 'error',
    cacheDir: 'node_modules/.vite-studio-authoring',
    optimizeDeps: {entries: [harness]},
    esbuild: {jsx: 'automatic'},
    resolve: {dedupe: ['react', 'react-dom']},
    server: {host: '127.0.0.1', port: 0},
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('The local Studio test server did not start.')
  url = `http://127.0.0.1:${address.port}/${harness}`
})

test.afterAll(async () => { await server?.close() })

test.beforeEach(async ({page}) => {
  await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1:')
    ? route.continue() : route.abort())
  await page.goto(url)
})

test('opens only a valid, deliberately entered Card slug and reuses its identity', async ({page}) => {
  const slug = page.getByLabel('Card slug (lowercase hyphenated, without card- prefix)')
  await expect(slug).toHaveValue('')
  await expect(slug).toHaveAttribute('placeholder', '2026-12-card-name-here')
  await expect(page.getByRole('button', {name: 'Open or Create Scripture Card'})).toBeDisabled()
  await slug.press('Enter')
  await expect(page.getByLabel('Opened Card')).toBeEmpty()
  await slug.fill('Wrong Slug')
  await expect(page.getByRole('alert')).toContainText('lowercase')
  await expect(page.getByRole('button', {name: 'Open or Create Scripture Card'})).toBeDisabled()
  for (const input of ['2027-02-existing-test-card', ' 2027-02-existing-test-card ']) {
    await slug.fill(input)
    await page.getByRole('link', {name: 'Open or Create Scripture Card (card-2027-02-existing-test-card)'}).press('Enter')
    await expect(page.getByLabel('Opened Card')).toHaveText('card-2027-02-existing-test-card: {"slug":"2027-02-existing-test-card"}')
  }
})

test('bulk-pastes metadata without losing phrases, stored capitalization, or normal editing', async ({page, context}) => {
  const entries = page.getByLabel('Add comma-separated entries for Themes')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.writeText(' covenant, Faith and Hope, ,Worship, FAITH AND HOPE '))
  await entries.focus()
  await entries.press('ControlOrMeta+V')
  await entries.press('Enter')
  await expect(page.getByRole('region', {name: 'Card metadata'}).getByRole('status')).toContainText('Added 2 entries.')
  await expect(page.getByLabel('Entry 1')).toHaveValue('Covenant')
  await expect(page.getByLabel('Entry 2')).toHaveValue('Faith and Hope')
  await expect(page.getByLabel('Entry 3')).toHaveValue('Worship')
  await page.getByLabel('Entry 2').fill('Faith, Hope and Love')
  await page.getByRole('button', {name: 'Remove entry 3'}).click()
  await expect(page.getByLabel('Entry 2')).toHaveValue('Faith, Hope and Love')
  await expect(page.getByLabel('Entry 3')).toHaveCount(0)
})

test('resolves only assigned days and preserves saved references through validation and roster edits', async ({page}) => {
  const input = page.getByLabel('Calendar day numbers')
  const saved = page.getByLabel('Saved refs')
  const apply = page.getByRole('button', {name: 'Apply days'})
  const status = page.getByRole('region', {name: 'Discovery days'}).getByRole('status')
  await expect(input).toHaveValue('1')
  const original = await saved.textContent()
  for (const [days, expected] of [
    ['29', 'Enter days from 1 to 28'], ['1, 01', 'listed more than once'],
    ['1, 2', 'no calendar slot'], ['1, 3', 'planned break'], ['1, 8', 'has been withdrawn'],
    ['1, 9', 'no assigned Challenge'], ['1, 10', 'ambiguous calendar assignment'], ['1, 12', 'assigned to more than one day'],
    ['1, 17', 'Challenge on day 17 has been withdrawn'], ['1, 20', 'ineligible for this month'], ['1, 1e1', 'whole day numbers'],
  ]) {
    await input.fill(days)
    await expect(status).toContainText(expected)
    await expect(apply).toBeDisabled()
    await input.press('Enter')
    await expect(saved).toHaveText(original!)
  }
  await input.fill('1, 19')
  await expect(page.getByText('2027-02-19 · Test Challenge 19')).toBeVisible()
  await input.press('Enter')
  expect(JSON.parse((await saved.textContent())!).map((ref: {_ref: string}) => ref._ref)).toEqual(['feb-day-01', 'feb-day-19'])
  const committed = (await saved.textContent())!
  expect(JSON.parse(committed)[0]._key).toEqual('original')

  await input.fill('19')
  await page.getByRole('button', {name: 'Remove day 1 from calendar'}).click()
  await expect(page.getByText('Unresolved saved reference: feb-day-01')).toBeVisible()
  await expect(status).toContainText('calendar or saved requirements changed')
  await expect(apply).toBeDisabled()
  await expect(saved).toHaveText(committed)
  await page.getByRole('button', {name: 'Cancel'}).click()
  await input.fill('19')
  await apply.click()
  expect(JSON.parse((await saved.textContent())!)).toEqual([JSON.parse(committed)[1]])
})

test('round-trips legacy qualifying references against the finalized roster', async ({page}) => {
  await page.goto(`${url}?legacy`)
  const input = page.getByLabel('Calendar day numbers')
  const saved = page.getByLabel('Saved refs')
  await expect(input).toHaveValue('1')
  await input.fill('1, 19')
  await expect(page.getByRole('region', {name: 'Discovery days'}).getByRole('status')).toContainText('outside the finalized roster')
  await input.fill('1, 20')
  await input.press('Enter')
  const refs = JSON.parse((await saved.textContent())!)
  expect(refs[0]).toEqual({_key: 'original', _type: 'reference', _ref: 'feb-day-01', _weak: true})
  expect(refs[1]._ref).toBe('feb-day-20')
})
