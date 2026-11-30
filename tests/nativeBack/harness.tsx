import type { BackButtonListener } from '@capacitor/app'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createCapacitorBackSource } from '../../src/native/capacitorBackSource.ts'
import { createCapacitorUrlSource } from '../../src/native/capacitorUrlSource.ts'
import R06ReaderShell from '../../src/readerShell/R06ReaderShell.tsx'
import type { ReaderBackNavigation } from '../../src/readerShell/chrome/useReaderNavigation.ts'
import { connectNativeBackHarness } from './harnessBridge.ts'
import '../../src/index.css'

declare global {
  interface Window {
    amberBack?: {
      platform?: string
      launchUrl?: string
      deferLaunch?: boolean
      releaseLaunch?: () => void
      emitBack?: BackButtonListener
      emitUrl?: (url: string) => void
      registrations?: number
      deferBack?: boolean
      releaseBack?: () => void
      deferRepair?: boolean
      releaseRepair?: () => void
      traversals?: number
    }
  }
}

const controls = (window.amberBack ??= {})
controls.traversals = 0
controls.registrations = 0
const browserBack = history.back.bind(history)
const browserGo = history.go.bind(history)
history.back = () => {
  controls.traversals = (controls.traversals ?? 0) + 1
  if (!controls.deferBack) {
    browserBack()
    return
  }
  controls.releaseBack = () => {
    delete controls.releaseBack
    controls.deferBack = false
    browserBack()
  }
}
history.go = delta => {
  if (!controls.deferRepair || !delta || delta < 0) {
    browserGo(delta)
    return
  }
  controls.releaseRepair = () => {
    delete controls.releaseRepair
    controls.deferRepair = false
    browserGo(delta)
  }
}

const backSource = createCapacitorBackSource({
  getPlatform: () => controls.platform ?? 'android',
  loadAppPluginModule: async () => ({
    App: {
      async addListener(_event, listener) {
        controls.registrations = (controls.registrations ?? 0) + 1
        controls.emitBack = listener
        return { remove() { if (controls.emitBack === listener) delete controls.emitBack } }
      },
    },
  }),
})

const urlSource = createCapacitorUrlSource({
  isNativePlatform: () => true,
  loadAppPluginModule: async () => ({
    App: {
      async getLaunchUrl() {
        if (controls.deferLaunch) {
          await new Promise<void>(resolve => { controls.releaseLaunch = resolve })
        }
        return controls.launchUrl ? { url: controls.launchUrl } : undefined
      },
      async addListener(_event, listener) {
        const emit = (url: string) => listener({ url })
        controls.emitUrl = emit
        return { remove() { if (controls.emitUrl === emit) delete controls.emitUrl } }
      },
    },
  }),
})

const connectBackNavigation = (navigation: ReaderBackNavigation) => connectNativeBackHarness(backSource, navigation)

export function Harness() {
  return (
    <R06ReaderShell
      externalIngressSource={urlSource}
      externalIngressPolicy={{ allowedHttpsHosts: ['reader.example.test'] }}
      connectBackNavigation={connectBackNavigation}
    />
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Harness /></StrictMode>)
