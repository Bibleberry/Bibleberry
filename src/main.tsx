import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './native/lifecycleService.ts'
import './index.css'
import App from './App.tsx'
import { loadReaderShell } from './readerShell/loadReaderShell.ts'

const R06ReaderShell = import.meta.env.VITE_ENABLE_R06_SHELL === 'true'
  ? loadReaderShell()
  : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {R06ReaderShell ? (
        <Suspense fallback={<p role="status">Opening Bibleberry…</p>}>
          <R06ReaderShell />
        </Suspense>
      ) : <App />}
    </BrowserRouter>
  </StrictMode>,
)
