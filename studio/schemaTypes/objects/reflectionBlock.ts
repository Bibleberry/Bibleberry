import {defineArrayMember, defineField, defineType} from 'sanity'

export const reflectionBlock = defineType({
  name: 'reflectionBlock',
  title: 'Optional reflection or practice choice',
  type: 'object',
  description: 'Choices reveal local prompts only. No private response is stored in Sanity.',
  fields: [
    defineField({name: 'question', title: 'Question or practice invitation', type: 'text', rows: 3, validation: Rule => Rule.required()}),
    defineField({
      name: 'choices',
      title: 'Optional choices',
      type: 'array',
      of: [defineArrayMember({type: 'reflectionChoice'})],
      validation: Rule => Rule.min(2),
    }),
    defineField({name: 'closing', title: 'Closing explanation', type: 'text', rows: 3}),
    defineField({name: 'reviewStatus', type: 'string', hidden: true, readOnly: true}),
  ],
  preview: {
    select: {title: 'question'},
    prepare({title}) {
      return {title: title || 'Reflection'}
    },
  },
})
