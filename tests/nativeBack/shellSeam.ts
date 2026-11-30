import type { Plugin } from 'vite'

const hookPath = '/src/readerShell/chrome/useReaderNavigation.ts'
const hookReturn = '\n  return {\n    ...view,\n'

/**
 * Observe the real hook in this Vite harness only. Ref reads are synchronous so
 * the probe sees a traversal or warm ingress before React publishes a new view.
 */
export function nativeBackHarnessSeam(): Plugin {
  return {
    name: 'r06-native-back-test-seam',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (request.url === '/') request.url = '/tests/nativeBack/index.html'
        next()
      })
    },
    transform(code, id) {
      if (!id.endsWith(hookPath)) return
      if (code.split(hookReturn).length !== 2) {
        throw new Error('R06 navigation observer needs to be updated for the current hook')
      }
      const observer = `
  useLayoutEffect(() => registerNativeBackHarness({
    read: () => ({
      navigation: current.current,
      busy: view.pending || Boolean(pending.current) || warmIngressInFlightRef.current ||
        awaitingBack.current || view.revision !== revision.current,
    }),
    dispatch: action => dispatch(action, view.revision),
  }), [view, dispatch])
`
      return {
        code: 'import { registerNativeBackHarness } from "/tests/nativeBack/harnessBridge.ts"\n' +
          code.replace(hookReturn, observer + hookReturn),
        map: null,
      }
    },
  }
}
