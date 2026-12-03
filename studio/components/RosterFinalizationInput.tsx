import {useState, type CSSProperties} from 'react'
import {set, useFormValue, type ObjectInputProps} from 'sanity'
import {
  computeRosterFinalizationTransition,
  doesRosterMatchScheduled,
  extractScheduledChallengeIds,
  hasCommittedRoster,
  type RosterFinalizationValue,
  type SlotLike,
} from './rosterFinalizationHelpers'

const barStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  marginBottom: '12px',
  padding: '10px 12px',
  border: '1px solid rgba(128, 128, 128, 0.35)',
  borderRadius: '6px',
  fontSize: '13px',
  lineHeight: 1.45,
}

const rowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px',
}

const inputStyle: CSSProperties = {
  flex: '1 1 220px',
  minWidth: '180px',
  padding: '6px 8px',
  borderRadius: '4px',
  border: '1px solid rgba(128, 128, 128, 0.45)',
  background: 'transparent',
  color: 'inherit',
  fontSize: '13px',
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
  const [amendmentReason, setAmendmentReason] = useState('')
  const rawSlots = useFormValue(['slots'])
  const slots = Array.isArray(rawSlots) ? (rawSlots as SlotLike[]) : []
  const scheduledIds = extractScheduledChallengeIds(slots)

  const current = (props.value ?? {}) as RosterFinalizationValue
  const currentIds = Array.isArray(current.finalizedChallengeIds)
    ? current.finalizedChallengeIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : []
  const currentVersion =
    typeof current.rosterVersion === 'number'
    && Number.isInteger(current.rosterVersion)
    && current.rosterVersion >= 1
      ? current.rosterVersion
      : 1
  const committed = hasCommittedRoster(current)
  const matches = doesRosterMatchScheduled(current, scheduledIds)
  const requiresAmendment = committed && !matches

  const handleInitialSync = () => {
    if (props.readOnly) return
    const result = computeRosterFinalizationTransition(current, scheduledIds)
    if (result.kind !== 'initialFinalization') return
    props.onChange(set(result.nextValue))
  }

  const handleAmendment = () => {
    if (props.readOnly) return
    const result = computeRosterFinalizationTransition(current, scheduledIds, {amendmentReason})
    if (result.kind !== 'amendment') return
    props.onChange(set(result.nextValue))
    setAmendmentReason('')
  }

  return (
    <div>
      <div style={barStyle}>
        <div style={rowStyle}>
          <span>
            {scheduledIds.length === 0
              ? 'Add scheduled Challenges under Calendar slots before finalizing the full-month roster.'
              : matches
                ? `Finalized roster (v${currentVersion}) matches all ${scheduledIds.length} scheduled calendar slot${scheduledIds.length === 1 ? '' : 's'}.`
                : requiresAmendment
                  ? `Roster v${currentVersion} is already committed (${currentIds.length} ID${currentIds.length === 1 ? '' : 's'} vs ${scheduledIds.length} scheduled slot${scheduledIds.length === 1 ? '' : 's'}). Changing a committed roster requires an explicit amendment (v${currentVersion + 1}) with a recorded reason.`
                  : `${scheduledIds.length} scheduled calendar slot${scheduledIds.length === 1 ? '' : 's'} ready for initial roster finalization (v1).`}
          </span>
          {!requiresAmendment && (
            <button
              type="button"
              style={buttonStyle}
              disabled={props.readOnly || scheduledIds.length === 0 || matches}
              onClick={handleInitialSync}
            >
              {matches
                ? `Roster v${currentVersion} synced`
                : 'Finalize roster from scheduled slots (v1)'}
            </button>
          )}
        </div>
        {requiresAmendment && (
          <div style={rowStyle}>
            <input
              type="text"
              style={inputStyle}
              value={amendmentReason}
              disabled={props.readOnly || scheduledIds.length === 0}
              placeholder="Amendment reason (required to supersede committed roster)"
              aria-label="Roster amendment reason"
              onChange={event => setAmendmentReason(event.target.value)}
            />
            <button
              type="button"
              style={buttonStyle}
              disabled={props.readOnly || scheduledIds.length === 0 || amendmentReason.trim().length === 0}
              onClick={handleAmendment}
            >
              Record roster amendment (v{currentVersion + 1})
            </button>
          </div>
        )}
      </div>
      {props.renderDefault(props)}
    </div>
  )
}
