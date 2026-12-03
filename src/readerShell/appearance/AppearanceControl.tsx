import { useState } from 'react'
import type { ReaderProfileStore } from '../../readerProfile/store.ts'
import type { ContrastMode } from '../../readerProfile/types.ts'
import { useReaderProfile } from '../../readerProfile/useReaderProfile.ts'

const options: readonly { readonly mode: ContrastMode; readonly label: string }[] = [
  { mode: 'light', label: 'Light' },
  { mode: 'dark', label: 'Dark' },
  { mode: 'system', label: 'System' },
]

/** Light, Dark or System, saved in the reader profile on this device. */
export function AppearanceControl({ store }: { readonly store: ReaderProfileStore }) {
  const profile = useReaderProfile(store)
  const [failed, setFailed] = useState(false)
  const ready = profile.status === 'ready'
  const writable = ready && (profile.health === 'ok' || profile.health === 'writeFailed')
  const current = ready ? profile.profile.contrastMode : 'system'

  function choose(mode: ContrastMode) {
    setFailed(false)
    void store.setContrastMode(mode)
      .then(result => { if (!result.ok) setFailed(true) })
      .catch(() => setFailed(true))
  }

  return (
    <fieldset className="r06-appearance" data-testid="settings-appearance" disabled={!writable}>
      <legend>Appearance</legend>
      <div className="r06-appearance__options">
        {options.map(({ mode, label }) => (
          <label key={mode} className="r06-appearance__option">
            <input
              type="radio"
              name="r06-appearance"
              value={mode}
              checked={current === mode}
              onChange={() => choose(mode)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {(failed || (ready && !writable) || profile.status === 'error') && (
        <p role="alert" className="r06-appearance__alert">Your appearance choice could not be saved on this device.</p>
      )}
    </fieldset>
  )
}
