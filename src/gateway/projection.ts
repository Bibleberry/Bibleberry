import { YEAR_MONTH_PATTERN, isValidCivilDate } from './localRelease.ts'
import {
  hasChallengeReleasePolicy,
  isValidMonthlyManagedChallengeMarkers,
  monthlyReleaseContract,
  readChallengeReleasePolicy,
  validateMonthlySchedule,
} from './monthlyRelease.ts'
import { isScheduledMonth } from './publicationIntent.ts'
import type {
  GatewayCalendarSlot,
  GatewayCatalogSummary,
  GatewayFoundationSummary,
} from './types.ts'

export type ValidationFailureReason =
  | 'draftDocument'
  | 'invalidScreens'
  | 'embargoed'
  | 'invalidTimestamp'
  | 'malformedDocument'
  | 'missingScreens'
  | 'invalidScripture'
  | 'withdrawn'
  | 'duplicateSlotAssignment'
  | 'invalidCalendarAssignment'

export type ProjectionValidationResult<T> =
  | { readonly ok: true; readonly document: T }
  | { readonly ok: false; readonly reason: ValidationFailureReason }

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Sanity reserves `.` as a path/namespace delimiter (e.g. `drafts.*`, `versions.*`).
 * Canonical published document IDs in Bibleberry must never contain `.`.
 */
export function hasNamespaceDelimiter(value: unknown): boolean {
  return typeof value === 'string' && value.includes('.')
}

function extractSlotChallengeRef(slot: Record<string, unknown>): string | undefined {
  if (typeof slot.challengeRef === 'string') {
    return slot.challengeRef
  }
  if (isPlainObject(slot.challenge) && typeof slot.challenge._ref === 'string') {
    return slot.challenge._ref
  }
  return undefined
}

type ChallengeReleaseEvaluation =
  | { readonly ok: true; readonly mode: 'slotted'; readonly calendarSlot: GatewayCalendarSlot }
  | { readonly ok: true; readonly mode: 'legacy'; readonly releaseAt: string }
  | { readonly ok: false; readonly reason: ValidationFailureReason }

/**
 * Evaluates dual-path Challenge release eligibility:
 * - Slotted path when assigned to a published monthlyPublication (authoritative; never falls back to releaseAt)
 * - Legacy unslotted path when zero monthlyPublication assignments exist and releaseAt is valid
 */
function evaluateChallengeRelease(
  doc: Record<string, unknown>,
  challengeId: string,
  nowTime: number,
  authorizedLocalDate?: string,
): ChallengeReleaseEvaluation {
  // Challenge-level emergency withdrawal suppresses delivery across both paths.
  if (doc.withdrawn !== undefined && doc.withdrawn !== null && doc.withdrawn !== false) {
    return { ok: false, reason: 'withdrawn' }
  }

  const hasPolicy = hasChallengeReleasePolicy(doc)
  const policy = hasPolicy ? readChallengeReleasePolicy(doc) : undefined
  if (hasPolicy && policy !== 'monthly') {
    return { ok: false, reason: 'invalidCalendarAssignment' }
  }

  const rawAssignments = doc.monthlyAssignments
  if (rawAssignments !== undefined && !Array.isArray(rawAssignments)) {
    return { ok: false, reason: 'malformedDocument' }
  }

  const assignments = rawAssignments ?? []
  if (assignments.length > 1) {
    console.error(
      `[gateway] Integrity error: Challenge "${challengeId}" is assigned to ${assignments.length} monthly publications.`,
    )
    return { ok: false, reason: 'duplicateSlotAssignment' }
  }

  if (assignments.length === 1) {
    const assignment = assignments[0]
    if (!isPlainObject(assignment)) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    const contract = monthlyReleaseContract(assignment)
    if (contract === 'invalid') {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    const monthDocId = assignment._id
    if (
      typeof monthDocId !== 'string'
      || monthDocId.trim().length === 0
      || hasNamespaceDelimiter(monthDocId)
    ) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    const yearMonth = assignment.yearMonth
    if (typeof yearMonth !== 'string' || !YEAR_MONTH_PATTERN.test(yearMonth)) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    // Require canonical deterministic month document ID (`month-YYYY-MM`).
    if (monthDocId !== `month-${yearMonth}`) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    const monthTitle = typeof assignment.title === 'string' ? assignment.title.trim() : ''
    if (!monthTitle) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    if (!isScheduledMonth(assignment)) {
      return { ok: false, reason: 'embargoed' }
    }

    if (assignment.withdrawn !== undefined && assignment.withdrawn !== null && assignment.withdrawn !== false) {
      return { ok: false, reason: 'withdrawn' }
    }

    if (contract === 'v2') {
      if (!isValidMonthlyManagedChallengeMarkers(doc)) {
        return { ok: false, reason: 'invalidCalendarAssignment' }
      }
      const schedule = validateMonthlySchedule(assignment)
      if (!schedule.ok) {
        return {
          ok: false,
          reason: schedule.reason === 'duplicateSlot' ? 'duplicateSlotAssignment' : 'invalidCalendarAssignment',
        }
      }
      if (!Number.isFinite(nowTime)) {
        return { ok: false, reason: 'invalidTimestamp' }
      }
      if (nowTime < schedule.availableAt) {
        return { ok: false, reason: 'embargoed' }
      }
      const matchingSlot = schedule.slots.find(
        slot => (slot.status === 'scheduled' || slot.status === 'withdrawn') && slot.challengeId === challengeId,
      )
      if (!matchingSlot) {
        return { ok: false, reason: 'invalidCalendarAssignment' }
      }
      if (matchingSlot.status === 'withdrawn') {
        return { ok: false, reason: 'withdrawn' }
      }
      if (matchingSlot.status !== 'scheduled') {
        return { ok: false, reason: 'invalidCalendarAssignment' }
      }
      if (nowTime < matchingSlot.availableAt) {
        return { ok: false, reason: 'embargoed' }
      }
      return {
        ok: true,
        mode: 'slotted',
        calendarSlot: {
          monthId: yearMonth,
          documentId: monthDocId,
          monthTitle,
          publicationDate: matchingSlot.date,
          dayOfMonth: matchingSlot.dayOfMonth,
        },
      }
    }

    // Legacy monthly slotted path: must not carry a v2 releasePolicy.
    if (hasPolicy) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }
    if (!isValidCivilDate(authorizedLocalDate)) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    const expectedYear = Number(yearMonth.slice(0, 4))
    const expectedMonth = Number(yearMonth.slice(5, 7))
    if (assignment.year !== undefined && assignment.year !== null && assignment.year !== expectedYear) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }
    if (assignment.month !== undefined && assignment.month !== null && assignment.month !== expectedMonth) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    if (!Array.isArray(assignment.slots)) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    const matchingSlots: Record<string, unknown>[] = []
    for (const rawSlot of assignment.slots) {
      if (!isPlainObject(rawSlot)) {
        return { ok: false, reason: 'invalidCalendarAssignment' }
      }
      const ref = extractSlotChallengeRef(rawSlot)
      if (ref === challengeId) {
        matchingSlots.push(rawSlot)
      }
    }

    if (matchingSlots.length === 0) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }
    if (matchingSlots.length > 1) {
      console.error(
        `[gateway] Integrity error: Challenge "${challengeId}" is assigned to ${matchingSlots.length} slots in "${monthDocId}".`,
      )
      return { ok: false, reason: 'duplicateSlotAssignment' }
    }

    const slot = matchingSlots[0]
    if (slot.slotStatus === 'withdrawn') {
      return { ok: false, reason: 'withdrawn' }
    }
    if (slot.slotStatus !== 'scheduled') {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    if (!isValidCivilDate(slot.date)) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }
    if (slot.date.slice(0, 7) !== yearMonth) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    const expectedDay = Number(slot.date.slice(8, 10))
    if (
      typeof slot.dayOfMonth !== 'number' ||
      !Number.isInteger(slot.dayOfMonth) ||
      slot.dayOfMonth !== expectedDay
    ) {
      return { ok: false, reason: 'invalidCalendarAssignment' }
    }

    if (slot.date > authorizedLocalDate) {
      return { ok: false, reason: 'embargoed' }
    }

    return {
      ok: true,
      mode: 'slotted',
      calendarSlot: {
        monthId: yearMonth,
        documentId: monthDocId,
        monthTitle,
        publicationDate: slot.date,
        dayOfMonth: slot.dayOfMonth,
      },
    }
  }

  // Monthly-managed Challenges never fall back to standalone releaseAt.
  if (hasPolicy) {
    return { ok: false, reason: 'invalidCalendarAssignment' }
  }

  // Legacy unslotted fallback path: requires explicit UTC releaseAt timestamp.
  const releaseAt = doc.releaseAt
  if (typeof releaseAt !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(releaseAt)) {
    return { ok: false, reason: 'invalidTimestamp' }
  }
  const releaseTime = Date.parse(releaseAt)
  if (!Number.isFinite(releaseTime) || !Number.isFinite(nowTime)) {
    return { ok: false, reason: 'invalidTimestamp' }
  }
  if (releaseTime > nowTime) {
    return { ok: false, reason: 'embargoed' }
  }

  return {
    ok: true,
    mode: 'legacy',
    releaseAt: String(releaseAt),
  }
}

function sanitizeSeries(series: unknown): GatewayCatalogSummary['series'] | undefined {
  if (!series || typeof series !== 'object') return undefined
  const s = series as Record<string, unknown>
  if (typeof s._id !== 'string' || typeof s.title !== 'string' || typeof s.slug !== 'string') {
    return undefined
  }
  return {
    _id: s._id,
    title: s.title,
    slug: s.slug,
  }
}

/**
 * Validates and sanitizes core Scripture fields (structure only):
 * 1. Reference and translation must be non-empty strings.
 * 2. Text status must be 'provided' or 'referenceOnly'.
 * 3. Practice status must be 'configured' or 'notConfigured'.
 * 4. Provided status requires non-empty passage text.
 * 5. Reference-only status must NOT contain passage text.
 * 6. Memorization practice requires provided passage text.
 *
 * Quotation accuracy and the choice of translation (WEBP at launch) are the publisher's
 * responsibility. The gateway does not certify passage text against a Bible source and no
 * longer requires a per-passage rights flag; a legacy `usageRightsConfirmed` value is ignored.
 */
function validateAndSanitizeScriptureCore(
  scripture: unknown,
): { valid: true; data: Record<string, unknown> } | { valid: false } {
  if (!scripture || typeof scripture !== 'object') return { valid: false }
  const s = scripture as Record<string, unknown>

  const reference = typeof s.reference === 'string' ? s.reference.trim() : ''
  const translation = typeof s.translation === 'string' ? s.translation.trim() : ''
  const textStatus = s.textStatus
  const practiceStatus = s.practiceStatus

  if (!reference || !translation) return { valid: false }
  if (textStatus !== 'provided' && textStatus !== 'referenceOnly') return { valid: false }
  if (practiceStatus !== 'configured' && practiceStatus !== 'notConfigured') return { valid: false }

  const rawPassage = typeof s.passage === 'string' ? s.passage.trim() : ''
  const hasPassage = rawPassage.length > 0

  // 1. Provided Scripture status requires passage text
  if (textStatus === 'provided' && !hasPassage) return { valid: false }

  // 2. Reference-only Scripture must not contain passage text
  if (textStatus === 'referenceOnly' && hasPassage) return { valid: false }

  // 3. Memorization practice requires provided passage text
  if (practiceStatus === 'configured' && (textStatus !== 'provided' || !hasPassage)) return { valid: false }

  const clean: Record<string, unknown> = {
    reference,
    translation,
    textStatus,
    practiceStatus,
  }

  if (hasPassage) {
    clean.passage = rawPassage
  }

  return { valid: true, data: clean }
}

export function sanitizeScripture(scripture: unknown): Record<string, unknown> | null {
  const result = validateAndSanitizeScriptureCore(scripture)
  if (!result.valid) return null
  return result.data
}

function sanitizeKeyedScripture(scripture: unknown): Record<string, unknown> | null {
  if (!scripture || typeof scripture !== 'object') return null
  const s = scripture as Record<string, unknown>
  const key = typeof s._key === 'string' ? s._key.trim() : ''
  if (!key) return null

  const result = validateAndSanitizeScriptureCore(scripture)
  if (!result.valid) return null

  return {
    _key: key,
    _type: 'scriptureReference',
    ...result.data,
  }
}

function sanitizeCompanionLinks(links: unknown): Record<string, unknown>[] {
  if (!Array.isArray(links)) return []
  return links
    .filter(link => link && typeof link === 'object')
    .map(link => {
      const l = link as Record<string, unknown>
      const clean: Record<string, unknown> = {
        _key: l._key,
        _type: 'companionLink',
        provider: l.provider,
        label: l.label,
      }
      if (typeof l.description === 'string') clean.description = l.description
      if (typeof l.url === 'string') clean.url = l.url
      if (typeof l.availability === 'string') clean.availability = l.availability
      return clean
    })
}

export function sanitizePortableText(blocks: unknown): Record<string, unknown>[] {
  if (!Array.isArray(blocks)) return []
  return blocks
    .filter(b => b && typeof b === 'object' && (b as Record<string, unknown>)._type === 'block')
    .map(b => {
      const blk = b as Record<string, unknown>
      const clean: Record<string, unknown> = {
        _key: String(blk._key ?? ''),
        _type: 'block',
        style: String(blk.style ?? 'normal'),
        children: Array.isArray(blk.children)
          ? blk.children
              .filter(c => c && typeof c === 'object')
              .map(c => {
                const span = c as Record<string, unknown>
                return {
                  _key: String(span._key ?? ''),
                  _type: 'span',
                  text: String(span.text ?? ''),
                  marks: Array.isArray(span.marks) ? span.marks.map(String) : [],
                }
              })
          : [],
        markDefs: Array.isArray(blk.markDefs)
          ? blk.markDefs
              .filter(m => m && typeof m === 'object')
              .map(m => {
                const def = m as Record<string, unknown>
                return {
                  _key: String(def._key ?? ''),
                  _type: 'link',
                  href: String(def.href ?? ''),
                }
              })
          : [],
      }
      if (typeof blk.listItem === 'string') clean.listItem = blk.listItem
      if (typeof blk.level === 'number') clean.level = blk.level
      return clean
    })
}

export function sanitizeBlock(rawBlock: Record<string, unknown>): Record<string, unknown> | null {
  const blockType = String(rawBlock._type ?? '')
  const key = String(rawBlock._key ?? '')
  if (!key || !blockType) return null

  const base: Record<string, unknown> = {
    _key: key,
    _type: blockType,
  }

  switch (blockType) {
    case 'statementBlock':
      base.text = String(rawBlock.text ?? '')
      if (typeof rawBlock.label === 'string') base.label = rawBlock.label
      return base

    case 'richTextBlock':
    case 'teachingText':
      base.body = sanitizePortableText(rawBlock.body)
      return base

    case 'scriptureBlock': {
      const s = sanitizeScripture(rawBlock.scripture)
      if (!s) return null
      base.scripture = s
      return base
    }

    case 'comparisonBlock':
    case 'contrast': {
      const left = rawBlock.left as Record<string, unknown> | undefined
      const right = rawBlock.right as Record<string, unknown> | undefined
      base.left = {
        title: String(left?.title ?? ''),
        body: sanitizePortableText(left?.body),
      }
      base.right = {
        title: String(right?.title ?? ''),
        body: sanitizePortableText(right?.body),
      }
      if (typeof rawBlock.footer === 'string') base.footer = rawBlock.footer
      return base
    }

    case 'visualCardsBlock': {
      const cards = Array.isArray(rawBlock.cards) ? rawBlock.cards : []
      base.cards = cards
        .filter(c => c && typeof c === 'object')
        .map(c => {
          const card = c as Record<string, unknown>
          const cleanCard: Record<string, unknown> = {
            _key: String(card._key ?? ''),
            _type: 'visualCard',
            title: String(card.title ?? ''),
          }
          if (typeof card.body === 'string') cleanCard.body = card.body
          return cleanCard
        })
      return base
    }

    case 'connectedSequenceBlock': {
      const steps = Array.isArray(rawBlock.steps) ? rawBlock.steps : []
      base.steps = steps
        .filter(s => s && typeof s === 'object')
        .map(s => {
          const step = s as Record<string, unknown>
          return {
            _key: String(step._key ?? ''),
            _type: 'sequenceStep',
            title: String(step.title ?? ''),
            body: String(step.body ?? ''),
          }
        })
      base.cycle = Boolean(rawBlock.cycle)
      if (typeof rawBlock.returnCaption === 'string') base.returnCaption = rawBlock.returnCaption
      if (typeof rawBlock.conclusion === 'string') base.conclusion = rawBlock.conclusion
      return base
    }

    case 'reflectionBlock': {
      base.question = String(rawBlock.question ?? '')
      const choices = Array.isArray(rawBlock.choices) ? rawBlock.choices : []
      if (Array.isArray(rawBlock.choices)) base.choices = choices
        .filter(c => c && typeof c === 'object')
        .map(c => {
          const choice = c as Record<string, unknown>
          return {
            _key: String(choice._key ?? ''),
            _type: 'reflectionChoice',
            label: String(choice.label ?? ''),
            prompt: String(choice.prompt ?? ''),
          }
        })
      if (typeof rawBlock.closing === 'string') base.closing = rawBlock.closing
      return base
    }

    case 'optionalStudyBlock': {
      base.title = String(rawBlock.title ?? '')
      base.body = sanitizePortableText(rawBlock.body)
      const rawScriptures = Array.isArray(rawBlock.scriptures) ? rawBlock.scriptures : []
      const cleanScriptures: Record<string, unknown>[] = []
      for (const s of rawScriptures) {
        const clean = sanitizeKeyedScripture(s)
        if (!clean) return null
        cleanScriptures.push(clean)
      }
      base.scriptures = cleanScriptures
      return base
    }

    case 'prayerBlock': {
      const paragraphs = Array.isArray(rawBlock.paragraphs) ? rawBlock.paragraphs : []
      base.paragraphs = paragraphs.map(String)
      return base
    }

    default:
      // Unknown block types are omitted
      return null
  }
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isUniqueKeyedArray(
  value: unknown,
  minimum: number,
  validate: (entry: Record<string, unknown>) => boolean,
): boolean {
  if (!Array.isArray(value) || value.length < minimum) return false
  const keys = new Set<string>()
  for (const entry of value) {
    if (!isPlainObject(entry) || !hasText(entry._key) || keys.has(entry._key) || !validate(entry)) {
      return false
    }
    keys.add(entry._key)
  }
  return true
}

function isHttpLink(value: unknown): boolean {
  if (!hasText(value)) return false
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

export function hasValidPortableText(value: unknown): boolean {
  return isUniqueKeyedArray(value, 1, entry =>
    entry._type === 'block' &&
    ['normal', 'h2', 'h3', 'blockquote'].some(style => style === entry.style) &&
    (entry.listItem == null || entry.listItem === 'bullet' || entry.listItem === 'number') &&
    (entry.level == null || (typeof entry.level === 'number' && Number.isInteger(entry.level) && entry.level > 0)) &&
    isUniqueKeyedArray(entry.markDefs, 0, link => link._type === 'link' && isHttpLink(link.href)) &&
    isUniqueKeyedArray(entry.children, 1, span =>
      span._type === 'span' && typeof span.text === 'string' &&
      Array.isArray(span.marks) && span.marks.every(mark => typeof mark === 'string'),
    ),
  )
}

function isOptionalText(value: unknown): boolean {
  return value == null || typeof value === 'string'
}

function hasValidChallengeBlock(block: Record<string, unknown>): boolean {
  switch (block._type) {
    case 'statementBlock':
      return hasText(block.text) && isOptionalText(block.label)
    case 'richTextBlock':
      return hasValidPortableText(block.body)
    case 'scriptureBlock':
      return sanitizeScripture(block.scripture) !== null
    case 'comparisonBlock':
      return [block.left, block.right].every(side =>
        isPlainObject(side) && hasText(side.title) && hasValidPortableText(side.body),
      ) && isOptionalText(block.footer)
    case 'visualCardsBlock':
      return isUniqueKeyedArray(block.cards, 1, card =>
        card._type === 'visualCard' && hasText(card.title) && isOptionalText(card.body),
      )
    case 'connectedSequenceBlock':
      return (block.cycle == null || typeof block.cycle === 'boolean') &&
        (block.cycle !== true || hasText(block.returnCaption)) &&
        isOptionalText(block.returnCaption) && isOptionalText(block.conclusion) &&
        isUniqueKeyedArray(block.steps, 2, step =>
          step._type === 'sequenceStep' && hasText(step.title) && hasText(step.body),
        )
    case 'reflectionBlock':
      return hasText(block.question) && isOptionalText(block.closing) &&
        (block.choices == null || isUniqueKeyedArray(block.choices, 2, choice =>
          choice._type === 'reflectionChoice' && hasText(choice.label) && hasText(choice.prompt),
        ))
    case 'optionalStudyBlock':
      return hasText(block.title) && hasValidPortableText(block.body) &&
        (block.scriptures == null || isUniqueKeyedArray(block.scriptures, 0, scripture =>
          scripture._type === 'scriptureReference' && sanitizeScripture(scripture) !== null,
        ))
    case 'prayerBlock':
      return Array.isArray(block.paragraphs) && block.paragraphs.length > 0 && block.paragraphs.every(hasText)
    default:
      return false
  }
}

export function hasValidCompanionLinks(links: unknown): boolean {
  return links == null || isUniqueKeyedArray(links, 0, link =>
    link._type === 'companionLink' &&
    ['social', 'patreon', 'podcast', 'walkingReel', 'youtube', 'other'].some(provider => provider === link.provider) &&
    hasText(link.label) &&
    isOptionalText(link.description) && isOptionalText(link.availability) &&
    (link.url == null || isHttpLink(link.url)),
  )
}

export function hasValidIntroductionScreen(
  screen: unknown,
): screen is Record<string, unknown> & { blocks: Record<string, unknown>[] } {
  return isPlainObject(screen) && screen._type === 'introductionScreen' &&
    (screen._key == null || hasText(screen._key)) &&
    isOptionalText(screen.screenLabel) && isOptionalText(screen.heading) && isOptionalText(screen.ctaLabel) &&
    isUniqueKeyedArray(screen.blocks, 1, block =>
      (block._type === 'statementBlock' || block._type === 'richTextBlock' || block._type === 'scriptureBlock') &&
      hasValidChallengeBlock(block),
    )
}

/** Validate promised reader content before sanitization can discard damaged structure. */
export function hasValidChallengeScreens(screens: unknown): boolean {
  return isUniqueKeyedArray(screens, 1, screen =>
    screen._type === 'challengeScreen' &&
    isOptionalText(screen.screenLabel) && isOptionalText(screen.heading) &&
    isUniqueKeyedArray(screen.blocks, 1, hasValidChallengeBlock),
  )
}

function sanitizeScreens(screens: unknown): Record<string, unknown>[] {
  if (!Array.isArray(screens)) return []
  return screens
    .filter(s => s && typeof s === 'object')
    .map(s => {
      const screen = s as Record<string, unknown>
      const cleanBlocks: Record<string, unknown>[] = []
      if (Array.isArray(screen.blocks)) {
        for (const b of screen.blocks) {
          if (b && typeof b === 'object') {
            const clean = sanitizeBlock(b as Record<string, unknown>)
            if (clean) cleanBlocks.push(clean)
          }
        }
      }
      return {
        _key: String(screen._key ?? ''),
        _type: 'challengeScreen',
        screenLabel: String(screen.screenLabel ?? ''),
        heading: String(screen.heading ?? ''),
        blocks: cleanBlocks,
      }
    })
}

interface ValidatedChallengeBase {
  readonly doc: Record<string, unknown>
  readonly summary: GatewayCatalogSummary
}

function validateAndProjectBase(
  rawDoc: unknown,
  nowTime: number,
  authorizedLocalDate: string | undefined,
): ProjectionValidationResult<ValidatedChallengeBase> {
  if (!isPlainObject(rawDoc)) {
    return { ok: false, reason: 'malformedDocument' }
  }

  const doc = rawDoc

  // Must be a canonical published document ID (no drafts.* / versions.* / namespace delimiter)
  const id = doc._id
  if (typeof id !== 'string' || id.trim().length === 0 || id !== id.trim() || hasNamespaceDelimiter(id)) {
    return { ok: false, reason: 'draftDocument' }
  }

  // Evaluate dual-path release authorization (slotted monthly vs unslotted legacy)
  const release = evaluateChallengeRelease(doc, id, nowTime, authorizedLocalDate)
  if (!release.ok) {
    return release
  }

  if (doc._type !== 'challenge' || typeof doc.title !== 'string' || !doc.title.trim()
    || typeof doc.slug !== 'string' || !doc.slug.trim()
    || !['teaching', 'discipline', 'reflection', 'memorization'].some(type => type === doc.challengeType)
    || !hasValidCompanionLinks(doc.companionLinks)
    || doc.seriesRef != null && (!isPlainObject(doc.series) || doc.series._id !== doc.seriesRef)) {
    return { ok: false, reason: 'malformedDocument' }
  }
  if (!hasValidChallengeScreens(doc.screens)) {
    return { ok: false, reason: 'invalidScreens' }
  }

  // Validate primary Scripture and rights
  const primaryScripture = sanitizeScripture(doc.primaryScripture)
  if (!primaryScripture) {
    return { ok: false, reason: 'invalidScripture' }
  }

  const series = sanitizeSeries(doc.series)
  const sequence =
    typeof doc.sequence === 'number' && Number.isInteger(doc.sequence) && doc.sequence >= 1
      ? doc.sequence
      : undefined

  // Deep allowlist summary projection (never synthesizes sequence or releaseAt)
  const summary: GatewayCatalogSummary = {
    _id: id,
    _type: 'challenge',
    title: String(doc.title ?? ''),
    slug: String(doc.slug ?? ''),
    challengeType: String(doc.challengeType ?? 'teaching'),
    ...(sequence !== undefined ? { sequence } : {}),
    ...(release.mode === 'slotted'
      ? { calendarSlot: release.calendarSlot }
      : { releaseAt: release.releaseAt }),
    primaryScripture,
    ...(series ? { series } : {}),
    ...(typeof doc.summary === 'string' ? { summary: doc.summary } : {}),
  }

  return { ok: true, document: { doc, summary } }
}

/**
 * Server-side validation and sanitization for single Challenge responses.
 */
export function validateAndProjectChallenge(
  rawDoc: unknown,
  nowTime: number,
  authorizedLocalDate?: string,
): ProjectionValidationResult<Record<string, unknown>> {
  const base = validateAndProjectBase(rawDoc, nowTime, authorizedLocalDate)
  if (!base.ok) {
    return base
  }

  const { doc, summary } = base.document
  const projected: Record<string, unknown> = {
    ...summary,
    screens: sanitizeScreens(doc.screens),
    ...(Array.isArray(doc.companionLinks) ? { companionLinks: sanitizeCompanionLinks(doc.companionLinks) } : {}),
  }

  return { ok: true, document: projected }
}

/**
 * Server-side validation and sanitization for catalog summary records.
 */
export function validateAndProjectCatalogSummary(
  rawDoc: unknown,
  nowTime: number,
  authorizedLocalDate?: string,
): ProjectionValidationResult<GatewayCatalogSummary> {
  const base = validateAndProjectBase(rawDoc, nowTime, authorizedLocalDate)
  if (!base.ok) {
    return base
  }

  return { ok: true, document: base.document.summary }
}

function validateAndProjectFoundationBase(
  rawDoc: unknown,
): ProjectionValidationResult<{ doc: Record<string, unknown>; summary: GatewayFoundationSummary }> {
  if (!isPlainObject(rawDoc)) return { ok: false, reason: 'malformedDocument' }
  const doc = rawDoc
  const id = doc._id
  if (
    typeof id !== 'string' ||
    id.trim().length === 0 ||
    id !== id.trim() ||
    hasNamespaceDelimiter(id)
  ) {
    return { ok: false, reason: 'draftDocument' }
  }
  if (
    doc._type !== 'foundationReading' ||
    doc.publicationStatus !== 'released' ||
    (doc.withdrawn !== undefined && doc.withdrawn !== false && doc.withdrawn !== null) ||
    typeof doc.title !== 'string' ||
    !doc.title.trim() ||
    typeof doc.slug !== 'string' ||
    !doc.slug.trim() ||
    typeof doc.sortOrder !== 'number' ||
    !Number.isInteger(doc.sortOrder) ||
    doc.sortOrder < 1 ||
    !hasValidChallengeScreens(doc.screens) ||
    !hasValidCompanionLinks(doc.companionLinks) ||
    !sanitizeScripture(doc.primaryScripture)
  ) {
    return { ok: false, reason: doc.withdrawn ? 'withdrawn' : 'malformedDocument' }
  }
  const summary: GatewayFoundationSummary = {
    _id: id,
    _type: 'foundationReading',
    title: doc.title.trim(),
    slug: doc.slug.trim(),
    sortOrder: doc.sortOrder,
    ...(typeof doc.summary === 'string' && doc.summary.trim() ? { summary: doc.summary.trim() } : {}),
  }
  return { ok: true, document: { doc, summary } }
}

export function validateAndProjectFoundationReading(
  rawDoc: unknown,
): ProjectionValidationResult<Record<string, unknown>> {
  const base = validateAndProjectFoundationBase(rawDoc)
  if (!base.ok) return base
  return {
    ok: true,
    document: {
      ...base.document.summary,
      primaryScripture: sanitizeScripture(base.document.doc.primaryScripture),
      screens: sanitizeScreens(base.document.doc.screens),
      ...(Array.isArray(base.document.doc.companionLinks)
        ? { companionLinks: sanitizeCompanionLinks(base.document.doc.companionLinks) }
        : { companionLinks: [] }),
    },
  }
}

export function validateAndProjectFoundationSummary(
  rawDoc: unknown,
): ProjectionValidationResult<GatewayFoundationSummary> {
  const base = validateAndProjectFoundationBase(rawDoc)
  return base.ok ? { ok: true, document: base.document.summary } : base
}
