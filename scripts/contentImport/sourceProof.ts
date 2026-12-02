/**
 * Isolated metadata-only source-proof boundary for pinned WEBP (engwebp) Scripture inputs.
 *
 * Ownership boundary with Silver Thicket 2 (#514):
 * - Silver Thicket 2 owns the canonical shared Scripture verifier and extraction logic.
 * - Quartz River 3 (#513) does NOT implement a second competing Scripture extractor and
 *   NEVER marks pinned WEBP text validation as passed from a translation label, manifest
 *   digest, or injected test double alone.
 * - Until Silver Thicket 2's accepted canonical verifier is merged and integrated, any
 *   tranche containing embedded WEBP text or WEBP Scripture Cards remains held and
 *   reports `pinnedTextValidation: 'pending'`.
 */

export const PINNED_WEBP_SOURCE_METADATA = {
  translation: 'WEBP',
  editionId: 'engwebp',
  editionTitle: 'World English Bible',
  dialect: 'American',
  canonBooks: 66,
  divineNameConvention: 'LORD/GOD',
  textEdition: '2020 stable text edition',
  sourceDate: '2026-11-24',
  artifacts: {
    'usfm-zip': {
      url: 'https://ebible.org/Scriptures/engwebp_usfm.zip',
      sha256: 'a78b49d0faf717d128ff95ed89c237722197eaf70ba4f0c169d708795a43964d',
    },
    'vpl-zip': {
      url: 'https://ebible.org/Scriptures/engwebp_vpl.zip',
      sha256: '8970a1482027f9417305ed3a4ff5166548fb36ad2dcdad29c041de294c3ac506',
    },
  },
} as const

export type PinnedWebpArtifactFormat = keyof typeof PINNED_WEBP_SOURCE_METADATA.artifacts

export interface ScriptureSourceProofSourcePin {
  readonly translation: 'WEBP'
  readonly editionId: 'engwebp'
  readonly artifactFormat: PinnedWebpArtifactFormat
  readonly artifactSha256: string
  readonly sourceDate?: string
}

export interface ScriptureSourceProofRequestItem {
  readonly documentId: string
  readonly path: string
  readonly kind: 'challenge-passage' | 'scripture-card-citation'
  readonly book?: string
  readonly reference: string
  readonly translation: 'WEBP'
  readonly passage?: string
  readonly accessibleTranscription?: string
  readonly quotedPassages?: readonly {
    readonly reference: string
    readonly text: string
  }[]
  readonly usageRightsConfirmed: boolean
}

export type ScriptureSourceProofItemStatus =
  | 'verified'
  | 'mismatch'
  | 'unsupported-reference'
  | 'pending-canonical-verifier'

export interface ScriptureSourceProofVerificationItemResult {
  readonly documentId: string
  readonly path: string
  readonly status: ScriptureSourceProofItemStatus
  readonly reason?: string
}

/**
 * Forward-compatible interface for Silver Thicket 2's forthcoming canonical verifier.
 * Test doubles must declare `authority: 'test-double'`; neither test doubles nor
 * unintegrated injected verifiers can certify pinned WEBP text validation as passed
 * in Quartz River 3.
 */
export interface ScriptureSourceProofVerifier {
  readonly verifierId: string
  readonly authority: 'canonical-shared-verifier' | 'test-double'
  readonly editionId: 'engwebp'
  readonly pinnedArtifactSha256: string
  verifyEmbeddedScripture(request: {
    readonly sourcePin: ScriptureSourceProofSourcePin
    readonly items: readonly ScriptureSourceProofRequestItem[]
  }): Promise<readonly ScriptureSourceProofVerificationItemResult[]> | readonly ScriptureSourceProofVerificationItemResult[]
}

export type TrancheSourceProofStatus =
  | 'not-required'
  | 'pending-canonical-verifier'
  | 'invalid-source-pin'
  | 'verification-failed'

export type PinnedTextValidationState =
  | 'not-applicable'
  | 'pending'
  | 'failed'

export interface PlanSourceProofBinding {
  readonly status: TrancheSourceProofStatus
  readonly pinnedTextValidation: PinnedTextValidationState
  readonly held: boolean
  readonly canonicalVerifierAvailable: false
  readonly embeddedWebpItemCount: number
  readonly verifierId: string | null
  readonly sourcePin: ScriptureSourceProofSourcePin | null
}

export interface TrancheSourceProofAssessment extends PlanSourceProofBinding {
  readonly holdReasons: readonly string[]
  readonly heldDocumentIds: readonly string[]
  readonly itemResults: readonly ScriptureSourceProofVerificationItemResult[]
}

export function isPinnedWebpArtifactDigest(format: PinnedWebpArtifactFormat, sha256: string): boolean {
  return PINNED_WEBP_SOURCE_METADATA.artifacts[format].sha256 === sha256
}

export async function evaluateScriptureSourceProof(
  items: readonly ScriptureSourceProofRequestItem[],
  sourcePin: ScriptureSourceProofSourcePin | undefined,
  verifier?: ScriptureSourceProofVerifier,
): Promise<TrancheSourceProofAssessment> {
  if (items.length === 0) {
    return {
      status: 'not-required',
      pinnedTextValidation: 'not-applicable',
      held: false,
      canonicalVerifierAvailable: false,
      embeddedWebpItemCount: 0,
      verifierId: null,
      sourcePin: sourcePin ?? null,
      holdReasons: [],
      heldDocumentIds: [],
      itemResults: [],
    }
  }

  const uniqueDocIds = [...new Set(items.map(item => item.documentId))].sort()

  if (
    !sourcePin
    || sourcePin.translation !== 'WEBP'
    || sourcePin.editionId !== 'engwebp'
    || !isPinnedWebpArtifactDigest(sourcePin.artifactFormat, sourcePin.artifactSha256)
  ) {
    return {
      status: 'invalid-source-pin',
      pinnedTextValidation: 'failed',
      held: true,
      canonicalVerifierAvailable: false,
      embeddedWebpItemCount: items.length,
      verifierId: verifier?.verifierId ?? null,
      sourcePin: sourcePin ?? null,
      holdReasons: ['missing-or-unpinned-webp-source-metadata'],
      heldDocumentIds: uniqueDocIds,
      itemResults: items.map(item => ({
        documentId: item.documentId,
        path: item.path,
        status: 'pending-canonical-verifier',
        reason: 'missing or unpinned engwebp source metadata',
      })),
    }
  }

  if (!verifier) {
    return {
      status: 'pending-canonical-verifier',
      pinnedTextValidation: 'pending',
      held: true,
      canonicalVerifierAvailable: false,
      embeddedWebpItemCount: items.length,
      verifierId: null,
      sourcePin,
      holdReasons: ['canonical-scripture-verifier-unavailable (#514)'],
      heldDocumentIds: uniqueDocIds,
      itemResults: items.map(item => ({
        documentId: item.documentId,
        path: item.path,
        status: 'pending-canonical-verifier',
        reason: 'Silver Thicket 2 (#514) canonical verifier not yet integrated',
      })),
    }
  }

  if (verifier.editionId !== 'engwebp' || verifier.pinnedArtifactSha256 !== sourcePin.artifactSha256) {
    return {
      status: 'verification-failed',
      pinnedTextValidation: 'failed',
      held: true,
      canonicalVerifierAvailable: false,
      embeddedWebpItemCount: items.length,
      verifierId: verifier.verifierId,
      sourcePin,
      holdReasons: ['verifier-source-pin-mismatch'],
      heldDocumentIds: uniqueDocIds,
      itemResults: items.map(item => ({
        documentId: item.documentId,
        path: item.path,
        status: 'mismatch',
        reason: 'verifier source pin does not match manifest scriptureSource',
      })),
    }
  }

  let rawResults: readonly ScriptureSourceProofVerificationItemResult[]
  try {
    rawResults = await verifier.verifyEmbeddedScripture({ sourcePin, items })
  } catch {
    return {
      status: 'verification-failed',
      pinnedTextValidation: 'failed',
      held: true,
      canonicalVerifierAvailable: false,
      embeddedWebpItemCount: items.length,
      verifierId: verifier.verifierId,
      sourcePin,
      holdReasons: ['verifier-execution-failed'],
      heldDocumentIds: uniqueDocIds,
      itemResults: items.map(item => ({
        documentId: item.documentId,
        path: item.path,
        status: 'pending-canonical-verifier',
        reason: 'verifier invocation threw an error',
      })),
    }
  }

  const expectedKeys = new Set(items.map(item => `${item.documentId}\0${item.path}`))
  const seenKeys = new Set<string>()
  let malformed = !Array.isArray(rawResults) || rawResults.length !== items.length
  const failedItems: ScriptureSourceProofVerificationItemResult[] = []

  if (!malformed) {
    for (const entry of rawResults) {
      const key = `${entry?.documentId}\0${entry?.path}`
      if (
        !entry
        || typeof entry.documentId !== 'string'
        || typeof entry.path !== 'string'
        || !expectedKeys.has(key)
        || seenKeys.has(key)
        || !['verified', 'mismatch', 'unsupported-reference', 'pending-canonical-verifier'].includes(entry.status)
      ) {
        malformed = true
        break
      }
      seenKeys.add(key)
      if (entry.status === 'mismatch' || entry.status === 'unsupported-reference') {
        failedItems.push(entry)
      }
    }
  }

  if (malformed) {
    return {
      status: 'verification-failed',
      pinnedTextValidation: 'failed',
      held: true,
      canonicalVerifierAvailable: false,
      embeddedWebpItemCount: items.length,
      verifierId: verifier.verifierId,
      sourcePin,
      holdReasons: ['malformed-verifier-response'],
      heldDocumentIds: uniqueDocIds,
      itemResults: items.map(item => ({
        documentId: item.documentId,
        path: item.path,
        status: 'pending-canonical-verifier',
        reason: 'malformed verifier response',
      })),
    }
  }

  if (failedItems.length > 0) {
    return {
      status: 'verification-failed',
      pinnedTextValidation: 'failed',
      held: true,
      canonicalVerifierAvailable: false,
      embeddedWebpItemCount: items.length,
      verifierId: verifier.verifierId,
      sourcePin,
      holdReasons: ['scripture-source-proof-mismatch'],
      heldDocumentIds: uniqueDocIds,
      itemResults: rawResults.map(entry => ({
        documentId: entry.documentId,
        path: entry.path,
        status: entry.status === 'verified' ? 'pending-canonical-verifier' : entry.status,
        ...(entry.reason ? { reason: entry.reason } : {}),
      })),
    }
  }

  // Fail closed: Quartz River 3 does not ship Silver Thicket 2's canonical verifier.
  // Neither a test double nor an unintegrated caller-supplied verifier may mark
  // pinned WEBP text validation as passed.
  const holdReason = verifier.authority === 'test-double'
    ? 'test-double-cannot-certify-pinned-webp (#514)'
    : 'canonical-scripture-verifier-not-integrated (#514)'

  return {
    status: 'pending-canonical-verifier',
    pinnedTextValidation: 'pending',
    held: true,
    canonicalVerifierAvailable: false,
    embeddedWebpItemCount: items.length,
    verifierId: verifier.verifierId,
    sourcePin,
    holdReasons: [holdReason],
    heldDocumentIds: uniqueDocIds,
    itemResults: rawResults.map(entry => ({
      documentId: entry.documentId,
      path: entry.path,
      status: 'pending-canonical-verifier',
      reason: holdReason,
    })),
  }
}

export function toPlanSourceProofBinding(assessment: TrancheSourceProofAssessment): PlanSourceProofBinding {
  return {
    status: assessment.status,
    pinnedTextValidation: assessment.pinnedTextValidation,
    held: assessment.held,
    canonicalVerifierAvailable: assessment.canonicalVerifierAvailable,
    embeddedWebpItemCount: assessment.embeddedWebpItemCount,
    verifierId: assessment.verifierId,
    sourcePin: assessment.sourcePin,
  }
}
