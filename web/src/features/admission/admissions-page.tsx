import { DoorOpen, type Icon, Plus, X } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { requestStatuses } from '../../../../src/flows/model.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { StatusDot } from '../../ui/status-dot.js'
import { canRunAdmissions } from './access.js'
import { type AdmissionRequest, loadAdmissions } from './api.js'
import { messages } from './messages.js'
import { NewAdmissionDialog } from './new-admission.js'
import { localDate, nameInTitle } from './view.js'

const text = messages.list

export type ListCopy = Omit<typeof messages.list, 'create' | 'eyebrow' | 'summary' | 'next' | 'none'>

const isOpen = (request: AdmissionRequest) => request.closedAt === null

const dotOf = (request: AdmissionRequest) =>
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

function PayrollStatus({ request }: { request: AdmissionRequest }) {
  const step = payrollStepOf(request)
  if (!step) return <Status request={request} />
  return (
    <span className="adm-list-status">
      <StatusDot status="warn" />
      {step.dueDate
        ? interpolate(messages.payrollStep, { step: step.name, date: formatCalendarDate(step.dueDate) })
        : step.name}
    </span>
  )
}

function Status({ request }: { request: AdmissionRequest }) {
  return (
    <span className="adm-list-status">
      <StatusDot status={dotOf(request)} />
      {messages.requestStatus[request.status]}
    </span>
  )
}

const column = dataColumns<AdmissionRequest>()

const admissionColumns = (payroll: boolean, copy: ListCopy, basePath: string) =>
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
    column.accessor((request) => request.anchorDate ?? undefined, {
      id: 'start',
      header: copy.columns.start,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: copy.columns.start, numeric: true },
      cell: ({ row }) =>
        row.original.anchorDate ? formatCalendarDate(row.original.anchorDate) : copy.noStart,
    }),
    column.accessor((request) => requestStatuses.indexOf(request.status), {
      id: 'status',
      header: copy.columns.status,
      sortFn: byNumber,
      meta: { label: copy.columns.status },
      cell: ({ row }) =>
        payroll ? <PayrollStatus request={row.original} /> : <Status request={row.original} />,
    }),
  ])

export function AdmissionsTable({
  requests,
  payroll = false,
  initialFilter,
  copy = text,
  basePath = '/admissions',
  icon = DoorOpen,
}: {
  requests: readonly AdmissionRequest[]
  payroll?: boolean
  initialFilter?: AdmissionFilter
  copy?: ListCopy
  basePath?: string
  icon?: Icon
}) {
  const base = payroll ? payrollFilter : noAdmissionFilter
  const [filter, setFilter] = useState(initialFilter ?? base)
  const shown = useMemo(() => filterAdmissions(requests, filter), [requests, filter])
  const columns = useMemo(
    () => admissionColumns(filter.state === 'payroll', copy, basePath),
    [filter.state, copy, basePath],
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
        <p className="e-muted adm-list-none">
          {filter.state === 'payroll' && filter.query.trim() === ''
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
            : f.none}
        </p>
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

export function AdmissionsPage() {
  const session = useSession()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const runs = canRunAdmissions(session)
  const payroll = session.roles.includes('payroll') && !runs
  const resource = useResource(loadAdmissions)
  const meta = resource.status === 'ready' ? <RequestSummary requests={resource.data.requests} /> : undefined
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
                <Button variant="primary" onClick={() => setCreating(true)}>
                  <Plus aria-hidden="true" />
                  {text.create.open}
                </Button>
              ) : undefined
            }
          />
          <ResourceView resource={resource} loading={text.loading} shape="table" error={text.failure}>
            {(data) => <AdmissionsTable requests={data.requests} payroll={payroll} />}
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
