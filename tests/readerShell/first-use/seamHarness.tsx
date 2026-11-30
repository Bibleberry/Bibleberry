import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { SeamHarnessRoot } from './SeamHarnessApp.tsx'
import '../../../src/index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SeamHarnessRoot />
  </StrictMode>,
)
