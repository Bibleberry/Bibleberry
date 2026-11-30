import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { createCapacitorUrlSource } from '../../../src/native/capacitorUrlSource.ts'
import R06ReaderShell from '../../../src/readerShell/R06ReaderShell.tsx'
import '../../../src/index.css'

type UrlEvent = { url: string }

declare global {
  interface Window {
    nativeUrlTest?: {
      launchUrl?: string
      deferLaunch?: boolean
      resolveLaunch?: () => void
      emit?: (url: string) => void
    }
  }
}

const controls = (window.nativeUrlTest ??= {})
const source = createCapacitorUrlSource({
  isNativePlatform: () => true,
  loadAppPluginModule: async () => ({
    App: {
      async getLaunchUrl() {
        if (controls.deferLaunch) {
          await new Promise<void>(resolve => {
            controls.resolveLaunch = resolve
          })
        }
        return controls.launchUrl === undefined ? undefined : { url: controls.launchUrl }
      },
      async addListener(_event, listener: (event: UrlEvent) => void) {
        const emit = (url: string) => listener({ url })
        controls.emit = emit
        return {
          remove() {
            if (controls.emit === emit) delete controls.emit
          },
        }
      },
    },
  }),
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <R06ReaderShell
        externalIngressSource={source}
        externalIngressPolicy={{ allowedHttpsHosts: ['reader.example.test'] }}
      />
    </BrowserRouter>
  </StrictMode>,
)
