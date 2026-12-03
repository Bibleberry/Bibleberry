import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CardShareError,
  createCanvasCardImageExporter,
  createCardSharingService,
  evaluateCardShareEligibility,
  isRightsStatusShareable,
  type CardImageExporter,
  type CardShareInput,
  type CardSharePlatformAdapter,
} from '../../src/cardSharing/index.ts'
import {
  parseCanonicalMonthlyAwardId,
  parseLocalCalendarDate,
  parsePublicationYearMonth,
} from '../../src/participation/identity.ts'
import { emptyReaderParticipationData } from '../../src/participation/model.ts'
import type {
  EarnedAwardRecord,
  EarnedScriptureCardSnapshot,
  ReaderParticipationData,
} from '../../src/participation/types.ts'

function makeCardSnapshot(
  overrides: Partial<EarnedScriptureCardSnapshot> = {},
): EarnedScriptureCardSnapshot {
  return {
    cardDocumentId: 'card-2026-11-light-path',
    title: 'Lamp to My Feet',
    publicationYearMonth: parsePublicationYearMonth('2026-11')!,
    imageUrl: 'https://cdn.sanity.io/images/80016lrq/staging/card-light-path.png',
    assetRevision: 'v1',
    illustrationAlt: 'Hand-drawn oil lamp beside an open scroll',
    accessibleTranscription:
      'Paragraph 1: Your word is a lamp to my feet, and a light for my path.\n\nParagraph 2: Complete theological explanation preserved in full without truncation.',
    scripture: {
      book: 'Psalms',
      reference: 'Psalm 119:105',
      translation: 'WEBP',
    },
    attribution: 'Alexis Waid / Bibleberry',
    rightsStatus: 'approved-ministry-use',
    shareEligible: true,
    theologicalThemes: ['Guidance', 'Light'],
    ...overrides,
  }
}

function makeAwardRecord(overrides: Partial<EarnedAwardRecord> = {}): EarnedAwardRecord {
  const awardId = parseCanonicalMonthlyAwardId('card:monthly:2026-11:light-path')!
  return {
    awardId,
    kind: 'thematic',
    publicationYearMonth: parsePublicationYearMonth('2026-11')!,
    discoveryId: 'discovery:2026-11:light-path',
    earnedOn: parseLocalCalendarDate('2026-11-09')!,
    hubAnnouncementAcked: false,
    cardViewed: false,
    cardDocumentId: 'card-2026-11-light-path',
    earnedCard: makeCardSnapshot(),
    ...overrides,
  }
}

function makeParticipationWithAward(award: EarnedAwardRecord): ReaderParticipationData {
  const base = emptyReaderParticipationData()
  return {
    ...base,
    earnedAwards: {
      [award.awardId]: award,
    },
  }
}

function makeStubExporter(): CardImageExporter {
  return {
    async exportCardImage(card) {
      return {
        blob: new Blob(['exported-png-bytes'], { type: 'image/png' }),
        mimeType: 'image/png',
        fileName: `${card.cardDocumentId}-bibleberry.png`,
        width: 800,
        height: 1050,
        attributionApplied: 'export-only',
        sourceImageUrl: card.imageUrl,
      }
    },
  }
}

function makeStubPlatform(
  overrides: Partial<CardSharePlatformAdapter> = {},
): CardSharePlatformAdapter {
  return {
    canShareFiles: () => true,
    async webShare() {},
    async downloadFile() {},
    ...overrides,
  }
}

test('rejects unearned awards, missing participationData, and spoofed award snapshots', async () => {
  const award = makeAwardRecord()
  const emptyParticipation = emptyReaderParticipationData()
  const service = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform(),
  })

  const missingParticipationEligibility = evaluateCardShareEligibility({
    award,
  } as unknown as CardShareInput)
  assert.equal(missingParticipationEligibility.eligible, false)
  if (!missingParticipationEligibility.eligible) {
    assert.equal(missingParticipationEligibility.code, 'not-earned')
  }

  const missingParticipationOutcome = await service.shareEarnedCard({
    award,
  } as unknown as CardShareInput)
  assert.equal(missingParticipationOutcome.status, 'failed')
  if (missingParticipationOutcome.status === 'failed') {
    assert.equal(missingParticipationOutcome.code, 'not-earned')
  }

  const eligibility = evaluateCardShareEligibility({
    award,
    participationData: emptyParticipation,
  })
  assert.equal(eligibility.eligible, false)
  if (!eligibility.eligible) {
    assert.equal(eligibility.code, 'not-earned')
  }

  const outcome = await service.shareEarnedCard({
    award,
    participationData: emptyParticipation,
  })
  assert.equal(outcome.status, 'failed')
  if (outcome.status === 'failed') {
    assert.equal(outcome.code, 'not-earned')
  }

  const storedRestricted = makeAwardRecord({
    earnedCard: makeCardSnapshot({ shareEligible: false }),
  })
  const spoofedInput = makeAwardRecord({
    earnedCard: makeCardSnapshot({ shareEligible: true }),
  })
  const spoofedResult = await service.shareEarnedCard({
    award: spoofedInput,
    participationData: makeParticipationWithAward(storedRestricted),
  })
  assert.equal(spoofedResult.status, 'failed')
  if (spoofedResult.status === 'failed') {
    // The stored record is authoritative: its non-shareable flag still blocks export.
    assert.equal(spoofedResult.code, 'not-share-eligible')
  }
})

test('uses the stored earned card when caller-supplied title or Scripture metadata is altered', () => {
  const storedAward = makeAwardRecord()
  const participationData = makeParticipationWithAward(storedAward)
  const alteredTitle = makeAwardRecord({
    earnedCard: makeCardSnapshot({ title: 'A fabricated title' }),
  })
  const alteredScripture = makeAwardRecord({
    earnedCard: makeCardSnapshot({
      scripture: {
        book: 'John',
        reference: 'John 3:16',
        translation: 'NIV',
      },
    }),
  })

  for (const suppliedAward of [alteredTitle, alteredScripture]) {
    const eligibility = evaluateCardShareEligibility({
      award: suppliedAward,
      participationData,
    })

    assert.equal(eligibility.eligible, true)
    if (eligibility.eligible) {
      assert.equal(eligibility.award, storedAward)
      assert.equal(eligibility.card.title, 'Lamp to My Feet')
      assert.deepEqual(eligibility.card.scripture, {
        book: 'Psalms',
        reference: 'Psalm 119:105',
        translation: 'WEBP',
      })
    }
  }
})

test('shares a multi-book citation with its full reference and edition', async () => {
  const scripture = {reference: 'John 15:1–5, Romans 12:1–2', translation: 'WEBP'}
  const award = makeAwardRecord({earnedCard: makeCardSnapshot({scripture})})
  let sharedText = ''
  const service = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform({async webShare(payload) { sharedText = payload.text }}),
  })
  const outcome = await service.shareEarnedCard({award, participationData: makeParticipationWithAward(award)})
  assert.equal(outcome.status, 'shared')
  assert.match(sharedText, /John 15:1–5, Romans 12:1–2 \(WEBP\)/)
})

test('rejects cards marked shareEligible: false and fails closed for unapproved rightsStatus values', async () => {
  const service = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform(),
  })

  const nonShareableAward = makeAwardRecord({
    earnedCard: makeCardSnapshot({ shareEligible: false }),
  })
  const nonShareableResult = await service.shareEarnedCard({
    award: nonShareableAward,
    participationData: makeParticipationWithAward(nonShareableAward),
  })
  assert.equal(nonShareableResult.status, 'failed')
  if (nonShareableResult.status === 'failed') {
    assert.equal(nonShareableResult.code, 'not-share-eligible')
  }

  for (const unapprovedRights of [
    'pending',
    'pending editorial clearance',
    'unknown',
    'not cleared',
    'arbitrary nonsensical status',
    'Unverified',
    'Restricted — do not share',
    'Synthetic test asset only',
    'test-only',
    '   ',
  ]) {
    assert.equal(
      isRightsStatusShareable(unapprovedRights),
      false,
      `Expected isRightsStatusShareable("${unapprovedRights}") to be false`,
    )
    const restrictedAward = makeAwardRecord({
      earnedCard: makeCardSnapshot({ rightsStatus: unapprovedRights }),
    })
    const result = await service.shareEarnedCard({
      award: restrictedAward,
      participationData: makeParticipationWithAward(restrictedAward),
    })
    assert.equal(
      result.status,
      'failed',
      `Expected rejection for rightsStatus="${unapprovedRights}"`,
    )
    if (result.status === 'failed') {
      assert.equal(
        result.code,
        unapprovedRights.trim() ? 'rights-restricted' : 'invalid-card-snapshot',
      )
    }
  }

  for (const approvedRights of [
    'approved-ministry-use',
    'Ministry-owned original illustration',
    'cleared-for-export',
    'rights-cleared',
    'public-domain',
  ]) {
    assert.equal(
      isRightsStatusShareable(approvedRights),
      true,
      `Expected isRightsStatusShareable("${approvedRights}") to be true`,
    )
    const approvedAward = makeAwardRecord({
      earnedCard: makeCardSnapshot({ rightsStatus: approvedRights }),
    })
    const result = await service.shareEarnedCard({
      award: approvedAward,
      participationData: makeParticipationWithAward(approvedAward),
    })
    assert.equal(
      result.status,
      'shared',
      `Expected acceptance for rightsStatus="${approvedRights}"`,
    )
  }
})

test('rejects unauthorized asset URLs and mismatched cardDocumentId', async () => {
  const service = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform(),
  })

  const unauthorizedUrlAward = makeAwardRecord({
    earnedCard: makeCardSnapshot({
      imageUrl: 'https://evil.example.com/images/80016lrq/staging/card.png',
    }),
  })
  const urlResult = await service.shareEarnedCard({
    award: unauthorizedUrlAward,
    participationData: makeParticipationWithAward(unauthorizedUrlAward),
  })
  assert.equal(urlResult.status, 'failed')
  if (urlResult.status === 'failed') {
    assert.equal(urlResult.code, 'invalid-card-snapshot')
  }

  const mismatchedIdAward = makeAwardRecord({
    cardDocumentId: 'card-2026-11-other',
    earnedCard: makeCardSnapshot({
      cardDocumentId: 'card-2026-11-light-path',
    }),
  })
  const idResult = await service.shareEarnedCard({
    award: mismatchedIdAward,
    participationData: makeParticipationWithAward(mismatchedIdAward),
  })
  assert.equal(idResult.status, 'failed')
  if (idResult.status === 'failed') {
    assert.equal(idResult.code, 'not-earned')
  }
})

test('rejects missing or unapproved artwork before reaching the image exporter', async () => {
  let exportAttempts = 0
  const exporter = makeStubExporter()
  const service = createCardSharingService({
    exporter: {
      exportCardImage(card) {
        exportAttempts++
        return exporter.exportCardImage(card)
      },
    },
    platform: makeStubPlatform(),
  })
  const award = makeAwardRecord()
  const inputs = [
    { award, participationData: emptyReaderParticipationData() },
    ...[
      undefined,
      makeCardSnapshot({ imageUrl: '' }),
      makeCardSnapshot({ imageUrl: 'https://unapproved.example/card.png' }),
      makeCardSnapshot({ shareEligible: false }),
      makeCardSnapshot({ rightsStatus: 'withdrawn' }),
    ].map(earnedCard => ({
      award,
      participationData: makeParticipationWithAward(makeAwardRecord({ earnedCard })),
    })),
  ]
  for (const input of inputs) {
    const outcome = await service.shareEarnedCard(input)
    assert.equal(outcome.status, 'failed')
  }
  assert.equal(exportAttempts, 0)
})

test('preserves complete theological explanation, Scripture reference, and attribution without mutating original card', async () => {
  const award = makeAwardRecord()
  const participation = makeParticipationWithAward(award)
  const originalSnapshot = structuredClone(participation)
  let sharedInput: { title: string; text: string; files: readonly File[] } | null = null

  const service = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform({
      canShareFiles: () => true,
      async webShare(input) {
        sharedInput = input
      },
    }),
  })

  const outcome = await service.shareEarnedCard({
    award,
    participationData: participation,
  })

  assert.equal(outcome.status, 'shared')
  if (outcome.status === 'shared') {
    assert.equal(outcome.method, 'web-share')
    assert.ok(outcome.payload.shareText.includes(award.earnedCard!.accessibleTranscription))
    assert.ok(outcome.payload.shareText.includes('Psalm 119:105 (WEBP · Psalms)'))
    assert.ok(outcome.payload.shareText.includes('Attribution: Alexis Waid / Bibleberry'))
    assert.ok(outcome.payload.shareText.includes('Shared from Bibleberry'))
  }

  assert.ok(sharedInput !== null)
  assert.equal((sharedInput as { files: readonly File[] }).files.length, 1)
  assert.deepEqual(participation, originalSnapshot)
})

test('never silently exports incomplete or empty image payloads', async () => {
  const award = makeAwardRecord()
  const emptyBlobExporter: CardImageExporter = {
    async exportCardImage(card) {
      return {
        blob: new Blob([], { type: 'image/png' }),
        mimeType: 'image/png',
        fileName: 'empty.png',
        width: 800,
        height: 1000,
        attributionApplied: 'export-only',
        sourceImageUrl: card.imageUrl,
      }
    },
  }

  const service = createCardSharingService({
    exporter: emptyBlobExporter,
    platform: makeStubPlatform(),
  })

  const participation = makeParticipationWithAward(award)
  const outcome = await service.shareEarnedCard({ award, participationData: participation })
  assert.equal(outcome.status, 'failed')
  if (outcome.status === 'failed') {
    assert.equal(outcome.code, 'incomplete-content')
  }
})

test('supports download fallback, native share hook, cancellation, unavailable asset, and permission failures', async () => {
  const award = makeAwardRecord()
  const participation = makeParticipationWithAward(award)

  // 1. Download fallback when Web Share file sharing is unavailable
  let downloadedFileName = ''
  let downloadedBlob: Blob | null = null
  const downloadService = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform({
      canShareFiles: () => false,
      async downloadFile(fileName, blob) {
        downloadedFileName = fileName
        downloadedBlob = blob
      },
    }),
  })
  const downloadOutcome = await downloadService.shareEarnedCard({
    award,
    participationData: participation,
  })
  assert.equal(downloadOutcome.status, 'downloaded')
  assert.equal(downloadedFileName, 'card-2026-11-light-path-bibleberry.png')
  assert.ok(downloadedBlob !== null && (downloadedBlob as Blob).size > 0)

  // 2. Native share hook precedence
  const nativeService = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform({
      async nativeShare() {
        return 'shared'
      },
    }),
  })
  const nativeOutcome = await nativeService.shareEarnedCard({
    award,
    participationData: participation,
  })
  assert.equal(nativeOutcome.status, 'shared')
  if (nativeOutcome.status === 'shared') {
    assert.equal(nativeOutcome.method, 'native-share')
  }

  // 3. Cancellation via AbortError
  const cancelService = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform({
      async webShare() {
        throw new DOMException('Share cancelled', 'AbortError')
      },
    }),
  })
  const cancelOutcome = await cancelService.shareEarnedCard({
    award,
    participationData: participation,
  })
  assert.equal(cancelOutcome.status, 'cancelled')

  // 4. Permission denied via NotAllowedError
  const permissionService = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform({
      async webShare() {
        throw new DOMException('Permission denied', 'NotAllowedError')
      },
    }),
  })
  const permissionOutcome = await permissionService.shareEarnedCard({
    award,
    participationData: participation,
  })
  assert.equal(permissionOutcome.status, 'failed')
  if (permissionOutcome.status === 'failed') {
    assert.equal(permissionOutcome.code, 'permission-denied')
  }

  // 5. Unavailable asset
  const unavailableService = createCardSharingService({
    exporter: {
      async exportCardImage() {
        throw new CardShareError('unavailable-asset', 'Asset 404')
      },
    },
    platform: makeStubPlatform(),
  })
  const unavailableOutcome = await unavailableService.shareEarnedCard({
    award,
    participationData: participation,
  })
  assert.equal(unavailableOutcome.status, 'failed')
  if (unavailableOutcome.status === 'failed') {
    assert.equal(unavailableOutcome.code, 'unavailable-asset')
  }
})

test('createCanvasCardImageExporter composes intact artwork with untruncated explanation, reference, and attribution', async () => {
  const longExplanation = [
    'Paragraph 1: Your word is a lamp to my feet, and a light for my path across every season of discipleship.',
    'Paragraph 2: God’s faithful instruction illuminates the next step without demanding that the believer see the entire distant horizon at once, and this complete theological explanation must remain untruncated in the delivered artifact.',
  ].join('\n\n')
  const longAttribution = 'Test illustration and typography credit. '.repeat(5).trim()
  const card = makeCardSnapshot({
    accessibleTranscription: longExplanation,
    attribution: longAttribution,
  })

  const drawnImages: Array<{ x: number; y: number; width: number; height: number }> = []
  const drawnTexts: Array<{ text: string; x: number; y: number; align: string }> = []
  let createdCanvasSize: { width: number; height: number } | null = null

  const exporter = createCanvasCardImageExporter({
    fetchImageBlob: async () => new Blob(['source-png'], { type: 'image/png' }),
    decodeImage: async () => ({ width: 800, height: 600 }) as unknown as HTMLImageElement,
    createCanvas: (width, height) => {
      createdCanvasSize = { width, height }
      const mockContext = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textBaseline: 'alphabetic',
        textAlign: 'left',
        fillRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        stroke: () => {},
        drawImage: (_img: unknown, x: number, y: number, w: number, h: number) => {
          drawnImages.push({ x, y, width: w, height: h })
        },
        fillText: (text: string, x: number, y: number) => {
          drawnTexts.push({ text, x, y, align: mockContext.textAlign })
        },
      }
      return {
        width,
        height,
        getContext: () => mockContext,
        toBlob: (cb: (blob: Blob | null) => void) =>
          cb(new Blob(['composed-png-bytes'], { type: 'image/png' })),
      } as unknown as HTMLCanvasElement
    },
  })

  const exported = await exporter.exportCardImage(card)
  assert.equal(exported.attributionApplied, 'export-only')
  assert.equal(exported.width, 800)
  assert.ok(exported.height > 600, 'Expected composed height to include footer below artwork')
  assert.deepEqual(createdCanvasSize, { width: 800, height: exported.height })
  assert.deepEqual(drawnImages, [{ x: 0, y: 0, width: 800, height: 600 }])

  const renderedTextJoined = drawnTexts.map(entry => entry.text).join(' ')
  assert.ok(renderedTextJoined.includes('Lamp to My Feet'))
  assert.ok(renderedTextJoined.includes('Psalm 119:105 (WEBP · Psalms)'))
  assert.ok(renderedTextJoined.includes(longExplanation.replace(/\s+/g, ' ')))
  assert.ok(renderedTextJoined.includes(`Attribution: ${longAttribution}`))

  const watermark = drawnTexts.at(-1)!
  assert.equal(watermark.text, 'Bibleberry')
  assert.equal(watermark.align, 'right')
  assert.equal(watermark.x, exported.width - 32)
  assert.ok(watermark.y > drawnTexts.at(-2)!.y)

  for (const entry of drawnTexts) {
    assert.ok(entry.y >= 600, `Expected footer text y=${entry.y} to sit below original artwork`)
    assert.ok(entry.y < exported.height, `Expected footer text y=${entry.y} to fit within canvas`)
  }
})

test('repeated sharing succeeds identically without changing awards or progress', async () => {
  const award = makeAwardRecord()
  const participation = makeParticipationWithAward(award)
  const snapshotBefore = structuredClone(participation)
  let shareCalls = 0

  const service = createCardSharingService({
    exporter: makeStubExporter(),
    platform: makeStubPlatform({
      async webShare() {
        shareCalls += 1
      },
    }),
  })

  const first = await service.shareEarnedCard({ award, participationData: participation })
  const second = await service.shareEarnedCard({ award, participationData: participation })
  const third = await service.shareEarnedCard({ award, participationData: participation })

  assert.equal(first.status, 'shared')
  assert.equal(second.status, 'shared')
  assert.equal(third.status, 'shared')
  assert.equal(shareCalls, 3)
  assert.deepEqual(participation, snapshotBefore)
})

test('rechecks current earned artwork after export and before each prepared action', async () => {
  const award = makeAwardRecord()
  const input = { award, participationData: makeParticipationWithAward(award) }
  let current = true
  let deliveries = 0
  const exporter = makeStubExporter()
  const service = createCardSharingService({
    exporter: {
      async exportCardImage(card) {
        const image = await exporter.exportCardImage(card)
        current = false
        return image
      },
    },
    platform: makeStubPlatform({
      async webShare() { deliveries++ },
      async downloadFile() { deliveries++ },
    }),
  })

  const obsolete = await service.shareEarnedCard(input, () => current)
  assert.equal(obsolete.status, 'failed')

  const needsGesture = createCardSharingService({
    exporter,
    platform: makeStubPlatform({
      hasTransientUserActivation: () => false,
      async webShare() { deliveries++ },
      async downloadFile() { deliveries++ },
    }),
  })
  current = true
  const prepared = await needsGesture.shareEarnedCard(input, () => current)
  assert.equal(prepared.status, 'awaiting-activation')
  if (prepared.status !== 'awaiting-activation') return
  current = false
  assert.equal((await prepared.continueShare()).status, 'failed')
  assert.equal((await prepared.download()).status, 'failed')
  assert.equal(deliveries, 0)
})
