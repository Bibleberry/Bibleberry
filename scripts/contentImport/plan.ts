import { createHash } from 'node:crypto'
import { validateStagingTarget } from '../staging-fixtures.ts'
import { realpath } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { isPlainObject } from '../../src/gateway/projection.ts'
import { contractVersion, isReservedDate, isReservedIdentity, manifestSchema, schemaErrors, stagingTarget, stripDraftPrefix } from './contract.ts'
import type { Manifest, ReportIssue } from './contract.ts'
import { derivePublicationIntent, legacyDeliveryAdapter } from './deliveryAdapter.ts'
import type { DeliveryContractAdapter, DeliveryEvaluationClock } from './deliveryAdapter.ts'
import { inspectDocument } from './documents.ts'
import type { InspectedDocument } from './documents.ts'
import { decodeUtf8, InputError, parseDocuments, parseJson, readPackageFile, sha256 } from './packageFiles.ts'

export const PENDING_LIVE_INTERFACE =
  'SanityRawStagingTransport (separately authorized live adapter pending #504/#514/#515)'

export interface PlanImportOptions {
  readonly deliveryAdapter?: DeliveryContractAdapter
  readonly evaluationClock?: DeliveryEvaluationClock
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const pngIntegerMax = 0x7fffffff
const pngChunkOverhead = 12 // Length, type, and CRC fields.

function pngDimensions(bytes: Buffer): { width: number; height: number } | undefined {
  if (!bytes.subarray(0, pngSignature.length).equals(pngSignature)) return

  let offset = pngSignature.length
  let dimensions: { width: number; height: number } | undefined
  let imageData: 'before' | 'in' | 'after' = 'before'

  while (bytes.length - offset >= pngChunkOverhead) {
    const length = bytes.readUInt32BE(offset)
    if (length > pngIntegerMax || length > bytes.length - offset - pngChunkOverhead) return
    const typeOffset = offset + 4
    const dataOffset = typeOffset + 4
    const crcOffset = dataOffset + length
    const nextOffset = crcOffset + 4
    const type = bytes.toString('latin1', typeOffset, dataOffset)
    if (!/^[A-Za-z]{4}$/.test(type)
      || crc32(bytes.subarray(typeOffset, crcOffset)) !== bytes.readUInt32BE(crcOffset)) return

    if (!dimensions) {
      if (type !== 'IHDR' || length !== 13) return
      const width = bytes.readUInt32BE(dataOffset)
      const height = bytes.readUInt32BE(dataOffset + 4)
      if (!width || !height || width > pngIntegerMax || height > pngIntegerMax) return
      dimensions = { width, height }
    } else if (type === 'IHDR') {
      return
    } else if (type === 'IEND') {
      return length === 0 && nextOffset === bytes.length && imageData !== 'before' ? dimensions : undefined
    } else if (type === 'IDAT') {
      if (imageData === 'after') return
      imageData = 'in'
    } else if (imageData === 'in') {
      imageData = 'after'
    }
    offset = nextOffset
  }
}

function equalSet(actual: Iterable<string>, expected: string[]): boolean {
  const entries = new Set(actual)
  return new Set(expected).size === expected.length && entries.size === expected.length
    && expected.every(value => entries.has(value))
}

function referenceValue(value: unknown): unknown {
  return isPlainObject(value) ? value._ref : undefined
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    isPlainObject(entry) ? Object.fromEntries(Object.entries(entry).sort(([left], [right]) =>
      left < right ? -1 : left === right ? 0 : 1)) : entry)
}

export function canonicalDocumentSha256(document: Record<string, unknown>): string {
  return sha256(Buffer.from(canonicalJson(document)))
}

export async function planImport(directory: string, env: {
  SANITY_PROJECT_ID?: string
  SANITY_DATASET?: string
} = {}, options: PlanImportOptions = {}) {
  const adapter = options.deliveryAdapter ?? legacyDeliveryAdapter
  const issues: ReportIssue[] = []
  const report = (path: string, message: string) => issues.push({ path, message })
  const base = {
    contractVersion,
    mode: 'offline-dry-run',
    target: stagingTarget,
    deliveryContract: adapter.contractId,
    importReady: false,
    servicePreflight: 'not-run',
    delivery: 'not-run',
    pendingLiveInterface: PENDING_LIVE_INTERFACE,
  } as const
  const invalid = () => ({ ...base, packageValidation: 'failed' as const, issues })
  if (!validateStagingTarget(env).valid) {
    report('target', 'environment target must match the pinned staging target')
    return invalid()
  }

  let root: string
  try {
    root = await realpath(directory)
  } catch {
    report('package', 'could not resolve package directory')
    return invalid()
  }

  let manifest: Manifest
  let manifestBytes: Buffer
  let rows: unknown[]
  try {
    manifestBytes = await readPackageFile(root, 'manifest.json', 'manifest')
    const result = manifestSchema.safeParse(parseJson(decodeUtf8(manifestBytes, 'manifest'), 'manifest'))
    if (!result.success) {
      schemaErrors('manifest', result.error, report)
      return invalid()
    }
    manifest = result.data
    const bytes = await readPackageFile(root, manifest.payload.path, 'manifest.payload.path')
    if (sha256(bytes) !== manifest.payload.sha256) {
      report('manifest.payload.sha256', 'does not match the package payload')
      return invalid()
    }
    rows = parseDocuments(bytes, manifest.payload.format)
  } catch (error) {
    if (!(error instanceof InputError)) throw error
    report(error.path, error.message)
    return invalid()
  }

  const assets = new Map<string, Manifest['assets'][number]>()
  const assetPaths = new Set<string>()
  for (const [index, asset] of manifest.assets.entries()) {
    const path = `manifest.assets[${index}]`
    if (assets.has(asset.id) || assetPaths.has(asset.path)) report(path, 'duplicate asset ID or path')
    assets.set(asset.id, asset)
    assetPaths.add(asset.path)
    try {
      const bytes = await readPackageFile(root, asset.path, `${path}.path`)
      if (sha256(bytes) !== asset.sha256) report(`${path}.sha256`, 'does not match the asset bytes')
      const dimensions = pngDimensions(bytes)
      if (!dimensions) {
        report(`${path}.path`, 'invalid PNG chunk framing')
      } else {
        const hash = createHash('sha1').update(bytes).digest('hex')
        const expectedId = `image-${hash}-${dimensions.width}x${dimensions.height}-png`
        if (expectedId !== asset.id) report(`${path}.id`, 'content-derived image ID does not match')
      }
    } catch (error) {
      if (!(error instanceof InputError)) throw error
      report(error.path, error.message)
    }
  }

  const inventory = new Map<string, { entry: Manifest['documents'][number]; path: string }>()
  manifest.documents.forEach((entry, index) => {
    const path = `manifest.documents[${index}]`
    if (isReservedIdentity(entry.id)) report(`${path}.id`, 'identity is reserved for an existing staging rehearsal')
    if (entry.intendedMonth && isReservedDate(entry.intendedMonth)) report(`${path}.intendedMonth`, 'month is reserved for January 2027 rehearsal')
    if (inventory.has(entry.id)) report(`${path}.id`, 'duplicate document ID in inventory')
    inventory.set(entry.id, { entry, path })
    if (entry.slotDates.some(day => day.slice(0, 7) !== entry.intendedMonth)) {
      report(`${path}.slotDates`, 'slot dates must belong to the intended month')
    }
    if (new Set(entry.slotDates).size !== entry.slotDates.length) report(`${path}.slotDates`, 'duplicate slot date')
  })
  if (!equalSet(inventory.keys(), manifest.cleanup.documentIds)) {
    report('manifest.cleanup.documentIds', 'must list exactly the inventoried document IDs once each')
  }

  const documents = new Map<string, { document: InspectedDocument; path: string }>()
  const slugs = new Set<string>()
  rows.forEach((row, index) => {
    const path = `documents[${index}]`
    const document = inspectDocument(row, path, report, isReservedIdentity, isReservedDate)
    if (!document) return
    const baseId = stripDraftPrefix(document.id)
    if (documents.has(baseId)) report(`${path}._id`, 'duplicate document identity or draft/published pair')
    documents.set(baseId, { document, path })
    if (document.slug) {
      if (slugs.has(document.slug)) report(`${path}.slug.current`, 'duplicate document slug')
      slugs.add(document.slug)
    }
    const match = inventory.get(document.id)
    if (!match || match.entry.type !== document.type) {
      report(path, 'payload ID and type must match the manifest inventory')
    }
  })
  for (const [id, { path }] of inventory) {
    if (documents.get(stripDraftPrefix(id))?.document.id !== id) report(`${path}.id`, 'inventoried ID missing from payload')
  }

  const usedAssets = new Set<string>()
  const linkedSlots = new Map<string, string[]>()
  for (const { document, path } of documents.values()) {
    const { raw } = document
    const match = inventory.get(document.id)
    const declared = match?.entry
    for (const ref of document.references) {
      if (ref.asset) {
        if (!assets.has(ref.id)) report(ref.path, 'image asset is missing from the inventory')
        usedAssets.add(ref.id)
        continue
      }
      const target = documents.get(ref.id)?.document
      if (!target) report(ref.path, 'reference does not resolve within this package')
      else if (ref.expectedType && target.type !== ref.expectedType) report(ref.path, 'reference resolves to the wrong document type')
      else if (target.id.startsWith('drafts.') && (!document.id.startsWith('drafts.') || !ref.weak)) {
        report(ref.path, 'only a weak reference from a draft can point to a draft-only document')
      }
      if (ref.id === stripDraftPrefix(document.id)) report(ref.path, 'document cannot reference its own base ID')
    }
    if (match && !equalSet(document.references.filter(ref => !ref.asset).map(ref => ref.id), match.entry.references)) {
      report(`${match.path}.references`, 'must list exactly the referenced base document IDs once each')
    }
    if (document.type === 'monthlyPublication' && Array.isArray(raw.slots)) {
      const dates = new Set<string>()
      const challenges = new Set<unknown>()
      raw.slots.forEach((slot, index) => {
        if (!isPlainObject(slot) || typeof slot.date !== 'string') return
        const slotPath = `${path}.slots[${index}]`
        if (dates.has(slot.date)) report(`${slotPath}.date`, 'duplicate calendar slot date')
        dates.add(slot.date)
        if (slot.date.slice(0, 7) !== raw.yearMonth || Number(slot.date.slice(8)) !== slot.dayOfMonth) {
          report(`${slotPath}.date`, 'slot date must match its month and dayOfMonth')
        }
        const challenge = referenceValue(slot.challenge)
        if (slot.slotStatus === 'withdrawn' && !slot.withdrawalReason) {
          report(`${slotPath}.withdrawalReason`, 'withdrawn slot requires a reason')
        }
        if (slot.slotStatus === 'scheduled' && typeof challenge !== 'string') {
          report(`${slotPath}.challenge`, 'scheduled slot requires a Challenge reference')
        }
        if (typeof challenge === 'string') {
          if (challenges.has(challenge)) report(`${slotPath}.challenge`, 'Challenge is assigned to more than one slot')
          challenges.add(challenge)
          linkedSlots.set(challenge, [...(linkedSlots.get(challenge) ?? []), slot.date])
        }
      })
      if (declared && (declared.intendedMonth !== raw.yearMonth || !equalSet(dates, declared.slotDates))) {
        report(match.path, 'month and slot dates must match the monthly payload')
      }
      if (typeof raw.yearMonth === 'string' && (
        (raw.year !== undefined && raw.year !== Number(raw.yearMonth.slice(0, 4)))
        || (raw.month !== undefined && raw.month !== Number(raw.yearMonth.slice(5)))
      )) report(`${path}.yearMonth`, 'year and month fields must agree with yearMonth')
    }
    if (declared && !['monthlyPublication', 'challenge'].includes(document.type) && declared.slotDates.length) {
      report(`${match.path}.slotDates`, 'slot dates are supported only for months and Challenges')
    }
    if (declared && document.type === 'scriptureCard' && declared.intendedMonth !== (raw.plannedYearMonth ?? null)) {
      report(`${match.path}.intendedMonth`, 'must match plannedYearMonth when supplied')
    }
    const relatedMonth = referenceValue(raw.relatedMonth)
    if (declared && document.type === 'newsArticle' && typeof relatedMonth === 'string'
      && declared.intendedMonth !== relatedMonth.slice(6)) {
      report(`${match.path}.intendedMonth`, 'must match the related month')
    }
  }
  for (const [baseId, { document }] of documents) {
    const match = inventory.get(document.id)
    if (document.type !== 'challenge' || !match) continue
    const assigned = linkedSlots.get(baseId) ?? []
    if (assigned.length > 1 || !equalSet(assigned, match.entry.slotDates)) {
      report(`${match.path}.slotDates`, 'must agree with the single assigned Challenge slot')
    }
  }
  manifest.assets.forEach((asset, index) => {
    if (!usedAssets.has(asset.id)) report(`manifest.assets[${index}].id`, 'inventoried asset has no document reference')
  })

  if (issues.length) return invalid()
  const inspectedByBaseId = new Map<string, InspectedDocument>(
    [...documents.entries()].map(([baseId, entry]) => [baseId, entry.document]),
  )
  const deliveryAssessment = adapter.evaluateTranche(inspectedByBaseId, stagingTarget, options.evaluationClock)
  return {
    ...base,
    packageValidation: 'passed' as const,
    pendingValidation: [
      'pinned-WEBP (#514)',
      'v2-month-and-delivery-contract (#515)',
      'asset-legal-rights-and-pixel-decoding',
      'live-staging-authorization-and-service-adapter',
    ],
    deliveryAssessment,
    issues,
    plan: {
      packageId: manifest.packageId,
      testOnly: true,
      manifestSha256: sha256(manifestBytes),
      payloadSha256: manifest.payload.sha256,
      conflictPolicy: manifest.conflictPolicy,
      documents: [...documents.keys()].sort().map(baseId => {
        const { document } = documents.get(baseId)!
        const { entry } = inventory.get(document.id)!
        return {
          action: 'propose-create' as const,
          id: document.id,
          type: document.type,
          slug: document.slug,
          publicationIntent: derivePublicationIntent(document),
          conflictIds: [baseId, `drafts.${baseId}`],
          intendedMonth: entry.intendedMonth,
          slotDates: [...entry.slotDates].sort(),
          references: [...entry.references].sort(),
          strongReferences: [...new Set(document.references.filter(ref => !ref.asset && !ref.weak).map(ref => ref.id))].sort(),
          assets: [...new Set(document.references.filter(ref => ref.asset).map(ref => ref.id))].sort(),
          documentSha256: canonicalDocumentSha256(document.raw),
        }
      }),
      assets: [...assets.keys()].sort().map(id => ({ id, sha256: assets.get(id)!.sha256, action: 'inventory-only' as const })),
      cleanup: {
        owner: manifest.cleanup.owner,
        documentIds: [...manifest.cleanup.documentIds].sort(),
        assets: manifest.cleanup.assets,
        requiresOwnedRevisionAndReferenceCheck: true,
      },
    },
  }
}

export type PlanImportResult = Awaited<ReturnType<typeof planImport>>
export type PassedPlanImportResult = Extract<PlanImportResult, { packageValidation: 'passed' }>
