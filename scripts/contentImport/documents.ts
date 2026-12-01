import { z } from 'zod'
import { isPlainObject, sanitizeBlock } from '../../src/gateway/projection.ts'
import {
  ALLOWED_CARD_CATEGORIES,
  ASSET_REVISION_PATTERN,
  deterministicCardIdFromSlug,
  stripDraftPrefix,
} from '../../studio/schemaTypes/monthlyHelpers.ts'
import { assetId, date, documentType, id, month, schemaErrors, slug, text, token, untrustedField } from './contract.ts'
import type { ReportError } from './contract.ts'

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
  marks: z.array(token).optional(),
})
const paragraph = z.strictObject({
  _key: token,
  _type: z.literal('block'),
  children: z.array(span).min(1),
  style: z.enum(['normal', 'h2', 'h3', 'blockquote']).optional(),
  listItem: z.enum(['bullet', 'number']).optional(),
  level: positiveInteger.optional(),
  markDefs: z.array(annotation).optional(),
})
const body = z.array(paragraph).min(1).superRefine((items, context) => {
  if (!items.some(item => item.children.some(child => child.text.trim()))) {
    context.addIssue({ code: 'custom', message: 'expected article text' })
  }
  items.forEach((item, blockIndex) => {
    const allowed = new Set(['strong', 'em', ...(item.markDefs ?? []).map(mark => mark._key)])
    item.children.forEach((child, childIndex) => {
      if (child.marks?.some(mark => !allowed.has(mark))) {
        context.addIssue({ code: 'custom', message: 'unresolved mark', path: [blockIndex, 'children', childIndex, 'marks'] })
      }
    })
  })
})

const referenceOnly = z.strictObject({
  _type: z.literal('scriptureReference').optional(),
  reference: text,
  translation: text,
  textStatus: z.literal('referenceOnly'),
  practiceStatus: z.literal('notConfigured'),
  usageRightsConfirmed: z.literal(false).optional(),
})
const comparisonSide = z.strictObject({ _type: z.literal('comparisonSide').optional(), title: text, body })
const blockShapes = {
  statementBlock: z.strictObject({ ...keyed, text, label: text.optional() }),
  richTextBlock: z.strictObject({ ...keyed, body }),
  scriptureBlock: z.strictObject({ ...keyed, scripture: referenceOnly }),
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
    ...keyed, title: text, body, scriptures: z.array(referenceOnly.extend({ _key: token })).optional(),
  }),
  prayerBlock: z.strictObject({ ...keyed, paragraphs: z.array(text).min(1) }),
}
const introBlockTypes = new Set(['statementBlock', 'richTextBlock', 'scriptureBlock'])
const companionLink = z.strictObject({
  ...keyed, _type: z.literal('companionLink'),
  provider: z.enum(['social', 'patreon', 'podcast', 'walkingReel', 'youtube', 'other']),
  label: text, description: text.optional(), url: z.httpUrl().optional(), availability: text.optional(),
})

const header = z.object({ _id: id, _type: documentType })
const common = { ...header.shape, title: text }
const withdrawable = { withdrawn: z.boolean().optional() }
const schemas = {
  challengeSeries: z.strictObject({
    ...common, slug: slugField, description: text.optional(),
    startDate: date.optional(), endDate: date.optional(), coverImage,
  }),
  challenge: z.strictObject({
    ...common, ...withdrawable, slug: slugField,
    challengeType: text.optional(), series: typedReference.optional(), sequence: positiveInteger.optional(),
    releaseAt: z.iso.datetime({ offset: true }).optional(),
    keywords: z.array(z.string()).optional(), supersedesChallengeIds: z.array(id).optional(),
    primaryScripture: referenceOnly, screens: z.array(screen).min(1),
    summary: text.optional(), companionLinks: z.array(companionLink).optional(),
  }),
  monthlyPublication: z.strictObject({
    ...common, ...withdrawable, yearMonth: month,
    year: positiveInteger.optional(), month: z.number().int().min(1).max(12).optional(),
    subtitle: text.optional(), coverImage, defaultSeries: typedReference.optional(),
    previewNews: typedReference.optional(),
    introduction: z.strictObject({
      _type: z.literal('monthlyIntroduction').optional(),
      previewScreens: z.array(introScreen).optional(),
      welcomeScreen: introScreen.omit({ _key: true }).extend({ _key: token.optional() }).optional(),
    }).optional(),
    slots: z.array(z.strictObject({
      ...keyed, _type: z.literal('monthlyCalendarSlot'), date, dayOfMonth: positiveInteger.max(31),
      slotStatus: z.enum(['scheduled', 'withdrawn']), challenge: typedReference.optional(),
      withdrawalReason: text.optional(),
    })),
    discoveries: z.array(z.strictObject({
      ...keyed, _type: z.literal('monthlyDiscovery'), discoverySlug: slug, title: text,
      qualifyingChallenges: z.array(typedReference).min(1), card: typedReference.optional(),
      reservedCardId: id.optional(),
    })).optional(),
    fullMonthCard: z.strictObject({
      _type: z.literal('object').optional(), title: text, card: typedReference.optional(),
      reservedCardId: id.optional(),
    }).optional(),
  }),
  scriptureCard: z.strictObject({
    ...common, ...withdrawable, internalTitle: text.optional(), slug: slugField, artwork: image,
    assetRevision: z.string().regex(ASSET_REVISION_PATTERN), illustrationAlt: text, accessibleTranscription: text,
    scriptureCitation: z.strictObject({
      _type: z.literal('object').optional(), book: text, reference: text, translation: text,
      usageRightsConfirmed: z.literal(false).optional(),
    }), theologicalThemes: z.array(z.string()).optional(),
    keywords: z.array(z.string()).optional(), rightsAndAttribution: z.strictObject({
      _type: z.literal('object').optional(), attribution: text, rightsStatus: text, usageRightsConfirmed: z.boolean().optional(),
    }),
    cardCategory: z.enum(ALLOWED_CARD_CATEGORIES), plannedYearMonth: month.optional(),
    plannedCollection: text.optional(), sortOrder: positiveInteger.optional(), shareEligible: z.literal(false).optional(),
  }),
  newsArticle: z.strictObject({
    ...common, ...withdrawable, slug: slugField,
    category: z.enum(['monthlyPreview', 'ministryUpdate', 'announcement']),
    summary: text, body, coverImage, publishOnDate: date, relatedMonth: typedReference.optional(),
  }),
}

export type InspectedDocument = {
  id: string
  type: z.infer<typeof documentType>
  raw: Record<string, unknown>
  slug: string | null
  references: { id: string; path: string; asset: boolean; weak?: boolean; expectedType?: string }[]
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
): InspectedDocument | undefined {
  const base = header.safeParse(raw)
  if (!base.success || !isPlainObject(raw)) {
    if (!base.success) schemaErrors(path, base.error, report)
    return
  }
  const { _id, _type } = base.data
  const document: InspectedDocument = { id: _id, type: _type, raw, slug: null, references: [] }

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
    if (value._type === 'file') report(at, 'version 1 supports PNG image assets only')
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
  if (!parsed.success) schemaErrors(path, parsed.error, report)
  visit(raw, path, '')
  const parsedSlug = slugField.safeParse(raw.slug)
  if (parsedSlug.success) document.slug = parsedSlug.data.current
  const baseId = stripDraftPrefix(_id)
  if (_type === 'monthlyPublication' && baseId !== `month-${raw.yearMonth}`) {
    report(`${path}._id`, 'expected month-YYYY-MM matching yearMonth')
  }
  if (_type === 'scriptureCard' && document.slug && baseId !== deterministicCardIdFromSlug(document.slug)) {
    report(`${path}._id`, 'expected card ID derived from its stable slug')
  }
  if (_type === 'newsArticle') {
    if (raw.category === 'monthlyPreview') {
      const relatedMonth = ref(raw.relatedMonth)
      if (typeof relatedMonth !== 'string' || baseId !== `news-preview-${relatedMonth.slice(6)}` || !relatedMonth.startsWith('month-')) {
        report(`${path}.relatedMonth`, 'monthly preview requires the matching month reference and news-preview-YYYY-MM ID')
      }
    } else if (baseId.startsWith('news-preview-')) {
      report(`${path}.category`, 'reserved preview identity requires monthlyPreview category')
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
        if (!shape.success) schemaErrors(blockPath, shape.error, report)
        else if (!sanitizeBlock(block)) report(blockPath, 'block did not pass the current projection')
        if (block._type === 'statementBlock' && /alexis/i.test(String(block.label ?? ''))) {
          report(`${blockPath}.label`, 'test-only statement cannot use Alexis attribution')
        }
      })
    }
    if (Array.isArray(raw.screens)) {
      raw.screens.forEach((item, index) => {
        if (isPlainObject(item)) checkBlocks(item.blocks, `${path}.screens[${index}].blocks`)
      })
    }
    if (isPlainObject(raw.introduction)) {
      if (Array.isArray(raw.introduction.previewScreens)) {
        raw.introduction.previewScreens.forEach((item, index) => {
          if (isPlainObject(item)) checkBlocks(item.blocks, `${path}.introduction.previewScreens[${index}].blocks`, true)
        })
      }
      if (isPlainObject(raw.introduction.welcomeScreen)) {
        checkBlocks(raw.introduction.welcomeScreen.blocks, `${path}.introduction.welcomeScreen.blocks`, true)
      }
    }
  }
  return document
}
