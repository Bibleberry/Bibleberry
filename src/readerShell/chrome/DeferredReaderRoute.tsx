import { lazy, type ComponentType } from 'react'

export function ReaderRouteLoading() {
  return <p role="status" data-reader-route-loading>Opening page…</p>
}

function ReaderRouteLoadFailure() {
  return (
    <div className="r06-landing" data-reader-route-load-failure>
      <h1>Unable to open this page</h1>
      <p role="alert">The page could not load. Reload Bibleberry to try again.</p>
      <button type="button" className="button button--secondary" onClick={() => window.location.reload()}>
        Reload Bibleberry
      </button>
    </div>
  )
}

export function deferReaderRoute<Props>(load: () => Promise<ComponentType<Props>>) {
  // A failed module import can remain cached for this document. Reloading
  // retries with a fresh module graph and the browser's existing route receipt.
  return lazy(async () => {
    try {
      return { default: await load() }
    } catch {
      return { default: ReaderRouteLoadFailure }
    }
  })
}
