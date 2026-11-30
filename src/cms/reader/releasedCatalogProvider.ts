import type { CmsChallengeType, CmsScripture } from '../sanity/types.ts'
import {
  type ChallengeDetailProvider,
  type ChallengeDetailResult,
  type ChallengeDetailProviderOptions,
  defaultGatewayChallengeProvider,
} from './challengeDetailProvider.ts'

export interface ReleasedCatalogSeries {
  readonly documentId: string
  readonly id: string
  readonly title: string
}

export interface ReleasedCatalogCalendarSlot {
  readonly monthId: string
  readonly documentId?: string
  readonly monthTitle?: string
  readonly publicationDate: string
  readonly dayOfMonth: number
}

export type ReleasedCatalogScripture = Readonly<CmsScripture>

export interface ReleasedCatalogSummary {
  /** Canonical reader route/presentation slug (e.g. "walking-in-the-light") */
  readonly id: string
  /** Canonical reader route/presentation slug (alias of id) */
  readonly slug: string
  /** Canonical Sanity base document ID (e.g. "challenge-doc-uuid-1234", without "drafts.") */
  readonly documentId: string
  readonly title: string
  readonly summary?: string
  readonly challengeType: CmsChallengeType
  readonly sequence?: number
  /** Authored release timestamp string. Present on legacy UTC-scheduled Challenges. */
  readonly releaseAt?: string
  /** Normalized UTC release timestamp. Present on legacy UTC-scheduled Challenges. */
  readonly releaseAtUtc?: string
  /** Authoritative monthly calendar slot. Present on monthly calendar-slotted Challenges. */
  readonly calendarSlot?: ReleasedCatalogCalendarSlot
  readonly series?: ReleasedCatalogSeries
  readonly primaryScripture: ReleasedCatalogScripture
}

export type ReleasedCatalogResult =
  | {
      readonly status: 'ready'
      readonly challenges: readonly ReleasedCatalogSummary[]
      readonly source: 'gateway'
    }
  | {
      readonly status: 'empty'
      readonly source: 'gateway'
    }
  | {
      readonly status: 'requestError'
      readonly message: string
      readonly source: 'gateway'
    }
  | {
      readonly status: 'validationError'
      readonly message: string
      readonly issues?: readonly string[]
      readonly source: 'gateway'
    }

export interface ReleasedCatalogProviderOptions {
  readonly signal?: AbortSignal
  readonly fetchImpl?: typeof fetch
  readonly baseUrl?: string
}

export interface GatewayCatalogProviderConfig {
  readonly baseUrl?: string
  readonly fetchImpl?: typeof fetch
}

export interface ReleasedCatalogProvider {
  loadReleasedCatalog(options?: ReleasedCatalogProviderOptions): Promise<ReleasedCatalogResult>
  loadCatalog?(options?: ReleasedCatalogProviderOptions): Promise<ReleasedCatalogResult>
}

/**
 * Creates an injectable gateway-backed released Challenge catalog provider.
 * Requests `GET /api/challenges` from an explicitly configured gateway origin or same-origin relative path.
 *
 * When gateway mode is selected:
 * 1. Server release schedule evaluated by Cloudflare Worker is authoritative (no client-clock embargo check).
 * 2. Response is strictly validated against reader-ready requirements; malformed entries fail closed.
 * 3. Never silently falls back to direct Sanity queries.
 * 4. Only safe discovery metadata is exposed (strips all internal review notes, provenance, and draft artifacts).
 */
export function createGatewayCatalogProvider(
  config?: GatewayCatalogProviderConfig,
): ReleasedCatalogProvider {
  const configuredBaseUrl =
    config?.baseUrl ??
    (typeof import.meta !== 'undefined' &&
    (import.meta.env?.VITE_RELEASE_GATEWAY_ORIGIN ||
      import.meta.env?.VITE_GATEWAY_ORIGIN)
      ? String(
          import.meta.env.VITE_RELEASE_GATEWAY_ORIGIN ||
            import.meta.env.VITE_GATEWAY_ORIGIN,
        )
      : '')

  async function loadReleasedCatalog(
    options?: ReleasedCatalogProviderOptions,
  ): Promise<ReleasedCatalogResult> {
    const rawBase = options?.baseUrl ?? configuredBaseUrl
    const base = rawBase.replace(/\/+$/, '')
    const url = `${base}/api/challenges`
    const fetchFn = options?.fetchImpl ?? config?.fetchImpl ?? fetch

    const signal = options?.signal
    signal?.throwIfAborted()
    // A summary-selected detail request shares this module, but only a catalog
    // request needs the catalog schemas and projection.
    const pendingMapper = import('./mapReleasedCatalog.ts').catch(() => undefined)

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
      if (err instanceof Error && err.name === 'AbortError') {
        throw err
      }
      return {
        status: 'requestError',
        message:
          err instanceof Error ? err.message : 'Network error loading catalog',
        source: 'gateway',
      }
    }

    if (response.status >= 500) {
      return {
        status: 'requestError',
        message: `Content gateway unavailable (HTTP ${response.status})`,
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
        message: 'Invalid JSON response from content gateway',
        source: 'gateway',
      }
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      !('ok' in payload) ||
      payload.ok !== true ||
      !('challenges' in payload) ||
      !Array.isArray(payload.challenges)
    ) {
      return {
        status: 'validationError',
        message: 'Malformed gateway catalog envelope',
        source: 'gateway',
      }
    }

    if (payload.challenges.length === 0) {
      return {
        status: 'empty',
        source: 'gateway',
      }
    }

    signal?.throwIfAborted()
    const mapper = await pendingMapper
    signal?.throwIfAborted()
    if (!mapper) {
      return {
        status: 'requestError',
        message: 'Unable to load catalog validation',
        source: 'gateway',
      }
    }

    return mapper.mapReleasedCatalog(payload.challenges)
  }

  return {
    loadReleasedCatalog,
    loadCatalog: loadReleasedCatalog,
  }
}

/** Default singleton gateway catalog provider instance */
export const defaultGatewayCatalogProvider = createGatewayCatalogProvider()

/**
 * Loads the complete reader-safe Challenge document for a selected catalog summary
 * using the provided or default ChallengeDetailProvider.
 *
 * Verifies that the resolved Challenge's document ID strictly matches the selected
 * summary's canonical document ID. If the gateway detail response resolves to a
 * different document ID (e.g. from upstream document recreation or a stale catalog),
 * it fails closed with a validationError to prevent admitting the wrong participation identity.
 */
export async function loadChallengeDetailForSummary(
  summary: Pick<ReleasedCatalogSummary, 'slug' | 'documentId'>,
  detailProvider: ChallengeDetailProvider = defaultGatewayChallengeProvider,
  options?: ChallengeDetailProviderOptions,
): Promise<ChallengeDetailResult> {
  const cleanDocumentId = typeof summary?.documentId === 'string' ? summary.documentId.trim() : ''
  if (!cleanDocumentId) {
    return {
      status: 'validationError',
      failures: [
        {
          issues: [
            {
              path: 'documentId',
              message: 'Selected catalog summary is missing a valid document ID',
            },
          ],
        },
      ],
      source: 'gateway',
    }
  }

  const result = await detailProvider.loadChallenge(summary.slug, options)

  if (result.status === 'ready') {
    if (result.challenge.documentId !== cleanDocumentId) {
      return {
        status: 'validationError',
        failures: [
          {
            documentId: result.challenge.documentId,
            issues: [
              {
                path: 'documentId',
                message: `Resolved Challenge document ID "${result.challenge.documentId}" does not match selected catalog document ID "${cleanDocumentId}"`,
              },
            ],
          },
        ],
        source: result.source,
      }
    }
  }

  return result
}
