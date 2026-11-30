import { lazy } from 'react'

export function loadReaderShell() {
  return lazy(() => import('./R06ReaderShell.tsx'))
}
