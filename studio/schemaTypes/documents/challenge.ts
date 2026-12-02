import {hasChallengeReleasePolicy, readChallengeReleasePolicy} from '../../../src/gateway/monthlyRelease'
import {defineArrayMember, defineField, defineType} from 'sanity'

type ChallengeValue = {
  _id?: unknown
  importProvenance?: unknown
  releasePolicy?: unknown
  releaseAt?: unknown
  slug?: {current?: unknown}
}

export const challenge = defineType({
  name: 'challenge',
  title: 'Challenge',
  type: 'document',
  groups: [
    {name: 'content', title: 'Challenge content', default: true},
    {name: 'publishing', title: 'Series & release'},
    {name: 'provenance', title: 'Technical provenance'},
  ],
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string', group: 'content', validation: Rule => Rule.required()}),
    defineField({
      name: 'slug',
      title: 'Stable immutable slug',
      type: 'slug',
      group: 'publishing',
      options: {source: 'title', maxLength: 96},
      description: 'Recommended pilot slug: 2026-11-02-rejoice-always. Do not change after reader progress exists.',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'challengeType',
      title: 'Challenge type',
      type: 'string',
      group: 'content',
      options: {list: [
        {title: 'Biblical teaching', value: 'teaching'},
        {title: 'Spiritual discipline', value: 'discipline'},
        {title: 'Reflection', value: 'reflection'},
        {title: 'Memorization', value: 'memorization'},
      ]},
      initialValue: 'teaching',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'series',
      title: 'Series',
      type: 'reference',
      to: [{type: 'challengeSeries'}],
      weak: true,
      group: 'publishing',
      description: 'Optional independent thematic grouping. Monthly calendar membership lives on monthlyPublication.slots[].',
    }),
    defineField({
      name: 'sequence',
      title: 'Sequence within series',
      type: 'number',
      group: 'publishing',
      description: 'Optional deliberate editorial order within an assigned series; do not infer adjacency from consecutive dates.',
      validation: Rule => Rule.integer().min(1),
    }),
    defineField({
      name: 'releasePolicy',
      title: 'Release policy',
      type: 'string',
      group: 'publishing',
      options: {
        list: [{title: 'Monthly publication (v2)', value: 'monthly'}],
        layout: 'radio',
      },
      description:
        'Set to "monthly" for version 2 monthly-managed Challenges. Omit for legacy standalone or legacy monthly Challenges. Managed monthly Challenges cannot fall back to standalone releaseAt.',
    }),
    defineField({
      name: 'releaseAt',
      title: 'Standalone UTC release time',
      type: 'datetime',
      group: 'publishing',
      description: 'Optional timestamp retained for standalone or legacy UTC-scheduled Challenges. Omit for monthly calendar-slotted Challenges (never synthesize UTC midnight).',
    }),
    defineField({
      name: 'withdrawn',
      title: 'Withdrawn from reader delivery',
      type: 'boolean',
      group: 'publishing',
      initialValue: false,
      description: 'Emergency suppression switch. Suppresses Challenge delivery immediately while preserving prior reader completions.',
    }),
    defineField({
      name: 'keywords',
      title: 'Topical search keywords',
      type: 'array',
      group: 'publishing',
      description: 'Optional curated search keywords grounded in the teaching.',
      of: [defineArrayMember({type: 'string'})],
      validation: Rule => Rule.unique(),
    }),
    defineField({
      name: 'supersedesChallengeIds',
      title: 'Superseded canonical Challenge IDs',
      type: 'array',
      group: 'provenance',
      description: 'Optional canonical base document IDs (without drafts. or cms:) for exceptional alias reconciliation.',
      of: [defineArrayMember({type: 'string'})],
      validation: Rule =>
        Rule.unique().custom((value, context) => {
          if (!Array.isArray(value)) return true
          const selfId = typeof context.document?._id === 'string'
            ? context.document._id.replace(/^drafts\./, '')
            : ''
          for (const entry of value) {
            if (typeof entry !== 'string' || !entry.trim()) {
              return 'Superseded Challenge IDs must be non-empty document ID strings.'
            }
            if (entry.startsWith('drafts.') || entry.startsWith('cms:')) {
              return 'Use the canonical base Sanity document ID without drafts. or cms: prefixes.'
            }
            if (selfId && entry === selfId) {
              return 'A Challenge cannot supersede its own canonical document ID.'
            }
          }
          return true
        }),
    }),
    defineField({name: 'summary', title: 'Optional archive summary', type: 'text', rows: 3, group: 'publishing'}),
    defineField({
      name: 'primaryScripture',
      title: 'Primary Scripture',
      type: 'scriptureReference',
      group: 'content',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'screens',
      title: 'Guided screens',
      type: 'array',
      group: 'content',
      description: 'Teaching governs the experience. Add or reorder screens as needed; no fixed screen count.',
      of: [defineArrayMember({type: 'challengeScreen'})],
      validation: Rule => Rule.required().min(1),
    }),
    defineField({
      name: 'companionLinks',
      title: 'Companion links and related metadata',
      type: 'array',
      group: 'publishing',
      description: 'Never part of required Challenge completion.',
      of: [defineArrayMember({type: 'companionLink'})],
    }),
    defineField({
      name: 'editorialReview',
      title: 'Source notes',
      type: 'editorialReview',
      group: 'provenance',
    }),
    defineField({
      name: 'importProvenance',
      title: 'BerryMark import provenance',
      type: 'importProvenance',
      group: 'provenance',
      description: 'Read-only technical lineage supplied by the future authenticated importer. Optional lineage for BerryMark imports. Other sources can supply valid content independently.',
      readOnly: true,
    }),
  ],
  validation: Rule => Rule.custom((value) => {
    const document = value as ChallengeValue | undefined
    const issues: {message: string; path: (string)[]}[] = []
    if (document && hasChallengeReleasePolicy(document)) {
      const policy = readChallengeReleasePolicy(document)
      if (policy !== 'monthly') {
        issues.push({
          message: 'Challenge releasePolicy must be "monthly" when present (explicit null or unknown values are rejected).',
          path: ['releasePolicy'],
        })
      } else if (Object.hasOwn(document, 'releaseAt') && document.releaseAt !== undefined && document.releaseAt !== '') {
        issues.push({
          message: 'Monthly-managed Challenges (releasePolicy: "monthly") cannot set a standalone releaseAt timestamp.',
          path: ['releaseAt'],
        })
      }
    }
    if (document?.importProvenance !== undefined) {
      const slug = document.slug?.current
      if (typeof slug !== 'string' || slug.length === 0) {
        issues.push({
          message: 'A Challenge slug is required to validate imported provenance identity.',
          path: ['slug', 'current'],
        })
      } else {
        const canonicalId = `berrymark-challenge-${slug}`
        const provenance = document.importProvenance
        if (
          !provenance
          || typeof provenance !== 'object'
          || Array.isArray(provenance)
          || (provenance as {canonicalId?: unknown}).canonicalId !== canonicalId
        ) {
          issues.push({
            message: 'The provenance canonical ID must match the Challenge slug.',
            path: ['importProvenance', 'canonicalId'],
          })
        }
        if (document._id !== canonicalId && document._id !== `drafts.${canonicalId}`) {
          issues.push({
            message: 'The Challenge document ID must be its canonical ID or the corresponding draft ID.',
            path: ['_id'],
          })
        }
      }
    }
    return issues.length > 0 ? issues : true
  }),
  orderings: [
    {title: 'Series sequence', name: 'sequenceAsc', by: [{field: 'sequence', direction: 'asc'}]},
    {title: 'Release time, newest first', name: 'releaseDesc', by: [{field: 'releaseAt', direction: 'desc'}]},
  ],
  preview: {
    select: {
      title: 'title',
      challengeType: 'challengeType',
      sequence: 'sequence',
      withdrawn: 'withdrawn',
    },
    prepare({title, challengeType, sequence, withdrawn}) {
      return {
        title: title || 'Untitled Challenge',
        subtitle: `${challengeType || 'challenge'}${sequence ? ` · Sequence ${sequence}` : ''}${withdrawn ? ' · WITHDRAWN' : ''}`,
      }
    },
  },
})
