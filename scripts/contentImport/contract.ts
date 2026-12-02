import { z } from 'zod'
import { EXPECTED_DATASET, EXPECTED_PROJECT_ID } from '../staging-fixtures.ts'
import { isValidCivilDate, YEAR_MONTH_PATTERN } from '../../src/gateway/localRelease.ts'
import { parseMonthlyReleaseInstant } from '../../src/gateway/monthlyRelease.ts'

export const contractVersion = 1
export const v2ContractVersion = 2
export const supportedContractVersions = [1, 2] as const
export type ContractVersion = (typeof supportedContractVersions)[number]
export const stagingTarget = { projectId: EXPECTED_PROJECT_ID, dataset: EXPECTED_DATASET }
const documentId = /^(?:drafts\.)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/
const safeToken = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/
const imageId = /^image-[0-9a-f]{40}-[1-9][0-9]*x[1-9][0-9]*-png$/

export const documentType = z.enum(['challengeSeries', 'challenge', 'monthlyPublication', 'scriptureCard', 'newsArticle'])
export const token = z.string().regex(safeToken)
export const id = z.string().regex(documentId)
export const digest = z.string().regex(/^[0-9a-f]{64}$/)
export const slug = z.string().max(96).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const month = z.string().regex(YEAR_MONTH_PATTERN)
export const date = z.string().refine(isValidCivilDate)
export const utcInstant = z.string().refine(value => parseMonthlyReleaseInstant(value) !== undefined)
export const text = z.string().trim().min(1)
export const assetId = z.string().regex(imageId)

const manifestBaseShape = {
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
    references: z.array(id),
  })).min(1),
  assets: z.array(z.strictObject({
    id: assetId,
    path: text,
    sha256: digest,
    rights: z.strictObject({ attribution: text, basis: text, scope: z.literal('private-staging-test') }),
  })),
  conflictPolicy: z.literal('create-only'),
  cleanup: z.strictObject({ owner: token, documentIds: z.array(id), assets: z.literal('retain') }),
}

export const scriptureSourceSchema = z.strictObject({
  translation: z.literal('WEBP'),
  editionId: z.literal('engwebp'),
  artifactFormat: z.enum(['usfm-zip', 'vpl-zip']),
  artifactSha256: digest,
  sourceDate: date.optional(),
})

export const manifestV1Schema = z.strictObject({
  version: z.literal(1),
  ...manifestBaseShape,
})

export const manifestV2Schema = z.strictObject({
  version: z.literal(2),
  ...manifestBaseShape,
  scriptureSource: scriptureSourceSchema.optional(),
})

export const manifestSchema = z.discriminatedUnion('version', [manifestV1Schema, manifestV2Schema])

export type Manifest = z.infer<typeof manifestSchema>
export type ReportIssue = { path: string; message: string }
export type ReportError = (path: string, message: string) => void

export function untrustedField(field: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]{0,30}$/.test(field) ? field : '<field>'
}

export function schemaErrors(path: string, error: z.ZodError, report: ReportError, version: ContractVersion = 1): void {
  for (const issue of error.issues) {
    const field = issue.path.reduce<string>((prefix, part) =>
      typeof part === 'number' ? `${prefix}[${part}]` : `${prefix}.${untrustedField(String(part))}`, path)
    report(field, issue.code === 'unrecognized_keys'
      ? `contains fields outside the version ${version} contract`
      : `missing or invalid value for the version ${version} contract`)
  }
}

export function stripDraftPrefix(id: string): string {
  return id.replace(/^drafts\./, '')
}

export function isReservedIdentity(value: string): boolean {
  const base = stripDraftPrefix(value).toLowerCase()
  return /^(?:r05-3b-|drifting-comet-2027-01(?:-|$)|card-drifting-comet-2027-01(?:-|$)|(?:month|news-preview)-2027-01$)/.test(base)
}

export const isReservedDate = (value: string): boolean => value.startsWith('2027-01')
