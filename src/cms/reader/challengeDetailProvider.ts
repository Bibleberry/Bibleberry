import type { ChallengeMappingFailure } from '../sanity/mapChallenge.ts'
import type { CmsChallenge } from '../sanity/types.ts'
import {
  defaultPublishedCatalogProvider,
  type ChallengeCatalogProvider,
} from './catalogProvider.ts'

export type ChallengeAuthorizationSource = 'gateway' | 'catalog'

export type ChallengeDetailResult =
  | {
      readonly status: 'ready'
      readonly challenge: CmsChallenge
      readonly source: ChallengeAuthorizationSource
    }
  | {
      readonly status: 'notFound'
      readonly source?: ChallengeAuthorizationSource
    }
  | {
      readonly status: 'requestError'
      readonly message: string
      readonly source?: ChallengeAuthorizationSource
    }
  | {
      readonly status: 'validationError'
      readonly failures: readonly ChallengeMappingFailure[]
      readonly source?: ChallengeAuthorizationSource
    }

export interface ChallengeDetailProviderOptions {
  readonly signal?: AbortSignal
  readonly fetchImpl?: typeof fetch
  readonly baseUrl?: string
}

export interface ChallengeDetailProvider {
  loadChallenge(slug: string, options?: ChallengeDetailProviderOptions): Promise<ChallengeDetailResult>
}

export interface GatewayChallengeProviderConfig {
  readonly baseUrl?: string
  readonly fetchImpl?: typeof fetch
}

/**
 * Build-time feature flag determining whether the ordinary reader uses the
 * secure Cloudflare Worker gateway source instead of direct public Sanity reads.
 */
export const releaseGatewaySourceEnabled =
  typeof import.meta !== 'undefined' &&
  import.meta.env?.VITE_ENABLE_RELEASE_GATEWAY_SOURCE === 'true'

/**
 * Creates an injectable gateway-backed Challenge detail provider that requests
 * `GET /api/challenges/:slug` from an explicitly configured gateway origin or
 * a same-origin relative path.
 *
 * When gateway mode is selected, failures fail closed and never fall back to
 * direct Sanity reads.
 */
export function createGatewayChallengeProvider(
  config?: GatewayChallengeProviderConfig,
): ChallengeDetailProvider {
  const configuredBaseUrl =
    config?.baseUrl ??
    (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_RELEASE_GATEWAY_ORIGIN || import.meta.env?.VITE_GATEWAY_ORIGIN)
      ? String(import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN || import.meta.env.VITE_GATEWAY_ORIGIN)
      : '')

  return {
    async loadChallenge(slug: string, options?: ChallengeDetailProviderOptions): Promise<ChallengeDetailResult> {
      const cleanSlug = typeof slug === 'string' ? slug.trim() : ''
      if (!cleanSlug) {
        return { status: 'notFound', source: 'gateway' }
      }

      const rawBase = options?.baseUrl ?? configuredBaseUrl
      const base = rawBase.replace(/\/+$/, '')
      const url = `${base}/api/challenges/${encodeURIComponent(cleanSlug)}`
      const fetchFn = options?.fetchImpl ?? config?.fetchImpl ?? fetch
      const signal = options?.signal
      signal?.throwIfAborted()

      // Only a detail request needs the mapper. Fetch its code alongside the
      // gateway response, then keep HTTP and envelope checks ahead of mapping.
      const pendingMapper = import('../sanity/mapChallenge.ts').catch(() => undefined)

      let response: Response
      try {
        response = await fetchFn(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
          },
          signal,
        })
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err
        }
        return {
          status: 'requestError',
          message: err instanceof Error ? err.message : 'Network error loading Challenge',
        }
      }

      if (response.status === 404) {
        // Unreleased, embargoed, or nonexistent Challenge: return neutral unavailable state
        return { status: 'notFound', source: 'gateway' }
      }

      if (response.status >= 500) {
        return {
          status: 'requestError',
          message: 'Content gateway unavailable',
          source: 'gateway',
        }
      }

      if (!response.ok) {
        return {
          status: 'requestError',
          message: `Gateway returned HTTP ${response.status}`,
          source: 'gateway',
        }
      }

      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        return {
          status: 'validationError',
          failures: [
            {
              issues: [
                {
                  path: 'document',
                  message: 'Invalid JSON response from content gateway',
                },
              ],
            },
          ],
          source: 'gateway',
        }
      }

      if (
        !payload ||
        typeof payload !== 'object' ||
        !('ok' in payload) ||
        payload.ok !== true ||
        !('challenge' in payload) ||
        typeof payload.challenge !== 'object' ||
        payload.challenge === null
      ) {
        return {
          status: 'validationError',
          failures: [
            {
              issues: [
                {
                  path: 'document',
                  message: 'Malformed gateway challenge envelope',
                },
              ],
            },
          ],
          source: 'gateway',
        }
      }

      signal?.throwIfAborted()
      const mapper = await pendingMapper
      signal?.throwIfAborted()
      if (!mapper) {
        return {
          status: 'requestError',
          message: 'Unable to load Challenge validation',
          source: 'gateway',
        }
      }

      const mapping = mapper.mapPublishedChallenge(payload.challenge)

      if (!mapping.ok) {
        return {
          status: 'validationError',
          failures: [mapping.failure],
          source: 'gateway',
        }
      }

      return {
        status: 'ready',
        challenge: mapping.challenge,
        source: 'gateway',
      }
    },
  }
}

/**
 * Adapts an existing A4.1 `ChallengeCatalogProvider` into a `ChallengeDetailProvider`.
 * Preserves existing A4.1 catalog provider behavior for regression testing.
 */
export function adaptCatalogProviderToDetailProvider(
  catalogProvider: ChallengeCatalogProvider,
): ChallengeDetailProvider {
  return {
    async loadChallenge(slug: string, options?: ChallengeDetailProviderOptions): Promise<ChallengeDetailResult> {
      const cleanSlug = typeof slug === 'string' ? slug.trim() : ''
      if (!cleanSlug) {
        return { status: 'notFound', source: 'catalog' }
      }

      try {
        const catalogResult = await catalogProvider.loadCatalog({
          signal: options?.signal,
        })

        if (catalogResult.status === 'requestError') {
          return { status: 'requestError', message: catalogResult.message, source: 'catalog' }
        }

        if (catalogResult.status === 'validationError') {
          return { status: 'validationError', failures: catalogResult.failures, source: 'catalog' }
        }

        if (catalogResult.status === 'empty') {
          return { status: 'notFound', source: 'catalog' }
        }

        const challenge = catalogResult.challenges.find(c => c.id === cleanSlug)
        if (!challenge) {
          return { status: 'notFound', source: 'catalog' }
        }

        return {
          status: 'ready',
          challenge,
          source: 'catalog',
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err
        }
        return {
          status: 'requestError',
          message: err instanceof Error ? err.message : 'Error loading Challenge catalog',
          source: 'catalog',
        }
      }
    },
  }
}

/** Default singleton gateway detail provider instance */
export const defaultGatewayChallengeProvider = createGatewayChallengeProvider()

/** Default singleton catalog-adapted detail provider instance */
export const defaultPublishedCatalogDetailProvider =
  adaptCatalogProviderToDetailProvider(defaultPublishedCatalogProvider)

/**
 * Resolves the default Challenge detail provider according to the build-time feature flag.
 * - When `VITE_ENABLE_RELEASE_GATEWAY_SOURCE === 'true'`: uses `defaultGatewayChallengeProvider`.
 * - Otherwise: adapts `defaultPublishedCatalogProvider` (A4.1 Sanity catalog read).
 */
export function resolveDefaultChallengeProvider(): ChallengeDetailProvider {
  if (releaseGatewaySourceEnabled) {
    return defaultGatewayChallengeProvider
  }
  return defaultPublishedCatalogDetailProvider
}
