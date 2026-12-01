import {defineArrayMember, defineField, defineType} from 'sanity'

export const visualCardsBlock = defineType({
  name: 'visualCardsBlock',
  title: 'Visual cards',
  type: 'object',
  fields: [
    defineField({
      name: 'cards',
      title: 'Cards',
      type: 'array',
      of: [defineArrayMember({type: 'visualCard'})],
      validation: Rule => Rule.required().min(1),
    }),
    defineField({name: 'reviewStatus', type: 'string', hidden: true, readOnly: true}),
  ],
  preview: {
    select: {cards: 'cards'},
    prepare({cards}) {
      return {
        title: cards?.map((card: {title?: string}) => card.title).filter(Boolean).join(' · ') || 'Visual cards',
        subtitle: `${cards?.length || 0} cards`,
      }
    },
  },
})
