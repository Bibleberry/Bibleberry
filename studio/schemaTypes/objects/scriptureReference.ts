import {defineField, defineType} from 'sanity'

type ScriptureValue = {
  textStatus?: 'provided' | 'referenceOnly'
  practiceStatus?: 'configured' | 'notConfigured'
  passage?: string
}

export const scriptureReference = defineType({
  name: 'scriptureReference',
  title: 'Scripture reference',
  type: 'object',
  fields: [
    defineField({
      name: 'reference',
      title: 'Reference',
      type: 'string',
      description: 'For example, 1 Thessalonians 5:16–18.',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'translation',
      title: 'Translation or edition',
      type: 'string',
      description: 'Normally WEBP, the ministry’s launch translation. Record the translation actually quoted; never relabel another translation’s text.',
      initialValue: 'WEBP',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'textStatus',
      title: 'Text availability',
      type: 'string',
      options: {list: [
        {title: 'Reference only', value: 'referenceOnly'},
        {title: 'Text provided', value: 'provided'},
      ], layout: 'radio'},
      initialValue: 'referenceOnly',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'passage',
      title: 'Passage text',
      type: 'text',
      rows: 4,
      description: 'The quotation exactly as the reader should see it. Accuracy is the publisher’s responsibility; Bibleberry does not verify it against a Bible source.',
    }),
    defineField({
      name: 'usageRightsConfirmed',
      title: 'Retired rights flag',
      type: 'boolean',
      hidden: true,
      readOnly: true,
      description: 'Retired. Passage text no longer needs a per-passage rights flag; any legacy value is ignored.',
    }),
    defineField({
      name: 'practiceStatus',
      title: 'Memorization practice',
      type: 'string',
      options: {list: [
        {title: 'Not configured', value: 'notConfigured'},
        {title: 'Configured', value: 'configured'},
      ], layout: 'radio'},
      initialValue: 'notConfigured',
      validation: Rule => Rule.required(),
    }),
  ],
  validation: Rule => Rule.custom((value) => {
    const scripture = value as ScriptureValue | undefined
    if (!scripture) return true
    if (scripture.textStatus === 'provided' && !scripture.passage?.trim()) {
      return 'Provide the passage text or change text availability to reference only.'
    }
    if (scripture.textStatus === 'referenceOnly' && scripture.passage?.trim()) {
      return 'Passage text is present while text availability is reference only.'
    }
    if (scripture.practiceStatus === 'configured' && (scripture.textStatus !== 'provided' || !scripture.passage?.trim())) {
      return 'Memorization practice requires provided passage text.'
    }
    return true
  }),
  preview: {
    select: {title: 'reference', subtitle: 'translation'},
  },
})
