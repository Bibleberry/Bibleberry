import {useId, useState} from 'react'
import {insert, setIfMissing, type ArrayOfPrimitivesInputProps} from 'sanity'

export function CommaSeparatedMetadataInput(props: ArrayOfPrimitivesInputProps) {
  const inputId = useId()
  const [text, setText] = useState('')
  const [status, setStatus] = useState('')

  function addEntries() {
    const existing = (props.value ?? []).filter(value => typeof value === 'string')
    const seen = new Set(existing.map(value => value.trim().toLowerCase()))
    const entries = text.split(',').map(entry => entry.trim()).filter(entry => {
      const key = entry.toLowerCase()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (entries.length) {
      props.onChange([setIfMissing([]), insert(entries, 'after', [-1])])
    }
    setStatus(entries.length ? `Added ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}.` : 'No new entries.')
    setText('')
  }

  return (
    <>
      {!props.readOnly && (
        <div style={{display: 'grid', gap: 8, marginBottom: 12}}>
          <label htmlFor={inputId}>Add comma-separated entries</label>
          <textarea
            id={inputId}
            aria-label={`Add comma-separated entries for ${props.schemaType.title ?? 'metadata'}`}
            rows={2}
            value={text}
            style={{font: 'inherit', color: 'inherit', background: 'transparent', padding: 8}}
            onChange={event => {
              setText(event.currentTarget.value)
              setStatus('')
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (text.trim()) addEntries()
              }
            }}
          />
          <div>
            <button type="button" disabled={!text.trim()} onClick={addEntries}>Add entries</button>
          </div>
          <span role="status">{status}</span>
        </div>
      )}
      {props.renderDefault(props)}
    </>
  )
}
