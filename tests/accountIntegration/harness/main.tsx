import { createRoot } from 'react-dom/client'
import { createLocalSupabaseMergeAcknowledgements } from '../../../src/accountFeedback/supabaseMergeAcknowledgements.ts'
import { LocalAccountReader } from '../../../src/accountIntegration/LocalAccountReader.tsx'
import { createLocalAccountIntegration } from '../../../src/accountIntegration/localAccountIntegration.ts'
import { defaultGuestShelfStore } from '../../../src/shelfPersistence/defaultGuestShelfStore.ts'
import { testAcknowledgements } from './acknowledgements.ts'
import { createControlledSessionInputs } from './sessionInputs.ts'
import { createHeldResponse } from './heldResponse.ts'
import '../../../src/index.css'

declare const TIMBER_API_ORIGIN: string
declare const TIMBER_PUBLISHABLE_KEY: string

const mode = window.timberTransferEnabled ? 'transfer' : 'readback'
const atlas = window.atlasMode
const controlled = atlas === 'controlled' ? createControlledSessionInputs() : undefined
const heldResponse = controlled ? createHeldResponse() : undefined
const integration = createLocalAccountIntegration({
  apiOrigin: TIMBER_API_ORIGIN,
  publishableKey: TIMBER_PUBLISHABLE_KEY,
  mode,
  acknowledgementFixture: atlas ? undefined : testAcknowledgements,
  sessionInputs: controlled?.inputs,
  fetch: heldResponse?.request,
})

const root = createRoot(document.getElementById('root')!)
root.render(<LocalAccountReader integration={integration} />)
window.addEventListener('pagehide', event => {
  if (!event.persisted) integration.dispose()
})

// This dedicated test entry is excluded from the normal bundle. Keep the browser bridge free of
// credentials and account identifiers, including in assertion results.
function receiptSummary() {
  const state = integration.controller.getState()
  if (state.status !== 'authenticated') return null
  const outcome = state.lastSyncOutcome
  const receipt = outcome?.receipt
  return outcome && receipt ? {
    status: outcome.status,
    mode: outcome.mode,
    revision: receipt.durableRevision,
    unresolved: receipt.unresolvedCount,
    guestCleared: outcome.guestCleared,
    receiptMatches: receipt.accountId === state.session.accountId &&
      receipt.durableRevision === outcome.committedRevision &&
      outcome.reconciliation?.ok === true &&
      receipt.idempotencyKey === outcome.reconciliation.idempotencyKey &&
      receipt.committedGuestFingerprint === outcome.reconciliation.guestPayloadFingerprint,
  } : null
}

const timberTest = {
  lifecycle: controlled?.control,
  heldResponse: heldResponse?.control,
  status: () => integration.controller.getState().status,
  msUntilExpiry() {
    const state = integration.controller.getState()
    if (state.status === 'authenticated' && state.session.expiresAt !== undefined) {
      return state.session.expiresAt - (controlled?.inputs.clock.now() ?? Date.now())
    }
  },
  dispose: () => integration.dispose(),
  async probeAcknowledgement(revision: number, claim = false) {
    if (!atlas || mode !== 'readback') throw new Error('Expected independent Atlas readback mode.')
    const getSession = () => {
      const state = integration.controller.getState()
      if (state.status === 'authenticated') return state.session
    }
    const session = getSession()
    if (!session) return 'unavailable'
    // Independent signed-in client proof of the same durable receipt. The bridge
    // returns only RPC disposition and cannot supply another account's identity.
    const backing = createLocalSupabaseMergeAcknowledgements({
      url: TIMBER_API_ORIGIN, apiKey: TIMBER_PUBLISHABLE_KEY, getSession,
    })
    try {
      return await backing[claim ? 'claim' : 'isAcknowledged'](
        { accountId: session.accountId, durableRevision: revision }, new AbortController().signal,
      )
    } catch {
      return 'rejected'
    }
  },
  receiptSummary,
  async selectShelfFixture(yearMonth: string) {
    await defaultGuestShelfStore.whenReady()
    return (await defaultGuestShelfStore.select({
      yearMonth, referenceCurrentYearMonth: '2026-11', admittedOn: '2026-11-15', updatedOn: '2026-11-15',
    })).ok
  },
  async retryOriginal() {
    const state = integration.controller.getState()
    if (state.status !== 'authenticated' || !state.lastSyncOutcome?.receipt) return
    await integration.controller.retrySync({ idempotencyKey: state.lastSyncOutcome.receipt.idempotencyKey })
  },
  async readback(challengeId: string, scriptureKey: string) {
    const read = await integration.readAccount()
    if (read?.status !== 'found') return { status: read?.status }
    const { data, revision } = read.envelope
    return {
      status: read.status,
      revision,
      completed: data.completedChallenges[challengeId]?.completedOn,
      scripture: data.savedScriptures.find(record => record.key === scriptureKey)?.savedOn,
      shelf: data.shelf?.months.map(month => month.yearMonth),
      earnedCards: Object.keys(data.earnedAwards).length,
    }
  },
  async claimFixture(accountId: string, durableRevision: number) {
    return testAcknowledgements.claim({ accountId, durableRevision }, new AbortController().signal)
  },
}

declare global {
  interface Window {
    timberTest: typeof timberTest
    timberTransferEnabled?: boolean
    atlasMode?: 'browser' | 'controlled'
  }
}
window.timberTest = timberTest
