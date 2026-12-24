import { LockKey, Plus, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useMemo, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import { loadPeople } from '../people/load.js'
import { SettingsTabs } from '../settings/settings-tabs.js'
import {
  addRecipient,
  approveRecipient,
  closeRecipientRequest,
  ListeningRequestError,
  loadRecipients,
  type PersonBrief,
  type RecipientChange,
  type RecipientRequest,
  type Recipients,
  removeRecipient,
} from './api.js'
import { loadRecovery, type Recovery, setRecoveryHolder } from './e2e-api.js'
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

const waitingPeople = (requests: readonly RecipientRequest[], kind: RecipientRequest['kind']) =>
  requests.filter((request) => request.kind === kind).map((request) => request.person)

type SaveState = { kind: 'idle' } | { kind: 'busy' } | { kind: 'failed'; status: number | null }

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
        status: error instanceof ListeningRequestError ? error.status : null,
      })
      return false
    }
  }
  return { state, run }
}

function Problem({ state, notFound = text.notFound }: { state: SaveState; notFound?: string }) {
  if (state.kind !== 'failed') return null
  return (
    <p className="ls-problem" role="alert">
      <WarningCircle aria-hidden="true" />
      {state.status === 404 || state.status === 409 ? notFound : text.failed}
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
  const [missing, setMissing] = useState(false)
  const { state, run } = useSave(onSaved)
  const direct = list.addsDirectly
  const options = useMemo(
    () => candidatesFor(candidates, [...list.recipients, ...waitingPeople(list.requests, 'recipient')]),
    [candidates, list.recipients, list.requests],
  )
  const choose = (id: string | null) => {
    setPersonId(id)
    setMissing(false)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!personId) {
      setMissing(true)
      return
    }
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
        error={missing ? text.add.missing : undefined}
        onChange={choose}
      />
      <Button type="submit" variant="primary" disabled={state.kind === 'busy'}>
        <Plus aria-hidden="true" />
        {state.kind === 'busy'
          ? direct
            ? text.add.busy
            : text.add.asking
          : direct
            ? text.add.submit
            : text.add.ask}
      </Button>
      <Problem state={state} />
    </form>
  )
}

type RecipientEntry = NonNullable<Recipients['recipients'][number]>

function RecipientRow({
  person,
  since,
  last,
  canManage,
  onSaved,
}: {
  person: RecipientEntry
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
          <Avatar name={person.name} personId={person.id} size="sm" />
          <b>{person.name}</b>
        </span>
      </td>
      <td data-label={text.columns.key}>
        <span className="ls-key-state">
          <StatusDot status={person.key ? 'ok' : 'warn'} />
          {person.key ? text.key.created : text.key.missing}
        </span>
      </td>
      <td className="e-num" data-label={text.columns.since}>
        {since ? formatCalendarDate(dayOf(since), 'long') : text.noDate}
      </td>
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

export function waitingFor(request: RecipientRequest, now: Date): string {
  const names = request.approvals.flatMap((person) => (person ? [person.name] : []))
  if (names.length > 0) return interpolate(text.requests.half, { name: names.join(', ') })
  if (!request.adminsFrom)
    return request.kind === 'recipient' ? text.requests.waitsAdmins : text.requests.waitsAdminsHolder
  if (new Date(request.adminsFrom) <= now) return text.requests.waitsEither
  return interpolate(text.requests.waitsRecipient, {
    date: formatCalendarDate(dayOf(request.adminsFrom), 'long'),
  })
}

function RequestRow({
  request,
  onSaved,
}: {
  request: RecipientRequest
  onSaved: (list: Recipients) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const { state, run } = useSave(onSaved)
  const busy = state.kind === 'busy'
  const name = request.person?.name ?? text.unknownPerson
  const close = () => void run(() => closeRecipientRequest(request.id))
  return (
    <li className="ls-request">
      <div className="ls-request-who">
        <span className="ls-person">
          <Avatar name={name} personId={request.person?.id} size="sm" />
          <b>{name}</b>
        </span>
        <p>{text.requests.purpose[request.kind]}</p>
        <p className="ls-side-hint">
          {interpolate(text.requests.asked, {
            name: request.requestedBy?.name ?? text.unknownPerson,
            when: relativeDay(request.createdAt),
          })}
        </p>
        <p className="ls-side-hint">{waitingFor(request, new Date())}</p>
        <Problem state={state} notFound={text.requests.closed} />
      </div>
      <div className="ls-request-actions">
        {confirming ? (
          <span className="ls-confirm">
            <span>{interpolate(text.requests.confirm[request.kind], { name })}</span>
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => void run(() => approveRecipient(request.id))}
            >
              {text.requests.confirmYes[request.kind]}
            </Button>
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => setConfirming(false)}>
              {text.cancel}
            </Button>
          </span>
        ) : (
          <>
            {request.canApprove ? (
              <Button size="sm" onClick={() => setConfirming(true)}>
                {text.requests.approve}
              </Button>
            ) : null}
            {request.canRefuse || request.canCancel ? (
              <Button size="sm" variant="quiet" disabled={busy} onClick={close}>
                {request.canRefuse ? text.requests.refuse : text.requests.cancel}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </li>
  )
}

function RequestList({ list, onSaved }: { list: Recipients; onSaved: (list: Recipients) => void }) {
  if (list.requests.length === 0) return null
  return (
    <section className="ls-settings-card" aria-labelledby="ls-requests-title">
      <h2 id="ls-requests-title" className="ls-card-title ls-th-help">
        {text.requests.title}
        <HelpTip label={text.requests.title} text={text.requests.help} />
      </h2>
      <ul className="ls-requests">
        {list.requests.map((request) => (
          <RequestRow key={request.id} request={request} onSaved={onSaved} />
        ))}
      </ul>
    </section>
  )
}

function ChangeHolder({
  candidates,
  taken,
  direct,
  onChanged,
}: {
  candidates: readonly Candidate[]
  taken: readonly (PersonBrief | null)[]
  direct: boolean
  onChanged: (recovery: Recovery) => void
}) {
  const [open, setOpen] = useState(false)
  const [personId, setPersonId] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const options = useMemo(() => candidatesFor(candidates, taken), [candidates, taken])
  const [missing, setMissing] = useState(false)
  const close = () => {
    setOpen(false)
    setPersonId(null)
    setMissing(false)
    setState('idle')
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!personId) {
      setMissing(true)
      return
    }
    setState('busy')
    try {
      onChanged(await setRecoveryHolder(personId))
      close()
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        {text.recovery.change}
      </Button>
      <Dialog
        open={open}
        title={text.recovery.changeTitle}
        description={direct ? text.recovery.changeTextDirect : text.recovery.changeText}
        onClose={close}
      >
        <form className="ls-dialog-form" onSubmit={(event) => void submit(event)}>
          <Select
            label={text.recovery.personLabel}
            placeholder={text.recovery.personPlaceholder}
            options={options}
            value={personId}
            searchable
            error={missing ? text.recovery.missing : undefined}
            onChange={(id) => {
              setPersonId(id)
              setMissing(false)
            }}
          />
          {state === 'failed' ? (
            <p className="ls-problem" role="alert">
              <WarningCircle aria-hidden="true" />
              {text.recovery.failed}
            </p>
          ) : null}
          <div className="ls-dialog-actions">
            <Button type="button" onClick={close} disabled={state === 'busy'}>
              {text.recovery.cancel}
            </Button>
            <Button type="submit" variant="primary" disabled={state === 'busy'}>
              {state === 'busy'
                ? direct
                  ? text.recovery.busy
                  : text.recovery.asking
                : direct
                  ? text.recovery.confirm
                  : text.recovery.ask}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  )
}

export function RecoveryBlock({
  recovery,
  list,
  candidates,
  onChanged,
}: {
  recovery: Recovery
  list: Pick<Recipients, 'requests' | 'addsDirectly'>
  candidates: readonly Candidate[]
  onChanged: (recovery: Recovery) => void
}) {
  const taken = useMemo(
    () => [recovery.holder, ...waitingPeople(list.requests, 'recovery_holder')],
    [recovery.holder, list.requests],
  )
  return (
    <section className="ls-settings-card" aria-labelledby="ls-recovery-title">
      <header>
        <h2 id="ls-recovery-title" className="ls-card-title">
          {text.recovery.title}
        </h2>
        <p className="ls-lead">{text.recovery.lead}</p>
      </header>
      <dl className="ls-recovery-facts">
        <dt>{text.recovery.holder}</dt>
        <dd>
          {recovery.holder ? (
            <span className="ls-person">
              <Avatar name={recovery.holder.name} size="sm" />
              <b>{recovery.holder.name}</b>
            </span>
          ) : (
            text.recovery.noHolder
          )}
        </dd>
        <dt>{text.recovery.code}</dt>
        <dd>
          {recovery.key
            ? interpolate(text.recovery.codeCreated, {
                date: formatCalendarDate(dayOf(recovery.key.createdAt), 'long'),
              })
            : text.recovery.codeMissing}
        </dd>
        <dt>{text.recovery.uses}</dt>
        <dd>{plural(recovery.key?.uses ?? 0, text.recovery.usesCount)}</dd>
      </dl>
      <div className="ls-recovery-actions">
        {recovery.canManage ? (
          <ChangeHolder
            candidates={candidates}
            taken={taken}
            direct={list.addsDirectly}
            onChanged={onChanged}
          />
        ) : null}
        {recovery.isHolder ? (
          <>
            <ButtonLink size="sm" to="/listening/recovery/setup">
              {text.recovery.openSetup}
            </ButtonLink>
            <ButtonLink size="sm" to="/listening/recovery">
              {text.recovery.openRequests}
            </ButtonLink>
          </>
        ) : null}
      </div>
    </section>
  )
}

function History({ changes }: { changes: readonly RecipientChange[] }) {
  return (
    <section className="ls-settings-card" aria-labelledby="ls-history-title">
      <h2 id="ls-history-title" className="ls-card-title">
        {text.historyTitle}
      </h2>
      {changes.length === 0 ? (
        <p className="ls-side-hint">{text.noHistory}</p>
      ) : (
        <div className="ls-history-wrap">
          <table className="e-tbl ls-history e-stack">
            <caption className="e-visually-hidden">{text.historyCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{text.historyColumns.when}</th>
                <th scope="col">{text.historyColumns.change}</th>
                <th scope="col">{text.historyColumns.person}</th>
                <th scope="col">{text.historyColumns.by}</th>
                <th scope="col">{text.historyColumns.approvedBy}</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((change) => (
                <tr key={`${change.person?.id ?? 'unknown'}-${change.change}-${change.changedAt}`}>
                  <td className="e-num" data-label={text.historyColumns.when}>
                    {relativeDay(change.changedAt)}
                  </td>
                  <td data-label={text.historyColumns.change}>{text.change[change.change]}</td>
                  <td data-label={text.historyColumns.person}>{change.person?.name ?? text.unknownPerson}</td>
                  <td data-label={text.historyColumns.by}>{change.changedBy?.name ?? text.unknownPerson}</td>
                  <td data-label={text.historyColumns.approvedBy}>
                    {change.approvedBy.map((person) => person?.name ?? text.unknownPerson).join(', ') ||
                      text.noApproval}
                  </td>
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
  recovery = null,
  onRecovery = () => undefined,
}: {
  list: Recipients
  candidates: readonly Candidate[]
  onSaved: (list: Recipients) => void
  recovery?: Recovery | null
  onRecovery?: (recovery: Recovery) => void
}) {
  const people = list.recipients.flatMap((person) => (person ? [person] : []))
  return (
    <div className="ls-settings">
      <section className="ls-settings-card" aria-labelledby="ls-recipients-title">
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
          <table className="e-tbl ls-recipients e-stack">
            <caption className="e-visually-hidden">{text.caption}</caption>
            <thead>
              <tr>
                <th scope="col">{text.columns.person}</th>
                <th scope="col">
                  <span className="ls-th-help">
                    {text.columns.key}
                    <HelpTip label={text.columns.key} text={text.key.help} />
                  </span>
                </th>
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
      <RequestList list={list} onSaved={onSaved} />
      {recovery ? (
        <RecoveryBlock recovery={recovery} list={list} candidates={candidates} onChanged={onRecovery} />
      ) : null}
      <History changes={list.changes} />
    </div>
  )
}

async function loadPage(signal: AbortSignal) {
  const [list, recovery] = await Promise.all([loadRecipients(signal), loadRecovery().catch(() => null)])
  if (!list.canManage) return { list, candidates: [], recovery }
  const people = await loadPeople(signal).catch(() => ({ rows: [] }))
  const candidates = people.rows
    .filter((row) => row.status !== 'offboarded' && row.status !== 'candidate_hired')
    .map((row) => ({ id: row.id, name: row.name, teamName: row.teamName }))
  return { list, candidates, recovery }
}

export function RecipientsPage() {
  const resource = useResource(loadPage)
  const [saved, setSaved] = useState<Recipients | null>(null)
  const [savedRecovery, setSavedRecovery] = useState<Recovery | null>(null)
  const saveList = (list: Recipients) => {
    setSaved(list)
    void loadRecovery().then(setSavedRecovery, () => undefined)
  }
  const saveRecovery = (recovery: Recovery) => {
    setSavedRecovery(recovery)
    void loadRecipients(new AbortController().signal).then(setSaved, () => undefined)
  }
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
            shape="groups"
            rows={3}
            error={text.failure}
          >
            {(data) => (
              <RecipientsBody
                list={saved ?? data.list}
                candidates={data.candidates}
                onSaved={saveList}
                recovery={savedRecovery ?? data.recovery}
                onRecovery={saveRecovery}
              />
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}
