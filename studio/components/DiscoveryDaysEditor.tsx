import {useId, useState, type ComponentPropsWithRef} from 'react'
import {resolveDiscoveryDays, type DayResult, type ResolvedDay} from './discoveryDays'

type Props = {
  calendar?: readonly DayResult[]
  savedIds: readonly (string | undefined)[]
  readOnly?: boolean
  loadFailed?: boolean
  elementProps?: Pick<ComponentPropsWithRef<'input'>, 'id' | 'onFocus' | 'onBlur' | 'ref'>
  onApply: (days: ResolvedDay[]) => void
}

export function DiscoveryDaysEditor({calendar, savedIds, readOnly, loadFailed, elementProps, onApply}: Props) {
  const generatedId = useId()
  const inputId = elementProps?.id ?? generatedId
  const [edit, setEdit] = useState<{text: string; baseline: string} | null>(null)
  const baseline = JSON.stringify([calendar, savedIds])
  const current = savedIds.map(id => calendar?.find(day => 'resolved' in day && day.resolved.id === id))
  const allResolved = current.every(day => day && 'resolved' in day)
  const savedText = allResolved ? current.map(day => day && 'resolved' in day ? day.resolved.day : '').join(', ') : ''
  const stale = edit !== null && edit.baseline !== baseline
  const result = edit && calendar ? resolveDiscoveryDays(edit.text, calendar) : null
  const error = stale ? 'The calendar or saved requirements changed. Cancel and check the current assignments before editing again.'
    : result && 'error' in result ? result.error : undefined
  const canApply = !readOnly && !stale && result && 'days' in result

  function apply() {
    if (!canApply) return
    onApply(result.days)
    setEdit(null)
  }

  return (
    <div style={{display: 'grid', gap: 8}}>
      {(calendar || loadFailed) && savedIds.length > 0 && (
        <div>
          <strong>Saved qualifying Challenges</strong>
          <ul>
            {current.map((day, index) => (
              <li key={index}>
                {day && 'resolved' in day
                  ? `${day.resolved.date} · ${day.resolved.title}`
                  : `Unresolved saved reference: ${savedIds[index] || 'missing Challenge ID'}`}
              </li>
            ))}
          </ul>
          {!allResolved && <p>Review the current calendar and enter a complete replacement to correct unresolved references.</p>}
        </div>
      )}
      {!calendar && <span role="status">{loadFailed ? 'Could not verify the assigned Challenges.' : 'Checking assigned Challenges…'}</span>}
      {calendar?.length === 0 && <span role="status">Set the publication month before choosing days.</span>}
      <label htmlFor={inputId}>Calendar day numbers</label>
      <input
        {...elementProps}
        id={inputId}
        type="text"
        placeholder="1, 9, 12, 19"
        autoComplete="off"
        value={edit?.text ?? savedText}
        readOnly={readOnly || !calendar?.length}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : undefined}
        onChange={event => setEdit({text: event.currentTarget.value, baseline: edit?.baseline ?? baseline})}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            apply()
          }
        }}
      />
      {error && <span id={`${inputId}-error`} role="status">{error}</span>}
      {canApply && (
        <div>
          <strong>Proposed qualifying Challenges</strong>
          <ul>{result.days.map(day => <li key={day.id}>{day.date} · {day.title}</li>)}</ul>
        </div>
      )}
      {!readOnly && (
        <div style={{display: 'flex', gap: 8}}>
          <button type="button" disabled={!canApply} onClick={apply}>Apply days</button>
          {edit && <button type="button" onClick={() => setEdit(null)}>Cancel</button>}
        </div>
      )}
    </div>
  )
}
