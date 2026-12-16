import { type FormEvent, useId, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Textarea } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { Select } from '../../ui/select.js'
import { Skeleton } from '../../ui/skeleton.js'
import { loadDirectory } from '../admission/directory.js'
import { type NoteInput, writeNote } from './api.js'
import { messages } from './messages.js'
import { timeZone } from './view.js'

const t = messages.note
const none = 'none'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date())

export function NoteForm({
  onDone,
  send = writeNote,
}: {
  onDone: (saved: boolean) => void
  send?: (note: NoteInput) => Promise<unknown>
}) {
  const id = useId()
  const directory = useResource(loadDirectory)
  const [personId, setPersonId] = useState<string | null>(null)
  const [heldWith, setHeldWith] = useState<string>(none)
  const [heldOn, setHeldOn] = useState<string | null>(today())
  const [kind, setKind] = useState<NoteInput['kind']>('conversation')
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'pick' | 'short'>('idle')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!personId) return setState('pick')
    if (text.trim().length < 3) return setState('short')
    setState('busy')
    try {
      await send({
        personId,
        heldWith: heldWith === none ? null : heldWith,
        heldOn: heldOn ?? today(),
        kind,
        text: text.trim(),
      })
      onDone(true)
    } catch {
      setState('failed')
    }
  }

  if (directory.status === 'loading') return <Skeleton shape="form" label={t.title} />
  const people =
    directory.status === 'ready'
      ? [...directory.data.people].sort((a, b) => a.name.localeCompare(b.name))
      : []
  const options = people.map((person) => ({ value: person.id, label: person.name }))
  const problem =
    state === 'failed' ? t.failed : state === 'pick' ? t.pick : state === 'short' ? t.short : null

  return (
    <form className="e-card ld-note" aria-labelledby={`${id}-title`} onSubmit={(event) => void submit(event)}>
      <div>
        <h2 id={`${id}-title`} className="e-h2">
          {t.title}
        </h2>
        <p className="e-muted ld-note-text">{t.text}</p>
      </div>
      <div className="ld-note-grid">
        <Select
          size="sm"
          label={t.person}
          options={options}
          value={personId}
          onChange={(value) => {
            setPersonId(value)
            if (state === 'pick') setState('idle')
          }}
          searchable
        />
        <Select
          size="sm"
          label={t.heldWith}
          options={[
            { value: none, label: t.heldWithNone },
            ...options.filter((option) => option.value !== personId),
          ]}
          value={heldWith}
          onChange={setHeldWith}
          searchable
        />
        <DatePicker size="sm" label={t.day} value={heldOn} max={today()} onChange={setHeldOn} required />
        <RadioGroup
          label={t.kind}
          look="pill"
          options={(['conversation', 'feedback'] as const).map((value) => ({ value, label: t.kinds[value] }))}
          value={kind}
          onChange={setKind}
        />
      </div>
      <label className="e-field" htmlFor={`${id}-text`}>
        <span className="e-label">{t.body}</span>
        <Textarea
          id={`${id}-text`}
          rows={4}
          maxLength={2000}
          value={text}
          aria-invalid={state === 'short'}
          onChange={(event) => {
            setText(event.target.value)
            if (state === 'short') setState('idle')
          }}
        />
      </label>
      {problem ? (
        <p className="ld-problem" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="ld-actions">
        <Button type="submit" variant="primary" size="sm" disabled={state === 'busy'}>
          {state === 'busy' ? t.saving : t.submit}
        </Button>
        <Button size="sm" variant="quiet" onClick={() => onDone(false)}>
          {t.cancel}
        </Button>
      </div>
    </form>
  )
}
