import { z } from 'zod'
import { EXPECTED_DATASET, EXPECTED_PROJECT_ID } from '../staging-fixtures.ts'
import {
  isValidCivilDate,
  parseYearMonth,
  SANITY_IMAGE_ASSET_REF_PATTERN,
  SHA256_PATTERN,
  SLUG_TOKEN_PATTERN,
  stripDraftPrefix,
} from '../../studio/schemaTypes/monthlyHelpers.ts'

export const contractVersion = 1
export const stagingTarget = { projectId: EXPECTED_PROJECT_ID, dataset: EXPECTED_DATASET }
const documentId = /^(?:drafts\.)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/
const safeToken = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/
const imageId = /^image-[0-9a-f]{40}-[1-9][0-9]*x[1-9][0-9]*-png$/

export const documentType = z.enum(['challengeSeries', 'challenge', 'monthlyPublication', 'scriptureCard', 'newsArticle'])
export const token = z.string().regex(safeToken)
export const id = z.string().regex(documentId)
export const digest = z.string().regex(SHA256_PATTERN)
export const slug = z.string().max(96).regex(SLUG_TOKEN_PATTERN)
export const month = z.string().refine(value => parseYearMonth(value) !== null)
export const date = z.string().refine(isValidCivilDate)
export const text = z.string().trim().min(1)
export const referenceId = z.string().refine(value => id.safeParse(value).success)
export const assetId = z.string().regex(SANITY_IMAGE_ASSET_REF_PATTERN).regex(imageId)

export const manifestSchema = z.strictObject({
  version: z.literal(contractVersion),
  target: z.strictObject({
    projectId: z.literal(stagingTarget.projectId),
    dataset: z.literal(stagingTarget.dataset),
  }),
  packageId: token,
  provenance: z.strictObject({ testOnly: z.literal(true), source: text }),
  payload: z.strictObject({ path: text, format: z.enum(['json', 'ndjson']), sha256: digest }),
  documents: z.array(z.strictObject({
    id,
    type: documentType,
    intendedMonth: month.nullable(),
    slotDates: z.array(date),
    references: z.array(referenceId),
  })).min(1),
  assets: z.array(z.strictObject({
    id: assetId,
    path: text,
    sha256: digest,
    rights: z.strictObject({ attribution: text, basis: text, scope: z.literal('private-staging-test') }),
  })),
  conflictPolicy: z.literal('create-only'),
  cleanup: z.strictObject({ owner: token, documentIds: z.array(id), assets: z.literal('retain') }),
})

export type Manifest = z.infer<typeof manifestSchema>
export type ReportIssue = { path: string; message: string }
export type ReportError = (path: string, message: string) => void

export function untrustedField(field: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]{0,30}$/.test(field) ? field : '<field>'
}

export function schemaErrors(path: string, error: z.ZodError, report: ReportError): void {
  for (const issue of error.issues) {
    const field = issue.path.reduce<string>((prefix, part) =>
      typeof part === 'number' ? `${prefix}[${part}]` : `${prefix}.${untrustedField(String(part))}`, path)
    report(field, issue.code === 'unrecognized_keys'
      ? 'contains fields outside the version 1 contract'
      : 'missing or invalid value for the version 1 contract')
  }
}

export function isReservedIdentity(value: string): boolean {
  const base = stripDraftPrefix(value).toLowerCase()
  return /^(?:r05-3b-|drifting-comet-2027-01(?:-|$)|card-drifting-comet-2027-01(?:-|$)|(?:month|news-preview)-2027-01$)/.test(base)
}

export const isReservedDate = (value: string): boolean => value.startsWith('2027-01')
