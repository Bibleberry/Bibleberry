import { createHash } from 'node:crypto'

/**
 * Minimal in-memory stand-in for the Sanity HTTP API, covering exactly the queries and mutation
 * forms the importer uses. Transactions are atomic and honour `ifRevisionID`, `create` conflicts
 * and strong-reference integrity on delete, like the real Content Lake.
 */

type Doc = Record<string, unknown> & { _id: string; _type: string; _rev: string }
type Params = {
  ids: string[]; all: string[]; slugTypes: string[]; slugs: string[]; externalIds: string[]
  sha1s: string[]; challengeIds: string[]; receiptId: string; id: string
}
type Mutation = {
  create?: Doc
  patch?: { id: string; ifRevisionID?: string; set?: Record<string, unknown>; unset?: string[] }
  delete?: { id: string }
}

const stripDraft = (id: string) => id.replace(/^drafts\./, '')

function collectRefs(value: unknown, refs: { id: string; weak: boolean }[] = []): { id: string; weak: boolean }[] {
  if (Array.isArray(value)) value.forEach(item => collectRefs(item, refs))
  else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record._ref === 'string') refs.push({ id: record._ref, weak: record._weak === true })
    Object.values(record).forEach(item => collectRefs(item, refs))
  }
  return refs
}

export class FakeSanity {
  docs = new Map<string, Doc>()
  requests: { url: string; body?: unknown }[] = []
  private revision = 0
  /** Runs once just before the next mutation is applied (to simulate a concurrent edit). */
  beforeNextMutation?: () => void

  nextRev(): string {
    this.revision += 1
    return `rev${this.revision}`
  }

  put(document: Record<string, unknown>): Doc {
    const doc = { ...document, _rev: this.nextRev() } as Doc
    this.docs.set(doc._id, doc)
    return doc
  }

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const auth = new Headers(init?.headers).get('Authorization')
    if (auth !== 'Bearer test-token') return new Response('{"error":{"description":"unauthorized"}}', { status: 401 })
    if (url.pathname.includes('/assets/images/')) return this.upload(init!.body as Uint8Array)
    const body = JSON.parse(String(init?.body ?? '{}'))
    this.requests.push({ url: url.toString(), body })
    if (url.pathname.includes('/data/query/')) {
      assertRaw(url)
      return Response.json({ result: this.query(body.query, body.params) })
    }
    if (url.pathname.includes('/data/mutate/')) return this.mutate(body.mutations)
    return new Response('{}', { status: 404 })
  }

  private upload(bytes: Uint8Array): Response {
    const sha1 = createHash('sha1').update(bytes).digest('hex')
    const id = `image-${sha1}-1x1-png`
    if (!this.docs.has(id)) this.put({ _id: id, _type: 'sanity.imageAsset', sha1hash: sha1 })
    return Response.json({ document: this.docs.get(id) })
  }

  private query(query: string, params: Params): unknown {
    const all = [...this.docs.values()]
    const byIds = (ids: string[]) => all.filter(doc => ids.includes(doc._id))
    if (query.includes('"otherMonths"')) {
      return {
        docs: byIds(params.ids),
        receipt: this.docs.get(params.receiptId) ?? null,
        slugs: all.filter(doc => params.slugTypes.includes(doc._type) && !params.ids.includes(doc._id)
          && params.slugs.includes(String((doc.slug as { current?: string } | undefined)?.current)))
          .map(doc => ({ _id: doc._id, _type: doc._type, slug: (doc.slug as { current: string }).current })),
        external: byIds(params.externalIds).map(doc => ({ _id: doc._id, _type: doc._type })),
        assets: all.filter(doc => doc._type === 'sanity.imageAsset' && params.sha1s.includes(String(doc.sha1hash)))
          .map(doc => ({ _id: doc._id, sha1hash: doc.sha1hash })),
        otherMonths: all.filter(doc => doc._type === 'monthlyPublication' && !params.ids.includes(doc._id))
          .map(doc => ({
            _id: doc._id,
            challengeIds: ((doc.slots as { challenge?: { _ref: string } }[] | undefined) ?? [])
              .map(slot => slot.challenge?._ref).filter((ref): ref is string => Boolean(ref) && params.challengeIds.includes(ref!)),
          }))
          .filter(entry => entry.challengeIds.length > 0),
      }
    }
    if (query.includes('"inbound"')) {
      return {
        docs: byIds(params.all),
        inbound: all.filter(doc => !params.all.includes(doc._id) && collectRefs(doc).some(ref => params.ids.includes(ref.id)))
          .map(doc => ({ _id: doc._id })),
      }
    }
    if (query === '*[_id == $id][0]') return this.docs.get(params.id) ?? null
    if (query === '*[_id in $ids]') return byIds(params.ids)
    throw new Error(`FakeSanity: unexpected query ${query}`)
  }

  private mutate(mutations: Mutation[]): Response {
    this.beforeNextMutation?.()
    this.beforeNextMutation = undefined
    const working = new Map(this.docs)
    const conflict = (description: string) => new Response(JSON.stringify({ error: { description } }), { status: 409 })
    for (const mutation of mutations) {
      if (mutation.create) {
        const created = mutation.create
        if (working.has(created._id)) return conflict(`Document ${created._id} already exists`)
        working.set(created._id, { ...created, _rev: this.nextRev() })
      } else if (mutation.patch) {
        const { id, ifRevisionID, set = {}, unset = [] } = mutation.patch
        const current = working.get(id)
        if (!current) return conflict(`Document ${id} not found`)
        if (ifRevisionID && current._rev !== ifRevisionID) return conflict(`Document ${id} has unexpected revision`)
        const next = { ...current, ...set, _rev: this.nextRev() } as Doc
        for (const key of unset) delete next[key]
        working.set(id, next)
      } else if (mutation.delete) {
        working.delete(mutation.delete.id)
      } else {
        throw new Error('FakeSanity: unexpected mutation')
      }
    }
    for (const doc of working.values()) {
      for (const ref of collectRefs(doc)) {
        if (!ref.weak && !working.has(ref.id) && !ref.id.startsWith('image-')) {
          return conflict(`Document ${doc._id} references non-existent document ${ref.id}`)
        }
      }
    }
    this.docs = working
    return Response.json({ transactionId: `tx${this.revision}`, results: mutations.map(() => ({ operation: 'ok' })) })
  }
}

function assertRaw(url: URL) {
  if (url.searchParams.get('perspective') !== 'raw') throw new Error('importer must read the raw perspective')
}

export const stripDraftId = stripDraft
