import { z } from 'zod'
import {
  hasChallengeReleasePolicy,
  hasChallengeStandaloneReleaseAt,
  monthlyReleaseContract,
  parseMonthlyReleaseInstant,
  readChallengeReleasePolicy,
} from '../../src/gateway/monthlyRelease.ts'
import {
  hasValidChallengeScreens,
  hasValidCompanionLinks,
  hasValidIntroductionScreen,
  hasValidPortableText,
  isPlainObject,
  sanitizeScripture,
} from '../../src/gateway/projection.ts'
import { date, documentType, id, month, safeField, schemaErrors, slug, stripDraftPrefix, text, token } from './contract.ts'
import type { DocumentType, Report } from './contract.ts'

/**
 * Structural validation of one package document.
 *
 * The shapes mirror the Studio schema closely enough to catch typos and unknown fields
 * (strict objects), and the gateway's own validators are reused for everything the reader
 * depends on, so a document that passes here is one the gateway will accept. Nothing here
 * enforces editorial process, Scripture provenance or month completeness.
 */

const reference = z.strictObject({
  _type: z.literal('reference'),
  _ref: id,
  _key: token.optional(),
  _weak: z.boolean().optional(),
})

/** `{"_type":"image","_sanityAsset":"image@file://./assets/x.png"}` (Sanity CLI convention) or an existing asset reference. */
export const LOCAL_ASSET_PATTERN = /^image@file:\/\/\.\/([a-zA-Z0-9._/-]+\.(?:png|jpe?g|webp))$/i
const image = z.strictObject({
  _type: z.literal('image'),
  alt: text.optional(),
  asset: reference.optional(),
  _sanityAsset: z.string().regex(LOCAL_ASSET_PATTERN, 'expected image@file://./relative/path.(png|jpg|webp)').optional(),
  crop: z.record(z.string(), z.unknown()).optional(),
  hotspot: z.record(z.string(), z.unknown()).optional(),
}).refine(value => Boolean(value.asset) !== Boolean(value._sanityAsset), {
  message: 'an image needs exactly one of asset or _sanityAsset',
})
const coverImage = image.refine(value => Boolean(value.alt), { message: 'cover images need alt text', path: ['alt'] })

const span = z.strictObject({ _key: token, _type: z.literal('span'), text: z.string(), marks: z.array(token) })
const paragraph = z.strictObject({
  _key: token,
  _type: z.literal('block'),
  children: z.array(span).min(1),
  style: z.enum(['normal', 'h2', 'h3', 'blockquote']),
  listItem: z.enum(['bullet', 'number']).optional(),
  level: z.number().int().positive().optional(),
  markDefs: z.array(z.strictObject({ _key: token, _type: z.literal('link'), href: z.httpUrl() })),
})
const portableText = z.array(paragraph).min(1).superRefine((items, context) => {
  items.forEach((item, blockIndex) => {
    const allowed = new Set(['strong', 'em', ...item.markDefs.map(mark => mark._key)])
    item.children.forEach((child, childIndex) => {
      if (child.marks.some(mark => !allowed.has(mark))) {
        context.addIssue({ code: 'custom', message: 'unresolved mark', path: [blockIndex, 'children', childIndex, 'marks'] })
      }
    })
  })
})

const scriptureFields = {
  _type: z.literal('scriptureReference').optional(),
  reference: text,
  translation: text,
  textStatus: z.enum(['provided', 'referenceOnly']),
  passage: z.string().optional(),
  practiceStatus: z.enum(['configured', 'notConfigured']),
}
const scriptureCheck = (value: unknown) => sanitizeScripture(value) !== null
const scriptureMessage = 'provided text needs a passage, reference-only must not carry one, and memorization needs provided text'
const scripture = z.strictObject(scriptureFields).refine(scriptureCheck, scriptureMessage)
const keyedScripture = z.strictObject({ ...scriptureFields, _key: token }).refine(scriptureCheck, scriptureMessage)

const keyed = { _key: token }
const blockShapes: Record<string, z.ZodType> = {
  statementBlock: z.strictObject({ ...keyed, _type: z.literal('statementBlock'), text, label: text.optional() }),
  richTextBlock: z.strictObject({ ...keyed, _type: z.literal('richTextBlock'), body: portableText }),
  scriptureBlock: z.strictObject({ ...keyed, _type: z.literal('scriptureBlock'), scripture }),
  comparisonBlock: z.strictObject({
    ...keyed, _type: z.literal('comparisonBlock'),
    left: z.strictObject({ _type: z.literal('comparisonSide').optional(), title: text, body: portableText }),
    right: z.strictObject({ _type: z.literal('comparisonSide').optional(), title: text, body: portableText }),
    footer: text.optional(),
  }),
  visualCardsBlock: z.strictObject({
    ...keyed, _type: z.literal('visualCardsBlock'),
    cards: z.array(z.strictObject({ ...keyed, _type: z.literal('visualCard'), title: text, body: text.optional() })).min(1),
  }),
  connectedSequenceBlock: z.strictObject({
    ...keyed, _type: z.literal('connectedSequenceBlock'),
    steps: z.array(z.strictObject({ ...keyed, _type: z.literal('sequenceStep'), title: text, body: text })).min(2),
    cycle: z.boolean().optional(), returnCaption: text.optional(), conclusion: text.optional(),
  }).refine(value => !value.cycle || Boolean(value.returnCaption), { message: 'a cycle needs a returnCaption', path: ['returnCaption'] }),
  reflectionBlock: z.strictObject({
    ...keyed, _type: z.literal('reflectionBlock'), question: text, closing: text.optional(),
    choices: z.array(z.strictObject({ ...keyed, _type: z.literal('reflectionChoice'), label: text, prompt: text })).min(2).optional(),
  }),
  optionalStudyBlock: z.strictObject({
    ...keyed, _type: z.literal('optionalStudyBlock'), title: text, body: portableText,
    scriptures: z.array(keyedScripture).optional(),
  }),
  prayerBlock: z.strictObject({ ...keyed, _type: z.literal('prayerBlock'), paragraphs: z.array(text).min(1) }),
}
const introBlockTypes = new Set(['statementBlock', 'richTextBlock', 'scriptureBlock'])

const screen = z.strictObject({
  ...keyed, _type: z.literal('challengeScreen'), screenLabel: text.optional(), heading: text.optional(),
  blocks: z.array(z.looseObject({ ...keyed, _type: text })).min(1),
})
const introScreen = z.strictObject({
  _key: token.optional(), _type: z.literal('introductionScreen'),
  screenLabel: text.optional(), heading: text.optional(), ctaLabel: text.optional(),
  blocks: z.array(z.looseObject({ ...keyed, _type: text })).min(1),
})
const slugField = z.strictObject({ _type: z.literal('slug'), current: slug })
const utcInstant = z.string().refine(value => parseMonthlyReleaseInstant(value) !== undefined, {
  message: 'expected an exact UTC instant such as 2026-12-01T05:00:00Z',
})
const withdrawn = { withdrawn: z.boolean().optional() }
const common = { _id: id, title: text }

const schemas: Record<DocumentType, z.ZodType> = {
  challengeSeries: z.strictObject({
    ...common, _type: z.literal('challengeSeries'), slug: slugField, description: text.optional(),
    startDate: date.optional(), endDate: date.optional(), coverImage: coverImage.optional(),
  }),
  challenge: z.strictObject({
    ...common, ...withdrawn, _type: z.literal('challenge'), slug: slugField,
    challengeType: z.enum(['teaching', 'discipline', 'reflection', 'memorization']),
    releasePolicy: z.literal('monthly').optional(),
    releaseAt: z.iso.datetime({ offset: true }).optional(),
    series: reference.optional(), sequence: z.number().int().positive().optional(),
    keywords: z.array(z.string()).optional(), supersedesChallengeIds: z.array(id).optional(),
    summary: text.optional(), primaryScripture: scripture, screens: z.array(screen).min(1),
    companionLinks: z.array(z.strictObject({
      ...keyed, _type: z.literal('companionLink'),
      provider: z.enum(['social', 'patreon', 'podcast', 'walkingReel', 'youtube', 'other']),
      label: text, description: text.optional(), url: z.httpUrl().optional(), availability: text.optional(),
    })).optional(),
  }),
  foundationReading: z.strictObject({
    ...common, ...withdrawn, _type: z.literal('foundationReading'), slug: slugField,
    sortOrder: z.number().int().positive(),
    publicationStatus: z.enum(['held', 'released']),
    summary: text.optional(), primaryScripture: scripture, screens: z.array(screen).min(1),
    companionLinks: z.array(z.strictObject({
      ...keyed, _type: z.literal('companionLink'),
      provider: z.enum(['social', 'patreon', 'podcast', 'walkingReel', 'youtube', 'other']),
      label: text, description: text.optional(), url: z.httpUrl().optional(), availability: text.optional(),
    })).optional(),
  }),
  monthlyPublication: z.strictObject({
    ...common, ...withdrawn, _type: z.literal('monthlyPublication'), yearMonth: month,
    year: z.number().int().positive(), month: z.number().int().min(1).max(12),
    subtitle: text.optional(), coverImage: coverImage.optional(),
    defaultSeries: reference.optional(), previewNews: reference.optional(),
    publicationStatus: z.enum(['held', 'scheduled']),
    releaseContractVersion: z.literal(2).optional(),
    availableAt: utcInstant.optional(),
    previewAvailableAt: utcInstant.optional(),
    introduction: z.strictObject({
      _type: z.literal('monthlyIntroduction').optional(),
      previewScreens: z.array(introScreen).optional(),
      welcomeScreen: introScreen.optional(),
    }).optional(),
    slots: z.array(z.strictObject({
      ...keyed, _type: z.literal('monthlyCalendarSlot'), date, dayOfMonth: z.number().int().min(1).max(31),
      slotStatus: z.enum(['scheduled', 'withdrawn', 'break']), challenge: reference.optional(),
      availableAt: utcInstant.optional(), withdrawalReason: text.optional(),
    })).optional(),
    rosterFinalization: z.strictObject({
      _type: z.literal('object').optional(), isFinalized: z.boolean(),
      rosterVersion: z.number().int().positive(), finalizedChallengeIds: z.array(id),
    }).optional(),
    discoveries: z.array(z.strictObject({
      ...keyed, _type: z.literal('monthlyDiscovery'), discoverySlug: slug, title: text,
      qualifyingChallenges: z.array(reference).min(1), card: reference.optional(), reservedCardId: id.optional(),
    })).optional(),
    fullMonthCard: z.strictObject({
      _type: z.literal('object').optional(), title: text, card: reference.optional(), reservedCardId: id.optional(),
    }).optional(),
  }),
  scriptureCard: z.strictObject({
    ...common, ...withdrawn, _type: z.literal('scriptureCard'), internalTitle: text.optional(), slug: slugField,
    artwork: image, assetRevision: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/),
    illustrationAlt: text, accessibleTranscription: text,
    scriptureCitation: z.strictObject({ _type: z.literal('object').optional(), book: text.optional(), reference: text, translation: text }),
    theologicalThemes: z.array(z.string()).optional(), keywords: z.array(z.string()).optional(),
    rightsAndAttribution: z.strictObject({
      _type: z.literal('object').optional(), attribution: text, rightsStatus: text, usageRightsConfirmed: z.boolean(),
    }),
    cardCategory: z.enum(['monthlyThematic', 'monthlyFull', 'foundation', 'tutorial', 'specialExperience']),
    plannedYearMonth: month.optional(), plannedCollection: text.optional(), sortOrder: z.number().int().positive().optional(),
    shareEligible: z.boolean().optional(), publicationStatus: z.enum(['held', 'released']),
  }),
  newsArticle: z.strictObject({
    ...common, ...withdrawn, _type: z.literal('newsArticle'), slug: slugField,
    category: z.enum(['monthlyPreview', 'ministryUpdate', 'announcement']),
    summary: text, body: portableText, coverImage: coverImage.optional(), publishOnDate: date,
    relatedMonth: reference.optional(),
  }),
}

/** Retired approval/rights markers. They no longer affect delivery, so they are removed with a warning. */
const retiredFields = new Set(['reviewStatus', 'adaptationReviewed', 'editorialStatus', 'reviewedBy', 'reviewedAt', 'reviewerRole', 'usageRightsConfirmed'])
const serverManagedFields = new Set(['_rev', '_createdAt', '_updatedAt', '_originalId', '_system', '_projectId', '_dataset', '__proto__', 'prototype', 'constructor'])
const referenceTypes: Record<string, DocumentType> = {
  series: 'challengeSeries', defaultSeries: 'challengeSeries', relatedMonth: 'monthlyPublication',
  previewNews: 'newsArticle', challenge: 'challenge', qualifyingChallenges: 'challenge', card: 'scriptureCard',
}

export type DocumentReference = { id: string; path: string; weak: boolean; expectedType?: DocumentType }
export type LocalAsset = { path: string; at: string }

export interface PackageDocument {
  readonly id: string
  readonly baseId: string
  readonly type: DocumentType
  /** The document as it will be written (retired markers removed, local assets still as `_sanityAsset`). */
  readonly raw: Record<string, unknown>
  readonly slug: string | null
  readonly references: readonly DocumentReference[]
  readonly assets: readonly LocalAsset[]
  readonly at: string
}

/** Removes retired markers anywhere in the document, except a Card's artwork rights confirmation. */
function stripRetired(value: unknown, at: string, warn: Report, keepArtworkRights: boolean): unknown {
  if (Array.isArray(value)) return value.map((item, index) => stripRetired(item, `${at}[${index}]`, warn, false))
  if (!isPlainObject(value)) return value
  const clean: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (retiredFields.has(key) && !(keepArtworkRights && key === 'usageRightsConfirmed')) {
      warn(`${at}.${key}`, 'retired field removed; it no longer affects delivery')
      continue
    }
    clean[key] = stripRetired(child, `${at}.${key}`, warn, key === 'rightsAndAttribution')
  }
  return clean
}

export function inspectDocument(input: unknown, at: string, report: Report, warn: Report): PackageDocument | undefined {
  const header = z.looseObject({ _id: id, _type: documentType }).safeParse(input)
  if (!header.success || !isPlainObject(input)) {
    report(at, 'expected an object with a valid _id and a supported _type '
      + '(challengeSeries, challenge, foundationReading, monthlyPublication, scriptureCard, newsArticle)')
    return
  }
  const raw = stripRetired(input, at, warn, false) as Record<string, unknown>
  const type = header.data._type
  const docId = header.data._id
  const baseId = stripDraftPrefix(docId)
  const references: DocumentReference[] = []
  const assets: LocalAsset[] = []

  const visit = (value: unknown, path: string, field: string) => {
    if (Array.isArray(value)) {
      const keys = new Set<string>()
      value.forEach((item, index) => {
        const itemPath = `${path}[${index}]`
        if (isPlainObject(item)) {
          if (typeof item._key !== 'string' || !token.safeParse(item._key).success) report(`${itemPath}._key`, 'array items need a stable _key')
          else if (keys.has(item._key)) report(`${itemPath}._key`, 'duplicate _key in the same array')
          else keys.add(item._key)
        }
        if (field === 'supersedesChallengeIds' && typeof item === 'string') {
          references.push({ id: stripDraftPrefix(item), path: itemPath, weak: true, expectedType: 'challenge' })
        }
        visit(item, itemPath, field)
      })
      return
    }
    if (!isPlainObject(value)) return
    if (value._type === 'reference' && typeof value._ref === 'string' && field !== 'asset') {
      if (value._ref.startsWith('drafts.')) report(`${path}._ref`, 'references must use the base document ID')
      references.push({
        id: stripDraftPrefix(value._ref), path: `${path}._ref`, weak: value._weak === true,
        ...(Object.hasOwn(referenceTypes, field) ? { expectedType: referenceTypes[field] } : {}),
      })
    }
    if (value._type === 'image' && typeof value._sanityAsset === 'string') {
      const match = LOCAL_ASSET_PATTERN.exec(value._sanityAsset)
      if (match) assets.push({ path: match[1], at: `${path}._sanityAsset` })
    }
    for (const [key, child] of Object.entries(value)) {
      if (serverManagedFields.has(key)) report(`${path}.${safeField(key)}`, 'server-managed field must not be supplied')
      visit(child, `${path}.${safeField(key)}`, key)
    }
  }
  visit(raw, at, '')

  const parsed = schemas[type].safeParse(raw)
  if (!parsed.success) schemaErrors(at, parsed.error, report)

  const checkBlocks = (blocks: unknown, path: string, intro: boolean) => {
    if (!Array.isArray(blocks)) return
    blocks.forEach((block, index) => {
      const blockPath = `${path}[${index}]`
      const blockType = isPlainObject(block) && typeof block._type === 'string' ? block._type : ''
      if (!Object.hasOwn(blockShapes, blockType) || (intro && !introBlockTypes.has(blockType))) {
        report(`${blockPath}._type`, intro
          ? 'introduction screens support statementBlock, richTextBlock and scriptureBlock'
          : `unsupported block type; supported: ${Object.keys(blockShapes).join(', ')}`)
        return
      }
      const shape = blockShapes[blockType].safeParse(block)
      if (!shape.success) schemaErrors(blockPath, shape.error, report)
    })
  }

  if (type === 'challenge' || type === 'foundationReading') {
    if (Array.isArray(raw.screens)) {
      raw.screens.forEach((item, index) => isPlainObject(item) && checkBlocks(item.blocks, `${at}.screens[${index}].blocks`, false))
      if (parsed.success && !hasValidChallengeScreens(raw.screens)) report(`${at}.screens`, 'screens did not pass gateway validation')
    }
    if (parsed.success && !hasValidCompanionLinks(raw.companionLinks)) report(`${at}.companionLinks`, 'companion links did not pass gateway validation')
    if (type === 'challenge' && hasChallengeReleasePolicy(raw)) {
      if (readChallengeReleasePolicy(raw) !== 'monthly') report(`${at}.releasePolicy`, 'releasePolicy must be "monthly" when present')
      else if (hasChallengeStandaloneReleaseAt(raw)) report(`${at}.releaseAt`, 'monthly-managed Challenges must not also set releaseAt')
    }
  }

  if (type === 'monthlyPublication') {
    if (baseId !== `month-${raw.yearMonth}`) report(`${at}._id`, 'month documents use the ID month-YYYY-MM matching yearMonth')
    if (typeof raw.yearMonth === 'string' && (raw.year !== Number(raw.yearMonth.slice(0, 4)) || raw.month !== Number(raw.yearMonth.slice(5)))) {
      report(`${at}.year`, 'year and month must agree with yearMonth')
    }
    if (monthlyReleaseContract(raw) === 'invalid') {
      report(at, 'mixed release markers: a version 2 month needs releaseContractVersion: 2 with availableAt; a legacy month has none of the version 2 fields')
    }
    const introduction = isPlainObject(raw.introduction) ? raw.introduction : undefined
    if (introduction && Array.isArray(introduction.previewScreens)) {
      introduction.previewScreens.forEach((item, index) => {
        const path = `${at}.introduction.previewScreens[${index}]`
        if (isPlainObject(item)) checkBlocks(item.blocks, `${path}.blocks`, true)
        if (parsed.success && !hasValidIntroductionScreen(item)) report(path, 'introduction screen did not pass gateway validation')
      })
    }
    if (introduction && isPlainObject(introduction.welcomeScreen)) {
      checkBlocks(introduction.welcomeScreen.blocks, `${at}.introduction.welcomeScreen.blocks`, true)
      if (parsed.success && !hasValidIntroductionScreen(introduction.welcomeScreen)) {
        report(`${at}.introduction.welcomeScreen`, 'welcome screen did not pass gateway validation')
      }
    }
  }

  if (type === 'scriptureCard') {
    const cardSlug = isPlainObject(raw.slug) ? raw.slug.current : undefined
    if (typeof cardSlug === 'string' && baseId !== `card-${cardSlug}`) report(`${at}._id`, 'Card IDs are card-<slug>')
    if (typeof raw.illustrationAlt === 'string' && typeof raw.accessibleTranscription === 'string'
      && raw.illustrationAlt.trim().toLowerCase() === raw.accessibleTranscription.trim().toLowerCase()) {
      report(`${at}.accessibleTranscription`, 'accessibleTranscription must differ from illustrationAlt')
    }
  }

  if (type === 'newsArticle') {
    if (parsed.success && !hasValidPortableText(raw.body)) report(`${at}.body`, 'body did not pass gateway validation')
    const related = isPlainObject(raw.relatedMonth) && typeof raw.relatedMonth._ref === 'string' ? raw.relatedMonth._ref : undefined
    if (raw.category === 'monthlyPreview' && (!related?.startsWith('month-') || baseId !== `news-preview-${related.slice(6)}`)) {
      report(`${at}.relatedMonth`, 'a monthlyPreview article uses the ID news-preview-YYYY-MM and references month-YYYY-MM')
    }
  }

  const slugValue = isPlainObject(raw.slug) && typeof raw.slug.current === 'string' ? raw.slug.current : null
  return { id: docId, baseId, type, raw, slug: slugValue, references, assets, at }
}
