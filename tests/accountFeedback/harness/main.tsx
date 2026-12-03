import { createRoot } from 'react-dom/client'
import { MergeFeedback } from '../../../src/accountFeedback/MergeFeedback.tsx'
import {
  createMergeFeedbackModel,
  type MergeAcknowledgements,
} from '../../../src/accountFeedback/mergeFeedbackModel.ts'
import { parseLocalCalendarDate } from '../../../src/participation/identity.ts'
import { accountA, makeController, makeGuest } from '../fixtures.ts'

const params = new URLSearchParams(window.location.search)
const scenario = params.get('scenario')
const setup = makeController({
  guest: makeGuest({ withShelf: true, malformed: scenario === 'partial' }),
  shelf: scenario === 'conflict' ? 'conflict' : 'same',
})
const { controller, getEvidence, failCommit } = setup
if (scenario === 'failure') failCommit(true)
if (scenario === 'unverified') {
  setup.modifyCommit(result => result.status === 'committed'
    ? { ...result, receipt: { ...result.receipt, idempotencyKey: 'mismatched-synthetic-receipt' } }
    : result)
}

if (scenario === 'differentEarnedDate') {
  setup.modifyCommit(result => {
    if (result.status !== 'committed') return result
    const { committedEnvelope } = result
    const earnedOn = parseLocalCalendarDate('2026-10-19')!
    const earnedAwards = Object.fromEntries(Object.entries(committedEnvelope.data.earnedAwards)
      .map(([id, award]) => [id, { ...award, earnedOn }]))
    return { ...result, committedEnvelope: {
      ...committedEnvelope,
      data: { ...committedEnvelope.data, earnedAwards },
    } }
  })
}

const key = (receipt: Parameters<MergeAcknowledgements['claim']>[0]) =>
  `synthetic-439:${receipt.accountId}:${receipt.durableRevision}`
let verification = Promise.withResolvers<void>()
window.addEventListener('release-synthetic-verification', () => verification.resolve())

const acknowledgements: MergeAcknowledgements = {
  async isAcknowledged(receipt) {
    if (params.has('holdVerification')) {
      await verification.promise
      verification = Promise.withResolvers<void>()
    }
    return localStorage.getItem(key(receipt)) === 'shown'
  },
  async claim(receipt, signal) {
    signal.throwIfAborted()
    if (localStorage.getItem(key(receipt))) return false
    localStorage.setItem(key(receipt), 'shown')
    return true
  },
}

const model = createMergeFeedbackModel({
  controller,
  acknowledgements,
  getEvidence,
  getRetryKey: accountId => accountId === accountA ? 'synthetic-attempt' : undefined,
})

createRoot(document.getElementById('root')!).render(
  <main>
    <h1>Synthetic account transfer</h1>
    <nav aria-label="Reader">
      <a href="#today">Today</a>{' '}
      <a href="#library">Library</a>{' '}
      <a href="#collections">Collections</a>{' '}
      <a href="#settings">Settings</a>
    </nav>
    <p>
      <button type="button" onClick={() => {
        const action = controller.signIn({ method: 'google' })
        if (scenario === 'failure') void action.then(() => failCommit(false))
      }}>Sign in with synthetic account</button>{' '}
      <button type="button" onClick={() => { void controller.signOut() }}>Sign out</button>{' '}
      <button type="button" onClick={() => { void controller.retrySync() }}>Replay receipt</button>
    </p>
    <MergeFeedback model={model} />
    <p><a href="#continue">Continue reading</a></p>
  </main>,
)
