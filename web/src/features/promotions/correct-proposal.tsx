import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { localToday } from '../../ui/date.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import { Select } from '../../ui/select.js'
import { type Directory, loadDirectory } from '../admission/directory.js'
import { PositionField, pickProblem, SeniorityField, settlePick } from '../positions/pick-fields.js'
import { correctProposal, type PromotionDetails, type ProposalPatch } from './api.js'
import { messages } from './messages.js'

const t = messages.correct

export type ProposalDraft = {
  positionId: string | null
  seniorityId: string | null
  teamId: string | null
  leaderId: string | null
  effectiveDate: string | null
  payChange: boolean
}

export const draftOf = (details: PromotionDetails): ProposalDraft => {
  const place = details.to ?? details.from
  return {
    positionId: place.positionId,
    seniorityId: place.seniorityId ?? null,
    teamId: place.teamId,
    leaderId: place.leaderId,
    effectiveDate: details.effectiveDate,
    payChange: details.payChange,
  }
}

export function patchOf(before: ProposalDraft, after: ProposalDraft): ProposalPatch {
  const patch: ProposalPatch = {}
  if (after.positionId !== before.positionId) patch.positionId = after.positionId
  if (after.seniorityId !== before.seniorityId) patch.seniorityId = after.seniorityId
  if (after.teamId !== before.teamId) patch.teamId = after.teamId
  if (after.leaderId !== before.leaderId) patch.leaderId = after.leaderId
  if (after.effectiveDate && after.effectiveDate !== before.effectiveDate)
    patch.effectiveDate = after.effectiveDate
  if (after.payChange !== before.payChange) patch.payChange = after.payChange
  return patch
}

export function CorrectForm({
  details,
  directory,
  save,
  onClose,
}: {
  details: PromotionDetails
  directory: Directory
  save: (patch: ProposalPatch) => Promise<unknown>
  onClose: () => void
}) {
  const before = draftOf(details)
  const [draft, setDraft] = useState(before)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const change = (patch: Partial<ProposalDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setProblem(null)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      const positionId = await settlePick('position', draft.positionId)
      const seniorityId = await settlePick('seniority', draft.seniorityId)
      const patch = patchOf(before, { ...draft, positionId, seniorityId })
      if (Object.keys(patch).length > 0) await save(patch)
      onClose()
    } catch (error) {
      const status = error instanceof ApiError ? error.status : null
      setProblem(status === 422 ? t.invalid : status === 409 ? t.changed : pickProblem(error, t.failed))
      setBusy(false)
    }
  }
  return (
    <form className="pr-form" noValidate onSubmit={(event) => void submit(event)}>
      <div className="pr-pair">
        <PositionField
          positions={directory.positions}
          value={draft.positionId}
          onChange={(positionId) => change({ positionId })}
        />
        <SeniorityField
          seniorities={directory.seniorities}
          value={draft.seniorityId}
          onChange={(seniorityId) => change({ seniorityId })}
        />
        <Select
          label={t.team}
          placeholder={t.choose}
          searchable
          value={draft.teamId}
          options={directory.teams.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(teamId) => change({ teamId })}
        />
        <Select
          label={t.leader}
          placeholder={t.choose}
          searchable
          value={draft.leaderId}
          options={directory.people
            .filter(({ id }) => id !== details.person.id)
            .map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(leaderId) => change({ leaderId })}
        />
        <DatePicker
          label={t.date}
          min={localToday()}
          value={draft.effectiveDate}
          onChange={(effectiveDate) => change({ effectiveDate })}
        />
      </div>
      <Checkbox checked={draft.payChange} onChange={(payChange) => change({ payChange })}>
        {t.pay}
      </Checkbox>
      {problem ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </p>
      ) : null}
      <div className="pr-form-actions">
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? t.saving : t.save}
        </Button>
      </div>
    </form>
  )
}

function CorrectBody({
  details,
  onSaved,
  onClose,
}: {
  details: PromotionDetails
  onSaved: () => void
  onClose: () => void
}) {
  const directory = useResource(loadDirectory)
  if (directory.status === 'loading') return <p className="e-muted">{t.loading}</p>
  if (directory.status === 'error')
    return (
      <p className="e-field-error" role="alert">
        {t.loadFailed}
      </p>
    )
  return (
    <CorrectForm
      details={details}
      directory={directory.data}
      save={async (patch) => {
        await correctProposal(details.requestId, patch)
        onSaved()
      }}
      onClose={onClose}
    />
  )
}

export function CorrectProposal({ details, onSaved }: { details: PromotionDetails; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" variant="tertiary" onClick={() => setOpen(true)}>
        {messages.change.correct}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t.title} className="pr-dialog">
        {open ? <CorrectBody details={details} onSaved={onSaved} onClose={() => setOpen(false)} /> : null}
      </Dialog>
    </>
  )
}
