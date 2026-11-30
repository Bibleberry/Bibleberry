import type { CardShareOutcome } from '../../cardSharing/types.ts'

export interface ShareOutcomePresentation {
  readonly role: 'status' | 'alert'
  readonly message: string
  readonly shareText?: string
}

export function formatShareOutcomeMessage(outcome: CardShareOutcome): ShareOutcomePresentation {
  switch (outcome.status) {
    case 'awaiting-activation':
      return {
        role: 'status',
        message: 'Your card is ready. Choose Share prepared card or Download card.',
      }
    case 'shared':
      return {
        role: 'status',
        message: `Shared "${outcome.payload.title}" (${outcome.payload.fileName}) with the original illustration, complete Scripture reference, explanation, and attribution.`,
        shareText: outcome.payload.shareText,
      }
    case 'downloaded':
      return {
        role: 'status',
        message: `Download requested for ${outcome.payload.fileName} with the original illustration, complete Scripture reference, explanation, and attribution.`,
        shareText: outcome.payload.shareText,
      }
    case 'cancelled':
      return {
        role: 'status',
        message: outcome.message,
      }
    case 'failed':
      return {
        role: 'alert',
        message: outcome.message,
      }
  }
}
