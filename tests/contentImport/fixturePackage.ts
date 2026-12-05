import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync, crc32 } from 'node:zlib'

/**
 * Synthetic content package for importer tests. Every string is placeholder text; nothing here
 * is ministry teaching. Month 2098-05 has a deliberately sparse 25-day program: days 1-23 open
 * with the month, days 24-25 open as a later batch, day 26 is a break, and the rest are omitted.
 */

export const YEAR_MONTH = '2098-05'
export const MONTH_ID = `month-${YEAR_MONTH}`
export const MONTH_OPENS = '2098-05-01T04:00:00Z'
export const PREVIEW_OPENS = '2098-04-23T04:00:00Z'
export const BATCH_OPENS = '2098-05-15T04:00:00Z'

const pad = (value: number) => String(value).padStart(2, '0')
export const challengeId = (day: number) => `gh-test-2098-05-${pad(day)}`

function paragraph(key: string, text: string) {
  return { _key: key, _type: 'block', style: 'normal', markDefs: [], children: [{ _key: `${key}-s`, _type: 'span', text, marks: [] }] }
}

export function onePixelPng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, 200, 120, 60]))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export function makeChallenge(day: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    _id: challengeId(day),
    _type: 'challenge',
    title: `Synthetic teaching day ${day}`,
    slug: { _type: 'slug', current: `gh-test-2098-05-${pad(day)}` },
    challengeType: 'teaching',
    releasePolicy: 'monthly',
    series: { _type: 'reference', _ref: 'gh-test-series-2098-05', _weak: true },
    primaryScripture: {
      _type: 'scriptureReference',
      reference: `Psalm 1:${(day % 6) + 1}`,
      translation: 'WEBP',
      textStatus: 'provided',
      passage: `Synthetic placeholder passage text for day ${day}.`,
      practiceStatus: 'notConfigured',
    },
    screens: [
      {
        _key: 'open',
        _type: 'challengeScreen',
        heading: 'Opening',
        blocks: [
          { _key: 'statement', _type: 'statementBlock', text: `Synthetic opening statement ${day}.` },
          {
            _key: 'scripture',
            _type: 'scriptureBlock',
            scripture: {
              _type: 'scriptureReference',
              reference: 'Psalm 1:1',
              translation: 'WEBP',
              textStatus: 'provided',
              passage: 'Synthetic placeholder passage text.',
              practiceStatus: 'notConfigured',
            },
          },
        ],
      },
      {
        _key: 'teach',
        _type: 'challengeScreen',
        heading: 'Teaching',
        blocks: [
          { _key: 'body', _type: 'richTextBlock', body: [paragraph('p1', 'Synthetic teaching paragraph.')] },
          { _key: 'reflect', _type: 'reflectionBlock', question: 'Synthetic reflection question?' },
          { _key: 'pray', _type: 'prayerBlock', paragraphs: ['Synthetic prayer line.'] },
        ],
      },
    ],
    ...overrides,
  }
}

const introScreen = (key: string, heading: string) => ({
  _key: key,
  _type: 'introductionScreen',
  heading,
  blocks: [{ _key: `${key}-text`, _type: 'statementBlock', text: `Synthetic ${heading.toLowerCase()} text.` }],
})

export function makeMonth(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const slots: Record<string, unknown>[] = []
  for (let day = 1; day <= 25; day += 1) {
    slots.push({
      _key: `day-${pad(day)}`,
      _type: 'monthlyCalendarSlot',
      date: `${YEAR_MONTH}-${pad(day)}`,
      dayOfMonth: day,
      slotStatus: 'scheduled',
      challenge: { _type: 'reference', _ref: challengeId(day) },
      ...(day >= 24 ? { availableAt: BATCH_OPENS } : {}),
    })
  }
  slots.push({ _key: 'day-26', _type: 'monthlyCalendarSlot', date: `${YEAR_MONTH}-26`, dayOfMonth: 26, slotStatus: 'break' })
  return {
    _id: MONTH_ID,
    _type: 'monthlyPublication',
    title: 'Synthetic test month',
    subtitle: 'Placeholder program',
    yearMonth: YEAR_MONTH,
    year: 2098,
    month: 5,
    publicationStatus: 'scheduled',
    releaseContractVersion: 2,
    availableAt: MONTH_OPENS,
    previewAvailableAt: PREVIEW_OPENS,
    coverImage: { _type: 'image', alt: 'Synthetic cover', _sanityAsset: 'image@file://./assets/cover.png' },
    introduction: {
      _type: 'monthlyIntroduction',
      previewScreens: [introScreen('preview-1', 'Preview')],
      welcomeScreen: introScreen('welcome', 'Welcome'),
    },
    slots,
    ...overrides,
  }
}

export function makeFoundation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    _id: 'foundation-gh-test',
    _type: 'foundationReading',
    title: 'Synthetic Foundation Reading',
    slug: { _type: 'slug', current: 'synthetic-foundation-reading' },
    sortOrder: 1,
    publicationStatus: 'released',
    summary: 'Synthetic summary.',
    primaryScripture: {
      _type: 'scriptureReference',
      reference: 'Psalm 1:1',
      translation: 'WEBP',
      textStatus: 'referenceOnly',
      practiceStatus: 'notConfigured',
    },
    screens: [{
      _key: 'foundation-open',
      _type: 'challengeScreen',
      heading: 'Opening',
      blocks: [{ _key: 'foundation-statement', _type: 'statementBlock', text: 'Synthetic foundation text.' }],
    }],
    ...overrides,
  }
}

export function makeDocuments(): Record<string, unknown>[] {
  const challenges = Array.from({ length: 25 }, (_, index) => makeChallenge(index + 1))
  return [
    {
      _id: 'gh-test-series-2098-05',
      _type: 'challengeSeries',
      title: 'Synthetic series',
      slug: { _type: 'slug', current: 'gh-test-series-2098-05' },
    },
    ...challenges,
    makeMonth(),
    {
      _id: `news-preview-${YEAR_MONTH}`,
      _type: 'newsArticle',
      title: 'Synthetic preview news',
      slug: { _type: 'slug', current: 'gh-test-news-preview-2098-05' },
      category: 'monthlyPreview',
      summary: 'Synthetic summary.',
      body: [paragraph('n1', 'Synthetic news body.')],
      publishOnDate: '2098-04-23',
      relatedMonth: { _type: 'reference', _ref: MONTH_ID },
    },
  ]
}

export async function writePackage(
  documents: unknown[] = makeDocuments(),
  manifest: Record<string, unknown> = { packageId: 'gh-test-2098-05' },
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'bibleberry-package-'))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'assets', 'cover.png'), onePixelPng())
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest))
  await writeFile(join(root, 'documents.ndjson'), documents.map(document => JSON.stringify(document)).join('\n') + '\n')
  return root
}
