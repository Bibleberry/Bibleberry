import { DEFAULT_SANITY_API_VERSION, buildSanityQueryUrl } from '../gateway/query.ts'
import type { GatewayFetch } from '../gateway/types.ts'
import { TRUSTED_SANITY_DATASETS, type TrustedSanityDataset } from './types.ts'

const PROJECT_ID = /^[a-z0-9]{4,32}$/
const SANITY_REVISION = /^[A-Za-z0-9_-]{1,64}$/

export interface PublishedSanityReaderConfig {
  readonly projectId: string
  readonly dataset: string
  /** Server-held credential used only for published Sanity reads. */
  readonly readToken: string
  readonly fetchImpl: GatewayFetch
  readonly apiVersion?: string
}

type PublishedDocumentResult =
  | { readonly status: 'found'; readonly document: unknown; readonly revision: string }
  | { readonly status: 'notFound' | 'unavailable' }

export function createPublishedSanityReader(config: PublishedSanityReaderConfig) {
  if (!PROJECT_ID.test(config.projectId)) {
    throw new Error('Invalid trusted Sanity project configuration')
  }
  if (!(TRUSTED_SANITY_DATASETS as readonly string[]).includes(config.dataset)) {
    throw new Error('Trusted Sanity dataset must be an approved dataset')
  }
  if (typeof config.readToken !== 'string' || config.readToken.trim().length === 0) {
    throw new Error('Trusted Sanity read credential is not configured')
  }
  const dataset = config.dataset as TrustedSanityDataset
  const token = config.readToken.trim()

  return {
    dataset,
    async read(query: string, params: Record<string, string>, signal?: AbortSignal): Promise<PublishedDocumentResult> {
      const url = buildSanityQueryUrl(
        config.projectId, dataset, config.apiVersion ?? DEFAULT_SANITY_API_VERSION, query, params,
      )
      try {
        const response = await config.fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
          cache: 'no-store',
          ...(signal ? { signal } : {}),
        })
        if (!response.ok) return { status: 'unavailable' }
        const payload: unknown = await response.json()
        if (typeof payload !== 'object' || payload === null || !('result' in payload)) {
          return { status: 'unavailable' }
        }
        const { result } = payload
        if (result === null || result === undefined) return { status: 'notFound' }
        if (typeof result !== 'object' || Array.isArray(result)) return { status: 'unavailable' }
        const revision = (result as { _rev?: unknown })._rev
        if (typeof revision !== 'string' || !SANITY_REVISION.test(revision)) {
          return { status: 'unavailable' }
        }
        return { status: 'found', document: result, revision }
      } catch {
        return { status: 'unavailable' }
      }
    },
  }
}
