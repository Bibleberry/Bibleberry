export function ReaderRouteLoading() {
  return <p role="status" data-reader-route-loading>Opening page…</p>
}

export function ReaderRouteLoadFailure() {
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
