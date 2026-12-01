import type { LocalSessionInputs } from '../../../src/accountIntegration/browserSessionInputs.ts'
import type { AppLifecycleListener } from '../../../src/native/lifecycleAdapter.ts'

export function createControlledSessionInputs() {
  let now = Date.now()
  let monotonic = 0
  let online = true
  let lifecycleListener: AppLifecycleListener | undefined
  let connectivityListener: ((online: boolean) => void) | undefined
  const timers = new Map<() => void, number>()
  const inputs: LocalSessionInputs = {
    lifecycle: {
      subscribe(listener) {
        lifecycleListener = listener
        listener('coldStart')
        return () => { lifecycleListener = undefined }
      },
    },
    connectivity: {
      isOnline: () => online,
      subscribe(listener) {
        connectivityListener = listener
        return () => { connectivityListener = undefined }
      },
    },
    clock: {
      now: () => now,
      monotonicNow: () => monotonic,
    },
    schedule(delay, callback) {
      timers.set(callback, monotonic + delay)
      return () => { timers.delete(callback) }
    },
  }
  return {
    inputs,
    control: {
      advance(ms: number) {
        now += ms
        monotonic += ms
        for (const [callback, due] of timers) {
          if (due > monotonic) continue
          timers.delete(callback)
          callback()
        }
      },
      background: () => lifecycleListener?.('background'),
      foreground: () => lifecycleListener?.('foreground'),
      setOnline(value: boolean) {
        online = value
        connectivityListener?.(value)
      },
      pendingTimers: () => timers.size,
    },
  }
}
