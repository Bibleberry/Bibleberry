import { areChallengeOriginsEqual } from '../cms/reader/challengeOrigin.ts'
import {
  applyNavigationAction,
  NAVIGATION_SESSION_VERSION,
  type BrowserAddress,
  type BrowserNavigation,
} from '../readerShell/navigation/navigationBrowser.ts'
import { activeRoute, sessionChallengeReturn } from '../readerShell/navigation/navigationModel.ts'

export interface NativeBackEventSource {
  subscribe(listener: () => void): () => void
}

export type R06NestedBackAction = { readonly type: 'pop' | 'closeNews' }

export interface R06BackFrame {
  readonly navigation: BrowserNavigation
  readonly address: BrowserAddress
  /** Includes startup, warm ingress, traversal and unpublished navigation revisions. */
  readonly busy: boolean
  /** The active surface owns its existing action. Null means it has no safe dismissal. */
  readonly overlay?: { readonly dismiss: (() => void) | null }
  readonly exitChallenge?: () => void
  readonly closeGuidance?: () => void
}

export type R06BackDecision =
  | { readonly kind: 'dismiss' | 'exitChallenge' | 'closeGuidance'; readonly run: () => void }
  | { readonly kind: 'nestedBack'; readonly action: R06NestedBackAction }
  | { readonly kind: 'noAction' }

const noAction = { kind: 'noAction' } as const

function isCurrentEntry({ navigation, address }: R06BackFrame): boolean {
  const { currentId, entries, sessionId } = navigation
  if (currentId === null || entries[currentId]?.hash !== address.hash) return false
  const state = address.historyState
  if (typeof state !== 'object' || state === null || !('r06Navigation' in state)) return false
  const receipt = state.r06Navigation
  return typeof receipt === 'object' && receipt !== null &&
    'version' in receipt && receipt.version === NAVIGATION_SESSION_VERSION &&
    'sessionId' in receipt && receipt.sessionId === sessionId &&
    'navId' in receipt && receipt.navId === currentId
}

export function decideR06NativeBack(frame: R06BackFrame): R06BackDecision {
  if (frame.busy || !isCurrentEntry(frame)) return noAction

  const { navigation, overlay, exitChallenge, closeGuidance } = frame
  if (overlay) return overlay.dismiss ? { kind: 'dismiss', run: overlay.dismiss } : noAction

  const { state } = navigation
  if (state.problem) return noAction

  const { focused } = state
  if (focused?.kind === 'challenge') {
    const trusted = sessionChallengeReturn(state)
    return exitChallenge && focused.entry === 'inSession' && trusted.entry === 'inSession' &&
      areChallengeOriginsEqual(focused.origin, trusted.origin)
      ? { kind: 'exitChallenge', run: exitChallenge }
      : noAction
  }
  if (focused) {
    // The first-use actions have profile semantics. Only use an explicit replay close.
    return state.activeTab === 'settings' && (focused.kind === 'intro' || focused.kind === 'tutorial') && closeGuidance
      ? { kind: 'closeGuidance', run: closeGuidance }
      : noAction
  }

  const route = activeRoute(state)
  if (route.kind === 'landing') return noAction
  const action: R06NestedBackAction = { type: route.kind === 'news' ? 'closeNews' : 'pop' }
  // Require the existing controller to recognize the predecessor as the intended
  // in-session return. Its replace fallback is outside the native Back policy.
  return applyNavigationAction(navigation, action).history.type === 'back'
    ? { kind: 'nestedBack', action }
    : noAction
}

interface R06BackHost {
  readFrame(): R06BackFrame | undefined
  /** Dispatch through the current, revision-guarded R06 navigation owner. */
  dispatch(action: R06NestedBackAction): void
}

export function attachR06NativeBack(source: NativeBackEventSource, host: R06BackHost): () => void {
  let active = true
  let handling = false
  const unsubscribe = source.subscribe(() => {
    if (!active || handling) return
    // Capacitor provides no press ID. Coalesce same-turn deliveries and read
    // live state after synchronous ingress has had a chance to claim the turn.
    handling = true
    queueMicrotask(() => {
      try {
        if (!active) return
        const frame = host.readFrame()
        if (!frame) return
        const decision = decideR06NativeBack(frame)
        if (decision.kind === 'nestedBack') host.dispatch(decision.action)
        else if (decision.kind !== 'noAction') decision.run()
      } finally {
        handling = false
      }
    })
  })

  return () => {
    if (!active) return
    active = false
    unsubscribe()
  }
}
