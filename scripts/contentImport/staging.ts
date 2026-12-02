import { basename } from 'node:path'
import { SANITY_API_VERSION, validateStagingTarget } from '../staging-fixtures.ts'
import { isPlainObject } from '../../src/gateway/projection.ts'
import { stagingTarget } from './contract.ts'
import { LOCAL_ASSET_PATTERN } from './documents.ts'
import type { PackageDocument } from './documents.ts'
import type { LoadedPackage } from './package.ts'
import { sha256 } from './packageFiles.ts'

/**
 * Staging write path for content packages.
 *
 * Safety properties (each is cheap and protects real data):
 * - Only the pinned private staging dataset; the token comes from SANITY_WRITE_TOKEN and is never printed.
 * - Read-only plan first. Writing needs `--confirm <digest>` from that plan; the digest covers the package
 *   bytes and the staging state the plan saw, so a changed package or dataset needs a fresh plan.
 * - Creates use `create` (fails if the ID appeared meanwhile). Updates and removals are guarded with
 *   `ifRevisionID` and only touch documents this package wrote earlier and nobody has edited since,
 *   tracked in a small receipt document (`bibleberryImportReceipt`) that the gateway never reads.
 * - All writes for a run go in one atomic transaction, followed by a raw-perspective readback.
 * - Slug collisions, references to missing documents, Challenges assigned in another month and
 *   unowned or edited documents stop the plan. Assets are never deleted.
 */

export const RECEIPT_TYPE = 'bibleberryImportReceipt'
export const receiptId = (packageId: string) => `bibleberry-import-${packageId}`
const GUARD_FIELD = '__bibleberryImportGuard'
const SYSTEM_FIELDS = new Set(['_rev', '_createdAt', '_updatedAt', '_originalId', '_system', '_seqNo', '_version'])

export class StagingError extends Error {}

export interface StagingOptions {
  readonly env: Record<string, string | undefined>
  readonly fetchImpl?: typeof fetch
  readonly now?: () => Date
}

export type PlannedAction =
  | { kind: 'create'; id: string; type: string }
  | { kind: 'update'; id: string; type: string; rev: string; changedFields: string[] }
  | { kind: 'unchanged'; id: string; type: string }
  | { kind: 'blocked'; id: string; type: string; reason: string }

export interface ImportPlan {
  readonly packageId: string
  readonly packageDigest: string
  readonly target: typeof stagingTarget
  readonly actions: readonly PlannedAction[]
  readonly assets: readonly { path: string; sha1: string; existingAssetId?: string }[]
  readonly blocked: readonly string[]
  readonly receipt: { exists: boolean; rev?: string }
  readonly digest: string
}

type ExistingDocument = Record<string, unknown> & { _id: string; _type: string; _rev: string }

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    isPlainObject(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : entry)
}

/** Content identity of a document, ignoring fields the Content Lake manages. */
export function contentDigest(document: Record<string, unknown>): string {
  const content = Object.fromEntries(Object.entries(document).filter(([key]) => !SYSTEM_FIELDS.has(key)))
  return sha256(Buffer.from(canonicalJson(content)))
}

const shortDigest = (digest: string) => digest.slice(0, 12)

/** Replaces local `_sanityAsset` images with asset references (known IDs, or a stable placeholder before upload). */
function resolveAssets(value: unknown, assetIds: ReadonlyMap<string, string>, pkg: LoadedPackage): unknown {
  if (Array.isArray(value)) return value.map(item => resolveAssets(item, assetIds, pkg))
  if (!isPlainObject(value)) return value
  const clean: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (key === '_sanityAsset' && typeof child === 'string') {
      const path = LOCAL_ASSET_PATTERN.exec(child)?.[1] ?? ''
      const sha1 = pkg.assets.get(path)?.sha1 ?? 'missing'
      clean.asset = { _type: 'reference', _ref: assetIds.get(sha1) ?? `pending-upload-${sha1}` }
    } else {
      clean[key] = resolveAssets(child, assetIds, pkg)
    }
  }
  return clean
}

function client(options: StagingOptions) {
  const target = validateStagingTarget({ SANITY_PROJECT_ID: options.env.SANITY_PROJECT_ID, SANITY_DATASET: options.env.SANITY_DATASET })
  if (!target.valid) throw new StagingError(target.error ?? 'Only the private staging dataset can be written.')
  const token = options.env.SANITY_WRITE_TOKEN?.trim()
  if (!token) throw new StagingError('Set SANITY_WRITE_TOKEN in the environment (never on the command line).')
  const fetchImpl = options.fetchImpl ?? fetch
  const base = `https://${stagingTarget.projectId}.api.sanity.io/v${SANITY_API_VERSION}`

  async function call(label: string, url: string, init: RequestInit): Promise<unknown> {
    let response: Response
    try {
      response = await fetchImpl(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } })
    } catch {
      throw new StagingError(`${label}: could not reach Sanity.`)
    }
    const body = await response.text()
    if (!response.ok) {
      let detail = ''
      try {
        const parsed = JSON.parse(body) as { error?: { description?: unknown } }
        if (typeof parsed.error?.description === 'string') detail = `: ${parsed.error.description.slice(0, 300)}`
      } catch { /* non-JSON error body */ }
      throw new StagingError(`${label} failed with HTTP ${response.status}${detail}`)
    }
    try {
      return JSON.parse(body)
    } catch {
      throw new StagingError(`${label}: Sanity returned malformed JSON.`)
    }
  }

  return {
    async query(query: string, params: Record<string, unknown>): Promise<unknown> {
      const result = await call('Staging query', `${base}/data/query/${stagingTarget.dataset}?perspective=raw`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, params }),
      })
      if (!isPlainObject(result) || !Object.hasOwn(result, 'result')) throw new StagingError('Staging query returned an unexpected shape.')
      return result.result
    },
    async mutate(mutations: unknown[]): Promise<unknown> {
      return call('Staging transaction', `${base}/data/mutate/${stagingTarget.dataset}?returnIds=true&visibility=sync`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mutations }),
      })
    },
    async uploadImage(file: { path: string; bytes: Buffer; mimeType: string }): Promise<{ id: string; sha1: string }> {
      const result = await call(`Upload ${file.path}`, `${base}/assets/images/${stagingTarget.dataset}?filename=${encodeURIComponent(basename(file.path))}`, {
        method: 'POST', headers: { 'Content-Type': file.mimeType }, body: new Uint8Array(file.bytes),
      })
      const document = isPlainObject(result) && isPlainObject(result.document) ? result.document : undefined
      if (typeof document?._id !== 'string' || typeof document.sha1hash !== 'string') throw new StagingError(`Upload ${file.path}: unexpected response.`)
      return { id: document._id, sha1: document.sha1hash }
    },
  }
}

type Client = ReturnType<typeof client>

interface StagingState {
  readonly docs: Map<string, ExistingDocument>
  readonly receipt?: ExistingDocument
  readonly assetIds: Map<string, string>
}

const PREFLIGHT_QUERY = `{
  "docs": *[_id in $ids],
  "receipt": *[_id == $receiptId][0],
  "slugs": *[_type in $slugTypes && slug.current in $slugs && !(_id in $ids)]{_id, _type, "slug": slug.current},
  "external": *[_id in $externalIds]{_id, _type},
  "assets": *[_type == "sanity.imageAsset" && sha1hash in $sha1s]{_id, sha1hash},
  "otherMonths": *[_type == "monthlyPublication" && !(_id in $ids) && count(slots[challenge._ref in $challengeIds]) > 0]{
    _id, "challengeIds": slots[challenge._ref in $challengeIds].challenge._ref
  }
}`

function asDocuments(value: unknown): ExistingDocument[] {
  if (!Array.isArray(value)) throw new StagingError('Staging preflight returned an unexpected shape.')
  return value.filter((item): item is ExistingDocument =>
    isPlainObject(item) && typeof item._id === 'string' && typeof item._type === 'string' && typeof item._rev === 'string')
}

function receiptEntries(receipt: ExistingDocument | undefined): Map<string, string> {
  const entries = new Map<string, string>()
  if (receipt && Array.isArray(receipt.documents)) {
    for (const entry of receipt.documents) {
      if (isPlainObject(entry) && typeof entry.documentId === 'string' && typeof entry.contentSha256 === 'string') {
        entries.set(entry.documentId, entry.contentSha256)
      }
    }
  }
  return entries
}

function siblingId(id: string): string {
  return id.startsWith('drafts.') ? id.slice(7) : `drafts.${id}`
}

async function readState(api: Client, pkg: LoadedPackage, extraIds: string[] = []): Promise<{ state: StagingState; blocked: string[] }> {
  const ids = [...new Set([...pkg.documents.flatMap(document => [document.baseId, `drafts.${document.baseId}`]), ...extraIds])]
  const slugTypes = [...new Set(pkg.documents.filter(document => document.slug).map(document => document.type))]
  const slugs = [...new Set(pkg.documents.map(document => document.slug).filter((value): value is string => Boolean(value)))]
  const externalIds = [...new Set(pkg.externalReferences.map(ref => ref.id))]
  const challengeIds = pkg.documents.filter(document => document.type === 'challenge').map(document => document.baseId)
  const sha1s = [...pkg.assets.values()].map(asset => asset.sha1)
  const result = await api.query(PREFLIGHT_QUERY, {
    ids, receiptId: receiptId(pkg.packageId), slugTypes, slugs, externalIds, sha1s, challengeIds,
  })
  if (!isPlainObject(result)) throw new StagingError('Staging preflight returned an unexpected shape.')

  const blocked: string[] = []
  const docs = new Map(asDocuments(result.docs).map(document => [document._id, document]))
  const receipt = isPlainObject(result.receipt) && typeof result.receipt._rev === 'string' ? result.receipt as ExistingDocument : undefined
  if (receipt && receipt._type !== RECEIPT_TYPE) blocked.push(`${receiptId(pkg.packageId)} exists but is not an import receipt`)

  for (const item of Array.isArray(result.slugs) ? result.slugs : []) {
    if (isPlainObject(item)) blocked.push(`slug "${String(item.slug)}" is already used by ${String(item._id)} in staging`)
  }
  const external = new Map((Array.isArray(result.external) ? result.external : [])
    .filter(isPlainObject).map(item => [String(item._id), String(item._type)]))
  for (const ref of pkg.externalReferences) {
    const type = external.get(ref.id)
    if (!type) blocked.push(`${ref.path} references ${ref.id}, which is neither in the package nor published in staging`)
    else if (ref.expectedType && type !== ref.expectedType) blocked.push(`${ref.path} references ${ref.id}, a ${type} (expected ${ref.expectedType})`)
  }
  for (const item of Array.isArray(result.otherMonths) ? result.otherMonths : []) {
    if (!isPlainObject(item)) continue
    blocked.push(`${String(item._id)} in staging already schedules ${(Array.isArray(item.challengeIds) ? item.challengeIds : []).join(', ')}`)
  }
  const assetIds = new Map<string, string>()
  for (const item of Array.isArray(result.assets) ? result.assets : []) {
    if (isPlainObject(item) && typeof item._id === 'string' && typeof item.sha1hash === 'string') assetIds.set(item.sha1hash, item._id)
  }
  return { state: { docs, receipt, assetIds }, blocked }
}

function resolvedDocument(document: PackageDocument, assetIds: ReadonlyMap<string, string>, pkg: LoadedPackage): Record<string, unknown> {
  return resolveAssets(document.raw, assetIds, pkg) as Record<string, unknown>
}

function computePlan(pkg: LoadedPackage, state: StagingState, preflightBlocked: string[]): ImportPlan {
  const owned = receiptEntries(state.receipt)
  const blocked = [...preflightBlocked]
  const actions: PlannedAction[] = pkg.documents.map(document => {
    const desired = resolvedDocument(document, state.assetIds, pkg)
    const existing = state.docs.get(document.id)
    const sibling = state.docs.get(siblingId(document.id))
    const block = (reason: string): PlannedAction => {
      blocked.push(`${document.id}: ${reason}`)
      return { kind: 'blocked', id: document.id, type: document.type, reason }
    }
    if (sibling && owned.get(sibling._id) !== contentDigest(sibling)) {
      return block(`${sibling._id} exists in staging (unpublished Studio edits or another version); resolve it in Studio first`)
    }
    if (!existing) return { kind: 'create', id: document.id, type: document.type }
    if (existing._type !== document.type) return block(`exists in staging as a ${existing._type}`)
    // Ownership first: identical content is not proof that this package created the document.
    if (!owned.has(document.id)) return block('already exists in staging and was not created by this package')
    if (owned.get(document.id) !== contentDigest(existing)) {
      return block('was edited in staging after this package imported it; re-export it or remove the edit first')
    }
    if (contentDigest(existing) === contentDigest(desired)) return { kind: 'unchanged', id: document.id, type: document.type }
    const keys = new Set([...Object.keys(existing), ...Object.keys(desired)].filter(key => !SYSTEM_FIELDS.has(key) && key !== '_id' && key !== '_type'))
    const changedFields = [...keys].filter(key => canonicalJson(existing[key]) !== canonicalJson(desired[key])).sort()
    return { kind: 'update', id: document.id, type: document.type, rev: existing._rev, changedFields }
  })
  // The receipt is the cleanup record; a package may not silently drop documents it imported.
  const packageIds = new Set(pkg.documents.map(document => document.id))
  for (const id of owned.keys()) {
    if (!packageIds.has(id)) {
      blocked.push(`${id} was imported by this package but is missing from it; keep it in the package, or run remove first`)
    }
  }
  const assets = [...pkg.assets.values()].map(asset => ({
    path: asset.path, sha1: asset.sha1,
    ...(state.assetIds.has(asset.sha1) ? { existingAssetId: state.assetIds.get(asset.sha1)! } : {}),
  }))
  const receipt = { exists: Boolean(state.receipt), ...(state.receipt ? { rev: state.receipt._rev } : {}) }
  const digest = sha256(Buffer.from(canonicalJson({
    packageDigest: pkg.digest, target: stagingTarget, receipt, assets,
    actions: actions.map(action => ({ kind: action.kind, id: action.id, ...(action.kind === 'update' ? { rev: action.rev } : {}) })),
  })))
  return { packageId: pkg.packageId, packageDigest: pkg.digest, target: stagingTarget, actions, assets, blocked, receipt, digest }
}

export async function planImport(pkg: LoadedPackage, options: StagingOptions): Promise<ImportPlan> {
  const api = client(options)
  const { state, blocked } = await readState(api, pkg)
  return computePlan(pkg, state, blocked)
}

export interface ApplyResult {
  readonly plan: ImportPlan
  readonly written: readonly string[]
  readonly uploadedAssets: readonly string[]
  readonly readback: { readonly verified: number; readonly mismatched: readonly string[] }
}

export async function applyImport(pkg: LoadedPackage, confirm: string, options: StagingOptions): Promise<ApplyResult> {
  const api = client(options)
  const { state, blocked } = await readState(api, pkg)
  const plan = computePlan(pkg, state, blocked)
  if (plan.blocked.length) throw new StagingError(`Plan is blocked:\n- ${plan.blocked.join('\n- ')}`)
  if (!confirm || !plan.digest.startsWith(confirm) || confirm.length < 12) {
    throw new StagingError(`Confirmation does not match the current plan (${shortDigest(plan.digest)}). Review the plan again and confirm it.`)
  }

  const uploadedAssets: string[] = []
  const assetIds = new Map(state.assetIds)
  for (const asset of pkg.assets.values()) {
    if (assetIds.has(asset.sha1)) continue
    const uploaded = await api.uploadImage(asset)
    if (uploaded.sha1 !== asset.sha1) throw new StagingError(`Upload ${asset.path}: Sanity stored different bytes than the package.`)
    assetIds.set(asset.sha1, uploaded.id)
    uploadedAssets.push(uploaded.id)
  }

  const desired = new Map(pkg.documents.map(document => [document.id, resolvedDocument(document, assetIds, pkg)]))
  const mutations: unknown[] = []
  const written: string[] = []
  for (const action of plan.actions) {
    const document = desired.get(action.id)!
    if (action.kind === 'create') mutations.push({ create: document })
    else if (action.kind === 'update') mutations.push(replaceMutation(state.docs.get(action.id)!, document))
    else continue
    written.push(action.id)
  }

  const receiptDocument = {
    _id: receiptId(pkg.packageId),
    _type: RECEIPT_TYPE,
    packageId: pkg.packageId,
    packageDigest: pkg.digest,
    importedAt: (options.now?.() ?? new Date()).toISOString(),
    documents: pkg.documents.map((document, index) => ({
      _key: `d${index}`, documentId: document.id, documentType: document.type, contentSha256: contentDigest(desired.get(document.id)!),
    })),
    assets: [...pkg.assets.values()].map((asset, index) => ({ _key: `a${index}`, path: asset.path, assetId: assetIds.get(asset.sha1)! })),
  }
  const receiptCurrent = state.receipt && receiptEntries(state.receipt)
  const receiptMatches = receiptCurrent && state.receipt!.packageDigest === pkg.digest
    && receiptDocument.documents.every(entry => receiptCurrent.get(entry.documentId) === entry.contentSha256)
    && receiptCurrent.size === receiptDocument.documents.length
  if (mutations.length === 0 && receiptMatches) {
    return { plan, written: [], uploadedAssets, readback: { verified: 0, mismatched: [] } }
  }
  mutations.push(state.receipt
    ? replaceMutation(state.receipt, receiptDocument)
    : { create: receiptDocument })

  const response = await api.mutate(mutations)
  if (!isPlainObject(response) || typeof response.transactionId !== 'string') {
    throw new StagingError('Staging transaction returned an unexpected response; run the plan again to see what was stored.')
  }

  const readback = await api.query('*[_id in $ids]', { ids: written })
  const stored = new Map(asDocuments(readback).map(document => [document._id, document]))
  const mismatched = written.filter(id => !stored.has(id) || contentDigest(stored.get(id)!) !== contentDigest(desired.get(id)!))
  return { plan, written, uploadedAssets, readback: { verified: written.length - mismatched.length, mismatched } }
}

/** A guarded full replacement: fails the whole transaction if the document changed since the plan read it. */
function replaceMutation(existing: ExistingDocument, desired: Record<string, unknown>): unknown {
  const set = Object.fromEntries(Object.entries(desired).filter(([key]) => key !== '_id' && key !== '_type'))
  const unset = Object.keys(existing).filter(key => !SYSTEM_FIELDS.has(key) && key !== '_id' && key !== '_type' && !Object.hasOwn(desired, key))
  return { patch: { id: existing._id, ifRevisionID: existing._rev, ...(unset.length ? { unset } : {}), set } }
}

export interface RemovalPlan {
  readonly packageId: string
  readonly remove: readonly { id: string; rev: string }[]
  readonly alreadyAbsent: readonly string[]
  readonly blocked: readonly string[]
  readonly receipt?: { rev: string }
  readonly digest: string
}

export async function planRemoval(pkg: LoadedPackage, options: StagingOptions): Promise<RemovalPlan> {
  return (await readRemoval(client(options), pkg)).plan
}

async function readRemoval(api: Client, pkg: LoadedPackage): Promise<{ plan: RemovalPlan }> {
  const receipt = await api.query('*[_id == $id][0]', { id: receiptId(pkg.packageId) })
  const blocked: string[] = []
  if (!isPlainObject(receipt) || receipt._type !== RECEIPT_TYPE || typeof receipt._rev !== 'string') {
    return { plan: { packageId: pkg.packageId, remove: [], alreadyAbsent: [], blocked: ['no import receipt for this package in staging; nothing it owns can be removed'], digest: '' } }
  }
  const owned = receiptEntries(receipt as ExistingDocument)
  const ids = [...owned.keys()]
  const result = await api.query(`{
    "docs": *[_id in $all],
    "inbound": *[references($ids) && !(_id in $all)]{_id}
  }`, { ids, all: [...new Set(ids.flatMap(id => [id, siblingId(id)]))] })
  if (!isPlainObject(result)) throw new StagingError('Staging removal preflight returned an unexpected shape.')
  const docs = new Map(asDocuments(result.docs).map(document => [document._id, document]))
  for (const item of Array.isArray(result.inbound) ? result.inbound : []) {
    if (isPlainObject(item)) blocked.push(`${String(item._id)} (not part of this package) references documents this package would remove`)
  }
  const remove: { id: string; rev: string }[] = []
  const alreadyAbsent: string[] = []
  for (const [id, digest] of owned) {
    const current = docs.get(id)
    const sibling = docs.get(siblingId(id))
    if (sibling && !owned.has(sibling._id)) blocked.push(`${sibling._id} exists (Studio edits); resolve it before removing ${id}`)
    if (!current) alreadyAbsent.push(id)
    else if (contentDigest(current) !== digest) blocked.push(`${id} was edited in staging after import; it will not be removed automatically`)
    else remove.push({ id, rev: current._rev })
  }
  const digest = sha256(Buffer.from(canonicalJson({ receipt: receipt._rev, remove, alreadyAbsent })))
  return { plan: { packageId: pkg.packageId, remove, alreadyAbsent, blocked, receipt: { rev: receipt._rev }, digest } }
}

export async function applyRemoval(pkg: LoadedPackage, confirm: string, options: StagingOptions): Promise<RemovalPlan & { removed: readonly string[]; stillPresent: readonly string[] }> {
  const api = client(options)
  const { plan } = await readRemoval(api, pkg)
  if (plan.blocked.length) throw new StagingError(`Removal is blocked:\n- ${plan.blocked.join('\n- ')}`)
  if (!confirm || confirm.length < 12 || !plan.digest.startsWith(confirm)) {
    throw new StagingError(`Confirmation does not match the current removal plan (${shortDigest(plan.digest)}).`)
  }
  const mutations: unknown[] = []
  for (const entry of plan.remove) {
    mutations.push({ patch: { id: entry.id, ifRevisionID: entry.rev, unset: [GUARD_FIELD] } }, { delete: { id: entry.id } })
  }
  mutations.push(
    { patch: { id: receiptId(pkg.packageId), ifRevisionID: plan.receipt!.rev, unset: [GUARD_FIELD] } },
    { delete: { id: receiptId(pkg.packageId) } },
  )
  await api.mutate(mutations)
  const ids = plan.remove.map(entry => entry.id)
  const remaining = asDocuments(await api.query('*[_id in $ids]', { ids: [...ids, receiptId(pkg.packageId)] })).map(document => document._id)
  return { ...plan, removed: ids.filter(id => !remaining.includes(id)), stillPresent: remaining }
}

export { shortDigest }
