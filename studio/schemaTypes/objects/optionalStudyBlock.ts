import {defineArrayMember, defineField, defineType} from 'sanity'
import {portableTextField} from '../fields'

export const optionalStudyBlock = defineType({
  name: 'optionalStudyBlock',
  title: 'Optional deeper study',
  type: 'object',
  description: 'Collapsed and optional in the reader. Proposed research must be approved before publication.',
  fields: [
    defineField({name: 'title', title: 'Study title', type: 'string', validation: Rule => Rule.required()}),
    portableTextField('body', 'Study copy'),
    defineField({
      name: 'scriptures',
      title: 'Related Scripture references',
      type: 'array',
      of: [defineArrayMember({type: 'scriptureReference'})],
    }),
    defineField({name: 'reviewStatus', type: 'string', hidden: true, readOnly: true}),
  ],
  preview: {
    select: {title: 'title'},
    prepare({title}) {
      return {title: title || 'Optional study'}
    },
  },
})
