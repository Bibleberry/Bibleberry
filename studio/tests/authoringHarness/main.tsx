import {useState, type ContextType} from 'react'
import {createRoot} from 'react-dom/client'
import type {ArrayOfPrimitivesInputProps, FormPatch} from 'sanity'
import {PaneRouterContext} from 'sanity/structure'
import {CommaSeparatedMetadataInput} from '../../components/CommaSeparatedMetadataInput'
import {DeterministicCardOpener} from '../../components/DeterministicCardOpener'
import {DiscoveryDaysEditor} from '../../components/DiscoveryDaysEditor'
import {buildDiscoveryDays, referencesForDiscoveryDays, type ChallengeRef, type DiscoverySlot} from '../../components/discoveryDays'

const month = '2027-02'
const legacy = new URLSearchParams(location.search).has('legacy')
const slots: DiscoverySlot[] = [
  {_key: 'day-19', dayOfMonth: 19, date: `${month}-19`, slotStatus: 'scheduled', challenge: {_ref: 'feb-day-19'},
    ...(!legacy && {availableAt: `${month}-19T00:00:00Z`})},
  {_key: 'day-01', dayOfMonth: 1, date: `${month}-01`, slotStatus: 'scheduled', challenge: {_ref: 'feb-day-01'}},
  {_key: 'day-03', dayOfMonth: 3, date: `${month}-03`, slotStatus: 'break'},
  {_key: 'day-08', dayOfMonth: 8, date: `${month}-08`, slotStatus: 'withdrawn', challenge: {_ref: 'feb-day-08'}},
  {_key: 'day-09', dayOfMonth: 9, date: `${month}-09`, slotStatus: 'scheduled'},
  {_key: 'day-10', dayOfMonth: 10, date: `${month}-10`, slotStatus: 'scheduled'},
  {_key: 'day-10-duplicate', dayOfMonth: 10, date: `${month}-10`, slotStatus: 'scheduled'},
  {_key: 'day-12', dayOfMonth: 12, date: `${month}-12`, slotStatus: 'scheduled', challenge: {_ref: 'feb-day-12'}},
  {_key: 'day-13', dayOfMonth: 13, date: `${month}-13`, slotStatus: 'scheduled', challenge: {_ref: 'feb-day-12'}},
  {_key: 'day-17', dayOfMonth: 17, date: `${month}-17`, slotStatus: 'scheduled', challenge: {_ref: 'feb-day-17'}},
  {_key: 'day-20', dayOfMonth: 20, date: `${month}-20`, slotStatus: 'scheduled', challenge: {_ref: 'feb-day-20'}},
]
const challenges = ['jan-day-01', 'feb-day-01', 'feb-day-08', 'feb-day-12', 'feb-day-17', 'feb-day-19', 'feb-day-20'].map(id => ({
  _id: id,
  _type: 'challenge' as const,
  title: id.endsWith('-01') ? 'Repeated test title' : `Test Challenge ${id.slice(-2)}`,
  slug: id,
  challengeType: 'teaching',
  ...(!legacy && id !== 'feb-day-20' && {releasePolicy: 'monthly'}),
  withdrawn: id === 'feb-day-17',
  primaryScripture: {reference: 'John 1:1', translation: 'WEBP', textStatus: 'referenceOnly', practiceStatus: 'notConfigured'},
  screens: [{_type: 'challengeScreen', _key: 'screen', blocks: [{_type: 'statementBlock', _key: 'text', text: 'Synthetic test placeholder.'}]}],
}))

export function Harness() {
  const [target, setTarget] = useState('')
  const [themes, setThemes] = useState(['Covenant'])
  const [roster, setRoster] = useState(slots)
  const [saved, setSaved] = useState<ChallengeRef[]>([
    {_key: 'original', _type: 'reference', _ref: 'feb-day-01', _weak: true},
  ])
  const router = {
    ChildLink: ({childId, children, childPayload}: React.ComponentProps<ContextType<typeof PaneRouterContext>['ChildLink']>) => (
      <a href={`#${childId}`} onClick={() => setTarget(`${childId}: ${JSON.stringify(childPayload)}`)}>{children}</a>
    ),
  } as ContextType<typeof PaneRouterContext>
  const metadata = {
    value: themes,
    schemaType: {title: 'Themes'},
    onChange: (patches: FormPatch[]) => {
      setThemes(previous => [...previous, ...patches.flatMap(patch => patch.type === 'insert' ? patch.items as string[] : [])])
    },
    // Simulate the Studio's default editor behind the custom bulk input boundary.
    renderDefault: () => themes.map((theme, index) => (
      <div key={index}>
        <label>Entry {index + 1}<input value={theme} onChange={event => setThemes(
          themes.map((value, position) => position === index ? event.target.value : value),
        )} /></label>
        <button type="button" onClick={() => setThemes(themes.filter((_, position) => position !== index))}>
          Remove entry {index + 1}
        </button>
      </div>
    )),
  } as unknown as ArrayOfPrimitivesInputProps

  return (
    <main>
      <PaneRouterContext.Provider value={router}><DeterministicCardOpener /></PaneRouterContext.Provider>
      <div aria-label="Opened Card">{target}</div>
      <section aria-label="Card metadata"><CommaSeparatedMetadataInput {...metadata} /></section>
      <section aria-label="Discovery days">
        <DiscoveryDaysEditor
          calendar={buildDiscoveryDays(month, roster, challenges, legacy ? undefined : 2, ['feb-day-01', 'feb-day-20'])}
          savedIds={saved.map(ref => ref._ref)}
          onApply={days => setSaved(referencesForDiscoveryDays(days, saved))}
        />
      </section>
      <button type="button" onClick={() => setRoster(roster.filter(slot => slot.dayOfMonth !== 1))}>Remove day 1 from calendar</button>
      <div aria-label="Saved refs">{JSON.stringify(saved)}</div>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Harness />)
