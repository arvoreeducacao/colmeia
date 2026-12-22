import { type FormEvent, useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { AllSaved } from '../../ui/all-saved.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { PositionField, pickProblem, SeniorityField, settlePick } from '../positions/pick-fields.js'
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
  const [problem, setProblem] = useState<string>(text.failed)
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
      await saveRecord(requestId, {
        ...patch,
        ...(patch.positionId ? { positionId: await settlePick('position', patch.positionId) } : {}),
        ...(patch.seniorityId ? { seniorityId: await settlePick('seniority', patch.seniorityId) } : {}),
      })
      setState('saved')
      onSaved()
    } catch (error) {
      setProblem(pickProblem(error, text.failed))
      setState('failed')
    }
  }
  const options = (list: readonly { id: string; label: string }[]) =>
    list.map((item) => ({ value: item.id, label: item.label }))
  return (
    <form className="adm-record" aria-labelledby={`${id}-title`} onSubmit={(event) => void submit(event)}>
      <div className="adm-record-head">
        <h2 id={`${id}-title`} className="e-h2">
          {text.title}
        </h2>
        <p className="e-muted">{text.lead}</p>
        {record.missing.length ? (
          <p className="adm-record-missing">{interpolate(text.missing, { items: listPt(record.missing) })}</p>
        ) : null}
      </div>
      <div className="adm-record-grid">
        <label className="e-field" htmlFor={`${id}-name`}>
          <span className="e-label">{text.name}</span>
          <Input
            id={`${id}-name`}
            value={draft.name}
            maxLength={120}
            required
            onChange={(event) => set('name', event.target.value)}
          />
        </label>
        <label className="e-field" htmlFor={`${id}-preferred`}>
          <span className="e-label">{text.preferredName}</span>
          <Input
            id={`${id}-preferred`}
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
        <PositionField
          label={text.position}
          placeholder={text.choose}
          positions={directory.positions}
          value={draft.positionId}
          onChange={(value) => set('positionId', value)}
        />
        <SeniorityField
          placeholder={text.choose}
          seniorities={directory.seniorities}
          value={draft.seniorityId ?? null}
          onChange={(value) => set('seniorityId', value)}
        />
        <label className="e-field" htmlFor={`${id}-email`}>
          <span className="e-label">{text.workEmail}</span>
          <Input
            id={`${id}-email`}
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
      <div className="adm-record-foot">
        {dirty || state === 'saving' ? (
          <Button type="submit" disabled={state === 'saving'}>
            {state === 'saving' ? text.saving : text.save}
          </Button>
        ) : (
          <AllSaved />
        )}
        {state === 'failed' ? (
          <p className="adm-error" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    </form>
  )
}
