import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createGatewayMonthProvider } from '../../../src/cms/reader/monthProvider.ts'
import { createGatewayCatalogProvider } from '../../../src/cms/reader/releasedCatalogProvider.ts'
import { TodayHost } from '../../../src/readerShell/today/TodayHost.tsx'
import type { OpenChallengeIntent } from '../../../src/readerShell/today/primaryActionModel.ts'

const params = new URLSearchParams(location.search)
const bootstrapYearMonth = params.get('bootstrap') ?? '2026-11'

function gatewayFetch(provider: string, ignoreAbort = false): typeof fetch {
  return (url, options) => {
    const headers = new Headers(options?.headers)
    headers.set('X-Test-Provider', provider)
    return fetch(url, { ...options, headers, signal: ignoreAbort ? undefined : options?.signal })
  }
}

const originalMonth = createGatewayMonthProvider({ baseUrl: '', fetchImpl: gatewayFetch('original', true) })
const newMonth = createGatewayMonthProvider({ baseUrl: '', fetchImpl: gatewayFetch('replacement') })
const originalCatalog = createGatewayCatalogProvider({ baseUrl: '', fetchImpl: gatewayFetch('original', true) })
const newCatalog = createGatewayCatalogProvider({ baseUrl: '', fetchImpl: gatewayFetch('replacement') })

export function Harness() {
  const [monthProvider, setMonthProvider] = useState(originalMonth)
  const [catalogProvider, setCatalogProvider] = useState(originalCatalog)
  const [isToday, setIsToday] = useState(true)
  const [opened, setOpened] = useState<OpenChallengeIntent | null>(null)

  return (
    <>
      <button onClick={() => setIsToday(active => !active)}>{isToday ? 'Leave Today' : 'Return to Today'}</button>
      <button onClick={() => setMonthProvider(newMonth)}>Replace month provider</button>
      <button onClick={() => setCatalogProvider(newCatalog)}>Replace catalogue provider</button>
      {isToday && (
        <TodayHost
          bootstrapYearMonth={bootstrapYearMonth}
          timeZone="America/New_York"
          monthProvider={monthProvider}
          catalogProvider={catalogProvider}
          onOpenChallenge={setOpened}
          onOpenMonth={() => {}}
        />
      )}
      <output data-testid="opened-challenge">{opened && JSON.stringify(opened)}</output>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Harness />)
