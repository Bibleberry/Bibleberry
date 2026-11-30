import { z } from 'zod'
import type {
  ReleasedCatalogCalendarSlot,
  ReleasedCatalogResult,
  ReleasedCatalogScripture,
  ReleasedCatalogSeries,
  ReleasedCatalogSummary,
} from './releasedCatalogProvider.ts'

const requiredText = z
  .string()
  .refine(value => value.trim().length > 0, 'A non-empty string is required.')
const optionalText = z.string().nullish()

const explicitInstant = z.string().refine(value => {
  const hasExplicitOffset = /(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  return hasExplicitOffset && Number.isFinite(Date.parse(value))
}, 'A valid date-time with an explicit UTC offset is required.')

const scriptureShape = {
  reference: requiredText,
  translation: requiredText,
  textStatus: z.enum(['provided', 'referenceOnly']),
  passage: optionalText,
  usageRightsConfirmed: z
    .boolean()
    .nullish()
    .transform(value => value ?? false),
  practiceStatus: z.enum(['configured', 'notConfigured']),
}

const scriptureSchema = z
  .object(scriptureShape)
  .superRefine((val, ctx) => {
    const hasPassage = Boolean(val.passage?.trim())
    if (val.textStatus === 'provided' && !hasPassage) {
      ctx.addIssue({
        code: 'custom',
        path: ['passage'],
        message: 'Provided Scripture status requires passage text.',
      })
    }
    if (val.textStatus === 'referenceOnly' && hasPassage) {
      ctx.addIssue({
        code: 'custom',
        path: ['passage'],
        message: 'Reference-only Scripture must not contain passage text.',
      })
    }
    if (hasPassage && !val.usageRightsConfirmed) {
      ctx.addIssue({
        code: 'custom',
        path: ['usageRightsConfirmed'],
        message: 'Passage text requires confirmed app usage rights.',
      })
    }
    if (
      val.practiceStatus === 'configured' &&
      (val.textStatus !== 'provided' || !hasPassage)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['practiceStatus'],
        message: 'Memorization requires provided passage text.',
      })
    }
  })

const seriesSchema = z.object({
  _id: requiredText,
  title: requiredText,
  slug: requiredText,
})

const isoCalendarDate = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/, 'A valid ISO calendar date YYYY-MM-DD is required.')
const yearMonthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/

const catalogCalendarSlotSchema = z.object({
  monthId: z.string().regex(yearMonthPattern, 'monthId must be in YYYY-MM format.'),
  documentId: optionalText,
  monthTitle: optionalText,
  publicationDate: isoCalendarDate,
  dayOfMonth: z.number().int().min(1).max(31),
}).superRefine((slot, ctx) => {
  const parts = slot.publicationDate.split('-')
  const expectedYearMonth = `${parts[0]}-${parts[1]}`
  if (slot.monthId !== expectedYearMonth) {
    ctx.addIssue({
      code: 'custom',
      path: ['monthId'],
      message: `monthId (${slot.monthId}) must match publicationDate year-month (${expectedYearMonth}).`,
    })
  }

  if (slot.documentId?.trim()) {
    const expectedDocumentId = `month-${expectedYearMonth}`
    if (slot.documentId.trim() !== expectedDocumentId) {
      ctx.addIssue({
        code: 'custom',
        path: ['documentId'],
        message: `documentId (${slot.documentId}) must match deterministic pattern (${expectedDocumentId}).`,
      })
    }
  }

  const year = parseInt(parts[0], 10)
  const month = parseInt(parts[1], 10)
  const day = parseInt(parts[2], 10)
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day > daysInMonth) {
    ctx.addIssue({
      code: 'custom',
      path: ['publicationDate'],
      message: `Invalid calendar date ${slot.publicationDate}: month ${month} has only ${daysInMonth} days.`,
    })
  }
  if (slot.dayOfMonth !== day) {
    ctx.addIssue({
      code: 'custom',
      path: ['dayOfMonth'],
      message: `dayOfMonth (${slot.dayOfMonth}) must match publicationDate day (${day}).`,
    })
  }
})

const sequenceSchema = z.number().int().positive()

const gatewayCatalogItemSchema = z.object({
  _id: requiredText.refine(
    id => !id.startsWith('drafts.'),
    'Published Challenge document ID must not be a draft.',
  ),
  slug: requiredText,
  title: requiredText,
  challengeType: z.enum(['teaching', 'discipline', 'reflection', 'memorization']),
  sequence: sequenceSchema.nullish(),
  releaseAt: explicitInstant.nullish(),
  calendarSlot: catalogCalendarSlotSchema.nullish(),
  summary: optionalText,
  series: seriesSchema.nullish(),
  primaryScripture: scriptureSchema,
  editorialEligibility: z.object({
    adaptationReviewed: z.literal(true),
    reviewedAt: explicitInstant,
  }),
}).superRefine((item, ctx) => {
  if (!item.releaseAt && !item.calendarSlot) {
    ctx.addIssue({
      code: 'custom',
      path: ['releaseAt'],
      message: 'Catalog item requires either a releaseAt timestamp or a calendarSlot.',
    })
  }
})

/** Validate and project a nonempty catalog payload from the release gateway. */
export function mapReleasedCatalog(rawChallenges: readonly unknown[]): ReleasedCatalogResult {
  const seenDocumentIds = new Set<string>()
  const seenSlugs = new Set<string>()
  const mappedSummaries: ReleasedCatalogSummary[] = []
  const validationIssues: string[] = []

  for (let i = 0; i < rawChallenges.length; i++) {
    const rawItem = rawChallenges[i]
    const parseResult = gatewayCatalogItemSchema.safeParse(rawItem)
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map(
        issue => `challenges[${i}].${issue.path.join('.')}: ${issue.message}`,
      )
      validationIssues.push(...issues)
      continue
    }

    const item = parseResult.data
    const docId = item._id.trim()
    const slug = item.slug.trim()

    if (seenDocumentIds.has(docId)) {
      validationIssues.push(`challenges[${i}]: Duplicate document ID "${docId}"`)
    }
    seenDocumentIds.add(docId)

    if (seenSlugs.has(slug)) {
      validationIssues.push(`challenges[${i}]: Duplicate slug "${slug}"`)
    }
    seenSlugs.add(slug)

    const series: ReleasedCatalogSeries | undefined = item.series
      ? {
          documentId: item.series._id.trim(),
          id: item.series.slug.trim(),
          title: item.series.title.trim(),
        }
      : undefined

    const calendarSlot: ReleasedCatalogCalendarSlot | undefined = item.calendarSlot
      ? {
          monthId: item.calendarSlot.monthId.trim(),
          ...(item.calendarSlot.documentId?.trim() ? { documentId: item.calendarSlot.documentId.trim() } : {}),
          ...(item.calendarSlot.monthTitle?.trim() ? { monthTitle: item.calendarSlot.monthTitle.trim() } : {}),
          publicationDate: item.calendarSlot.publicationDate.trim(),
          dayOfMonth: item.calendarSlot.dayOfMonth,
        }
      : undefined

    const primaryScripture: ReleasedCatalogScripture = {
      id: `${slug}:primary-scripture`,
      reference: item.primaryScripture.reference.trim(),
      translation: item.primaryScripture.translation.trim(),
      textStatus: item.primaryScripture.textStatus,
      practiceStatus: item.primaryScripture.practiceStatus,
      usageRightsConfirmed: item.primaryScripture.usageRightsConfirmed,
      ...(item.primaryScripture.passage?.trim()
        ? { passage: item.primaryScripture.passage.trim() }
        : {}),
    }

    // Deep allowlist projection: strictly expose only safe discovery fields.
    // Excludes internal review notes, editorialEligibility, screens, blocks, unapprovedBlockCount, etc.
    const summary: ReleasedCatalogSummary = {
      id: slug,
      slug,
      documentId: docId,
      title: item.title.trim(),
      challengeType: item.challengeType,
      ...(series ? { series } : {}),
      ...(item.sequence !== null && item.sequence !== undefined ? { sequence: item.sequence } : {}),
      ...(item.releaseAt ? { releaseAt: item.releaseAt, releaseAtUtc: new Date(item.releaseAt).toISOString() } : {}),
      ...(calendarSlot ? { calendarSlot } : {}),
      primaryScripture,
      ...(item.summary?.trim() ? { summary: item.summary.trim() } : {}),
    }

    mappedSummaries.push(summary)
  }

  if (validationIssues.length > 0) {
    return {
      status: 'validationError',
      message: `Gateway catalog failed validation with ${validationIssues.length} issue(s)`,
      issues: validationIssues,
      source: 'gateway',
    }
  }

  return {
    status: 'ready',
    challenges: mappedSummaries,
    source: 'gateway',
  }
}
