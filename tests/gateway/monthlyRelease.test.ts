import assert from 'node:assert/strict'
import test from 'node:test'
import { monthlyReleaseContract, parseMonthlyReleaseInstant, validateMonthlySchedule } from '../../src/gateway/monthlyRelease.ts'

function slot(day: number, fields: Record<string, unknown>) {
  const dayText = String(day).padStart(2, '0')
  return { _key: `day-${dayText}`, dayOfMonth: day, date: `2028-02-${dayText}`, ...fields }
}

function scheduled(day: number, id = `challenge-${day}`) {
  return slot(day, { slotStatus: 'scheduled', challenge: { _ref: id } })
}

function month(slots: unknown[] = []) {
  return {
    _id: 'month-2028-02',
    yearMonth: '2028-02',
    year: 2028,
    month: 2,
    releaseContractVersion: 2,
    availableAt: '2028-01-30T15:00:00Z',
    slots,
  }
}

test('classifies only unmarked documents as legacy', () => {
  assert.equal(monthlyReleaseContract({ slots: [scheduled(1)] }), 'legacy')
  assert.equal(monthlyReleaseContract(month()), 'v2')
  for (const input of [
    { releaseContractVersion: null },
    { releaseContractVersion: undefined },
    { releaseContractVersion: '2' },
    { releaseContractVersion: 3 },
    { availableAt: null },
    { previewAvailableAt: '2028-01-30T15:00:00Z' },
    { slots: [slot(1, { slotStatus: 'break' })] },
    { slots: [{ ...scheduled(1), availableAt: null }] },
  ]) {
    assert.equal(monthlyReleaseContract(input), 'invalid')
  }
})

test('parses strict UTC instants without accepting normalized calendar dates', () => {
  assert.equal(parseMonthlyReleaseInstant('2028-02-29T12:00:00.1Z'), Date.UTC(2028, 1, 29, 12, 0, 0, 100))
  for (const input of [
    '2027-02-29T12:00:00Z', '2028-02-30T12:00:00Z', '2028-02-29T24:00:00Z',
    '2028-02-29T00:00:60Z', '2028-02-29T00:00:00+00:00', '2028-02-29T00:00:00.0001Z',
    '2028-02-29T00:00:00z', '2028-02-29T00:00Z', null,
  ]) {
    assert.equal(parseMonthlyReleaseInstant(input), undefined)
  }
})

test('validates an incrementally populated month and a sparse 25-Challenge month', () => {
  const preview = { ...month(), previewAvailableAt: '2028-01-29T15:00:00Z' }
  assert.deepEqual(validateMonthlySchedule(preview), {
    ok: true,
    availableAt: Date.UTC(2028, 0, 30, 15),
    previewAvailableAt: Date.UTC(2028, 0, 29, 15),
    slots: [],
  })
  assert.equal(validateMonthlySchedule(month([scheduled(29)])).ok, true)
  const slots = Array.from({ length: 26 }, (_, i) =>
    i === 8 ? slot(i + 1, { slotStatus: 'break' }) : scheduled(i + 1),
  )
  const batch = { ...scheduled(27), availableAt: '2028-02-03T16:00:00Z' }
  const result = validateMonthlySchedule(month([batch, ...slots.reverse().filter(row => row.dayOfMonth !== 26)]))
  assert.ok(result.ok)
  assert.equal(result.slots.length, 26)
  assert.equal(result.slots.filter(row => row.status === 'scheduled').length, 25)
  assert.deepEqual(result.slots[8], { status: 'break', date: '2028-02-09', dayOfMonth: 9 })
  assert.deepEqual(result.slots.at(-1), {
    status: 'scheduled', date: '2028-02-27', dayOfMonth: 27, challengeId: 'challenge-27',
    availableAt: Date.UTC(2028, 1, 3, 16),
  })
})

test('rejects an ambiguous roster or malformed release metadata', () => {
  for (const input of [
    month([scheduled(30)]),
    month([{ ...scheduled(1), _key: 'day-02' }]),
    month([{ ...scheduled(1), date: '2028-03-01' }]),
    month([scheduled(1), scheduled(1, 'different')]),
    month([scheduled(1), scheduled(2, 'challenge-1')]),
    month([slot(1, { slotStatus: 'scheduled' })]),
    month([scheduled(1, 'drafts.challenge')]),
    month([{ ...scheduled(1), slotStatus: 'break' }]),
    month([slot(1, { slotStatus: 'break', availableAt: null })]),
    month([{ ...scheduled(1), availableAt: '2028-01-30T14:59:59.999Z' }]),
    month([{ ...scheduled(1), slotStatus: 'withdrawn' }]),
    { ...month(), _id: 'drafts.month-2028-02' },
    { ...month(), previewAvailableAt: '2028-01-30T15:00:00.001Z' },
    { ...month(), previewAvailableAt: null },
    { ...month(), slots: null },
  ]) {
    assert.equal(validateMonthlySchedule(input).ok, false)
  }
})

test('retains private withdrawal membership without a scheduled instant', () => {
  const result = validateMonthlySchedule(month([
    { ...scheduled(1), slotStatus: 'withdrawn', withdrawalReason: 'Editorial withdrawal' },
  ]))
  assert.ok(result.ok)
  assert.deepEqual(result.slots, [{
    date: '2028-02-01', dayOfMonth: 1, status: 'withdrawn', challengeId: 'challenge-1',
  }])
})
