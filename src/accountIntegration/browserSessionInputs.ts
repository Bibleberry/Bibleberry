import type { SessionLifecycleCoordinatorOptions } from '../accountAuth/sessionLifecycleCoordinator.ts'

export type LocalSessionInputs = Omit<SessionLifecycleCoordinatorOptions, 'controller'>

export function createBrowserSessionInputs(): LocalSessionInputs {
  return {
    lifecycle: {
      subscribe(listener) {
        const visibilityChanged = () => listener(document.hidden ? 'background' : 'foreground')
        const hide = () => listener('background')
        // pageshow is also fired on back/forward cache restoration.
        window.addEventListener('pageshow', visibilityChanged)
        window.addEventListener('pagehide', hide)
        document.addEventListener('visibilitychange', visibilityChanged)
        listener(document.hidden ? 'background' : 'coldStart')
        return () => {
          window.removeEventListener('pageshow', visibilityChanged)
          window.removeEventListener('pagehide', hide)
          document.removeEventListener('visibilitychange', visibilityChanged)
        }
      },
    },
    connectivity: {
      isOnline: () => navigator.onLine,
      subscribe(listener) {
        const changed = () => listener(navigator.onLine)
        window.addEventListener('online', changed)
        window.addEventListener('offline', changed)
        return () => {
          window.removeEventListener('online', changed)
          window.removeEventListener('offline', changed)
        }
      },
    },
    clock: {
      now: () => Date.now(),
      monotonicNow: () => performance.now(),
    },
    schedule(delayMs, callback) {
      const timer = window.setTimeout(callback, delayMs)
      return () => window.clearTimeout(timer)
    },
  }
}
