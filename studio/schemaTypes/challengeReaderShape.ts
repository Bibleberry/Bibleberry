import { z } from 'zod'

export const requiredText = z.string().refine(value => value.trim().length > 0, 'A non-empty value is required.')
export const optionalText = z.string().nullish()
export const stableKey = requiredText

const portableTextSpanSchema = z.looseObject({
  _key: stableKey,
  _type: z.literal('span'),
  text: z.string(),
  marks: z.array(z.string()),
})

const portableTextLinkSchema = z.looseObject({
  _key: stableKey,
  _type: z.literal('link'),
  href: z.string().refine(value => {
    try {
      const url = new URL(value)
      return url.protocol === 'http:' || url.protocol === 'https:'
    } catch {
      return false
    }
  }, 'Portable Text links must use HTTP(S).'),
})

const portableTextBlockSchema = z.looseObject({
  _key: stableKey,
  _type: z.literal('block'),
  style: z.enum(['normal', 'h2', 'h3', 'blockquote']),
  children: z.array(portableTextSpanSchema).min(1),
  markDefs: z.array(portableTextLinkSchema),
  listItem: z.enum(['bullet', 'number']).nullish(),
  level: z.number().int().positive().nullish(),
})

const portableTextSchema = z.array(portableTextBlockSchema).min(1)

const scriptureShape = {
  reference: requiredText,
  translation: requiredText,
  textStatus: z.enum(['provided', 'referenceOnly']),
  passage: optionalText,
  usageRightsConfirmed: z.boolean().nullish().transform(value => value ?? false),
  practiceStatus: z.enum(['configured', 'notConfigured']),
}

type ScriptureValidationValue = {
  textStatus: 'provided' | 'referenceOnly'
  passage?: string | null
  usageRightsConfirmed: boolean
  practiceStatus: 'configured' | 'notConfigured'
}

function validateScripture(value: ScriptureValidationValue, ctx: z.RefinementCtx) {
  const hasPassage = Boolean(value.passage?.trim())
  if (value.textStatus === 'provided' && !hasPassage) {
    ctx.addIssue({ code: 'custom', path: ['passage'], message: 'Provided Scripture status requires passage text.' })
  }
  if (value.textStatus === 'referenceOnly' && hasPassage) {
    ctx.addIssue({ code: 'custom', path: ['passage'], message: 'Reference-only Scripture must not contain passage text.' })
  }
  if (hasPassage && !value.usageRightsConfirmed) {
    ctx.addIssue({ code: 'custom', path: ['usageRightsConfirmed'], message: 'Passage text requires confirmed app usage rights.' })
  }
  if (value.practiceStatus === 'configured' && (value.textStatus !== 'provided' || !hasPassage)) {
    ctx.addIssue({ code: 'custom', path: ['practiceStatus'], message: 'Memorization requires provided passage text.' })
  }
}

export const scriptureSchema = z.object(scriptureShape).superRefine(validateScripture)
const keyedScriptureSchema = z.object({
  ...scriptureShape,
  _key: stableKey,
  _type: z.literal('scriptureReference'),
}).superRefine(validateScripture)

const comparisonSideSchema = z.object({
  title: requiredText,
  body: portableTextSchema,
})

const blockSchema = z.discriminatedUnion('_type', [
  z.object({
    _key: stableKey,
    _type: z.literal('scriptureBlock'),
    scripture: scriptureSchema,
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('richTextBlock'),
    body: portableTextSchema,
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('statementBlock'),
    text: requiredText,
    label: optionalText,
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('comparisonBlock'),
    left: comparisonSideSchema,
    right: comparisonSideSchema,
    footer: optionalText,
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('visualCardsBlock'),
    cards: z.array(z.object({
      _key: stableKey,
      _type: z.literal('visualCard'),
      title: requiredText,
      body: optionalText,
    })).min(1),
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('connectedSequenceBlock'),
    steps: z.array(z.object({
      _key: stableKey,
      _type: z.literal('sequenceStep'),
      title: requiredText,
      body: requiredText,
    })).min(2),
    cycle: z.boolean().nullish(),
    returnCaption: optionalText,
    conclusion: optionalText,
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('reflectionBlock'),
    question: requiredText,
    choices: z.array(z.object({
      _key: stableKey,
      _type: z.literal('reflectionChoice'),
      label: requiredText,
      prompt: requiredText,
    })).min(2).nullish(),
    closing: optionalText,
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('optionalStudyBlock'),
    title: requiredText,
    body: portableTextSchema,
    scriptures: z.array(keyedScriptureSchema).nullish(),
  }),
  z.object({
    _key: stableKey,
    _type: z.literal('prayerBlock'),
    paragraphs: z.array(requiredText).min(1),
  }),
])

const screenSchema = z.object({
  _key: stableKey,
  _type: z.literal('challengeScreen'),
  screenLabel: optionalText,
  heading: optionalText,
  blocks: z.array(blockSchema).min(1),
})

export function rejectDuplicateSiblingKeys(
  values: readonly { _key: string }[] | null | undefined,
  path: (string | number)[],
  ctx: z.RefinementCtx,
) {
  const seen = new Set<string>()
  values?.forEach((value, index) => {
    if (seen.has(value._key)) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, index, '_key'],
        message: 'Duplicate sibling Sanity _key values are not allowed.',
      })
    }
    seen.add(value._key)
  })
}

export const challengeScreensSchema = z.array(screenSchema).min(1).superRefine((screens, ctx) => {
  rejectDuplicateSiblingKeys(screens, [], ctx)

  screens.forEach((screen, screenIndex) => {
    rejectDuplicateSiblingKeys(screen.blocks, [screenIndex, 'blocks'], ctx)

    screen.blocks.forEach((block, blockIndex) => {
      const blockPath = [screenIndex, 'blocks', blockIndex]
      switch (block._type) {
        case 'visualCardsBlock':
          rejectDuplicateSiblingKeys(block.cards, [...blockPath, 'cards'], ctx)
          break
        case 'connectedSequenceBlock':
          rejectDuplicateSiblingKeys(block.steps, [...blockPath, 'steps'], ctx)
          if (block.cycle && !block.returnCaption?.trim()) {
            ctx.addIssue({
              code: 'custom',
              path: [...blockPath, 'returnCaption'],
              message: 'A cyclic sequence requires a return caption.',
            })
          }
          break
        case 'reflectionBlock':
          rejectDuplicateSiblingKeys(block.choices, [...blockPath, 'choices'], ctx)
          break
        case 'optionalStudyBlock':
          rejectDuplicateSiblingKeys(block.scriptures, [...blockPath, 'scriptures'], ctx)
          break
      }
    })
  })
})

export function hasValidChallengeScreens(screens: unknown): boolean {
  return challengeScreensSchema.safeParse(screens).success
}

export type RawBlock = z.infer<typeof blockSchema>
export type RawScripture = z.infer<typeof scriptureSchema>
