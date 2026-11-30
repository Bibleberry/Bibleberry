import { Capacitor } from '@capacitor/core'
import type { ExternalDeepLinkSourceAdapter } from '../deepLinkIngress/types.ts'

interface CapacitorUrlEvent {
  readonly url: string
}

interface CapacitorUrlListenerHandle {
  remove(): Promise<void> | void
}

interface CapacitorAppUrlPlugin {
  getLaunchUrl(): Promise<CapacitorUrlEvent | undefined>
  addListener(
    event: 'appUrlOpen',
    listener: (event: CapacitorUrlEvent) => void,
  ): Promise<CapacitorUrlListenerHandle>
}

interface CapacitorUrlSourceOptions {
  readonly isNativePlatform?: () => boolean
  // Load the module rather than resolving the Capacitor proxy as a Promise value.
  readonly loadAppPluginModule?: () => Promise<{ readonly App: CapacitorAppUrlPlugin }>
}

function readUrl(event: CapacitorUrlEvent | undefined): string | null {
  return typeof event?.url === 'string' && event.url.length > 0 ? event.url : null
}

/**
 * One source per application launch. The ingress controller subscribes before
 * reading the startup URL, then owns authorization, deduplication and request ordering.
 */
export function createCapacitorUrlSource(
  options: CapacitorUrlSourceOptions = {},
): ExternalDeepLinkSourceAdapter {
  try {
    if (!(options.isNativePlatform ?? (() => Capacitor.isNativePlatform()))()) return {}
  } catch {
    return {}
  }

  const loadModule = options.loadAppPluginModule ?? (() => import('@capacitor/app'))
  let startupRead = false
  let subscription: { stop(): void; initialUrl: Promise<string | null> } | undefined

  return {
    async getInitialUrl() {
      const current = subscription
      if (!current || startupRead) return null
      const url = await current.initialUrl
      if (subscription !== current || startupRead) return null
      startupRead = true
      return url
    },
    subscribeUrlOpen(listener) {
      subscription?.stop()
      const lifetime = new AbortController()
      const { signal } = lifetime
      const cancelled = new Promise<null>(resolve => {
        signal.addEventListener('abort', () => resolve(null), { once: true })
      })

      const initialize = async () => {
        const { App } = await loadModule()
        if (signal.aborted) return null

        // The listener can fire before its handle arrives. Forward events immediately
        // so a newer URL also supersedes a launch snapshot that is still pending.
        const onUrlOpen = (event: CapacitorUrlEvent) => {
          if (signal.aborted) return
          const url = readUrl(event)
          if (url !== null) listener(url)
        }

        const register = async () => {
          const handle = await App.addListener('appUrlOpen', onUrlOpen)
          const remove = () => {
            void Promise.resolve().then(() => handle.remove()).catch(() => {})
          }
          if (signal.aborted) remove()
          else signal.addEventListener('abort', remove, { once: true })
        }
        void register().catch(() => {
          // Cold retrieval remains available if native registration fails.
        })

        if (startupRead) return null
        return readUrl(await App.getLaunchUrl())
      }

      const current = {
        initialUrl: Promise.race([initialize().catch(() => null), cancelled]),
        stop() {
          lifetime.abort()
          if (subscription === current) subscription = undefined
        },
      }
      subscription = current
      return current.stop
    },
  }
}
