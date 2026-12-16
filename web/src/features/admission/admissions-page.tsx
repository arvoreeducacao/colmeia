import { DoorOpen, X } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { requestStatuses } from '../../../../src/flows/model.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { matches } from '../../ui/listbox.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type AdmissionRequest, loadAdmissions } from './api.js'
import { messages } from './messages.js'
import { nameInTitle } from './view.js'

const text = messages.list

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

export type AdmissionState = 'all' | 'open' | 'closed'

export type AdmissionFilter = { query: string; state: AdmissionState }

export const noAdmissionFilter: AdmissionFilter = { query: '', state: 'all' }

const states = ['all', 'open', 'closed'] as const

function inState(request: AdmissionRequest, state: AdmissionState): boolean {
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

const column = dataColumns<AdmissionRequest>()

const admissionColumns = column.columns([
  column.accessor((request) => nameInTitle(request.title), {
    id: 'who',
    header: text.columns.who,
    sortFn: byText,
    meta: { label: text.columns.who },
    cell: ({ row }) => (
      <Link className="ad-list-link" to={`/admissions/${row.original.id}`}>
        {nameInTitle(row.original.title)}
      </Link>
    ),
  }),
  column.accessor((request) => request.anchorDate ?? undefined, {
    id: 'start',
    header: text.columns.start,
    sortFn: byText,
    sortUndefined: 'last',
    meta: { label: text.columns.start, numeric: true },
    cell: ({ row }) => (row.original.anchorDate ? formatCalendarDate(row.original.anchorDate) : text.noStart),
  }),
  column.accessor((request) => requestStatuses.indexOf(request.status), {
    id: 'status',
    header: text.columns.status,
    sortFn: byNumber,
    meta: { label: text.columns.status },
    cell: ({ row }) => (
      <span className="ad-list-status">
        <StatusDot status={dotOf(row.original)} />
        {messages.requestStatus[row.original.status]}
      </span>
    ),
  }),
])

export function AdmissionsTable({
  requests,
  initialFilter = noAdmissionFilter,
}: {
  requests: readonly AdmissionRequest[]
  initialFilter?: AdmissionFilter
}) {
  const [filter, setFilter] = useState(initialFilter)
  const shown = useMemo(() => filterAdmissions(requests, filter), [requests, filter])
  if (requests.length === 0) {
    return <EmptyState icon={DoorOpen} title={text.empty.title} text={text.empty.text} />
  }
  const f = text.filters
  const filtering = filter.query.trim() !== '' || filter.state !== 'all'
  return (
    <section className="ad-list" aria-label={text.caption}>
      <fieldset className="e-toolbar ad-list-toolbar">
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
          tabs={states.map((id) => ({
            id,
            label: f.states[id],
            count: requests.filter((request) => inState(request, id)).length,
          }))}
        />
        {filtering ? (
          <button type="button" className="e-toolbar-clear" onClick={() => setFilter(noAdmissionFilter)}>
            <X aria-hidden="true" />
            {f.clear}
          </button>
        ) : null}
        <span className="e-toolbar-count e-num" role="status">
          {plural(shown.length, f.count)}
        </span>
      </fieldset>
      {shown.length === 0 ? (
        <p className="e-muted ad-list-none">{f.none}</p>
      ) : (
        <DataTable
          className="ad-list-tbl"
          columns={admissionColumns}
          rows={shown}
          rowId={(request) => request.id}
          pageSize={50}
        />
      )}
    </section>
  )
}

export function AdmissionsPage() {
  const resource = useResource(loadAdmissions)
  const meta =
    resource.status === 'ready' ? plural(resource.data.requests.filter(isOpen).length, text.open) : undefined
  return (
    <>
      <PageHeader title={text.title} meta={meta} />
      <div className="e-body">
        <ResourceView resource={resource} loading={text.loading} shape="table" error={text.failure}>
          {(data) => <AdmissionsTable requests={data.requests} />}
        </ResourceView>
      </div>
    </>
  )
}
