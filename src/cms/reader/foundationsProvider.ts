import { z } from 'zod'
import type { CmsFoundationReading } from '../sanity/types.ts'

const summarySchema = z.strictObject({
  _id: z.string().trim().min(1).refine(value => !value.includes('.')),
  _type: z.literal('foundationReading'),
  title: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  sortOrder: z.number().int().positive(),
  summary: z.string().trim().min(1).optional(),
})

const readingEnvelopeSchema = z.strictObject({
  ok: z.literal(true),
  serverContext: z.strictObject({
    authorizedLocalDate: z.string(),
    effectiveTimeZone: z.string(),
  }),
  readings: z.array(summarySchema),
})

const detailEnvelopeSchema = z.strictObject({
  ok: z.literal(true),
  serverContext: z.strictObject({
    authorizedLocalDate: z.string(),
    effectiveTimeZone: z.string(),
  }),
  reading: z.record(z.string(), z.unknown()),
})

export type FoundationSummary = z.infer<typeof summarySchema>
export type FoundationsResult =
  | { readonly status: 'ready'; readonly readings: readonly FoundationSummary[] }
  | { readonly status: 'empty'; readonly readings: readonly [] }
  | { readonly status: 'requestError'; readonly message: string }
  | { readonly status: 'validationError'; readonly message: string }

export type FoundationReadingResult =
  | { readonly status: 'ready'; readonly reading: CmsFoundationReading }
  | { readonly status: 'notFound' }
  | { readonly status: 'requestError'; readonly message: string }
  | { readonly status: 'validationError'; readonly message: string }

export interface FoundationsProviderOptions {
  readonly signal?: AbortSignal
  readonly fetchImpl?: typeof fetch
  readonly baseUrl?: string
}

export interface FoundationsProvider {
  loadFoundations(options?: FoundationsProviderOptions): Promise<FoundationsResult>
  loadReading(slug: string, options?: FoundationsProviderOptions): Promise<FoundationReadingResult>
}

export function createFoundationsProvider(config: {
  readonly baseUrl?: string
  readonly fetchImpl?: typeof fetch
} = {}): FoundationsProvider {
  const configuredBase =
    config.baseUrl ??
    (typeof import.meta !== 'undefined'
      ? String(import.meta.env?.VITE_RELEASE_GATEWAY_ORIGIN || import.meta.env?.VITE_GATEWAY_ORIGIN || '')
      : '')

  const request = async (path: string, options?: FoundationsProviderOptions) => {
    const base = (options?.baseUrl ?? configuredBase).replace(/\/+$/, '')
    const fetchFn = options?.fetchImpl ?? config.fetchImpl ?? fetch
    options?.signal?.throwIfAborted()
    try {
      return await fetchFn(`${base}${path}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: options?.signal,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      throw new Error(error instanceof Error ? error.message : 'Content gateway unavailable')
    }
  }

  return {
    async loadFoundations(options) {
      try {
        const response = await request('/api/foundations', options)
        if (response.status >= 500) return { status: 'requestError', message: 'Content gateway unavailable' }
        if (!response.ok) return { status: 'requestError', message: `Gateway returned HTTP ${response.status}` }
        const parsed = readingEnvelopeSchema.safeParse(await response.json().catch(() => undefined))
        if (!parsed.success) return { status: 'validationError', message: 'Malformed Foundations response' }
        const readings = [...parsed.data.readings].sort((a, b) => a.sortOrder - b.sortOrder || a._id.localeCompare(b._id))
        return readings.length > 0
          ? { status: 'ready', readings }
          : { status: 'empty', readings: [] }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error
        return { status: 'requestError', message: error instanceof Error ? error.message : 'Content gateway unavailable' }
      }
    },

    async loadReading(slug, options) {
      const cleanSlug = slug.trim()
      if (!cleanSlug) return { status: 'notFound' }
      try {
        const response = await request(`/api/foundations/${encodeURIComponent(cleanSlug)}`, options)
        if (response.status === 404) return { status: 'notFound' }
        if (response.status >= 500) return { status: 'requestError', message: 'Content gateway unavailable' }
        if (!response.ok) return { status: 'requestError', message: `Gateway returned HTTP ${response.status}` }
        const parsed = detailEnvelopeSchema.safeParse(await response.json().catch(() => undefined))
        if (!parsed.success) return { status: 'validationError', message: 'Malformed Foundation Reading response' }
        const mapper = await import('../sanity/mapChallenge.ts')
        options?.signal?.throwIfAborted()
        const mapped = mapper.mapPublishedFoundationReading(parsed.data.reading)
        if (!mapped.ok) return { status: 'validationError', message: 'Invalid Foundation Reading content' }
        if (mapped.reading.id !== cleanSlug) return { status: 'notFound' }
        return { status: 'ready', reading: mapped.reading }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error
        return { status: 'requestError', message: error instanceof Error ? error.message : 'Content gateway unavailable' }
      }
    },
  }
}

export const defaultFoundationsProvider = createFoundationsProvider()
