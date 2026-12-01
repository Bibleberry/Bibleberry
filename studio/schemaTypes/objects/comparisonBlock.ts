import {defineField, defineType} from 'sanity'

export const comparisonBlock = defineType({
  name: 'comparisonBlock',
  title: 'Conceptual comparison',
  type: 'object',
  fields: [
    defineField({name: 'left', title: 'First concept', type: 'comparisonSide', validation: Rule => Rule.required()}),
    defineField({name: 'right', title: 'Second concept', type: 'comparisonSide', validation: Rule => Rule.required()}),
    defineField({name: 'footer', title: 'Concluding explanation', type: 'text', rows: 4}),
    defineField({name: 'reviewStatus', type: 'string', hidden: true, readOnly: true}),
  ],
  preview: {
    select: {left: 'left.title', right: 'right.title'},
    prepare({left, right}) {
      return {title: `Comparison — ${left || 'First'} vs. ${right || 'Second'}`}
    },
  },
})
