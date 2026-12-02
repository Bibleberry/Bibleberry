import { createHash } from 'node:crypto'
import { readdir, realpath } from 'node:fs/promises'
import { z } from 'zod'
import { isPlainObject } from '../../src/gateway/projection.ts'
import { isReservedDate, isReservedIdentity, schemaErrors, text, token } from './contract.ts'
import type { Issue } from './contract.ts'
import { inspectDocument } from './documents.ts'
import type { PackageDocument } from './documents.ts'
import { decodeUtf8, InputError, parseDocuments, parseJson, readPackageFile, sha256 } from './packageFiles.ts'

/**
 * A content package is a private directory:
 *
 *   manifest.json        {"packageId": "gh-2026-12", "description"?: "...", "documents"?: ["documents.ndjson"]}
 *   *.ndjson | *.json    Sanity documents (all root-level files are read when `documents` is omitted)
 *   assets/...           images referenced as {"_type":"image","_sanityAsset":"image@file://./assets/x.png"}
 *
 * The package digest covers the manifest, every document file and every referenced asset, so a
 * plan or receipt can name the exact bytes it was made from.
 */

const manifestSchema = z.strictObject({
  packageId: token,
  description: text.optional(),
  documents: z.array(text).min(1).optional(),
})

export type LocalAssetFile = { readonly path: string; readonly bytes: Buffer; readonly sha256: string; readonly sha1: string; readonly mimeType: string }

export interface LoadedPackage {
  readonly packageId: string
  readonly description?: string
  readonly digest: string
  readonly documents: readonly PackageDocument[]
  readonly assets: ReadonlyMap<string, LocalAssetFile>
  /** Base IDs referenced by package documents that the package does not contain. */
  readonly externalReferences: readonly { id: string; path: string; expectedType?: string }[]
}

export type LoadResult =
  | { ok: true; package: LoadedPackage; warnings: Issue[] }
  | { ok: false; issues: Issue[]; warnings: Issue[] }

function imageMimeType(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return undefined
}

export async function loadPackage(directory: string): Promise<LoadResult> {
  const issues: Issue[] = []
  const warnings: Issue[] = []
  const report = (path: string, message: string) => issues.push({ path, message })
  const warn = (path: string, message: string) => warnings.push({ path, message })
  const fail = () => ({ ok: false as const, issues, warnings })

  let root: string
  try {
    root = await realpath(directory)
  } catch {
    report('package', 'could not open the package directory')
    return fail()
  }

  const digestParts: string[] = []
  let manifest: z.infer<typeof manifestSchema>
  try {
    const bytes = await readPackageFile(root, 'manifest.json', 'manifest.json')
    digestParts.push(`manifest.json:${sha256(bytes)}`)
    const parsed = manifestSchema.safeParse(parseJson(decodeUtf8(bytes, 'manifest.json'), 'manifest.json'))
    if (!parsed.success) {
      schemaErrors('manifest', parsed.error, report)
      return fail()
    }
    manifest = parsed.data
  } catch (error) {
    if (!(error instanceof InputError)) throw error
    report(error.path, error.message)
    return fail()
  }

  const files = manifest.documents ?? (await readdir(root, { withFileTypes: true }))
    .filter(entry => entry.isFile() && /\.(?:nd)?json$/.test(entry.name) && entry.name !== 'manifest.json')
    .map(entry => entry.name)
    .sort()
  if (files.length === 0) report('manifest.documents', 'no document files found')

  const documents: PackageDocument[] = []
  for (const file of files) {
    try {
      const bytes = await readPackageFile(root, file, `documents:${file}`)
      digestParts.push(`${file}:${sha256(bytes)}`)
      const rows = parseDocuments(bytes, file.endsWith('.ndjson') ? 'ndjson' : 'json', file)
      rows.forEach((row, index) => {
        const inspected = inspectDocument(row, `${file}[${index}]`, report, warn)
        if (inspected) documents.push(inspected)
      })
    } catch (error) {
      if (!(error instanceof InputError)) throw error
      report(error.path, error.message)
    }
  }

  const byBaseId = new Map<string, PackageDocument>()
  const slugs = new Map<string, string>()
  for (const document of documents) {
    if (byBaseId.has(document.baseId)) report(`${document.at}._id`, 'duplicate document (or draft/published pair) in the package')
    byBaseId.set(document.baseId, document)
    if (isReservedIdentity(document.baseId)) report(`${document.at}._id`, 'identity is reserved for the January 2027 staging rehearsal')
    if (document.slug) {
      const key = `${document.type}:${document.slug}`
      if (slugs.has(key)) report(`${document.at}.slug`, `slug already used by ${slugs.get(key)}`)
      slugs.set(key, document.baseId)
    }
    for (const field of ['yearMonth', 'publishOnDate', 'plannedYearMonth', 'releaseAt'] as const) {
      const value = document.raw[field]
      if (typeof value === 'string' && isReservedDate(value)) report(`${document.at}.${field}`, 'January 2027 is reserved for the staging rehearsal')
    }
  }

  // Calendar assignments: a Challenge belongs to at most one month and one slot.
  const assignedMonth = new Map<string, string>()
  for (const document of documents) {
    if (document.type !== 'monthlyPublication' || !Array.isArray(document.raw.slots)) continue
    document.raw.slots.forEach((slot, index) => {
      if (!isPlainObject(slot)) return
      const path = `${document.at}.slots[${index}]`
      if (typeof slot.date === 'string' && typeof document.raw.yearMonth === 'string'
        && (slot.date.slice(0, 7) !== document.raw.yearMonth || Number(slot.date.slice(8)) !== slot.dayOfMonth)) {
        report(`${path}.date`, 'slot date must fall in the month and match dayOfMonth')
      }
      if (slot.slotStatus === 'scheduled' && !isPlainObject(slot.challenge)) report(`${path}.challenge`, 'a scheduled slot needs a Challenge')
      if (slot.slotStatus === 'break' && slot.challenge !== undefined) report(`${path}.challenge`, 'a break slot has no Challenge')
      if (slot.slotStatus === 'withdrawn' && !slot.withdrawalReason) report(`${path}.withdrawalReason`, 'a withdrawn slot needs a reason')
      const challengeId = isPlainObject(slot.challenge) && typeof slot.challenge._ref === 'string' ? slot.challenge._ref : undefined
      if (!challengeId) return
      const previous = assignedMonth.get(challengeId)
      if (previous) report(`${path}.challenge`, `Challenge is already assigned in ${previous}`)
      assignedMonth.set(challengeId, `${document.baseId} ${String(slot.date)}`)
    })
  }

  // References resolve inside the package or are checked against staging before writing.
  const externalReferences: { id: string; path: string; expectedType?: string }[] = []
  for (const document of documents) {
    for (const ref of document.references) {
      if (ref.id === document.baseId) {
        report(ref.path, 'a document cannot reference itself')
        continue
      }
      if (isReservedIdentity(ref.id)) report(ref.path, 'reference to a reserved rehearsal identity')
      const target = byBaseId.get(ref.id)
      if (!target) {
        externalReferences.push({ id: ref.id, path: ref.path, ...(ref.expectedType ? { expectedType: ref.expectedType } : {}) })
        continue
      }
      if (ref.expectedType && target.type !== ref.expectedType) report(ref.path, `reference should point to a ${ref.expectedType}`)
      if (target.id.startsWith('drafts.') && !ref.weak) report(ref.path, 'a strong reference cannot point to a draft-only document')
    }
  }
  if (externalReferences.length) {
    warn('references', `${externalReferences.length} reference(s) point outside the package; apply checks they exist in staging`)
  }

  const assets = new Map<string, LocalAssetFile>()
  for (const document of documents) {
    for (const asset of document.assets) {
      if (assets.has(asset.path)) continue
      try {
        const bytes = await readPackageFile(root, asset.path, asset.at)
        const mimeType = imageMimeType(bytes)
        if (!mimeType) {
          report(asset.at, 'asset is not a PNG, JPEG or WebP image')
          continue
        }
        assets.set(asset.path, {
          path: asset.path, bytes, mimeType,
          sha256: sha256(bytes),
          sha1: createHash('sha1').update(bytes).digest('hex'),
        })
      } catch (error) {
        if (!(error instanceof InputError)) throw error
        report(error.path, error.message)
      }
    }
  }
  for (const asset of [...assets.values()].sort((a, b) => a.path < b.path ? -1 : 1)) {
    digestParts.push(`${asset.path}:${asset.sha256}`)
  }

  if (issues.length) return fail()
  return {
    ok: true,
    warnings,
    package: {
      packageId: manifest.packageId,
      ...(manifest.description ? { description: manifest.description } : {}),
      digest: sha256(Buffer.from(digestParts.join('\n'))),
      documents,
      assets,
      externalReferences,
    },
  }
}
