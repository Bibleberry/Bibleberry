import type {CSSProperties} from 'react'
import {set, useFormValue, type ObjectInputProps} from 'sanity'
import {stripDraftPrefix} from '../schemaTypes/monthlyHelpers'

type SlotLike = {
  slotStatus?: unknown
  challenge?: {_ref?: unknown}
}

type RosterFinalizationValue = {
  isFinalized?: unknown
  rosterVersion?: unknown
  finalizedAt?: unknown
  finalizedBy?: unknown
  finalizedChallengeIds?: unknown
  priorRosters?: unknown
}

const barStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px',
  marginBottom: '12px',
  padding: '10px 12px',
  border: '1px solid rgba(128, 128, 128, 0.35)',
  borderRadius: '6px',
  fontSize: '13px',
  lineHeight: 1.45,
}

const buttonStyle: CSSProperties = {
  padding: '6px 12px',
  borderRadius: '4px',
  border: '1px solid currentColor',
  background: 'transparent',
  color: 'inherit',
  fontSize: '13px',
  fontWeight: 600,
  cursor: 'pointer',
}

export function RosterFinalizationInput(props: ObjectInputProps) {
  const rawSlots = useFormValue(['slots'])
  const slots = Array.isArray(rawSlots) ? (rawSlots as SlotLike[]) : []

  const scheduledIds: string[] = []
  const seen = new Set<string>()
  for (const slot of slots) {
    if (slot?.slotStatus !== 'scheduled') continue
    const ref = typeof slot.challenge?._ref === 'string' ? slot.challenge._ref.trim() : ''
    if (!ref) continue
    const baseId = stripDraftPrefix(ref)
    if (!baseId || seen.has(baseId)) continue
    seen.add(baseId)
    scheduledIds.push(baseId)
  }

  const current = (props.value ?? {}) as RosterFinalizationValue
  const currentIds = Array.isArray(current.finalizedChallengeIds)
    ? current.finalizedChallengeIds.filter((id): id is string => typeof id === 'string')
    : []
  const currentSet = new Set(currentIds)
  const matches =
    current.isFinalized === true
    && currentIds.length === scheduledIds.length
    && scheduledIds.every(id => currentSet.has(id))

  const handleSync = () => {
    if (props.readOnly || scheduledIds.length === 0) return
    const existingVersion =
      typeof current.rosterVersion === 'number'
      && Number.isInteger(current.rosterVersion)
      && current.rosterVersion >= 1
        ? current.rosterVersion
        : 1

    props.onChange(
      set({
        ...current,
        isFinalized: true,
        rosterVersion: existingVersion,
        finalizedAt: new Date().toISOString(),
        finalizedChallengeIds: scheduledIds,
      }),
    )
  }

  return (
    <div>
      <div style={barStyle}>
        <span>
          {scheduledIds.length === 0
            ? 'Add scheduled Challenges under Calendar slots before finalizing the full-month roster.'
            : matches
              ? `Finalized roster matches all ${scheduledIds.length} scheduled calendar slot${scheduledIds.length === 1 ? '' : 's'}.`
              : `${scheduledIds.length} scheduled calendar slot${scheduledIds.length === 1 ? '' : 's'} found · Finalized roster currently lists ${currentIds.length} ID${currentIds.length === 1 ? '' : 's'}.`}
        </span>
        <button
          type="button"
          style={buttonStyle}
          disabled={props.readOnly || scheduledIds.length === 0}
          onClick={handleSync}
        >
          Sync finalized roster from scheduled slots
        </button>
      </div>
      {props.renderDefault(props)}
    </div>
  )
}
