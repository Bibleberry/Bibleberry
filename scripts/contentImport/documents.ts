import { z } from 'zod'
import { computeAdvancePreviewStartDate, parseYearMonth } from '../../src/gateway/localRelease.ts'
import {
  hasChallengeReleasePolicy,
  hasChallengeStandaloneReleaseAt,
  monthlyReleaseContract,
  readChallengeReleasePolicy,
  validateMonthlySchedule,
} from '../../src/gateway/monthlyRelease.ts'
import {
  hasValidChallengeScreens,
  hasValidCompanionLinks,
  hasValidIntroductionScreen,
  hasValidPortableText,
  isPlainObject,
  sanitizeBlock,
  sanitizeScripture,
} from '../../src/gateway/projection.ts'
import {
  assetId,
  date,
  documentType,
  id,
  month,
  schemaErrors,
  slug,
  stripDraftPrefix,
  text,
  token,
  untrustedField,
  utcInstant,
} from './contract.ts'
import type { ContractVersion, ReportError } from './contract.ts'
import type { ScriptureSourceProofRequestItem } from './sourceProof.ts'

const typedReference = z.strictObject({
  _type: z.literal('reference'),
  _ref: id,
  _key: token.optional(),
  _weak: z.boolean().optional(),
})
const ref = (value: unknown) => isPlainObject(value) ? value._ref : undefined
const anyObject = z.record(z.string(), z.unknown())
const keyed = { _key: token, _type: text }
const blocks = z.array(z.looseObject(keyed)).min(1)
const screen = z.strictObject({ ...keyed, _type: z.literal('challengeScreen'), screenLabel: text.optional(), heading: text.optional(), blocks })
const introScreen = screen.extend({ _type: z.literal('introductionScreen'), ctaLabel: text.optional() })
const slugField = z.strictObject({ _type: z.literal('slug'), current: slug })
const positiveInteger = z.number().int().positive()
const image = z.strictObject({
  _type: z.literal('image'),
  alt: text.optional(),
  asset: typedReference,
  crop: anyObject.optional(),
  hotspot: anyObject.optional(),
})
const coverImage = image.extend({ alt: text }).optional()

const annotation = z.strictObject({ _key: token, _type: z.literal('link'), href: z.httpUrl() })
const span = z.strictObject({
  _key: token,
  _type: z.literal('span'),
  text: z.string(),
  marks: z.array(token),
})
const paragraph = z.strictObject({
  _key: token,
  _type: z.literal('block'),
  children: z.array(span).min(1),
  style: z.enum(['normal', 'h2', 'h3', 'blockquote']),
  listItem: z.enum(['bullet', 'number']).optional(),
  level: positiveInteger.optional(),
  markDefs: z.array(annotation),
})
const body = z.array(paragraph).min(1).superRefine((items, context) => {
  if (!items.some(item => item.children.some(child => child.text.trim()))) {
    context.addIssue({ code: 'custom', message: 'expected article text' })
  }
  items.forEach((item, blockIndex) => {
    const allowed = new Set(['strong', 'em', ...item.markDefs.map(mark => mark._key)])
    item.children.forEach((child, childIndex) => {
      if (child.marks.some(mark => !allowed.has(mark))) {
        context.addIssue({ code: 'custom', message: 'unresolved mark', path: [blockIndex, 'children', childIndex, 'marks'] })
      }
    })
  })
  if (!hasValidPortableText(items)) {
    context.addIssue({ code: 'custom', message: 'portable text did not pass accepted gateway validation' })
  }
})

const referenceOnly = z.strictObject({
  _type: z.literal('scriptureReference').optional(),
  reference: text,
  translation: text,
  textStatus: z.literal('referenceOnly'),
  practiceStatus: z.literal('notConfigured'),
  usageRightsConfirmed: z.literal(false).optional(),
})
const providedWebp = z.strictObject({
  _type: z.literal('scriptureReference').optional(),
  reference: text,
  translation: z.literal('WEBP'),
  textStatus: z.literal('provided'),
  passage: text,
  usageRightsConfirmed: z.literal(true),
  practiceStatus: z.enum(['notConfigured', 'configured']),
})
const scriptureV2 = z.discriminatedUnion('textStatus', [referenceOnly, providedWebp])
const comparisonSide = z.strictObject({ _type: z.literal('comparisonSide').optional(), title: text, body })

function makeBlockShapes(version: ContractVersion) {
  const scriptureSchema = version === 2 ? scriptureV2 : referenceOnly
  const keyedScriptureSchema = version === 2
    ? z.discriminatedUnion('textStatus', [
        referenceOnly.extend({ _key: token }),
        providedWebp.extend({ _key: token }),
      ])
    : referenceOnly.extend({ _key: token })
  return {
    statementBlock: z.strictObject({ ...keyed, text, label: text.optional() }),
    richTextBlock: z.strictObject({ ...keyed, body }),
    scriptureBlock: z.strictObject({ ...keyed, scripture: scriptureSchema }),
    comparisonBlock: z.strictObject({ ...keyed, left: comparisonSide, right: comparisonSide, footer: text.optional() }),
    visualCardsBlock: z.strictObject({ ...keyed, cards: z.array(z.strictObject({
      ...keyed, _type: z.literal('visualCard'), title: text, body: text.optional(),
    })).min(1) }),
    connectedSequenceBlock: z.strictObject({
      ...keyed, steps: z.array(z.strictObject({ ...keyed, _type: z.literal('sequenceStep'), title: text, body: text })).min(2),
      cycle: z.boolean().optional(), returnCaption: text.optional(), conclusion: text.optional(),
    }).refine(value => !value.cycle || Boolean(value.returnCaption), { path: ['returnCaption'] }),
    reflectionBlock: z.strictObject({
      ...keyed, question: text, closing: text.optional(),
      choices: z.array(z.strictObject({ ...keyed, _type: z.literal('reflectionChoice'), label: text, prompt: text })).min(2).optional(),
    }),
    optionalStudyBlock: z.strictObject({
      ...keyed, title: text, body, scriptures: z.array(keyedScriptureSchema).optional(),
    }),
    prayerBlock: z.strictObject({ ...keyed, paragraphs: z.array(text).min(1) }),
  }
}

const blockShapesByVersion = {
  1: makeBlockShapes(1),
  2: makeBlockShapes(2),
} as const
const introBlockTypes = new Set(['statementBlock', 'richTextBlock', 'scriptureBlock'])
const companionLink = z.strictObject({
  ...keyed, _type: z.literal('companionLink'),
  provider: z.enum(['social', 'patreon', 'podcast', 'walkingReel', 'youtube', 'other']),
  label: text, description: text.optional(), url: z.httpUrl().optional(), availability: text.optional(),
})

const header = z.object({ _id: id, _type: documentType })
const common = { ...header.shape, title: text }
const withdrawable = { withdrawn: z.boolean().optional() }

const challengeSeriesSchema = z.strictObject({
  ...common, slug: slugField, description: text.optional(),
  startDate: date.optional(), endDate: date.optional(), coverImage,
})

const newsArticleSchema = z.strictObject({
  ...common, ...withdrawable, slug: slugField,
  category: z.enum(['monthlyPreview', 'ministryUpdate', 'announcement']),
  summary: text, body, coverImage, publishOnDate: date, relatedMonth: typedReference.optional(),
})

const monthlyBaseShape = {
  ...common, ...withdrawable, yearMonth: month,
  year: positiveInteger.optional(), month: z.number().int().min(1).max(12).optional(),
  subtitle: text.optional(), coverImage, defaultSeries: typedReference.optional(),
  previewNews: typedReference.optional(),
  publicationStatus: z.enum(['held', 'scheduled']).optional(),
  rosterFinalization: z.strictObject({
    _type: z.literal('object').optional(),
    isFinalized: z.boolean(),
    rosterVersion: positiveInteger,
    finalizedChallengeIds: z.array(id),
  }).optional(),
  introduction: z.strictObject({
    _type: z.literal('monthlyIntroduction').optional(),
    previewScreens: z.array(introScreen).optional(),
    welcomeScreen: introScreen.omit({ _key: true }).extend({ _key: token.optional() }).optional(),
  }).optional(),
  discoveries: z.array(z.strictObject({
    ...keyed, _type: z.literal('monthlyDiscovery'), discoverySlug: slug, title: text,
    qualifyingChallenges: z.array(typedReference).min(1), card: typedReference.optional(),
    reservedCardId: id.optional(),
  })).optional(),
  fullMonthCard: z.strictObject({
    _type: z.literal('object').optional(), title: text, card: typedReference.optional(),
    reservedCardId: id.optional(),
  }).optional(),
}

const scriptureCardBaseShape = {
  ...common, ...withdrawable, internalTitle: text.optional(), slug: slugField, artwork: image,
  assetRevision: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/), illustrationAlt: text, accessibleTranscription: text,
  theologicalThemes: z.array(z.string()).optional(),
  keywords: z.array(z.string()).optional(), rightsAndAttribution: z.strictObject({
    _type: z.literal('object').optional(), attribution: text, rightsStatus: text, usageRightsConfirmed: z.boolean().optional(),
  }),
  cardCategory: z.enum(['monthlyThematic', 'monthlyFull', 'foundation', 'tutorial', 'specialExperience']), plannedYearMonth: month.optional(),
  plannedCollection: text.optional(), sortOrder: positiveInteger.optional(), shareEligible: z.literal(false).optional(),
  publicationStatus: z.enum(['held', 'released']).optional(),
}

const schemasByVersion = {
  1: {
    challengeSeries: challengeSeriesSchema,
    challenge: z.strictObject({
      ...common, ...withdrawable, slug: slugField,
      challengeType: z.enum(['teaching', 'discipline', 'reflection', 'memorization']),
      series: typedReference.optional(), sequence: positiveInteger.optional(),
      releaseAt: z.iso.datetime({ offset: true }).optional(),
      keywords: z.array(z.string()).optional(), supersedesChallengeIds: z.array(id).optional(),
      primaryScripture: referenceOnly, screens: z.array(screen).min(1),
      summary: text.optional(), companionLinks: z.array(companionLink).optional(),
    }),
    monthlyPublication: z.strictObject({
      ...monthlyBaseShape,
      slots: z.array(z.strictObject({
        ...keyed, _type: z.literal('monthlyCalendarSlot'), date, dayOfMonth: positiveInteger.max(31),
        slotStatus: z.enum(['scheduled', 'withdrawn']), challenge: typedReference.optional(),
        withdrawalReason: text.optional(),
      })),
    }),
    scriptureCard: z.strictObject({
      ...scriptureCardBaseShape,
      scriptureCitation: z.strictObject({
        _type: z.literal('object').optional(), book: text, reference: text, translation: text,
        usageRightsConfirmed: z.literal(false).optional(),
      }),
    }),
    newsArticle: newsArticleSchema,
  },
  2: {
    challengeSeries: challengeSeriesSchema,
    challenge: z.strictObject({
      ...common, ...withdrawable, slug: slugField,
      challengeType: z.enum(['teaching', 'discipline', 'reflection', 'memorization']),
      series: typedReference.optional(), sequence: positiveInteger.optional(),
      releasePolicy: z.literal('monthly').optional(),
      releaseAt: z.iso.datetime({ offset: true }).optional(),
      keywords: z.array(z.string()).optional(), supersedesChallengeIds: z.array(id).optional(),
      primaryScripture: scriptureV2, screens: z.array(screen).min(1),
      summary: text.optional(), companionLinks: z.array(companionLink).optional(),
    }),
    monthlyPublication: z.strictObject({
      ...monthlyBaseShape,
      releaseContractVersion: z.literal(2).optional(),
      availableAt: utcInstant.optional(),
      previewAvailableAt: utcInstant.optional(),
      slots: z.array(z.strictObject({
        ...keyed, _type: z.literal('monthlyCalendarSlot'), date, dayOfMonth: positiveInteger.max(31),
        slotStatus: z.enum(['scheduled', 'break', 'withdrawn']), challenge: typedReference.optional(),
        availableAt: utcInstant.optional(),
        withdrawalReason: text.optional(),
      })),
    }),
    scriptureCard: z.strictObject({
      ...scriptureCardBaseShape,
      scriptureCitation: z.strictObject({
        _type: z.literal('object').optional(), book: text, reference: text, translation: text,
        usageRightsConfirmed: z.boolean().optional(),
      }).superRefine((citation, context) => {
        const translation = citation.translation.trim()
        if (translation === 'WEBP') {
          if (citation.usageRightsConfirmed !== true) {
            context.addIssue({
              code: 'custom',
              message: 'WEBP Scripture Card requires truthful usageRightsConfirmed: true',
              path: ['usageRightsConfirmed'],
            })
          }
        } else if (citation.usageRightsConfirmed === true) {
          context.addIssue({
            code: 'custom',
            message: 'only pinned WEBP citations may set usageRightsConfirmed: true',
            path: ['usageRightsConfirmed'],
          })
        }
      }),
    }),
    newsArticle: newsArticleSchema,
  },
} as const

export type InspectedDocument = {
  id: string
  type: z.infer<typeof documentType>
  raw: Record<string, unknown>
  slug: string | null
  references: { id: string; path: string; asset: boolean; weak?: boolean; expectedType?: string }[]
  embeddedWebpItems: ScriptureSourceProofRequestItem[]
}

const identityField = new Set(['_id', '_ref', 'current', 'reservedCardId'])
const deferredApprovalField = new Set(['editorialReview', 'reviewStatus', 'editorialStatus', 'adaptationReviewed', 'reviewedBy', 'reviewedAt', 'reviewerRole'])
const forbiddenInputField = new Set(['_rev', '_createdAt', '_updatedAt', '_originalId', '_system', '_projectId', '_dataset', '__proto__', 'prototype', 'constructor'])
const referenceTypes: Record<string, string> = {
  series: 'challengeSeries', defaultSeries: 'challengeSeries',
  relatedMonth: 'monthlyPublication', previewNews: 'newsArticle',
  challenge: 'challenge', qualifyingChallenges: 'challenge', card: 'scriptureCard',
}

export function inspectDocument(
  raw: unknown,
  path: string,
  report: ReportError,
  reserved: (value: string) => boolean,
  reservedDate: (value: string) => boolean,
  version: ContractVersion = 1,
): InspectedDocument | undefined {
  const base = header.safeParse(raw)
  if (!base.success || !isPlainObject(raw)) {
    if (!base.success) schemaErrors(path, base.error, report, version)
    return
  }
  const { _id, _type } = base.data
  const document: InspectedDocument = { id: _id, type: _type, raw, slug: null, references: [], embeddedWebpItems: [] }
  const schemas = schemasByVersion[version]
  const blockShapes = blockShapesByVersion[version]

  function collectProvidedWebp(value: unknown, at: string) {
    if (version !== 2 || !isPlainObject(value)) return
    if (value.textStatus === 'provided' && value.translation === 'WEBP'
      && typeof value.reference === 'string' && typeof value.passage === 'string') {
      document.embeddedWebpItems.push({
        documentId: _id,
        path: at,
        kind: 'challenge-passage',
        reference: value.reference.trim(),
        translation: 'WEBP',
        passage: value.passage.trim(),
        usageRightsConfirmed: value.usageRightsConfirmed === true,
      })
    }
  }

  function visit(value: unknown, at: string, field: string, parent?: Record<string, unknown>) {
    if (typeof value === 'string') {
      if (identityField.has(field) && reserved(value)) report(at, 'identity is reserved for an existing staging rehearsal')
      if (['date', 'publishOnDate', 'releaseAt', 'startDate', 'endDate', 'yearMonth', 'plannedYearMonth'].includes(field)
        && reservedDate(value)) report(at, 'date falls in the reserved January 2027 rehearsal month')
      return
    }
    if (Array.isArray(value)) {
      const siblingKeys = new Set<string>()
      value.forEach((item, index) => {
        const entryPath = `${at}[${index}]`
        if (isPlainObject(item)) {
          if (!token.safeParse(item._key).success) {
            report(`${entryPath}._key`, 'expected a stable array key')
          } else {
            const key = String(item._key)
            if (siblingKeys.has(key)) report(`${entryPath}._key`, 'duplicate key in the same array')
            siblingKeys.add(key)
          }
        }
        if (field === 'supersedesChallengeIds' && typeof item === 'string') {
          if (reserved(item)) report(entryPath, 'identity is reserved for an existing staging rehearsal')
          document.references.push({ id: item, path: entryPath, asset: false, expectedType: 'challenge' })
        }
        visit(item, entryPath, field, parent)
      })
      return
    }
    if (!isPlainObject(value)) return

    if (value._type === 'reference' || '_ref' in value) {
      const parsed = typedReference.safeParse(value)
      const asset = field === 'asset' && ['image', 'file'].includes(String(parent?._type))
      if (!parsed.success || (asset && !assetId.safeParse(value._ref).success)) {
        report(`${at}._ref`, 'invalid local reference')
      } else if (parsed.data._ref.startsWith('drafts.')) {
        report(`${at}._ref`, 'references must use a base ID')
      } else {
        document.references.push({
          id: parsed.data._ref, path: `${at}._ref`, asset, weak: parsed.data._weak,
          expectedType: Object.hasOwn(referenceTypes, field) ? referenceTypes[field] : undefined,
        })
      }
    }
    if (value._type === 'image' && !isPlainObject(value.asset)) {
      report(`${at}.asset`, 'expected a reference to an inventoried image asset')
    }
    if (value._type === 'file') report(at, `version ${version} supports PNG image assets only`)
    for (const [key, child] of Object.entries(value)) {
      const childPath = `${at}.${untrustedField(key)}`
      if (deferredApprovalField.has(key)) report(childPath, 'approval metadata is outside the offline contract')
      if (forbiddenInputField.has(key) || (key === '_id' && at !== path)) {
        report(childPath, 'server-managed or prohibited field')
      }
      visit(child, childPath, key, value)
    }
  }

  const parsed = schemas[_type].safeParse(raw)
  if (!parsed.success) schemaErrors(path, parsed.error, report, version)
  visit(raw, path, '')
  const parsedSlug = slugField.safeParse(raw.slug)
  if (parsedSlug.success) document.slug = parsedSlug.data.current
  const baseId = stripDraftPrefix(_id)
  if (_type === 'monthlyPublication') {
    if (baseId !== `month-${raw.yearMonth}`) {
      report(`${path}._id`, 'expected month-YYYY-MM matching yearMonth')
    }
    const contract = monthlyReleaseContract(raw)
    if (version === 1) {
      if (contract !== 'legacy') {
        report(path, 'version 1 offline package supports legacy monthly release contract only; version 2 fields are not active')
      }
    } else {
      if (contract === 'invalid') {
        report(path, 'invalid, null, unknown, or mixed monthly release contract markers')
      } else if (contract === 'v2') {
        const schedule = validateMonthlySchedule({ ...raw, _id: baseId })
        if (!schedule.ok) {
          const schedulePath = schedule.slotIndex !== undefined ? `${path}.slots[${schedule.slotIndex}]` : `${path}.availableAt`
          report(schedulePath, `invalid version 2 monthly schedule (${schedule.reason})`)
        }
        if (Array.isArray(raw.discoveries) && raw.discoveries.length > 0) {
          report(`${path}.discoveries`, 'version 2 months do not support monthly discovery awards')
        }
        if (Object.hasOwn(raw, 'fullMonthCard') && raw.fullMonthCard !== undefined) {
          report(`${path}.fullMonthCard`, 'version 2 months do not support fullMonthCard awards')
        }
      }
    }
    if (isPlainObject(raw.rosterFinalization) && Array.isArray(raw.rosterFinalization.finalizedChallengeIds)) {
      raw.rosterFinalization.finalizedChallengeIds.forEach((entry, index) => {
        if (typeof entry !== 'string') return
        const entryPath = `${path}.rosterFinalization.finalizedChallengeIds[${index}]`
        if (entry.startsWith('drafts.')) report(entryPath, 'finalized challenge IDs must use base IDs')
        if (reserved(entry)) report(entryPath, 'identity is reserved for an existing staging rehearsal')
      })
    }
  }
  if (_type === 'challenge') {
    if (hasChallengeReleasePolicy(raw)) {
      if (version === 1) {
        report(`${path}.releasePolicy`, 'version 2 releasePolicy is not active in the version 1 offline contract')
      } else {
        if (readChallengeReleasePolicy(raw) !== 'monthly') {
          report(`${path}.releasePolicy`, 'releasePolicy must be "monthly" when present')
        }
        if (hasChallengeStandaloneReleaseAt(raw)) {
          report(`${path}.releaseAt`, 'monthly-managed Challenge cannot define standalone releaseAt')
        }
      }
    }
    if (parsed.success && !sanitizeScripture(raw.primaryScripture)) {
      report(`${path}.primaryScripture`, 'primaryScripture did not pass accepted gateway validation')
    }
    if (parsed.success) {
      collectProvidedWebp(raw.primaryScripture, `${path}.primaryScripture`)
    }
    if (parsed.success && !hasValidCompanionLinks(raw.companionLinks)) {
      report(`${path}.companionLinks`, 'companionLinks did not pass accepted gateway validation')
    }
  }
  if (_type === 'scriptureCard') {
    if (document.slug && baseId !== `card-${document.slug}`) {
      report(`${path}._id`, 'expected card ID derived from its stable slug')
    }
    if (typeof raw.illustrationAlt === 'string' && typeof raw.accessibleTranscription === 'string'
      && raw.illustrationAlt.trim().toLowerCase() === raw.accessibleTranscription.trim().toLowerCase()) {
      report(`${path}.accessibleTranscription`, 'accessibleTranscription must be distinct from illustrationAlt')
    }
    if (version === 2 && parsed.success && isPlainObject(raw.scriptureCitation)
      && typeof raw.scriptureCitation.translation === 'string'
      && raw.scriptureCitation.translation.trim() === 'WEBP') {
      document.embeddedWebpItems.push({
        documentId: _id,
        path: `${path}.scriptureCitation`,
        kind: 'scripture-card-citation',
        book: typeof raw.scriptureCitation.book === 'string' ? raw.scriptureCitation.book.trim() : undefined,
        reference: typeof raw.scriptureCitation.reference === 'string' ? raw.scriptureCitation.reference.trim() : '',
        translation: 'WEBP',
        accessibleTranscription: typeof raw.accessibleTranscription === 'string' ? raw.accessibleTranscription.trim() : undefined,
        usageRightsConfirmed: raw.scriptureCitation.usageRightsConfirmed === true,
      })
    }
  }
  if (_type === 'newsArticle') {
    if (raw.category === 'monthlyPreview') {
      const relatedMonth = ref(raw.relatedMonth)
      if (typeof relatedMonth !== 'string' || baseId !== `news-preview-${relatedMonth.slice(6)}` || !relatedMonth.startsWith('month-')) {
        report(`${path}.relatedMonth`, 'monthly preview requires the matching month reference and news-preview-YYYY-MM ID')
      } else if (version === 1) {
        const parsedYM = parseYearMonth(relatedMonth.slice(6))
        if (parsedYM && typeof raw.publishOnDate === 'string') {
          const minPreviewDate = computeAdvancePreviewStartDate(parsedYM.year, parsedYM.month)
          if (raw.publishOnDate < minPreviewDate) {
            report(`${path}.publishOnDate`, 'monthly preview publishOnDate precedes the advance preview start date')
          }
        }
      }
    } else if (baseId.startsWith('news-preview-')) {
      report(`${path}.category`, 'reserved preview identity requires monthlyPreview category')
    }
    if (parsed.success && !hasValidPortableText(raw.body)) {
      report(`${path}.body`, 'news body did not pass accepted gateway validation')
    }
  }
  if (_type === 'challenge' || _type === 'monthlyPublication') {
    const checkBlocks = (items: unknown, at: string, intro = false) => {
      if (!Array.isArray(items)) return
      items.forEach((block, index) => {
        const blockPath = `${at}[${index}]`
        if (!isPlainObject(block) || typeof block._type !== 'string'
          || !Object.hasOwn(blockShapes, block._type) || (intro && !introBlockTypes.has(block._type))) {
          report(`${blockPath}._type`, 'unsupported block type for this screen')
          return
        }
        const shape = blockShapes[block._type as keyof typeof blockShapes].safeParse(block)
        if (!shape.success) schemaErrors(blockPath, shape.error, report, version)
        else {
          if (!sanitizeBlock(block)) report(blockPath, 'block did not pass the current projection')
          if (block._type === 'scriptureBlock') {
            collectProvidedWebp(block.scripture, `${blockPath}.scripture`)
          } else if (block._type === 'optionalStudyBlock' && Array.isArray(block.scriptures)) {
            block.scriptures.forEach((entry, sIndex) => {
              collectProvidedWebp(entry, `${blockPath}.scriptures[${sIndex}]`)
            })
          }
        }
        if (block._type === 'statementBlock' && /alexis/i.test(String(block.label ?? ''))) {
          report(`${blockPath}.label`, 'test-only statement cannot use Alexis attribution')
        }
      })
    }
    if (Array.isArray(raw.screens)) {
      raw.screens.forEach((item, index) => {
        if (isPlainObject(item)) checkBlocks(item.blocks, `${path}.screens[${index}].blocks`)
      })
      if (parsed.success && !hasValidChallengeScreens(raw.screens)) {
        report(`${path}.screens`, 'screens did not pass accepted gateway validation')
      }
    }
    if (isPlainObject(raw.introduction)) {
      if (Array.isArray(raw.introduction.previewScreens)) {
        raw.introduction.previewScreens.forEach((item, index) => {
          if (isPlainObject(item)) checkBlocks(item.blocks, `${path}.introduction.previewScreens[${index}].blocks`, true)
          if (parsed.success && !hasValidIntroductionScreen(item)) {
            report(`${path}.introduction.previewScreens[${index}]`, 'preview screen did not pass accepted gateway validation')
          }
        })
      }
      if (isPlainObject(raw.introduction.welcomeScreen)) {
        checkBlocks(raw.introduction.welcomeScreen.blocks, `${path}.introduction.welcomeScreen.blocks`, true)
        if (parsed.success && !hasValidIntroductionScreen(raw.introduction.welcomeScreen)) {
          report(`${path}.introduction.welcomeScreen`, 'welcome screen did not pass accepted gateway validation')
        }
      }
    }
  }
  return document
}
