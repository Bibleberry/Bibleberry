import type { BackButtonListener } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import type { NativeBackEventSource } from './backAdapter.ts'

interface CapacitorBackHandle {
  remove(): Promise<void> | void
}

interface CapacitorBackPlugin {
  addListener(event: 'backButton', listener: BackButtonListener): Promise<CapacitorBackHandle>
}

interface CapacitorBackSourceOptions {
  readonly getPlatform?: () => string
  readonly loadAppPluginModule?: () => Promise<{ readonly App: CapacitorBackPlugin }>
}

export function createCapacitorBackSource(options: CapacitorBackSourceOptions = {}): NativeBackEventSource {
  const getPlatform = options.getPlatform ?? (() => Capacitor.getPlatform())
  // Resolve the module, since the Capacitor App proxy itself is not a safe Promise value.
  const loadModule = options.loadAppPluginModule ?? (() => import('@capacitor/app'))
  let stopCurrent: (() => void) | undefined

  return {
    subscribe(listener) {
      try {
        if (getPlatform() !== 'android') return () => {}
      } catch {
        return () => {}
      }

      stopCurrent?.()
      let active = true
      let handle: CapacitorBackHandle | undefined

      const removeHandle = () => {
        const removal = handle
        handle = undefined
        if (removal) void Promise.resolve().then(() => removal.remove()).catch(() => {})
      }
      const stop = () => {
        if (!active) return
        active = false
        if (stopCurrent === stop) stopCurrent = undefined
        removeHandle()
      }
      stopCurrent = stop

      const register = async () => {
        const { App } = await loadModule()
        if (!active) return
        handle = await App.addListener('backButton', () => {
          // canGoBack is WebView history, not proof of an R06 predecessor.
          if (active) listener()
        })
        if (!active) removeHandle()
      }
      void register().catch(stop)
      return stop
    },
  }
}
