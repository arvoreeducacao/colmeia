import { LockKey, Plus, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useMemo, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { loadPeople } from '../people/load.js'
import { SettingsTabs } from '../settings/settings-tabs.js'
import {
  addRecipient,
  ListeningRequestError,
  loadRecipients,
  type PersonBrief,
  type RecipientChange,
  type Recipients,
  removeRecipient,
} from './api.js'
import { listeningMessages } from './messages.js'
import { relativeDay, timeZone } from './view.js'

const text = listeningMessages.recipients

export type Candidate = { id: string; name: string; teamName: string | null }

const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso))

export function recipientSince(changes: readonly RecipientChange[], personId: string): string | null {
  const added = changes
    .filter((change) => change.person?.id === personId && change.change === 'added')
    .map((change) => change.changedAt)
    .sort()
  return added.at(-1) ?? null
}

export function candidatesFor(people: readonly Candidate[], recipients: readonly (PersonBrief | null)[]) {
  const taken = new Set(recipients.flatMap((person) => (person ? [person.id] : [])))
  return people
    .filter((person) => !taken.has(person.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    .map((person) => ({
      value: person.id,
      label: person.teamName ? `${person.name} · ${person.teamName}` : person.name,
    }))
}

type SaveState = { kind: 'idle' } | { kind: 'busy' } | { kind: 'failed'; notFound: boolean }

function useSave(onSaved: (list: Recipients) => void) {
  const [state, setState] = useState<SaveState>({ kind: 'idle' })
  const run = async (action: () => Promise<Recipients>) => {
    setState({ kind: 'busy' })
    try {
      onSaved(await action())
      setState({ kind: 'idle' })
      return true
    } catch (error) {
      setState({
        kind: 'failed',
        notFound: error instanceof ListeningRequestError && error.status === 404,
      })
      return false
    }
  }
  return { state, run }
}

function Problem({ state }: { state: SaveState }) {
  if (state.kind !== 'failed') return null
  return (
    <p className="ls-problem" role="alert">
      <WarningCircle aria-hidden="true" />
      {state.notFound ? text.notFound : text.failed}
    </p>
  )
}

function AddRecipient({
  list,
  candidates,
  onSaved,
}: {
  list: Recipients
  candidates: readonly Candidate[]
  onSaved: (list: Recipients) => void
}) {
  const [personId, setPersonId] = useState<string | null>(null)
  const { state, run } = useSave(onSaved)
  const options = useMemo(() => candidatesFor(candidates, list.recipients), [candidates, list.recipients])
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!personId) return
    if (await run(() => addRecipient(personId))) setPersonId(null)
  }
  return (
    <form className="ls-add" onSubmit={(event) => void submit(event)}>
      <Select
        className="ls-add-select"
        label={text.add.label}
        hideLabel
        placeholder={text.add.placeholder}
        options={options}
        value={personId}
        searchable
        onChange={setPersonId}
      />
      <Button type="submit" variant="primary" disabled={!personId || state.kind === 'busy'}>
        <Plus aria-hidden="true" />
        {state.kind === 'busy' ? text.add.busy : text.add.submit}
      </Button>
      <Problem state={state} />
    </form>
  )
}

function RecipientRow({
  person,
  since,
  last,
  canManage,
  onSaved,
}: {
  person: PersonBrief
  since: string | null
  last: boolean
  canManage: boolean
  onSaved: (list: Recipients) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const { state, run } = useSave(onSaved)
  return (
    <tr>
      <td>
        <span className="ls-person">
          <Avatar name={person.name} size="sm" />
          <b>{person.name}</b>
        </span>
      </td>
      <td className="e-num">{since ? formatCalendarDate(dayOf(since), 'long') : text.noDate}</td>
      {canManage ? (
        <td className="ls-row-actions">
          {confirming ? (
            <span className="ls-confirm">
              <span>{interpolate(last ? text.confirmLast : text.confirm, { name: person.name })}</span>
              <Button
                size="sm"
                variant="primary"
                disabled={state.kind === 'busy'}
                onClick={() => void run(() => removeRecipient(person.id))}
              >
                {text.confirmYes}
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>
                {text.cancel}
              </Button>
            </span>
          ) : (
            <Button
              size="sm"
              variant="quiet"
              aria-label={interpolate(text.removeLabel, { name: person.name })}
              onClick={() => setConfirming(true)}
            >
              {text.remove}
            </Button>
          )}
          <Problem state={state} />
        </td>
      ) : null}
    </tr>
  )
}

function History({ changes }: { changes: readonly RecipientChange[] }) {
  return (
    <section className="e-card ls-card ls-settings-card" aria-labelledby="ls-history-title">
      <h2 id="ls-history-title" className="ls-card-title">
        {text.historyTitle}
      </h2>
      {changes.length === 0 ? (
        <p className="ls-side-hint">{text.noHistory}</p>
      ) : (
        <div className="ls-history-wrap">
          <table className="e-tbl ls-history">
            <caption className="e-visually-hidden">{text.historyCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{text.historyColumns.when}</th>
                <th scope="col">{text.historyColumns.change}</th>
                <th scope="col">{text.historyColumns.person}</th>
                <th scope="col">{text.historyColumns.by}</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((change) => (
                <tr key={`${change.person?.id ?? 'unknown'}-${change.change}-${change.changedAt}`}>
                  <td className="e-num">{relativeDay(change.changedAt)}</td>
                  <td>{text.change[change.change]}</td>
                  <td>{change.person?.name ?? text.unknownPerson}</td>
                  <td>{change.changedBy?.name ?? text.unknownPerson}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function RecipientsBody({
  list,
  candidates,
  onSaved,
}: {
  list: Recipients
  candidates: readonly Candidate[]
  onSaved: (list: Recipients) => void
}) {
  const people = list.recipients.flatMap((person) => (person ? [person] : []))
  return (
    <div className="ls-settings">
      <section className="e-card ls-card ls-settings-card" aria-labelledby="ls-recipients-title">
        <header>
          <h2 id="ls-recipients-title" className="ls-card-title">
            {text.title}
          </h2>
          <p className="ls-lead">{text.lead}</p>
        </header>
        {list.canManage ? (
          <AddRecipient list={list} candidates={candidates} onSaved={onSaved} />
        ) : (
          <p className="ls-side-hint">{text.readOnly}</p>
        )}
        {people.length === 0 ? (
          <div className="ls-empty-warning" role="status">
            <WarningCircle aria-hidden="true" />
            <span>
              <b>{text.empty.title}</b>
              {text.empty.text}
            </span>
          </div>
        ) : (
          <table className="e-tbl ls-recipients">
            <caption className="e-visually-hidden">{text.caption}</caption>
            <thead>
              <tr>
                <th scope="col">{text.columns.person}</th>
                <th scope="col">{text.columns.since}</th>
                {list.canManage ? (
                  <th scope="col">
                    <span className="e-visually-hidden">{text.columns.actions}</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <RecipientRow
                  key={person.id}
                  person={person}
                  since={recipientSince(list.changes, person.id)}
                  last={people.length === 1}
                  canManage={list.canManage}
                  onSaved={onSaved}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>
      <History changes={list.changes} />
    </div>
  )
}

async function loadPage(signal: AbortSignal) {
  const list = await loadRecipients(signal)
  if (!list.canManage) return { list, candidates: [] }
  const people = await loadPeople(signal).catch(() => ({ rows: [] }))
  const candidates = people.rows
    .filter((row) => row.status !== 'offboarded' && row.status !== 'candidate_hired')
    .map((row) => ({ id: row.id, name: row.name, teamName: row.teamName }))
  return { list, candidates }
}

export function RecipientsPage() {
  const resource = useResource(loadPage)
  const [saved, setSaved] = useState<Recipients | null>(null)
  const forbidden =
    resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 403
  return (
    <>
      <PageHeader title={text.pageTitle} />
      <SettingsTabs />
      <div className="e-body ls-body">
        {forbidden ? (
          <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
        ) : (
          <ResourceView
            resource={resource}
            loading={text.loading}
            shape="table"
            rows={3}
            error={text.failure}
          >
            {(data) => (
              <RecipientsBody list={saved ?? data.list} candidates={data.candidates} onSaved={setSaved} />
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}
