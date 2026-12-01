/** Delay one completed request even if the originating consumer cancels afterwards. */
export function createHeldResponse() {
  let waiting: { path: string; claimOnly: boolean; promise: Promise<void>; release: () => void } | undefined
  let arrived = false
  const request: typeof fetch = async (input, init) => {
    const response = await fetch(input, init)
    const url = new URL(input instanceof Request ? input.url : input)
    if (waiting?.path === url.pathname && (!waiting.claimOnly ||
        (typeof init?.body === 'string' && JSON.parse(init.body).p_claim === true))) {
      arrived = true
      await waiting.promise
    }
    return response
  }
  return {
    request,
    control: {
      hold(path: string, claimOnly = false) {
        let release!: () => void
        const promise = new Promise<void>(resolve => { release = resolve })
        waiting = { path, claimOnly, promise, release }
        arrived = false
      },
      arrived: () => arrived,
      release() {
        waiting?.release()
        waiting = undefined
      },
    },
  }
}
