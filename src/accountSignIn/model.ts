import type { AccountSessionController } from '../accountAuth/controller.ts'
import type { AccountSessionState, AuthControllerError } from '../accountAuth/types.ts'

export function signInError(error?: AuthControllerError) {
  if (!error || error.code === 'cancelled') return undefined

  switch (error.reason) {
    case 'invalidEmail':
      return { message: 'Enter a valid email address.', field: 'email' } as const
    case 'invalidOtpCode':
      return { message: 'That code is incorrect. Check it or request a new code.', field: 'code' } as const
    case 'challengeExpired':
      return { message: 'That code has expired. Request a new code.' }
    case 'rateLimited':
      return { message: 'Too many attempts. Wait a while, then try again.' }
  }

  switch (error.code) {
    case 'expired':
      return undefined
    case 'networkError':
      return { message: 'Could not connect. Check your connection and try again.' }
    case 'unverifiedSession':
    case 'invalidSession':
      return { message: 'Could not verify your session. Request a new code.' }
    default:
      return { message: 'Sign-in could not be completed. Try again or continue as a guest.' }
  }
}

export function maskedDestination(destination?: string): string | undefined {
  // The supported providers expose one visible local-part character followed by masking.
  if (destination && /^[^\s@]\*{3}@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(destination)) {
    return destination
  }
  return undefined
}

export function syncMessage(state: Extract<AccountSessionState, { status: 'authenticated' }>): string {
  switch (state.syncStatus) {
    case 'idle':
      return 'Progress sync has not started.'
    case 'syncing':
      return 'Progress sync is in progress.'
    case 'syncFailed':
      return 'Progress sync could not be completed.'
    case 'synced': {
      const outcome = state.lastSyncOutcome
      // This UI sees only the coordinator outcome, which does not prove the original
      // committed envelope for duplicate receipts. G08 owns verified preservation claims.
      return outcome?.guestClearanceDecision?.reason === 'verifiedDurableCommit'
        && outcome.receipt?.unresolvedCount === 0
        ? 'Progress sync completed.'
        : 'Progress sync could not be verified.'
    }
  }
}

/** Cancel only the pending controller state produced by this form action. */
export function startEmailAction(
  controller: AccountSessionController,
  action: () => void,
): () => void {
  action()
  let ownedState: AccountSessionState | undefined = controller.getState()
  if (ownedState.status !== 'signingIn' || ownedState.method !== 'emailOtp') return () => {}

  const unsubscribe = controller.subscribe(next => {
    // The first transition out of this operation can give the form a challenge to own.
    ownedState = next.status === 'awaitingEmailOtp' ? next : undefined
    unsubscribe()
  })

  return () => {
    unsubscribe()
    if (ownedState && controller.getState() === ownedState) controller.cancelSignIn()
  }
}
