import { CaretRight, DoorOpen, type Icon, Plus, X } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { requestStatuses } from '../../../../src/flows/model.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { type Status as DotStatus, StatusDot } from '../../ui/status-dot.js'
import { canRunAdmissions } from './access.js'
import type { AdmissionRequest } from './api.js'
import { emailRoute, emailTitle } from './emails.js'
import { MarkLine } from './journey-tabs.js'
import { type BoardRow, type JourneyPhase, loadBoard } from './journeys-api.js'
import { journeysMessages } from './journeys-messages.js'
import { dayMonth, emailMoment, firstEmail, phaseOrder, rowMark } from './journeys-view.js'
import { messages } from './messages.js'
import { NewAdmissionDialog } from './new-admission.js'
import { localDate, nameInTitle } from './view.js'

const text = messages.list

export type ListCopy = Omit<typeof messages.list, 'create' | 'eyebrow' | 'summary' | 'next' | 'none'> & {
  expected?: string
}

const isOpen = (request: AdmissionRequest) => request.closedAt === null

const dotOf = (request: AdmissionRequest): DotStatus =>
  request.status === 'failed'
    ? 'risk'
    : request.status === 'awaiting_plan_approval'
      ? 'warn'
      : isOpen(request)
        ? 'agent'
        : 'idle'

export function sortAdmissions(requests: readonly AdmissionRequest[]): AdmissionRequest[] {
  return [...requests].sort((a, b) => {
    if (isOpen(a) !== isOpen(b)) return isOpen(a) ? -1 : 1
    return (
      (a.anchorDate ?? '9999').localeCompare(b.anchorDate ?? '9999') || b.createdAt.localeCompare(a.createdAt)
    )
  })
}

export type AdmissionState = 'payroll' | 'all' | 'open' | 'closed'

export type AdmissionFilter = { query: string; state: AdmissionState }

export const noAdmissionFilter: AdmissionFilter = { query: '', state: 'all' }

export const payrollFilter: AdmissionFilter = { query: '', state: 'payroll' }

const states = ['all', 'open', 'closed'] as const

const payrollStates = ['payroll', ...states] as const

function inState(request: AdmissionRequest, state: AdmissionState): boolean {
  if (state === 'payroll') return isOpen(request) && request.waitingOn.includes('payroll')
  return state === 'all' || (state === 'open') === isOpen(request)
}

export function filterAdmissions(
  requests: readonly AdmissionRequest[],
  filter: AdmissionFilter,
): AdmissionRequest[] {
  return sortAdmissions(requests).filter(
    (request) => inState(request, filter.state) && matches(nameInTitle(request.title), filter.query),
  )
}

export const payrollStepOf = (request: AdmissionRequest) =>
  request.waitingSteps.find((step) => step.owner === 'payroll') ?? null

export type StateOf = (request: AdmissionRequest) => { status: DotStatus; text: string }

const plainState: StateOf = (request) => ({
  status: dotOf(request),
  text: messages.requestStatus[request.status],
})

function PayrollStatus({ request, stateOf }: { request: AdmissionRequest; stateOf: StateOf }) {
  const step = payrollStepOf(request)
  if (!step) return <Status request={request} stateOf={stateOf} />
  return (
    <span className="adm-list-status">
      <StatusDot status="warn" />
      {step.dueDate
        ? interpolate(messages.payrollStep, { step: step.name, date: formatCalendarDate(step.dueDate) })
        : step.name}
    </span>
  )
}

function Status({ request, stateOf }: { request: AdmissionRequest; stateOf: StateOf }) {
  const state = stateOf(request)
  return (
    <span className="adm-list-status">
      <StatusDot status={state.status} />
      {state.text}
    </span>
  )
}

const column = dataColumns<AdmissionRequest>()

export type ExpectedDay = (request: AdmissionRequest) => string | null

function StartDay({
  request,
  copy,
  expectedDay,
}: {
  request: AdmissionRequest
  copy: ListCopy
  expectedDay?: ExpectedDay
}) {
  if (request.anchorDate) return formatCalendarDate(request.anchorDate)
  const expected = expectedDay?.(request)
  return expected && copy.expected
    ? interpolate(copy.expected, { date: formatCalendarDate(expected) })
    : copy.noStart
}

export const admissionColumns = (
  payroll: boolean,
  copy: ListCopy,
  basePath: string,
  expectedDay?: ExpectedDay,
  stateOf: StateOf = plainState,
) =>
  column.columns([
    column.accessor((request) => nameInTitle(request.title), {
      id: 'who',
      header: copy.columns.who,
      sortFn: byText,
      meta: { label: copy.columns.who },
      cell: ({ row }) => (
        <Link className="adm-list-link" to={`${basePath}/${row.original.id}`}>
          {nameInTitle(row.original.title)}
        </Link>
      ),
    }),
    column.accessor((request) => request.anchorDate ?? expectedDay?.(request) ?? undefined, {
      id: 'start',
      header: copy.columns.start,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: copy.columns.start, numeric: true },
      cell: ({ row }) => <StartDay request={row.original} copy={copy} expectedDay={expectedDay} />,
    }),
    column.accessor((request) => requestStatuses.indexOf(request.status), {
      id: 'status',
      header: copy.columns.status,
      sortFn: byNumber,
      meta: { label: copy.columns.status },
      cell: ({ row }) =>
        payroll ? (
          <PayrollStatus request={row.original} stateOf={stateOf} />
        ) : (
          <Status request={row.original} stateOf={stateOf} />
        ),
    }),
  ])

export function AdmissionsTable({
  requests,
  payroll = false,
  initialFilter,
  copy = text,
  basePath = '/admissions',
  icon = DoorOpen,
  expectedDay,
  stateOf,
}: {
  requests: readonly AdmissionRequest[]
  payroll?: boolean
  initialFilter?: AdmissionFilter
  copy?: ListCopy
  basePath?: string
  icon?: Icon
  expectedDay?: ExpectedDay
  stateOf?: StateOf
}) {
  const base = payroll ? payrollFilter : noAdmissionFilter
  const [filter, setFilter] = useState(initialFilter ?? base)
  const shown = useMemo(() => filterAdmissions(requests, filter), [requests, filter])
  const columns = useMemo(
    () => admissionColumns(filter.state === 'payroll', copy, basePath, expectedDay, stateOf),
    [filter.state, copy, basePath, expectedDay, stateOf],
  )
  if (requests.length === 0) {
    return <EmptyState icon={icon} title={copy.empty.title} text={copy.empty.text} />
  }
  const f = copy.filters
  const filtering = filter.query.trim() !== '' || filter.state !== base.state
  return (
    <section className="adm-list" aria-label={copy.caption}>
      <fieldset className="e-toolbar adm-list-toolbar">
        <legend className="e-visually-hidden">{f.label}</legend>
        <SearchField
          label={f.search}
          value={filter.query}
          onChange={(query) => setFilter({ ...filter, query })}
        />
        <FilterTabs
          label={f.state}
          value={filter.state}
          onChange={(state) => setFilter({ ...filter, state })}
          tabs={(payroll ? payrollStates : states).map((id) => ({
            id,
            label: f.states[id],
            count: requests.filter((request) => inState(request, id)).length,
          }))}
        />
        {filtering ? (
          <button type="button" className="e-toolbar-clear" onClick={() => setFilter(base)}>
            <X aria-hidden="true" />
            {f.clear}
          </button>
        ) : null}
        <span className="e-toolbar-count e-num" role="status">
          {plural(shown.length, f.count)}
        </span>
      </fieldset>
      {shown.length === 0 ? (
        <ListEmpty
          onClear={filtering ? () => setFilter(base) : undefined}
          title={
            filter.state === 'payroll' && filter.query.trim() === ''
              ? f.nonePayroll.split('{all}').flatMap((part, index) =>
                  index === 0
                    ? [part]
                    : [
                        <button
                          key="all"
                          type="button"
                          className="adm-list-switch"
                          onClick={() => setFilter({ ...filter, state: 'all' })}
                        >
                          {f.states.all}
                        </button>,
                        part,
                      ],
                )
              : f.none
          }
        />
      ) : (
        <DataTable
          className="adm-list-tbl"
          columns={columns}
          rows={shown}
          rowId={(request) => request.id}
          pageSize={50}
        />
      )}
    </section>
  )
}

type SummaryCopy = {
  summary: { zero: string; one: string; other: string }
  next: string
  none: string
}

export function RequestSummary({
  requests,
  copy = text,
}: {
  requests: readonly AdmissionRequest[]
  copy?: SummaryCopy
}) {
  const open = requests.filter(isOpen)
  const today = localDate(new Date())
  const next = sortAdmissions(open).find(
    (request) => request.anchorDate && request.anchorDate >= today,
  )?.anchorDate
  return (
    <>
      <b>{plural(open.length, copy.summary)}</b>
      {next ? interpolate(copy.next, { date: formatCalendarDate(next) }) : copy.none}
    </>
  )
}

type BoardTab = 'payroll' | 'journey' | 'closed'

export function inTab(row: BoardRow, tab: BoardTab): boolean {
  if (tab === 'payroll') return inState(row, 'payroll')
  return (tab === 'journey') === (row.phase !== null)
}

function JourneyRow({ row }: { row: BoardRow }) {
  const name = nameInTitle(row.title)
  const b = journeysMessages.board
  return (
    <li className="mo-row jo-person">
      <Avatar name={name} personId={row.personId} />
      <span className="mo-text">
        <span className="mo-title">
          <Link className="mo-title-link" to={`/admissions/${encodeURIComponent(row.id)}`}>
            {name}
          </Link>
        </span>
        {row.position ? <span className="mo-muted">{row.position}</span> : null}
      </span>
      <span className="jo-when">
        {row.anchorDate
          ? interpolate(row.phase === 'before' ? b.enters : b.entered, { date: dayMonth(row.anchorDate) })
          : b.noStart}
      </span>
      <MarkLine mark={rowMark(row)} />
      <CaretRight aria-hidden="true" className="jo-caret" />
    </li>
  )
}

function PhaseGroup({ phase, rows }: { phase: JourneyPhase; rows: readonly BoardRow[] }) {
  const id = `jo-phase-${phase}`
  const help = journeysMessages.board.help
  return (
    <section className="mo-group" aria-labelledby={id}>
      <h2 className="mo-group-title jo-title" id={id}>
        {journeysMessages.phases[phase]}{' '}
        <span className="mo-muted">{plural(rows.length, journeysMessages.people)}</span>
        {phase === 'first_days' ? <HelpTip label={help.label} text={help.text} /> : null}
      </h2>
      {rows.length === 0 ? (
        <p className="jo-none">{journeysMessages.board.empty[phase]}</p>
      ) : (
        <ul className="mo-list">
          {rows.map((row) => (
            <JourneyRow key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  )
}

function EmailHero({ rows, today }: { rows: readonly BoardRow[]; today: string }) {
  const email = firstEmail(rows)
  if (!email) return null
  const t = journeysMessages.hero
  return (
    <section className="jo-hero" aria-labelledby="jo-hero-title">
      <div>
        <p className="mo-hero-eyebrow">{emailMoment(email, today)}</p>
        <h2 className="mo-hero-title" id="jo-hero-title">
          {interpolate(t.title, { email: emailTitle(email.name), name: nameInTitle(email.title) })}
        </h2>
        <p className="mo-muted">{t.text}</p>
      </div>
      <ButtonLink variant="primary" to={emailRoute(email.requestId, email.key)}>
        {t.open}
      </ButtonLink>
    </section>
  )
}

export function JourneyBoardView({
  rows,
  payroll = false,
  initialTab,
  initialQuery = '',
  today,
}: {
  rows: readonly BoardRow[]
  payroll?: boolean
  initialTab?: BoardTab
  initialQuery?: string
  today: string
}) {
  const [tab, setTab] = useState<BoardTab>(initialTab ?? (payroll ? 'payroll' : 'journey'))
  const [query, setQuery] = useState(initialQuery)
  const shown = sortAdmissions(rows).filter(
    (row) => inTab(row, tab) && matches(nameInTitle(row.title), query),
  )
  const columns = useMemo(() => admissionColumns(tab === 'payroll', text, '/admissions'), [tab])
  if (rows.length === 0) return <EmptyState icon={DoorOpen} title={text.empty.title} text={text.empty.text} />
  const b = journeysMessages.board
  const tabs: BoardTab[] = payroll ? ['payroll', 'journey', 'closed'] : ['journey', 'closed']
  const none =
    query.trim() !== '' ? b.none : tab === 'payroll' ? messages.list.filters.nonePayroll : b.noneClosed
  return (
    <section className="jo-board" aria-label={text.caption}>
      <EmailHero rows={rows} today={today} />
      <fieldset className="e-toolbar adm-list-toolbar">
        <legend className="e-visually-hidden">{text.filters.label}</legend>
        <SearchField label={text.filters.search} value={query} onChange={setQuery} />
        <FilterTabs
          label={text.filters.state}
          value={tab}
          onChange={setTab}
          tabs={tabs.map((id) => ({
            id,
            label: b.states[id],
            count: rows.filter((row) => inTab(row, id)).length,
          }))}
        />
      </fieldset>
      {tab === 'journey' && (shown.length > 0 || query.trim() === '') ? (
        phaseOrder
          .map((phase) => ({ phase, own: shown.filter((row) => row.phase === phase) }))
          .filter(({ own }) => own.length > 0 || query.trim() === '')
          .map(({ phase, own }) => <PhaseGroup key={phase} phase={phase} rows={own} />)
      ) : shown.length === 0 ? (
        <ListEmpty
          title={interpolate(none, { all: b.states.journey })}
          clears="search"
          onClear={query.trim() ? () => setQuery('') : undefined}
        />
      ) : (
        <DataTable
          className="adm-list-tbl"
          columns={columns}
          rows={shown}
          rowId={(row) => row.id}
          pageSize={50}
        />
      )}
    </section>
  )
}

export function boardSummary(rows: readonly BoardRow[]): string {
  const people = rows.filter((row) => row.phase !== null).length
  const emails = rows.reduce((sum, row) => sum + row.emails.length, 0)
  return plural(people, journeysMessages.board.summary) + plural(emails, journeysMessages.board.emails)
}

export function AdmissionsPage() {
  const session = useSession()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const runs = canRunAdmissions(session)
  const payroll = session.roles.includes('payroll') && !runs
  const resource = useResource(loadBoard)
  const meta = resource.status === 'ready' ? boardSummary(resource.data.journeys) : undefined
  const emailWaits = resource.status === 'ready' && firstEmail(resource.data.journeys) !== null
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <div className="e-model">
          <ModelHead
            eyebrow={text.eyebrow}
            title={text.title}
            summary={meta}
            actions={
              runs ? (
                <Button variant={emailWaits ? 'default' : 'primary'} onClick={() => setCreating(true)}>
                  <Plus aria-hidden="true" />
                  {text.create.open}
                </Button>
              ) : undefined
            }
          />
          <ResourceView
            resource={resource}
            loading={text.loading}
            shape="groups"
            filters
            avatar
            error={text.failure}
          >
            {(data) => (
              <JourneyBoardView rows={data.journeys} payroll={payroll} today={localDate(new Date())} />
            )}
          </ResourceView>
        </div>
      </div>
      {runs ? (
        <NewAdmissionDialog
          open={creating}
          onClose={() => setCreating(false)}
          onStarted={(requestId) => navigate(`/admissions/${requestId}`)}
        />
      ) : null}
    </>
  )
}
