import { useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent, RefObject } from 'react'
import type { AccountSessionController } from '../accountAuth/controller.ts'
import { isValidEmailInput, isValidSixDigitOtpCode } from '../accountAuth/provider.ts'
import type { AccountSessionState } from '../accountAuth/types.ts'
import { maskedDestination, signInError, startEmailAction, syncMessage } from './model.ts'
import './emailCodeSignIn.css'

type FormSession = Extract<AccountSessionState, {
  status: 'guest' | 'expired' | 'signingIn' | 'awaitingEmailOtp'
}>

interface EmailCodeSignInProps {
  readonly controller: AccountSessionController
}

export function EmailCodeSignIn({ controller }: EmailCodeSignInProps) {
  const subscribe = useCallback((notify: () => void) => controller.subscribe(notify), [controller])
  const getSnapshot = useCallback(() => controller.getState(), [controller])
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const headingId = useId()
  const input = useRef<HTMLInputElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const showForm = state.status === 'guest' || state.status === 'expired' ||
    state.status === 'awaitingEmailOtp' || (state.status === 'signingIn' && state.method === 'emailOtp')
  const previousShowForm = useRef(showForm)

  useLayoutEffect(() => {
    if (previousShowForm.current !== showForm) {
      if (showForm) input.current?.focus()
      else status.current?.focus()
      previousShowForm.current = showForm
    }
  }, [showForm])

  let sessionMessage: string
  switch (state.status) {
    case 'expired':
      sessionMessage = 'Your session has ended. Sign in again or continue as a guest.'
      break
    case 'authenticated':
      sessionMessage = 'Signed in.'
      break
    case 'restoring':
      sessionMessage = 'Checking your session…'
      break
    case 'signingOut':
      sessionMessage = 'Signing out…'
      break
    case 'signingIn':
      sessionMessage = state.method === 'emailOtp' ? 'Guest mode.' : 'Signing in…'
      break
    default:
      sessionMessage = 'Guest mode.'
  }

  return (
    <section className="email-code-sign-in" aria-labelledby={headingId}>
      <h2 id={headingId}>Sign in with email</h2>
      <p role="status" tabIndex={-1} ref={status}>
        {sessionMessage}
        {state.status === 'authenticated' && <span> {syncMessage(state)}</span>}
      </p>
      {showForm && <EmailCodeForm controller={controller} state={state} input={input} />}
    </section>
  )
}

function EmailCodeForm({ controller, state, input }: {
  readonly controller: AccountSessionController
  readonly state: FormSession
  readonly input: RefObject<HTMLInputElement | null>
}) {
  const id = useId()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [operation, setOperation] = useState<'request' | 'verify'>('request')
  const [validation, setValidation] = useState<string>()
  const [dismissedError, setDismissedError] = useState<FormSession>()
  const [cancelled, setCancelled] = useState(false)
  const cancelOwned = useRef<() => void>(undefined)

  const challenge = state.status === 'awaitingEmailOtp' ? state.challenge : undefined
  const busy = state.status === 'signingIn'
  const codeStep = Boolean(challenge) || (busy && operation === 'verify')
  const error = state !== dismissedError && 'lastError' in state ? signInError(state.lastError) : undefined
  const message = validation ?? error?.message
  const invalidField = Boolean(validation) || error?.field === (codeStep ? 'code' : 'email')
  const destination = maskedDestination(challenge?.maskedDestination)
  const previousCodeStep = useRef(codeStep)

  useLayoutEffect(() => () => cancelOwned.current?.(), [controller])

  useLayoutEffect(() => {
    if (previousCodeStep.current !== codeStep || message) input.current?.focus()
    previousCodeStep.current = codeStep
  }, [codeStep, input, message])

  function clearFeedback() {
    setValidation(undefined)
    setDismissedError(state)
    setCancelled(false)
  }

  function cancel() {
    cancelOwned.current?.()
    cancelOwned.current = undefined
    if ((busy || challenge) && controller.getState() === state) controller.cancelSignIn()
    setEmail('')
    setCode('')
    clearFeedback()
    setCancelled(true)
    input.current?.focus()
  }

  function requestCode() {
    // Read the controller directly because two submits may happen before React re-renders.
    const current = controller.getState()
    if (current !== state || busy) return
    clearFeedback()
    if (!isValidEmailInput(email)) {
      setValidation('Enter a valid email address.')
      input.current?.focus()
      return
    }

    setOperation('request')
    setCode('')
    cancelOwned.current = startEmailAction(controller, () => {
      void controller.signIn({ method: 'emailOtp', email: email.trim() })
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (controller.getState() !== state || busy) return
    if (!challenge) {
      requestCode()
      return
    }

    clearFeedback()
    if (!isValidSixDigitOtpCode(code)) {
      setValidation('Enter the six digits from your email.')
      input.current?.focus()
      return
    }

    setOperation('verify')
    cancelOwned.current = startEmailAction(controller, () => {
      void controller.verifyEmailOtp({ challengeId: challenge.challengeId, code: code.trim() })
    })
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          cancel()
        }
      }}
    >
      <label htmlFor={id}>{codeStep ? 'Verification code' : 'Email address'}</label>
      <p id={`${id}-hint`}>
        {codeStep
          ? <>Enter the six-digit code for {destination ? <bdi>{destination}</bdi> : 'your email address'}.</>
          : 'Sign-in is optional. You can continue as a guest.'}
      </p>
      <input
        key={codeStep ? 'code' : 'email'}
        ref={input}
        id={id}
        required
        type={codeStep ? 'text' : 'email'}
        inputMode={codeStep ? 'numeric' : 'email'}
        autoComplete={codeStep ? 'one-time-code' : 'email'}
        autoCapitalize="none"
        spellCheck={false}
        readOnly={busy}
        value={codeStep ? code : email}
        aria-invalid={invalidField || undefined}
        aria-describedby={message ? `${id}-hint ${id}-error` : `${id}-hint`}
        onChange={event => {
          clearFeedback()
          if (codeStep) setCode(event.target.value)
          else setEmail(event.target.value)
        }}
      />
      <p id={`${id}-error`} className="email-code-sign-in__error" role="alert">{message}</p>
      <p role="status">
        {busy && (codeStep ? 'Verifying code…' : 'Requesting a code…')}
        {cancelled && 'Sign-in cancelled. You can continue as a guest.'}
      </p>
      <div className="email-code-sign-in__actions">
        <button type="submit" className="button button--primary" aria-disabled={busy}>
          {codeStep ? 'Verify code' : 'Request code'}
        </button>
        {challenge && email && (
          <button type="button" className="button button--secondary" onClick={requestCode}>
            Request new code
          </button>
        )}
        <button type="button" className="button button--secondary" onClick={cancel}>
          Cancel sign-in
        </button>
      </div>
    </form>
  )
}
