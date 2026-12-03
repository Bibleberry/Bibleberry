import {isReleasedCard} from '../../../src/gateway/publicationIntent'
import {defineArrayMember, defineField, defineType} from 'sanity'
import {CommaSeparatedMetadataInput} from '../../components/CommaSeparatedMetadataInput'
import {
  ALLOWED_CARD_CATEGORIES,
  ASSET_REVISION_PATTERN,
  CARD_ID_PATTERN,
  deterministicCardIdFromSlug,
  parseYearMonth,
  SLUG_TOKEN_PATTERN,
  stripDraftPrefix,
  YEAR_MONTH_PATTERN,
} from '../monthlyHelpers'

type ValidationIssue = {message: string; path: (string | number)[]}

type ScriptureCardValue = {
  _id?: unknown
  title?: unknown
  slug?: {current?: unknown}
  artwork?: {asset?: {_ref?: unknown}}
  assetRevision?: unknown
  illustrationAlt?: unknown
  accessibleTranscription?: unknown
  scriptureCitation?: {
    book?: unknown
    reference?: unknown
    translation?: unknown
    usageRightsConfirmed?: unknown
  }
  rightsAndAttribution?: {
    attribution?: unknown
    rightsStatus?: unknown
    usageRightsConfirmed?: unknown
  }
  cardCategory?: unknown
  plannedYearMonth?: unknown
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function validateUniqueNonEmptyStringArray(value: unknown, label: string): true | string {
  if (value === undefined || value === null) return true
  if (!Array.isArray(value)) return `${label} must be a list of text entries.`
  const seen = new Set<string>()
  for (const item of value) {
    if (!isNonEmptyString(item)) {
      return `${label} cannot contain empty entries.`
    }
    const normalized = item.trim().toLowerCase()
    if (seen.has(normalized)) {
      return `${label} cannot contain duplicate entries ("${item.trim()}").`
    }
    seen.add(normalized)
  }
  return true
}

export const scriptureCard = defineType({
  name: 'scriptureCard',
  title: 'Scripture Card',
  type: 'document',
  description:
    'Standalone finished illustrated Scripture Card artifact with accessibility transcription, Scripture citation, rights metadata, and organizational placement. Earning rules always live on the parent month, Foundation, or Special Experience.',
  groups: [
    {name: 'card', title: 'Card & artwork', default: true},
    {name: 'accessibility', title: 'Accessibility & text'},
    {name: 'metadata', title: 'Scripture, themes & rights'},
    {name: 'placement', title: 'Collection placement'},
    {name: 'publishing', title: 'Publication'},
  ],
  fields: [
    defineField({
      name: 'title',
      title: 'Public Card title',
      type: 'string',
      group: 'card',
      description: 'Title readers see in Collections and when they open the earned Card.',
      validation: Rule =>
        Rule.required().custom(value =>
          isNonEmptyString(value) ? true : 'Provide a non-empty public Card title.',
        ),
    }),
    defineField({
      name: 'internalTitle',
      title: 'Internal editorial title',
      type: 'string',
      group: 'card',
      hidden: true,
      readOnly: true,
    }),
    defineField({
      name: 'slug',
      title: 'Immutable Card slug',
      type: 'slug',
      group: 'card',
      readOnly: ({document, value}) =>
        typeof document?._id === 'string'
        && typeof value?.current === 'string'
        && SLUG_TOKEN_PATTERN.test(value.current)
        && stripDraftPrefix(document._id) === deterministicCardIdFromSlug(value.current),
      description: 'Set when the Card is opened by slug. The slug identifies this Card in links and earned collections.',
      validation: Rule =>
        Rule.required().custom(value => {
          const current = (value as {current?: unknown} | undefined)?.current
          if (typeof current !== 'string' || !SLUG_TOKEN_PATTERN.test(current)) {
            return 'Slug must be a lowercase hyphenated token (for example, 2027-03-vineyard-imagery).'
          }
          return true
        }),
    }),
    defineField({
      name: 'artwork',
      title: 'Finished illustrated Card graphic',
      type: 'image',
      group: 'card',
      options: {hotspot: false},
      description:
        'Primary editorial artifact containing the illustration and baked-in biblical text/explanation. Preferred editorial convention: portrait PNG, 3:4 aspect ratio, targeting 1200 × 1600 px (advisory only, not a hard upload validation constraint). Do not recreate a second visual layout in separate fields.',
      validation: Rule =>
        Rule.required().custom(value => {
          const ref = (value as {asset?: {_ref?: unknown}} | undefined)?.asset?._ref
          if (!isNonEmptyString(ref)) {
            return 'Upload or reference a finished illustrated Card image asset.'
          }
          return true
        }),
    }),
    defineField({
      name: 'assetRevision',
      title: 'Asset revision / version',
      type: 'string',
      group: 'card',
      initialValue: 'v1',
      description:
        'Editorial revision token for the finished graphic (for example, v1 or 2027-03-r1). Increment whenever replacing the artwork asset.',
      validation: Rule =>
        Rule.required().regex(ASSET_REVISION_PATTERN, {
          name: 'asset revision token',
        }),
    }),
    defineField({
      name: 'illustrationAlt',
      title: 'Illustration alt text',
      type: 'text',
      rows: 2,
      group: 'accessibility',
      description:
        'Concise visual description of the illustration/artwork only for screen readers. Keep separate from the embedded biblical text and explanation below.',
      validation: Rule =>
        Rule.required().custom(value =>
          isNonEmptyString(value)
            ? true
            : 'Illustration alt text is required; an image alone is insufficient for accessibility.',
        ),
    }),
    defineField({
      name: 'accessibleTranscription',
      title: 'Accessible transcription / equivalent',
      type: 'text',
      rows: 6,
      group: 'accessibility',
      description:
        'Provide the biblical text, references, and explanation in the image so readers can access the full Card with a screen reader.',
      validation: Rule =>
        Rule.required().custom(value =>
          isNonEmptyString(value)
            ? true
            : 'Accessible transcription of the embedded biblical text/explanation is required.',
        ),
    }),
    defineField({
      name: 'scriptureCitation',
      title: 'Scripture citation',
      type: 'object',
      group: 'metadata',
      description: 'Record all passages cited on the Card and the Bible edition used.',
      fields: [
        defineField({
          name: 'book',
          title: 'Historical Bible book',
          type: 'string',
          hidden: true,
          readOnly: true,
        }),
        defineField({
          name: 'reference',
          title: 'Complete passage references',
          type: 'string',
          description: 'Include each book and passage, for example John 15:1–8, Romans 12:1–2.',
          validation: Rule =>
            Rule.required().custom(value =>
              isNonEmptyString(value) ? true : 'Provide the Scripture passage reference.',
            ),
        }),
        defineField({
          name: 'translation',
          title: 'Translation or edition',
          type: 'string',
          description: 'Normally WEBP, the ministry\'s launch translation.',
          validation: Rule =>
            Rule.required().custom(value =>
              isNonEmptyString(value) ? true : 'Specify the Bible translation or "Not configured".',
            ),
        }),
        defineField({
          name: 'usageRightsConfirmed',
          title: 'Retired Scripture rights flag',
          type: 'boolean',
          hidden: true,
          readOnly: true,
        }),
      ],
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'theologicalThemes',
      title: 'Curated theological themes / motifs',
      type: 'array',
      group: 'metadata',
      description: 'Optional themes or motifs grounded in the teaching.',
      components: {input: CommaSeparatedMetadataInput},
      of: [defineArrayMember({type: 'string'})],
      validation: Rule =>
        Rule.custom(value => validateUniqueNonEmptyStringArray(value, 'Theological themes')),
    }),
    defineField({
      name: 'keywords',
      title: 'Topical keywords',
      type: 'array',
      group: 'metadata',
      description: 'Optional words or phrases describing the Card’s subject.',
      components: {input: CommaSeparatedMetadataInput},
      of: [defineArrayMember({type: 'string'})],
      validation: Rule =>
        Rule.custom(value => validateUniqueNonEmptyStringArray(value, 'Topical keywords')),
    }),
    defineField({
      name: 'rightsAndAttribution',
      title: 'Artwork rights & attribution',
      type: 'object',
      group: 'metadata',
      description:
        'Explicit artwork attribution and rights clearance. Never make fictitious intellectual-property claims.',
      fields: [
        defineField({
          name: 'attribution',
          title: 'Attribution / credit',
          type: 'string',
          description: 'Creator or source credit (or explicit synthetic QA attribution for test fixtures).',
          validation: Rule =>
            Rule.required().custom(value =>
              isNonEmptyString(value) ? true : 'Record artwork attribution / credit.',
            ),
        }),
        defineField({
          name: 'rightsStatus',
          title: 'Rights / license statement',
          type: 'string',
          description: 'Clear ownership or license basis (for example, Ministry-owned original illustration).',
          validation: Rule =>
            Rule.required().custom(value =>
              isNonEmptyString(value) ? true : 'Record the artwork rights or license statement.',
            ),
        }),
        defineField({
          name: 'usageRightsConfirmed',
          title: 'Artwork usage rights confirmed',
          type: 'boolean',
          initialValue: false,
          description: 'Required before publishing or linking: confirms display and earned-card export rights.',
          validation: Rule =>
            Rule.required().custom(value =>
              value === true
                ? true
                : 'Confirm artwork usage rights before publishing or linking this Card.',
            ),
        }),
      ],
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'cardCategory',
      title: 'Collection / card category',
      type: 'string',
      group: 'placement',
      description:
        'Organizational placement metadata only. Monthly thematic/full-month earning rules always live on monthlyPublication, never on the Card.',
      options: {
        list: [
          {title: 'Monthly thematic discovery', value: 'monthlyThematic'},
          {title: 'Monthly full-month completion', value: 'monthlyFull'},
          {title: 'Foundation teaching', value: 'foundation'},
          {title: 'Ministry tutorial', value: 'tutorial'},
          {title: 'Special Experience (time-limited)', value: 'specialExperience'},
        ],
        layout: 'radio',
      },
      validation: Rule =>
        Rule.required().custom(value =>
          typeof value === 'string' &&
          (ALLOWED_CARD_CATEGORIES as readonly string[]).includes(value)
            ? true
            : 'Select a valid card category.',
        ),
    }),
    defineField({
      name: 'plannedYearMonth',
      title: 'Planned publication month (YYYY-MM)',
      type: 'string',
      group: 'placement',
      description:
        'Optional publication-month filing metadata (for example, 2027-03). Must match the linking monthlyPublication when specified; does not independently define award rules.',
      validation: Rule =>
        Rule.custom(value => {
          if (value === undefined || value === null || value === '') return true
          if (typeof value !== 'string' || !YEAR_MONTH_PATTERN.test(value)) {
            return 'Planned publication month must use YYYY-MM format (for example, 2027-03).'
          }
          const parsed = parseYearMonth(value)
          if (!parsed || parsed.year < 2026 || parsed.year > 2100) {
            return 'Planned publication month must be between 2026-01 and 2100-12.'
          }
          return true
        }),
    }),
    defineField({
      name: 'plannedCollection',
      title: 'Planned collection or context note',
      type: 'string',
      group: 'placement',
      description:
        'Optional informational placement metadata for non-monthly collections (such as Foundations or an approved Special Experience).',
    }),
    defineField({
      name: 'sortOrder',
      title: 'Planned sort order',
      type: 'number',
      group: 'placement',
      description:
        'Optional positive integer controlling relative display order within a planned collection or month (full-month Cards always appear last on the Month Screen).',
      validation: Rule => Rule.integer().min(1),
    }),
    defineField({
      name: 'shareEligible',
      title: 'Eligible for earned-card sharing',
      type: 'boolean',
      group: 'placement',
      initialValue: true,
      description:
        'Optional policy flag indicating whether readers who have earned this Card may share/export the original graphic (with app-applied attribution).',
    }),
    defineField({
      name: 'publicationStatus',
      title: 'Release intent',
      type: 'string',
      group: 'publishing',
      options: {
        list: [
          {title: 'Hold for release', value: 'held'},
          {title: 'Release to qualifying readers', value: 'released'},
        ],
        layout: 'radio',
      },
      initialValue: 'held',
      validation: Rule => Rule.custom(value =>
        value == null || value === 'held' || value === 'released'
          ? true
          : 'Choose a valid release intent.',
      ),
    }),
    defineField({
      name: 'editorialStatus',
      type: 'string',
      hidden: true,
      readOnly: true,
    }),
    defineField({
      name: 'withdrawn',
      title: 'Withdrawn',
      type: 'boolean',
      group: 'publishing',
      initialValue: false,
      description:
        'Emergency suppression flag. Prevents new monthly linking/delivery without deleting previously earned reader records.',
    }),
    defineField({
      name: 'editorialReview',
      type: 'monthlyEditorialReview',
      hidden: true,
      readOnly: true,
    }),
  ],
  validation: Rule =>
    Rule.custom(value => {
      const doc = value as ScriptureCardValue | undefined
      if (!doc) return true

      const issues: ValidationIssue[] = []

      // 1. Deterministic _id === card-<slug>
      const rawId = typeof doc._id === 'string' ? doc._id : ''
      const baseId = stripDraftPrefix(rawId)
      const slugCurrent =
        typeof doc.slug?.current === 'string' ? doc.slug.current.trim() : ''

      if (!rawId || !CARD_ID_PATTERN.test(baseId)) {
        issues.push({
          message:
            'Scripture Card _id must follow deterministic card-<slug> (or drafts.card-<slug>) using lowercase hyphenated characters.',
          path: ['_id'],
        })
      } else if (SLUG_TOKEN_PATTERN.test(slugCurrent)) {
        const expectedBaseId = deterministicCardIdFromSlug(slugCurrent)
        if (baseId !== expectedBaseId) {
          issues.push({
            message: `Document _id must be "${expectedBaseId}" or "drafts.${expectedBaseId}" to match slug "${slugCurrent}".`,
            path: ['_id'],
          })
        }
      }

      // 2. Asset and accessibility pairing (image alone is insufficient; alt and transcription must be distinct)
      if (!isNonEmptyString(doc.artwork?.asset?._ref)) {
        issues.push({
          message: 'A finished illustrated Card image asset is required.',
          path: ['artwork'],
        })
      }
      if (
        isNonEmptyString(doc.illustrationAlt) &&
        isNonEmptyString(doc.accessibleTranscription) &&
        doc.illustrationAlt.trim().toLowerCase() === doc.accessibleTranscription.trim().toLowerCase()
      ) {
        issues.push({
          message:
            'Accessible transcription must capture the embedded biblical text/explanation separately from the illustration alt text.',
          path: ['accessibleTranscription'],
        })
      }

      // 3. Artwork rights confirmation (the Scripture citation itself needs no rights flag)
      if (doc.rightsAndAttribution?.usageRightsConfirmed !== true) {
        issues.push({
          message: 'Confirm artwork usage rights before publishing or linking this Card.',
          path: ['rightsAndAttribution', 'usageRightsConfirmed'],
        })
      }

      return issues.length > 0 ? issues : true
    }),
  orderings: [
    {
      title: 'Planned month, newest first',
      name: 'plannedMonthDesc',
      by: [
        {field: 'plannedYearMonth', direction: 'desc'},
        {field: 'sortOrder', direction: 'asc'},
      ],
    },
    {
      title: 'Title A–Z',
      name: 'titleAsc',
      by: [{field: 'title', direction: 'asc'}],
    },
  ],
  preview: {
    select: {
      title: 'title',
      internalTitle: 'internalTitle',
      cardCategory: 'cardCategory',
      plannedYearMonth: 'plannedYearMonth',
      publicationStatus: 'publicationStatus',
      editorialStatus: 'editorialStatus',
      withdrawn: 'withdrawn',
      media: 'artwork',
    },
    prepare({title, internalTitle, cardCategory, plannedYearMonth, publicationStatus, editorialStatus, withdrawn, media}) {
      const displayTitle =
        (typeof title === 'string' && title.trim()) ||
        (typeof internalTitle === 'string' && internalTitle.trim()) ||
        'Untitled Scripture Card'
      const subtitleParts = [
        typeof cardCategory === 'string' && cardCategory ? cardCategory : 'uncategorized',
        typeof plannedYearMonth === 'string' && plannedYearMonth ? plannedYearMonth : null,
        isReleasedCard({publicationStatus, editorialStatus}) ? 'Released for earning' : 'Held',
        withdrawn ? 'WITHDRAWN' : null,
      ].filter(Boolean)
      return {
        title: displayTitle,
        subtitle: subtitleParts.join(' · '),
        media,
      }
    },
  },
})
