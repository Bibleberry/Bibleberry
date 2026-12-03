import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MONTHLY_DETAIL_BY_ID_GROQ_QUERY,
  TRUSTED_AWARD_VERIFICATION_MONTH_GROQ_QUERY,
} from '../../src/gateway/query.ts'
import {
  evaluateMonthProgress,
  evaluateTrustedMonthAwardEligibility,
  validateAndProjectMonthDetail,
} from '../../src/gateway/monthlyProjection.ts'
import { canonical, challengeId, makeCard, makeTrustedMonth } from '../accountVerification/fixtures.ts'

const YM = '2026-09'
const AFTER = '2026-10-15'
const NOW = Date.parse('2026-10-15T12:00:00Z')
const OPTS = { sanityProjectId: '80016lrq', sanityDataset: 'staging' }

// --- Minimal evaluator for the `rosterFinalization{...}` projection of the REAL query strings. ---
function braceBlock(src: string, open: number): string {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i)
  }
  throw new Error('unbalanced projection')
}
function splitTop(body: string): string[] {
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of body) {
    if (ch === '{' || ch === '[') depth++
    if (ch === '}' || ch === ']') depth--
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) parts.push(cur.trim())
  return parts
}
function project(value: unknown, body: string): unknown {
  if (value === null || value === undefined || typeof value !== 'object') return null
  const out: Record<string, unknown> = {}
  for (const entry of splitTop(body)) {
    const aliased = entry.match(/^"([^"]+)":\s*(\w+)(\[\])?(?:\{([\s\S]*)\})?$/)
    const [name, source, isArray, sub] = aliased
      ? [aliased[1], aliased[2], aliased[3], aliased[4]]
      : [entry, entry, undefined, undefined]
    let v = (value as Record<string, unknown>)[source]
    if (v === undefined) v = null // GROQ yields null for a missing attribute / projection of null
    if (sub !== undefined && v !== null) {
      v = isArray
        ? Array.isArray(v) ? v.map(item => project(item, sub)) : null
        : project(v, sub)
    }
    out[name] = v
  }
  return out
}
function rosterProjectionOf(query: string): string {
  const idx = query.indexOf('"rosterFinalization": rosterFinalization{')
  assert.notEqual(idx, -1)
  return braceBlock(query, query.indexOf('{', idx + '"rosterFinalization": rosterFinalization'.length - 1))
}
/** Apply the query's actual rosterFinalization projection to a stored document. */
function viaQuery(query: string, stored: Record<string, unknown>) {
  return { ...stored, rosterFinalization: project(stored.rosterFinalization, rosterProjectionOf(query)) }
}

const ctx = { authorizedLocalDate: AFTER, effectiveTimeZone: 'UTC' }
function ordinaryFullMonth(doc: unknown): boolean {
  const r = validateAndProjectMonthDetail(doc, YM, ctx, OPTS, NOW)
  return r.ok && r.document.month.discoveries.some(d => d.kind === 'fullMonth')
}
function ordinaryProgressFullMonth(doc: unknown): boolean {
  const r = evaluateMonthProgress(doc, YM, ctx, COMPLETED, OPTS, NOW)
  return r.ok && r.document.discoveries.some(d => d.kind === 'fullMonth')
}
function trustedFullMonth(doc: unknown): boolean {
  const r = evaluateTrustedMonthAwardEligibility(doc, YM, AFTER, COMPLETED, OPTS, NOW)
  return r.ok && r.document.entries.some(e => e.kind === 'fullMonth')
}

const legacy = makeTrustedMonth(YM)
const baseChallenge = (day: number) => ({
  _id: challengeId(YM, day),
  _type: 'challenge',
  title: `V2 Day ${day}`,
  slug: `v2-day-${day}`,
  challengeType: 'teaching',
  releasePolicy: 'monthly',
  challengeReleaseEvidence: { releasePolicy: 'monthly' },
  withdrawn: false,
  primaryScripture: { reference: 'Psalm 23:1', translation: 'WEBP', textStatus: 'referenceOnly', practiceStatus: 'notConfigured' },
  screens: [{ _key: 's1', _type: 'challengeScreen', blocks: [{ _key: 'b1', _type: 'statementBlock', text: 'Teaching.' }] }],
  companionLinks: null,
  assignedMonthIds: [`month-${YM}`],
})
const scheduled = (day: number) => ({
  _key: `day-${String(day).padStart(2, '0')}`, dayOfMonth: day, date: `${YM}-${String(day).padStart(2, '0')}`,
  slotStatus: 'scheduled', rawChallengeRef: challengeId(YM, day),
  slotReleaseEvidence: { challenge: { _ref: challengeId(YM, day) } }, challenge: baseChallenge(day),
})
const withdrawnSlot = (day: number) => ({
  _key: `day-${String(day).padStart(2, '0')}`, dayOfMonth: day, date: `${YM}-${String(day).padStart(2, '0')}`,
  slotStatus: 'withdrawn', rawChallengeRef: challengeId(YM, day), withdrawalReason: 'Editorial withdrawal',
  hasWithdrawalReason: true, slotReleaseEvidence: { challenge: { _ref: challengeId(YM, day) } }, challenge: null,
})
/** Stored v2 month: days 1 and 2 active; day 3 withdrawn when `amended`. */
function storedV2(rosterFinalization: Record<string, unknown>, amended: boolean): Record<string, unknown> {
  return {
    _id: `month-${YM}`, _rev: 'rev0001', _type: 'monthlyPublication', yearMonth: YM, year: 2026, month: 9,
    title: 'V2 Month', publicationStatus: 'scheduled', withdrawn: false,
    releaseContractVersion: 2, availableAt: `${YM}-01T14:00:00Z`,
    releaseEvidence: { releaseContractVersion: 2, availableAt: `${YM}-01T14:00:00Z` },
    introduction: legacy.introduction,
    slots: [scheduled(1), scheduled(2), amended ? withdrawnSlot(3) : scheduled(3)],
    discoveries: [],
    fullMonthCard: { title: 'Complete September', rawCardRef: `card-${YM}-v2-full`, card: makeCard(`${YM}-v2-full`, 'monthlyFull', YM) },
    rosterFinalization,
  }
}
const COMPLETED = [canonical(YM, 1), canonical(YM, 2)]
const ids = (days: number[]) => days.map(d => challengeId(YM, d))
const rf = (rosterVersion: number, finalized: number[], extra: Record<string, unknown> = {}) => ({
  isFinalized: true, rosterVersion, finalizedAt: '2026-09-06T00:00:00Z', finalizedBy: 'Synthetic', finalizedChallengeIds: ids(finalized), ...extra,
})
const validPrior = { rosterVersion: 1, finalizedChallengeIds: ids([1, 2, 3]), supersededAt: '2026-09-05T00:00:00Z', reason: 'private note' }
const cases: ReadonlyArray<readonly [string, Record<string, unknown>, boolean]> = [
  ['v1, no history', storedV2(rf(1, [1, 2, 3]), false), true],
  ['v2 valid amendment', storedV2(rf(2, [1, 2], { priorRosters: [validPrior] }), true), true],
  ['v2 missing history', storedV2(rf(2, [1, 2]), true), false],
  ['v2 empty history', storedV2(rf(2, [1, 2], { priorRosters: [] }), true), false],
  ['v2 malformed version', storedV2(rf(2, [1, 2], { priorRosters: [{ ...validPrior, rosterVersion: 'one' }] }), true), false],
  ['v2 malformed supersededAt', storedV2(rf(2, [1, 2], { priorRosters: [{ ...validPrior, supersededAt: 'never' }] }), true), false],
  ['v2 malformed ids', storedV2(rf(2, [1, 2], { priorRosters: [{ ...validPrior, finalizedChallengeIds: [] }] }), true), false],
  ['v2 duplicate history version', storedV2(rf(3, [1, 2], { priorRosters: [validPrior, validPrior] }), true), false],
  ['v1 with unexpected history', storedV2(rf(1, [1, 2, 3], { priorRosters: [validPrior] }), false), false],
]

test('ordinary and trusted queries project the identical private roster history', () => {
  assert.equal(rosterProjectionOf(MONTHLY_DETAIL_BY_ID_GROQ_QUERY).replace(/\s+/g, ''), rosterProjectionOf(TRUSTED_AWARD_VERIFICATION_MONTH_GROQ_QUERY).replace(/\s+/g, ''))
  assert.match(rosterProjectionOf(MONTHLY_DETAIL_BY_ID_GROQ_QUERY), /priorRosters/)
})

for (const [name, stored, expected] of cases) {
  test(`roster parity through real query projections: ${name}`, () => {
    const ordinary = viaQuery(MONTHLY_DETAIL_BY_ID_GROQ_QUERY, stored)
    const trusted = viaQuery(TRUSTED_AWARD_VERIFICATION_MONTH_GROQ_QUERY, stored)
    assert.equal(ordinaryFullMonth(ordinary), expected, 'ordinary detail')
    assert.equal(ordinaryProgressFullMonth(ordinary), expected, 'ordinary progress')
    assert.equal(trustedFullMonth(trusted), expected, 'trusted verifier')
  })
}

test('private roster history is never exposed in ordinary responses', () => {
  const stored = storedV2(rf(2, [1, 2], { priorRosters: [validPrior] }), true)
  const r = validateAndProjectMonthDetail(viaQuery(MONTHLY_DETAIL_BY_ID_GROQ_QUERY, stored), YM, ctx, OPTS, NOW)
  assert.equal(r.ok, true)
  const json = JSON.stringify(r)
  assert.equal(json.includes('priorRosters'), false)
  assert.equal(json.includes('private note'), false)
  assert.equal(json.includes('supersededAt'), false)
})
