import { type FormEvent, useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Select } from '../../ui/select.js'
import { type AdmissionRecord, type RecordView, saveRecord } from './api.js'
import type { Directory } from './directory.js'
import { messages } from './messages.js'

const text = messages.record

type Draft = AdmissionRecord

function listPt(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`
}

export function changedFields(before: Draft, after: Draft): Partial<Draft> {
  const patch: Partial<Draft> = {}
  for (const key of Object.keys(after) as (keyof Draft)[]) {
    if (before[key] !== after[key]) Object.assign(patch, { [key]: after[key] })
  }
  return patch
}

function cleanText(value: string): string | null {
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export function RecordForm({
  requestId,
  record,
  directory,
  onSaved,
}: {
  requestId: string
  record: RecordView
  directory: Directory
  onSaved: () => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<Draft>(record.record)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const patch = changedFields(record.record, draft)
  const dirty = Object.keys(patch).length > 0
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
    setState('idle')
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!dirty) return
    setState('saving')
    try {
      await saveRecord(requestId, patch)
      setState('saved')
      onSaved()
    } catch {
      setState('failed')
    }
  }
  const options = (list: readonly { id: string; label: string }[]) =>
    list.map((item) => ({ value: item.id, label: item.label }))
  return (
    <form className="ad-record" aria-labelledby={`${id}-title`} onSubmit={(event) => void submit(event)}>
      <div className="ad-record-head">
        <h2 id={`${id}-title`} className="e-h2">
          {text.title}
        </h2>
        <p className="e-muted">{text.lead}</p>
        {record.missing.length ? (
          <p className="ad-record-missing">{interpolate(text.missing, { items: listPt(record.missing) })}</p>
        ) : null}
      </div>
      <div className="ad-record-grid">
        <label className="e-field" htmlFor={`${id}-name`}>
          <span className="e-label">{text.name}</span>
          <input
            id={`${id}-name`}
            className="ad-input"
            value={draft.name}
            maxLength={120}
            required
            onChange={(event) => set('name', event.target.value)}
          />
        </label>
        <label className="e-field" htmlFor={`${id}-preferred`}>
          <span className="e-label">{text.preferredName}</span>
          <input
            id={`${id}-preferred`}
            className="ad-input"
            value={draft.preferredName ?? ''}
            maxLength={60}
            onChange={(event) => set('preferredName', cleanText(event.target.value))}
          />
        </label>
        <Select
          label={text.team}
          placeholder={text.choose}
          options={options(directory.teams.map((team) => ({ id: team.id, label: team.name })))}
          value={draft.teamId}
          onChange={(value) => set('teamId', value)}
        />
        <Select
          label={text.leader}
          placeholder={text.choose}
          options={options(directory.people.map((person) => ({ id: person.id, label: person.name })))}
          value={draft.leaderId}
          onChange={(value) => set('leaderId', value)}
        />
        <Select
          label={text.position}
          placeholder={text.choose}
          options={options(
            directory.positions.map((position) => ({ id: position.id, label: position.title })),
          )}
          value={draft.positionId}
          onChange={(value) => set('positionId', value)}
        />
        <label className="e-field" htmlFor={`${id}-email`}>
          <span className="e-label">{text.workEmail}</span>
          <input
            id={`${id}-email`}
            className="ad-input"
            type="email"
            value={draft.workEmail ?? ''}
            onChange={(event) => set('workEmail', cleanText(event.target.value))}
          />
        </label>
        <DatePicker
          label={text.startDate}
          value={draft.startDate}
          onChange={(value) => set('startDate', value)}
        />
      </div>
      <div className="ad-record-foot">
        <Button type="submit" disabled={!dirty || state === 'saving'}>
          {state === 'saving' ? text.saving : text.save}
        </Button>
        {state === 'saved' ? (
          <p className="e-muted" role="status">
            {text.saved}
          </p>
        ) : null}
        {state === 'failed' ? (
          <p className="ad-error" role="alert">
            {text.failed}
          </p>
        ) : null}
      </div>
    </form>
  )
}
