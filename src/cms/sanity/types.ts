export type CmsChallengeType = 'teaching' | 'discipline' | 'reflection' | 'memorization'

export type CmsPortableTextSpan = {
  [key: string]: unknown
  _key: string
  _type: 'span'
  text: string
  marks: string[]
}

export type CmsPortableTextLink = {
  [key: string]: unknown
  _key: string
  _type: 'link'
  href: string
}

export type CmsPortableTextBlock = {
  [key: string]: unknown
  _key: string
  _type: 'block'
  style: 'normal' | 'h2' | 'h3' | 'blockquote'
  children: CmsPortableTextSpan[]
  markDefs: CmsPortableTextLink[]
  listItem?: 'bullet' | 'number'
  level?: number
}

export type CmsPortableText = CmsPortableTextBlock[]

export type CmsScripture = {
  id: string
  reference: string
  translation: string
  passage?: string
  textStatus: 'provided' | 'referenceOnly'
  practiceStatus: 'configured' | 'notConfigured'
}

type CmsBlockBase = {
  id: string
  requiredForCompletion: boolean
  reviewStatus?: 'approved' | 'proposed'
}

export type CmsBlock = CmsBlockBase & (
  | { type: 'scripture'; scripture: CmsScripture }
  | { type: 'teachingText'; body: CmsPortableText }
  | { type: 'statement'; text: string; label?: string }
  | {
      type: 'contrast'
      left: { title: string; body: CmsPortableText }
      right: { title: string; body: CmsPortableText }
      footer?: string
    }
  | {
      type: 'visualCards'
      cards: { id: string; title: string; body?: string }[]
    }
  | {
      type: 'connectedSequence'
      steps: { id: string; title: string; body: string }[]
      cycle: boolean
      returnCaption?: string
      conclusion?: string
    }
  | {
      type: 'reflectionChoice'
      question: string
      choices: { id: string; label: string; prompt: string }[]
      closing?: string
    }
  | {
      type: 'optionalExploration'
      title: string
      body: CmsPortableText
      scriptures: CmsScripture[]
    }
  | { type: 'prayer'; paragraphs: string[] }
)

export type CmsScreen = {
  id: string
  stepLabel: string
  title: string
  blocks: CmsBlock[]
}

export type CmsCompanionLink = {
  id: string
  provider: 'social' | 'patreon' | 'podcast' | 'walkingReel' | 'youtube' | 'other'
  label: string
  description?: string
  url?: string
  availability?: string
  requiredForCompletion: false
}

export type CmsCalendarSlot = {
  monthId: string
  documentId?: string
  monthTitle?: string
  publicationDate: string
  dayOfMonth: number
}

export type CmsChallengeSeries = {
  documentId: string
  id: string
  title: string
}

export type CmsFoundationReading = {
  id: string
  documentId: string
  title: string
  summary?: string
  sortOrder: number
  primaryScripture: CmsScripture
  screens: CmsScreen[]
  companionLinks: CmsCompanionLink[]
}

export type CmsChallenge = {
  /**
   * Reader route/presentation slug (`slug.current`). Frozen once imported under BerryMark's
   * create-only Sanity importer (`PR #11`); not used as the durable participation storage key.
   */
  id: string
  /**
   * Published Sanity base document `_id` (without `drafts.`). Canonical durable reader
   * participation identity in `src/participation/` is derived from this field (`cms:<documentId>`).
   */
  documentId: string
  title: string
  challengeType: CmsChallengeType
  series?: CmsChallengeSeries
  sequence?: number
  /** Authored instant, including its original offset. Omitted on monthly calendar-slotted Challenges. */
  releaseAt?: string
  /** The same instant normalized to UTC. Omitted on monthly calendar-slotted Challenges. */
  releaseAtUtc?: string
  /** Authoritative monthly calendar slot. Present on monthly calendar-slotted Challenges. */
  calendarSlot?: CmsCalendarSlot
  summary?: string
  primaryScripture: CmsScripture
  screens: CmsScreen[]
  companionLinks: CmsCompanionLink[]
  /** Historical metadata attached by older callers. */
  editorial?: {
    adaptationReviewed: true
    reviewedAt: string
  }
}
