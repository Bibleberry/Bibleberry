import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatCmsTeachingDate } from '../../src/cms/sanity/presentation.ts'
import type { CmsBlock, CmsScreen, CmsScripture } from '../../src/cms/sanity/types.ts'
import {
  isSameHeading,
  isEquivalentFocusScripture,
  resolveChallengePlayerCopy,
  resolveChallengeTeachingDate,
  resolveFocusScriptureFallback,
  resolveScripturePanelCopy,
  type ChallengePlayerChallenge,
} from '../../src/components/challenge/challengePlayerModel.ts'

function scripture(reference: string, id = reference): CmsScripture {
  return {
    id,
    reference,
    translation: 'WEBP',
    passage: `Synthetic passage text for ${reference}.`,
    textStatus: 'provided',
    practiceStatus: 'notConfigured',
  }
}

const scriptureBlock = (reference: string, id = `block-${reference}`): CmsBlock => ({
  id,
  type: 'scripture',
  requiredForCompletion: true,
  scripture: scripture(reference, `${id}:scripture`),
})

const statementBlock = (id: string): CmsBlock => ({
  id,
  type: 'statement',
  requiredForCompletion: true,
  text: 'Synthetic statement.',
})

function screen(id: string, blocks: CmsBlock[], title = `Screen ${id}`): CmsScreen {
  return { id, stepLabel: id, title, blocks }
}

function challenge(
  primary: CmsScripture,
  screens: CmsScreen[],
): Pick<ChallengePlayerChallenge, 'primaryScripture' | 'screens'> {
  return { primaryScripture: primary, screens }
}

test('the focus Scripture is not repeated when an authored screen already carries it', () => {
  const primary = scripture('John 1:1–5')
  // Opening-screen duplicate: the authored block is the only place the passage appears.
  assert.equal(
    resolveFocusScriptureFallback(challenge(primary, [screen('a', [scriptureBlock('John 1:1–5')]), screen('b', [])])),
    null,
  )
  // Meaningful placement later in the teaching also counts as representation.
  assert.equal(
    resolveFocusScriptureFallback(challenge(primary, [screen('a', [statementBlock('s')]), screen('b', [scriptureBlock('John 1:1-5')])])),
    null,
  )
})

test('the focus Scripture stays reachable when nothing authored carries it', () => {
  const primary = scripture('Psalm 23:1–2')
  assert.equal(
    resolveFocusScriptureFallback(challenge(primary, [screen('a', [statementBlock('s')])])),
    primary,
  )
  // A different passage on a screen does not stand in for the focus passage.
  assert.equal(
    resolveFocusScriptureFallback(challenge(primary, [screen('a', [scriptureBlock('Psalm 23:4')])])),
    primary,
  )
  // A passage that exists only inside a collapsed optional study is not visibly represented.
  const optional: CmsBlock = {
    id: 'opt',
    type: 'optionalExploration',
    requiredForCompletion: false,
    title: 'Deeper study',
    body: [],
    scriptures: [scripture('Psalm 23:1–2', 'opt-scripture')],
  }
  assert.equal(resolveFocusScriptureFallback(challenge(primary, [screen('a', [optional])])), primary)
})

test('an authored block represents the focus Scripture only when it is equivalent, not merely the same reference', () => {
  const focus = scripture('John 1:1–5')

  // Same passage: spacing, dash style, and case do not matter.
  assert.equal(isEquivalentFocusScripture(scripture(' john 1:1 - 5 '), focus), true)
  assert.equal(isEquivalentFocusScripture(scripture('Romans 8:28'), scripture('Romans 8:29')), false)

  // A reference-only block does not stand in for a provided primary quotation.
  const referenceOnly: CmsScripture = { ...scripture('John 1:1–5'), textStatus: 'referenceOnly', passage: undefined }
  assert.equal(isEquivalentFocusScripture(referenceOnly, focus), false)

  // A different translation is a different Scripture identity, in either direction.
  const otherTranslation: CmsScripture = { ...scripture('John 1:1–5'), translation: 'WEB' }
  assert.equal(isEquivalentFocusScripture(otherTranslation, focus), false)
  assert.equal(isEquivalentFocusScripture(focus, otherTranslation), false)

  // A reference-only primary is fully represented by an authored block with the same identity,
  // whether or not that block carries the quotation.
  const referenceOnlyFocus: CmsScripture = { ...scripture('John 1:1–5'), textStatus: 'referenceOnly', passage: undefined }
  assert.equal(isEquivalentFocusScripture(referenceOnly, referenceOnlyFocus), true)
  assert.equal(isEquivalentFocusScripture(scripture('John 1:1–5'), referenceOnlyFocus), true)
  // An unconfigured translation matches only another unconfigured one.
  const unconfigured: CmsScripture = { ...referenceOnlyFocus, translation: 'Not configured' }
  assert.equal(isEquivalentFocusScripture(unconfigured, { ...referenceOnlyFocus, translation: '' }), true)
  assert.equal(isEquivalentFocusScripture(unconfigured, referenceOnlyFocus), false)
})

test('the fallback keeps a provided focus quotation reachable behind a reference-only or other-translation block', () => {
  const primary = scripture('John 1:1–5')
  const referenceOnlyBlock: CmsBlock = {
    id: 'ro',
    type: 'scripture',
    requiredForCompletion: true,
    scripture: { ...scripture('John 1:1–5', 'ro:scripture'), textStatus: 'referenceOnly', passage: undefined },
  }
  const otherTranslationBlock: CmsBlock = {
    id: 'ot',
    type: 'scripture',
    requiredForCompletion: true,
    scripture: { ...scripture('John 1:1–5', 'ot:scripture'), translation: 'WEB' },
  }
  assert.equal(resolveFocusScriptureFallback(challenge(primary, [screen('a', [referenceOnlyBlock])])), primary)
  assert.equal(resolveFocusScriptureFallback(challenge(primary, [screen('a', [otherTranslationBlock])])), primary)
  // Equivalent representation anywhere still suppresses the fallback, and an equivalent block wins
  // even when a non-equivalent one precedes it.
  assert.equal(
    resolveFocusScriptureFallback(challenge(primary, [screen('a', [referenceOnlyBlock]), screen('b', [scriptureBlock('John 1:1–5')])])),
    null,
  )
})

test('a Challenge title is treated as duplicated only when the opening heading says the same thing', () => {
  assert.equal(isSameHeading('The Word Became Flesh', 'the word became flesh'), true)
  assert.equal(isSameHeading('The Word Became Flesh!', '  The Word, Became Flesh '), true)
  assert.equal(isSameHeading('The Word Became Flesh', 'In the Beginning'), false)
  assert.equal(isSameHeading('', ''), false)
})

test('the teaching date comes only from the calendar slot and is formatted as a civil date', () => {
  const slotted = resolveChallengeTeachingDate({
    calendarSlot: { monthId: '2026-12', publicationDate: '2026-12-03', dayOfMonth: 3 },
  })
  assert.deepEqual(slotted, { isoDate: '2026-12-03', label: 'Thursday, December 3, 2026' })

  // No fabricated dates: undated content and malformed slot dates show nothing.
  assert.equal(resolveChallengeTeachingDate({}), null)
  assert.equal(
    resolveChallengeTeachingDate({ calendarSlot: { monthId: '2026-12', publicationDate: '2026-02-31', dayOfMonth: 31 } }),
    null,
  )
  assert.equal(
    resolveChallengeTeachingDate({ calendarSlot: { monthId: '2026-12', publicationDate: 'December 3', dayOfMonth: 3 } }),
    null,
  )
})

test('teaching dates never shift with the runtime time zone', () => {
  const original = process.env.TZ
  try {
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/New_York', 'UTC']) {
      process.env.TZ = zone
      assert.equal(formatCmsTeachingDate('2026-12-01'), 'Tuesday, December 1, 2026', zone)
      assert.equal(formatCmsTeachingDate('2028-02-29'), 'Tuesday, February 29, 2028', zone)
    }
  } finally {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
  }
  assert.equal(formatCmsTeachingDate('2027-02-29'), null)
  // Years Date.UTC would silently remap (0–99) are not plausible teaching dates; omit rather than guess.
  assert.equal(formatCmsTeachingDate('0050-01-01'), null)
})

test('ordinary Scripture panels show the reference only; the translation stays in the Scripture metadata', () => {
  const provided = scripture('Romans 8:28')
  const ordinary = resolveScripturePanelCopy(provided)
  assert.equal(ordinary.citationLabel, 'Romans 8:28')
  assert.equal(ordinary.sectionLabel, null)
  assert.equal(provided.translation, 'WEBP')

  const focus = resolveScripturePanelCopy(provided, { primary: true })
  assert.equal(focus.sectionLabel, 'Focus Scripture')
  assert.equal(focus.ariaLabel, 'Focus Scripture')
  assert.equal(focus.citationLabel, 'Romans 8:28')
  assert.doesNotMatch(`${focus.sectionLabel} ${focus.citationLabel}`, /WEBP/)

  // Developer Studio and the local preview keep the translation for diagnosis.
  assert.equal(resolveScripturePanelCopy(provided, { primary: true, diagnostics: true }).sectionLabel, 'Focus Scripture · WEBP')
  assert.equal(resolveScripturePanelCopy(provided, { preview: true }).citationLabel, 'Romans 8:28 · WEBP')
})

test('the reader player copy carries no recurring explanation or visible progress label', () => {
  for (const diagnostics of [false, true]) {
    const copy = resolveChallengePlayerCopy({ diagnostics, returnOnFinish: !diagnostics })
    assert.deepEqual(Object.keys(copy).filter(key => /heading|note/i.test(key)), [])
  }
})
