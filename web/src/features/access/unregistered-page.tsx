import { CaretRight } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { Input } from '../../ui/input.js'
import { useUrlChoice } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { type Directory, loadDirectory } from '../admission/directory.js'
import { PositionField, pickProblem, SeniorityField, settlePick } from '../positions/pick-fields.js'
import {
  type AccessBoard,
  type RegistrationInput,
  registerPerson,
  setOutside,
  type Unregistered,
} from './api.js'
import { messages } from './messages.js'
import { useBoardReading } from './use-board-reading.js'

const t = messages.unregistered

const tabs = ['open', 'outside'] as const
type Tab = (typeof tabs)[number]

const called = (account: Unregistered) => account.name ?? account.email

export function sinceLabel(value: string | null): string {
  if (!value) return t.noDate
  return new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export type RegistrationDraft = {
  name: string
  positionId: string | null
  seniorityId: string | null
  teamId: string | null
  leaderId: string | null
  startDate: string | null
}

export type RegistrationProblem = keyof typeof t.form.errors

export function registrationProblems(draft: RegistrationDraft): RegistrationProblem[] {
  const problems: RegistrationProblem[] = []
  if (draft.name.trim().split(/\s+/).length < 2) problems.push('name')
  if (!draft.positionId) problems.push('positionId')
  if (!draft.teamId) problems.push('teamId')
  if (!draft.startDate) problems.push('startDate')
  return problems
}

const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'pt-BR')

export function RegistrationForm({
  account,
  directory,
  onSave,
  onCancel,
}: {
  account: Unregistered
  directory: Directory
  onSave: (input: RegistrationInput) => Promise<void>
  onCancel: () => void
}) {
  const f = t.form
  const [draft, setDraft] = useState<RegistrationDraft>({
    name: account.name ?? '',
    positionId: null,
    seniorityId: null,
    teamId: null,
    leaderId: null,
    startDate: null,
  })
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const problems = checked ? registrationProblems(draft) : []
  const errorOf = (field: RegistrationProblem) => (problems.includes(field) ? f.errors[field] : undefined)
  const set = (patch: Partial<RegistrationDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const name = useFieldIds({ label: f.name, error: errorOf('name') })
  const save = async () => {
    setChecked(true)
    const { positionId, teamId, leaderId, startDate } = draft
    if (registrationProblems(draft).length > 0 || !positionId || !teamId || !startDate) return
    setBusy(true)
    setFailed(null)
    try {
      await onSave({
        email: account.email,
        name: draft.name.trim(),
        positionId: (await settlePick('position', positionId)) ?? positionId,
        seniorityId: await settlePick('seniority', draft.seniorityId),
        teamId,
        leaderId,
        startDate,
      })
    } catch (error) {
      setFailed(pickProblem(error, t.failed))
      setBusy(false)
    }
  }
  return (
    <form
      className="ac-register"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void save()
      }}
    >
      <p className="ac-register-email">
        <span className="e-muted">{f.email}</span>
        <span className="ac-account">{account.email}</span>
      </p>
      <div className="ac-register-field">
        <FieldLabel ids={name} label={f.name} />
        <Input
          id={name.controlId}
          value={draft.name}
          autoComplete="off"
          aria-invalid={errorOf('name') ? true : undefined}
          aria-describedby={name.describedBy}
          onChange={(event) => set({ name: event.target.value })}
        />
        <FieldNotes ids={name} error={errorOf('name')} />
      </div>
      <div className="ac-register-pair">
        <PositionField
          label={f.position}
          placeholder={f.positionPlaceholder}
          positions={directory.positions}
          value={draft.positionId}
          error={errorOf('positionId')}
          onChange={(positionId) => set({ positionId })}
        />
        <SeniorityField
          seniorities={directory.seniorities}
          value={draft.seniorityId}
          onChange={(seniorityId) => set({ seniorityId })}
        />
      </div>
      <Select
        label={f.team}
        placeholder={f.teamPlaceholder}
        searchable
        value={draft.teamId}
        error={errorOf('teamId')}
        options={directory.teams.map((item) => ({ value: item.id, label: item.name })).sort(byName)}
        onChange={(teamId) => set({ teamId })}
      />
      <Select
        label={f.leader}
        hint={f.leaderHint}
        placeholder={f.leaderPlaceholder}
        searchable
        value={draft.leaderId}
        options={directory.people.map((item) => ({ value: item.id, label: item.name })).sort(byName)}
        onChange={(leaderId) => set({ leaderId })}
      />
      <DatePicker
        label={f.startDate}
        hint={f.startDateHint}
        value={draft.startDate}
        error={errorOf('startDate')}
        onChange={(startDate) => set({ startDate })}
      />
      {failed ? (
        <p className="ac-error" role="alert">
          {failed}
        </p>
      ) : null}
      <div className="ac-register-actions">
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          {f.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? f.busy : f.submit}
        </Button>
      </div>
    </form>
  )
}

function RegistrationBody(props: Omit<Parameters<typeof RegistrationForm>[0], 'directory'>) {
  const resource = useResource(loadDirectory)
  if (resource.status === 'loading') return <p className="e-muted">{t.form.loading}</p>
  if (resource.status === 'error') return <p className="ac-error">{t.form.loadFailed}</p>
  return <RegistrationForm {...props} directory={resource.data} />
}

const column = dataColumns<Unregistered>()

function columnsOf(
  tab: Tab,
  busy: string | null,
  onRegister: (account: Unregistered) => void,
  onOutside: (account: Unregistered, outside: boolean) => void,
) {
  const c = t.columns
  return column.columns([
    column.accessor(called, {
      id: 'person',
      header: c.person,
      sortFn: byText,
      meta: { label: c.person },
      cell: ({ row }) => (
        <span className="ac-unregistered-person">
          <b>{called(row.original)}</b>
          {row.original.name ? <span className="ac-account">{row.original.email}</span> : null}
        </span>
      ),
    }),
    column.accessor((row) => row.title ?? '', {
      id: 'title',
      header: c.title,
      sortFn: byText,
      meta: { label: c.title },
      cell: ({ row }) => (
        <span className={row.original.title ? undefined : 'e-muted'}>
          {[row.original.title ?? t.noTitle, row.original.guest ? t.guest : null].filter(Boolean).join(', ')}
        </span>
      ),
    }),
    column.accessor((row) => row.since ?? '', {
      id: 'since',
      header: c.since,
      sortFn: byText,
      meta: { label: c.since },
      cell: ({ row }) => sinceLabel(row.original.since),
    }),
    column.display({
      id: 'actions',
      header: c.actions,
      meta: { label: c.actions },
      cell: ({ row }) => {
        const account = row.original
        const name = called(account)
        const waiting = busy !== null
        if (tab === 'outside')
          return (
            <span className="ac-unregistered-actions">
              <Button
                size="sm"
                variant="tertiary"
                disabled={waiting}
                aria-label={interpolate(t.backNamed, { name })}
                onClick={() => onOutside(account, false)}
              >
                {t.back}
              </Button>
            </span>
          )
        return (
          <span className="ac-unregistered-actions">
            <Button
              size="sm"
              disabled={waiting}
              aria-label={interpolate(t.registerNamed, { name })}
              onClick={() => onRegister(account)}
            >
              {t.register}
            </Button>
            <Button
              size="sm"
              variant="tertiary"
              disabled={waiting}
              aria-label={interpolate(t.outsideNamed, { name })}
              onClick={() => onOutside(account, true)}
            >
              {t.outside}
            </Button>
          </span>
        )
      },
    }),
  ])
}

export function UnregisteredView({ board, onChanged }: { board: AccessBoard; onChanged: () => void }) {
  const [tab, setTab] = useUrlChoice('filter', tabs, 'open')
  const [chosen, setChosen] = useState<Unregistered | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const open = board.unregistered.filter((account) => !account.outside)
  const outside = board.unregistered.filter((account) => account.outside)
  const mark = async (account: Unregistered, value: boolean) => {
    setBusy(account.email)
    setFailed(false)
    setDone(null)
    try {
      await setOutside(account.email, value)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }
  return (
    <>
      <FilterTabs
        label={t.tabs.label}
        tabs={[
          { id: 'open' as const, label: t.tabs.open, count: open.length },
          { id: 'outside' as const, label: t.tabs.outside, count: outside.length },
        ]}
        value={tab}
        onChange={setTab}
      />
      {failed ? (
        <p className="ac-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      {done ? (
        <p className="ac-review-result" role="status">
          {interpolate(t.registered, { name: done })}
        </p>
      ) : null}
      <DataTable
        className="ac-review-table e-stack"
        columns={columnsOf(tab, busy, setChosen, (account, value) => void mark(account, value))}
        rows={tab === 'open' ? open : outside}
        rowId={(row) => row.email}
        pageSize={25}
        empty={<TableEmpty title={t.empty[tab]} />}
      />
      <Dialog
        open={chosen !== null}
        title={chosen ? interpolate(t.form.title, { name: called(chosen) }) : ''}
        onClose={() => setChosen(null)}
        className="ac-register-dialog"
      >
        {chosen ? (
          <RegistrationBody
            key={chosen.email}
            account={chosen}
            onCancel={() => setChosen(null)}
            onSave={async (input) => {
              await registerPerson(input)
              setChosen(null)
              setDone(input.name)
              onChanged()
            }}
          />
        ) : null}
      </Dialog>
    </>
  )
}

export function UnregisteredPage() {
  const { resource, reload } = useBoardReading()
  useEffect(() => {
    document.title = pageTitle(t.title)
  }, [])
  return (
    <>
      <header className="e-top">
        <nav aria-label={messages.systemsPage.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to="/access">
            {messages.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{t.title}</span>
        </nav>
      </header>
      <div className="e-body ac">
        <ModelHead eyebrow={messages.eyebrow} title={t.title} summary={t.summary} />
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          tabs
          rows={3}
          error={messages.failure}
        >
          {(board) => <UnregisteredView board={board} onChanged={reload} />}
        </ResourceView>
      </div>
    </>
  )
}
