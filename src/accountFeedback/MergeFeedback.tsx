import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type { MergeFeedbackModel, MergeFeedbackState } from './mergeFeedbackModel.ts'
import type { MergeConfirmation, PreservedCategory } from './verifiedMerge.ts'

const categoryLabels: Record<PreservedCategory, string> = {
  completions: 'completed Challenges',
  savedScripture: 'Saved Scripture',
  earnedCards: 'earned Scripture Cards with their dates',
  resumableReading: 'resumable reading',
}

const categoryList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

function Confirmation({ confirmation }: { confirmation: MergeConfirmation }) {
  const { categories, shelfConflict } = confirmation
  const activity = categoryList.format(categories.map(category => categoryLabels[category]))
  const history = []
  if (categories.includes('completions') || categories.includes('resumableReading')) {
    history.push('your reading history is available in Library')
  }
  if (categories.includes('earnedCards') || categories.includes('savedScripture')) {
    history.push('your saved items are available in Collections')
  }
  return <>
    <p>{activity
      ? <>Your guest activity has been combined with your account, including {activity}.</>
      : shelfConflict
        ? 'Your guest transfer is complete.'
        : 'Your guest activity has been combined with your account.'}</p>
    {shelfConflict && <p>
      Your account’s existing Shelf was kept{history.length > 0 && `, while ${categoryList.format(history)}`}.
    </p>}
  </>
}

const errorText: Record<Extract<MergeFeedbackState, { status: 'error' }>['reason'], string> = {
  failed: 'The guest transfer could not finish. You can keep reading.',
  partial: 'Some guest activity still needs to be reconciled. You can keep reading.',
  unverified: 'We could not verify the guest transfer. You can keep reading.',
  acknowledgement: 'We could not confirm the transfer status here. You can keep reading.',
  signIn: 'Your session ended during the guest transfer. Sign in again when you’re ready.',
}

/** Inline status for a future account-enabled surface. The parent owns navigation and layout. */
export function MergeFeedback({ model }: { model: MergeFeedbackModel }) {
  const state = useSyncExternalStore(model.subscribe, model.getState, model.getState)
  const statusRef = useRef<HTMLDivElement>(null)
  const retryFocused = useRef(false)
  const retry = state.status === 'error' || state.status === 'pending' ? state.retry : undefined

  useLayoutEffect(() => {
    if (!retry && retryFocused.current) {
      // Restore focus only when this component removed its own focused recovery control.
      retryFocused.current = false
      statusRef.current?.focus()
    }
  }, [retry])

  return <div>
    <div ref={statusRef} role="status" aria-atomic="true" tabIndex={-1}>
      {state.status === 'pending' && <p>
        {state.retry === 'verify' ? 'Checking the guest transfer…' : 'Finishing the guest transfer…'}
      </p>}
      {state.status === 'error' && <p>{errorText[state.reason]}</p>}
      {state.status === 'success' && <Confirmation confirmation={state.confirmation} />}
    </div>
    {retry && <button
      type="button"
      aria-disabled={state.status === 'pending' || undefined}
      onFocus={() => { retryFocused.current = true }}
      onBlur={() => { retryFocused.current = false }}
      onClick={() => { if (state.status === 'error') void model.retry() }}
    >
      {retry === 'sync' ? 'Retry guest transfer' : 'Recheck guest transfer'}
    </button>}
  </div>
}
