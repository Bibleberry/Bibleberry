import {defineField, defineType} from 'sanity'

export const editorialReview = defineType({
  name: 'editorialReview',
  title: 'Source notes',
  type: 'object',
  description: 'Internal source provenance excluded from reader projections.',
  fields: [
    defineField({name: 'sourceTitle', title: 'Source title', type: 'string'}),
    defineField({name: 'sourceRevision', title: 'Source revision or location', type: 'string'}),
    defineField({
      name: 'adaptationReviewed',
      type: 'boolean',
      hidden: true,
      readOnly: true,
    }),
    defineField({name: 'reviewedBy', type: 'string', hidden: true, readOnly: true}),
    defineField({name: 'reviewedAt', type: 'datetime', hidden: true, readOnly: true}),
    defineField({name: 'reviewNotes', type: 'text', hidden: true, readOnly: true}),
  ],
})
