import { z } from 'zod'
import { EXPECTED_DATASET, EXPECTED_PROJECT_ID } from '../staging-fixtures.ts'
import { isValidCivilDate, YEAR_MONTH_PATTERN } from '../../src/gateway/localRelease.ts'

/** The importer only ever writes to the private staging dataset. */
export const stagingTarget = { projectId: EXPECTED_PROJECT_ID, dataset: EXPECTED_DATASET } as const

/** Document types a content package may contain. */
export const documentTypes = ['challengeSeries', 'challenge', 'foundationReading', 'monthlyPublication', 'scriptureCard', 'newsArticle'] as const
export type DocumentType = (typeof documentTypes)[number]
export const documentType = z.enum(documentTypes)

const documentIdPattern = /^(?:drafts\.)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/
const keyPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/

export const token = z.string().regex(keyPattern)
export const id = z.string().regex(documentIdPattern)
export const slug = z.string().max(96).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const month = z.string().regex(YEAR_MONTH_PATTERN)
export const date = z.string().refine(isValidCivilDate)
export const text = z.string().trim().min(1)

export type Issue = { path: string; message: string }
export type Report = (path: string, message: string) => void

/** Field names come from untrusted files; keep them out of reports unless they are plain identifiers. */
export function safeField(field: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]{0,40}$/.test(field) ? field : '<field>'
}

export function schemaErrors(path: string, error: z.ZodError, report: Report): void {
  for (const issue of error.issues) {
    const at = issue.path.reduce<string>((prefix, part) =>
      typeof part === 'number' ? `${prefix}[${part}]` : `${prefix}.${safeField(String(part))}`, path)
    report(at, issue.code === 'unrecognized_keys'
      ? `unknown field(s): ${issue.keys.map(safeField).join(', ')}`
      : issue.message)
  }
}

export function stripDraftPrefix(value: string): string {
  return value.replace(/^drafts\./, '')
}

/**
 * Identities and dates held by the separately governed January 2027 staging rehearsal
 * (Drifting Comet) and the R05 synthetic fixtures. A content package must not touch them.
 */
export function isReservedIdentity(value: string): boolean {
  const base = stripDraftPrefix(value).toLowerCase()
  return /^(?:r05-3b-|drifting-comet-2027-01(?:-|$)|card-drifting-comet-2027-01(?:-|$)|(?:month|news-preview)-2027-01$)/.test(base)
}

export const isReservedDate = (value: string): boolean => value.startsWith('2027-01')
