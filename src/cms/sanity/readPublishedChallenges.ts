import { CHALLENGE_SCREENS_PROJECTION_GROQ, COMPANION_LINKS_PROJECTION_GROQ } from '../../gateway/query.ts'

export const SANITY_PROJECT_ID = '80016lrq'
export const SANITY_DATASET = 'production'
export const SANITY_API_VERSION = '2026-11-01'

/**
 * Public direct-Sanity diagnostic query.
 * Withheld (`&& false`) because GROQ cannot distinguish explicit `releasePolicy: null` from an
 * absent field without an ellipsis projection (`...`), which is forbidden on public queries to
 * prevent private metadata egress. Production and staging readers use the private Release Gateway.
 */
export const PUBLISHED_CHALLENGE_QUERY = `
  *[_type == "challenge"
    && false
    && !(_id in path("drafts.**"))
    && !(_id in path("versions.**"))
    && withdrawn != true
    && !defined(releasePolicy)
    && defined(releaseAt) && dateTime(releaseAt) <= dateTime(now())
    && count(*[_type == "monthlyPublication" && ^._id in slots[].challenge._ref]) == 0
  ] | order(releaseAt asc) {
    _id,
    _type,
    title,
    "slug": slug.current,
    challengeType,
    "seriesRef": series._ref,
    "series": series->{
      _id,
      title,
      "slug": slug.current
    },
    sequence,
    releaseAt,
    withdrawn,
    summary,
    primaryScripture{
      reference,
      translation,
      textStatus,
      passage,
      usageRightsConfirmed,
      practiceStatus
    },
    ${CHALLENGE_SCREENS_PROJECTION_GROQ},
    ${COMPANION_LINKS_PROJECTION_GROQ}
  }
`

export type SanityFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>

export type SanityReadResult =
  | { ok: true; documents: unknown[] }
  | {
      ok: false
      error: {
        kind: 'network' | 'http' | 'invalidResponse'
        message: string
        status?: number
      }
    }

export type ReadPublishedChallengesOptions = {
  projectId?: string
  dataset?: string
  apiVersion?: string
  fetchImpl?: SanityFetch
  signal?: AbortSignal
}

/** Read only the public published perspective. The direct diagnostic path selects only elapsed standalone releases. */
export async function readPublishedChallenges(
  options: ReadPublishedChallengesOptions = {},
): Promise<SanityReadResult> {
  const projectId = options.projectId ?? SANITY_PROJECT_ID
  const dataset = options.dataset ?? SANITY_DATASET
  const apiVersion = options.apiVersion ?? SANITY_API_VERSION
  const fetchImpl = options.fetchImpl ?? fetch
  const url = new URL(`https://${projectId}.api.sanity.io/v${apiVersion}/data/query/${dataset}`)
  url.searchParams.set('query', PUBLISHED_CHALLENGE_QUERY)
  url.searchParams.set('perspective', 'published')

  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      signal: options.signal,
    })
  } catch {
    return {
      ok: false,
      error: { kind: 'network', message: 'The Sanity request could not be completed.' },
    }
  }

  if (!response.ok) {
    return {
      ok: false,
      error: {
        kind: 'http',
        message: 'Sanity returned an unsuccessful response.',
        status: response.status,
      },
    }
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return {
      ok: false,
      error: { kind: 'invalidResponse', message: 'Sanity returned invalid JSON.' },
    }
  }

  if (
    typeof payload !== 'object'
    || payload === null
    || !('result' in payload)
    || !Array.isArray(payload.result)
  ) {
    return {
      ok: false,
      error: { kind: 'invalidResponse', message: 'Sanity response did not contain a result array.' },
    }
  }

  return { ok: true, documents: payload.result }
}
