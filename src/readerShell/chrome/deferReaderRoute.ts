import { lazy, type ComponentType } from 'react'
import { ReaderRouteLoadFailure } from './ReaderRouteLoading.tsx'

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
