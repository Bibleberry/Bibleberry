import {defineArrayMember, defineField, defineType} from 'sanity'

export const foundationReading = defineType({
  name: 'foundationReading',
  title: 'Foundation Reading',
  type: 'document',
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string', validation: Rule => Rule.required()}),
    defineField({
      name: 'slug',
      title: 'Stable immutable slug',
      type: 'slug',
      options: {source: 'title', maxLength: 96},
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'sortOrder',
      title: 'Foundations order',
      type: 'number',
      description: 'Explicit reader order within Foundations. Lower values appear first.',
      validation: Rule => Rule.required().integer().min(1),
    }),
    defineField({
      name: 'publicationStatus',
      title: 'Publication status',
      type: 'string',
      options: {list: [
        {title: 'Held', value: 'held'},
        {title: 'Released to readers', value: 'released'},
      ], layout: 'radio'},
      initialValue: 'held',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'withdrawn',
      title: 'Withdrawn from reader delivery',
      type: 'boolean',
      initialValue: false,
    }),
    defineField({name: 'summary', title: 'Overview summary', type: 'text', rows: 3}),
    defineField({
      name: 'primaryScripture',
      title: 'Primary Scripture',
      type: 'scriptureReference',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'screens',
      title: 'Guided screens',
      type: 'array',
      description: 'Teaching governs the experience. Use the shared content blocks; no fixed screen count.',
      of: [defineArrayMember({type: 'challengeScreen'})],
      validation: Rule => Rule.required().min(1),
    }),
    defineField({
      name: 'companionLinks',
      title: 'Companion links and related metadata',
      type: 'array',
      description: 'Never part of required reading completion.',
      of: [defineArrayMember({type: 'companionLink'})],
    }),
  ],
  orderings: [
    {title: 'Foundations order', name: 'foundationsOrder', by: [{field: 'sortOrder', direction: 'asc'}]},
  ],
  preview: {
    select: {title: 'title', sortOrder: 'sortOrder', publicationStatus: 'publicationStatus', withdrawn: 'withdrawn'},
    prepare({title, sortOrder, publicationStatus, withdrawn}) {
      return {
        title: title || 'Untitled Foundation Reading',
        subtitle: `${sortOrder ? `${sortOrder} · ` : ''}${publicationStatus || 'held'}${withdrawn ? ' · WITHDRAWN' : ''}`,
      }
    },
  },
})
