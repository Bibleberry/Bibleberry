import {defineArrayMember, defineField, defineType} from 'sanity'
import {DiscoveryDaysInput} from '../../components/DiscoveryDaysInput'
import {CARD_PLACEHOLDER_PATTERN, SLUG_TOKEN_PATTERN} from '../monthlyHelpers'

export const monthlyDiscovery = defineType({
  name: 'monthlyDiscovery',
  title: 'Monthly discovery',
  type: 'object',
  description:
    'Readers earn the linked Card by completing the qualifying Challenges in this month. The Discovery stays anonymous until earned.',
  fields: [
    defineField({
      name: 'discoverySlug',
      title: 'Discovery slug',
      type: 'string',
      description: 'Immutable lowercase slug token within the month (for example, vineyard-imagery). Never exposed to readers before earning.',
      validation: Rule =>
        Rule.required().regex(SLUG_TOKEN_PATTERN, {
          name: 'lowercase hyphenated discovery slug',
        }),
    }),
    defineField({
      name: 'title',
      title: 'Discovery title (revealed when earned)',
      type: 'string',
      description: 'Hidden behind an anonymous question mark until the reader finishes all qualifying Challenges.',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'qualifyingChallenges',
      title: 'Qualifying Challenges',
      type: 'array',
      description:
        'Enter the day numbers from this publication’s calendar. A Challenge can count toward more than one Discovery.',
      components: {input: DiscoveryDaysInput},
      of: [
        defineArrayMember({
          type: 'reference',
          to: [{type: 'challenge'}],
          weak: true,
        }),
      ],
      validation: Rule => Rule.required().min(1).unique(),
    }),
    defineField({
      name: 'card',
      title: 'Linked Scripture Card',
      type: 'reference',
      to: [{type: 'scriptureCard'}],
      weak: true,
      description:
        'Choose the Scripture Card readers earn for completing these Challenges.',
    }),
    defineField({
      name: 'reservedCardId',
      title: 'Legacy reserved Scripture Card ID',
      type: 'string',
      hidden: ({value}) => value == null || value === '',
      description:
        'Existing placeholder. Clear it if you link a different Card.',
      validation: Rule =>
        Rule.custom(value => {
          if (value === undefined || value === null || value === '') return true
          if (typeof value === 'string' && CARD_PLACEHOLDER_PATTERN.test(value)) return true
          return 'Reserved Card ID must follow the deterministic pattern card-<slug>.'
        }),
    }),
  ],
  preview: {
    select: {
      title: 'title',
      discoverySlug: 'discoverySlug',
      qualifyingChallenges: 'qualifyingChallenges',
      cardId: 'card._id',
      cardTitle: 'card.title',
      cardArtwork: 'card.artwork',
    },
    prepare({title, discoverySlug, qualifyingChallenges, cardId, cardTitle, cardArtwork}) {
      const count = qualifyingChallenges?.length || 0
      const cardStatus = typeof cardTitle === 'string' && cardTitle.trim()
        ? `Card: ${cardTitle.trim()}`
        : cardId ? 'Linked Card is untitled' : 'No linked Card found'
      return {
        title: title || discoverySlug || 'Untitled discovery',
        subtitle: `${count} qualifying Challenge${count === 1 ? '' : 's'} · ${cardStatus}`,
        media: cardArtwork,
      }
    },
  },
})
