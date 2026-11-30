import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MergeFeedback } from '../accountFeedback/MergeFeedback.tsx'
import { EmailCodeSignIn } from '../accountSignIn/EmailCodeSignIn.tsx'
import R06ReaderShell from '../readerShell/R06ReaderShell.tsx'
import type { LocalAccountIntegration } from './localAccountIntegration.ts'
import './localAccountReader.css'

export function LocalAccountReader({ integration }: { integration: LocalAccountIntegration }) {
  const { controller, feedback } = integration
  const subscribe = useCallback((notify: () => void) => controller.subscribe(notify), [controller])
  const getState = useCallback(() => controller.getState(), [controller])
  const state = useSyncExternalStore(subscribe, getState, getState)
  const signedIn = state.status === 'authenticated'
  const signedInStatus = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    if (open && signedIn) signedInStatus.current?.focus()
  }, [open, signedIn])

  return <div className="local-account-reader">
    <section className="local-account-panel" aria-label="Local account proof">
      <button type="button" aria-expanded={open} aria-controls="local-account-tools" onClick={() => setOpen(!open)}>
        Local account proof
      </button>
      <div hidden={!open} id="local-account-tools">
        <p>The reader uses this browser’s guest data. Account readback runs separately.</p>
        {signedIn || state.status === 'signingOut'
          ? <p role="status" ref={signedInStatus} tabIndex={-1}>{signedIn ? 'Signed in.' : 'Signing out…'}</p>
          : <EmailCodeSignIn controller={controller} />}
        <MergeFeedback model={feedback} />
        {signedIn && <button type="button" onClick={() => void controller.signOut()}>Sign out</button>}
      </div>
    </section>
    <R06ReaderShell />
  </div>
}
