import { WarningCircle } from '@phosphor-icons/react'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { pickProblem, SeniorityField, settlePick } from '../positions/pick-fields.js'
import { type DirectAdmission, startDirectAdmission } from './api.js'
import { type Directory, loadDirectory } from './directory.js'
import { messages } from './messages.js'

const text = messages.list.create

type Contract = DirectAdmission['contract']

const contracts: readonly Contract[] = ['clt', 'pj', 'internship', 'temporary']

export const NEW_ROLE = 'new:'

type Draft = {
  name: string
  email: string
  phone: string
  role: string | null
  seniorityId: string | null
  contract: Contract | null
  startDate: string | null
  leaderId: string | null
}

const emptyDraft: Draft = {
  name: '',
  email: '',
  phone: '',
  role: null,
  seniorityId: null,
  contract: null,
  startDate: null,
  leaderId: null,
}

export type DraftProblem = 'name' | 'email' | 'phone' | 'role' | 'contract' | 'leaderId'

export function roleOptions(directory: Directory, role: string | null) {
  const options = directory.positions
    .filter((position) => !position.archived)
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
    .map((position) => ({ value: position.id, label: position.title }))
  return role?.startsWith(NEW_ROLE) ? [...options, newRoleOption(role.slice(NEW_ROLE.length))] : options
}

export const newRoleOption = (title: string) => ({
  value: `${NEW_ROLE}${title}`,
  label: interpolate(text.newRole, { title }),
})

export function roleOf(directory: Directory, role: string): { positionId: string | null; title: string } {
  if (role.startsWith(NEW_ROLE)) return { positionId: null, title: role.slice(NEW_ROLE.length) }
  const position = directory.positions.find((item) => item.id === role)
  return { positionId: role, title: position?.title ?? role }
}

export function problemsOf(draft: Draft): DraftProblem[] {
  const problems: DraftProblem[] = []
  if (draft.name.trim().length < 2) problems.push('name')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) problems.push('email')
  if (draft.phone.trim() && draft.phone.replace(/\D/g, '').length < 10) problems.push('phone')
  if (!draft.role || (draft.role.startsWith(NEW_ROLE) && draft.role.length - NEW_ROLE.length < 2))
    problems.push('role')
  if (!draft.contract) problems.push('contract')
  if (!draft.leaderId) problems.push('leaderId')
  return problems
}

export function leaderOptions(directory: Directory) {
  const teams = new Map(directory.teams.map((team) => [team.id, team.name]))
  return [...directory.people]
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    .map((person) => {
      const team = person.teamId ? teams.get(person.teamId) : undefined
      return { value: person.id, label: team ? `${person.name} · ${team}` : person.name }
    })
}

function TextInput({
  label,
  hint,
  error,
  value,
  onChange,
  type = 'text',
  autoComplete,
  inputMode,
}: {
  label: string
  hint?: string
  error?: string
  value: string
  onChange: (value: string) => void
  type?: string
  autoComplete?: string
  inputMode?: 'email' | 'tel' | 'text'
}) {
  const ids = useFieldIds({ label, hint, error })
  return (
    <div className="adm-new-field">
      <FieldLabel ids={ids} label={label} />
      <Input
        id={ids.controlId}
        type={type}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}

export function NewAdmissionForm({
  directory,
  start,
  onStarted,
  onCancel,
}: {
  directory: Directory
  start: (input: DirectAdmission) => Promise<{ requestId: string }>
  onStarted: (requestId: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const problems = checked ? problemsOf(draft) : []
  const errorOf = (field: DraftProblem) => (problems.includes(field) ? text.errors[field] : undefined)
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))
  return (
    <form
      className="adm-new"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault()
        if (busy) return
        setChecked(true)
        if (problemsOf(draft).length > 0 || !draft.contract || !draft.leaderId || !draft.role) return
        setBusy(true)
        setFailed(null)
        try {
          const { requestId } = await start({
            name: draft.name.trim(),
            email: draft.email.trim(),
            phone: draft.phone.trim() || null,
            ...roleOf(directory, draft.role),
            positionId: await settlePick('position', draft.role),
            seniorityId: await settlePick('seniority', draft.seniorityId),
            contract: draft.contract,
            startDate: draft.startDate,
            leaderId: draft.leaderId,
          })
          onStarted(requestId)
        } catch (error) {
          setFailed(pickProblem(error, text.failed))
          setBusy(false)
        }
      }}
    >
      <TextInput
        label={text.name}
        value={draft.name}
        autoComplete="off"
        error={errorOf('name')}
        onChange={(name) => set({ name })}
      />
      <TextInput
        label={text.email}
        hint={text.emailHint}
        type="email"
        inputMode="email"
        autoComplete="off"
        value={draft.email}
        error={errorOf('email')}
        onChange={(email) => set({ email })}
      />
      <TextInput
        label={text.phone}
        hint={text.phoneHint}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        value={draft.phone}
        error={errorOf('phone')}
        onChange={(phone) => set({ phone })}
      />
      <Select
        label={text.title}
        placeholder={text.titlePlaceholder}
        searchable
        value={draft.role}
        error={errorOf('role')}
        options={roleOptions(directory, draft.role)}
        createOption={(query) => newRoleOption(query)}
        onChange={(role) => set({ role })}
      />
      <SeniorityField
        seniorities={directory.seniorities}
        value={draft.seniorityId}
        onChange={(seniorityId) => set({ seniorityId })}
      />
      <Select
        label={text.contract}
        placeholder={text.contractPlaceholder}
        value={draft.contract}
        error={errorOf('contract')}
        options={contracts.map((contract) => ({ value: contract, label: text.contracts[contract] }))}
        onChange={(contract) => set({ contract })}
      />
      <DatePicker
        label={text.startDate}
        hint={text.startDateHint}
        value={draft.startDate}
        onChange={(startDate) => set({ startDate })}
      />
      <Select
        label={text.leader}
        placeholder={text.leaderPlaceholder}
        searchable
        value={draft.leaderId}
        error={errorOf('leaderId')}
        options={leaderOptions(directory)}
        onChange={(leaderId) => set({ leaderId })}
      />
      <p className="e-muted adm-new-next">{text.next}</p>
      {failed ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {failed}
        </p>
      ) : null}
      <div className="adm-new-actions">
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          {text.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? text.busy : text.submit}
        </Button>
      </div>
    </form>
  )
}

function NewAdmissionBody({
  onStarted,
  onCancel,
}: {
  onStarted: (requestId: string) => void
  onCancel: () => void
}) {
  const resource = useResource(loadDirectory)
  if (resource.status === 'loading') return <p className="e-muted">{text.loading}</p>
  if (resource.status === 'error') return <p className="e-field-error">{text.loadFailed}</p>
  return (
    <NewAdmissionForm
      directory={resource.data}
      start={(input) => startDirectAdmission(input)}
      onStarted={onStarted}
      onCancel={onCancel}
    />
  )
}

export function NewAdmissionDialog({
  open,
  onClose,
  onStarted,
}: {
  open: boolean
  onClose: () => void
  onStarted: (requestId: string) => void
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={text.dialogTitle}
      description={text.description}
      className="adm-new-dialog"
    >
      {open ? (
        <NewAdmissionBody
          onCancel={onClose}
          onStarted={(requestId) => {
            onClose()
            onStarted(requestId)
          }}
        />
      ) : null}
    </Dialog>
  )
}
