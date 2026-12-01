import { createRoot } from 'react-dom/client'
import { AccountRecoveryView } from '../../../src/accountRecovery/AccountRecoveryView.tsx'
import { createAccountRecoveryReader } from '../../../src/accountRecovery/reader.ts'
import { SupabasePostgrestTransport } from '../../../src/accountSync/supabasePostgrestTransport.ts'
import { accountA, accountB, accountC, catalog, verifiedSession } from '../fixtures.ts'
import '../../../src/index.css'
import '../../../src/App.css'

const requests: Array<{
  path: string
  method?: string
  body?: BodyInit | null
  signal?: AbortSignal | null
  bearer: string | null
  resolve(response: Response): void
}> = []

// Exercise the existing read adapter with a programmable fetch double. Ignoring abort here
// deliberately lets a response arrive at the recovery reader after its authority is gone.
const transport = new SupabasePostgrestTransport({
  url: window.location.origin,
  apiKey: 'fixture-publishable-key',
  fetch: (input, init) => new Promise(resolve => {
    requests.push({
      path: new URL(String(input)).pathname,
      method: init?.method,
      body: init?.body,
      signal: init?.signal,
      bearer: new Headers(init?.headers).get('Authorization'),
      resolve,
    })
  }),
})
const reader = createAccountRecoveryReader(transport, catalog)
const accounts = { A: accountA, B: accountB, C: accountC }

function install(account: keyof typeof accounts, verification = 'serverVerified', shortExpiry = false) {
  const session = verifiedSession(accounts[account], shortExpiry ? Date.now() + 2_500 : undefined)
  reader.setAuthority({
    installation: {},
    session: { ...session, token: `synthetic-recovery-account-${account}`,
      verificationSource: verification as typeof session.verificationSource },
  })
}

const recoveryFixtures = {
  requestInfo: () => requests.map(({ path, method, body, signal, bearer }) =>
    ({ path, method, body, aborted: signal?.aborted, bearer })),
  respond: (index: number, body: unknown, status = 200) => {
    requests[index].resolve(new Response(JSON.stringify(body), { status }))
  },
  install,
  signOut: () => reader.setAuthority(null),
}

declare global {
  interface Window {
    readonly recoveryFixtures: typeof recoveryFixtures
  }
}
Object.defineProperty(window, 'recoveryFixtures', { value: recoveryFixtures })

window.addEventListener('pagehide', () => reader.dispose(), { once: true })
createRoot(document.getElementById('root')!).render(
  <>
    <nav aria-label="Fixture session">
      <button type="button" onClick={() => install('A')}>Verify account A</button>
      <button type="button" onClick={() => install('B')}>Verify account B</button>
      <button type="button" onClick={recoveryFixtures.signOut}>Sign out fixture</button>
    </nav>
    <AccountRecoveryView reader={reader} />
  </>,
)
