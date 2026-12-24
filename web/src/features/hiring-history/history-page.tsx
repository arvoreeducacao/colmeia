import { ClockCounterClockwise, MagnifyingGlass } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ListLink, pageOf, useUrlFilters } from '../../ui/list-link.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { Skeleton } from '../../ui/skeleton.js'
import { type HistoryJob, loadJobs, loadPeople } from './api.js'
import { formatPeriod, hiresUnknown, jobsSummary, reasonLabel, yearOf } from './format.js'
import { messages } from './messages.js'
import { HistoryFailure, HistoryHeader, historyPath, useSettled } from './parts.js'
import { PeopleTable } from './people-table.js'

const f = messages.filters
const everything = ''

export type JobFilters = { query: string; area: string; year: string }

const noFilters = { q: '', area: everything, year: everything }

export function filterJobs(jobs: readonly HistoryJob[], filters: JobFilters): HistoryJob[] {
  return jobs.filter(
    (job) =>
      (!filters.area || job.area === filters.area) &&
      (!filters.year || yearOf(job.startedAt) === filters.year) &&
      matches([job.name, job.area ?? ''].join(' '), filters.query),
  )
}

const unique = (values: (string | null)[]) => [...new Set(values.filter((value) => value !== null))]

function jobColumns() {
  const column = dataColumns<HistoryJob>()
  const c = messages.columns
  return column.columns([
    column.accessor((row) => row.name, {
      id: 'job',
      header: c.job,
      sortFn: byText,
      meta: { label: c.job },
      cell: ({ row }) => (
        <div className="hh-job">
          <ListLink to={`${historyPath}/${row.original.id}`}>{row.original.name}</ListLink>
          {row.original.area ? <p className="e-muted">{row.original.area}</p> : null}
        </div>
      ),
    }),
    column.accessor((row) => row.startedAt ?? '', {
      id: 'when',
      header: c.when,
      sortFn: byText,
      meta: { label: c.when },
      cell: ({ row }) => <span className="hh-when">{formatPeriod(row.original)}</span>,
    }),
    column.accessor((row) => row.applications, {
      id: 'applications',
      header: c.applications,
      sortFn: byNumber,
      meta: { label: c.applications, numeric: true },
      cell: ({ row }) => row.original.applications.toLocaleString('pt-BR'),
    }),
    column.accessor((row) => row.hired, {
      id: 'hired',
      header: c.hired,
      sortFn: byNumber,
      meta: { label: c.hired, numeric: true },
      cell: ({ row }) => (
        <span className={row.original.hired ? undefined : 'e-muted'}>
          {hiresUnknown(row.original) ? c.hiresUnknown : row.original.hired}
        </span>
      ),
    }),
    column.accessor((row) => (row.topReason ? reasonLabel(row.topReason) : ''), {
      id: 'reason',
      header: c.topReason,
      sortFn: byText,
      meta: { label: c.topReason },
      cell: ({ row }) => (
        <span className="e-muted">
          {row.original.topReason ? reasonLabel(row.original.topReason) : c.noRejection}
        </span>
      ),
    }),
  ])
}

export function JobsTab({ jobs }: { jobs: HistoryJob[] }) {
  const [{ q: query, area, year }, change] = useUrlFilters(noFilters)
  const columns = useMemo(() => jobColumns(), [])
  const rows = useMemo(() => filterJobs(jobs, { query, area, year }), [jobs, query, area, year])
  const areas = useMemo(
    () => unique(jobs.map((job) => job.area)).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [jobs],
  )
  const years = useMemo(
    () =>
      unique(jobs.map((job) => yearOf(job.startedAt)))
        .sort()
        .reverse(),
    [jobs],
  )
  const options = (all: string, values: string[]) => [
    { value: everything, label: all },
    ...values.map((value) => ({ value, label: value })),
  ]
  return (
    <>
      <FilterBar
        label={f.label}
        count={plural(rows.length, messages.count.jobs)}
        filtering={Boolean(query || area || year)}
        onClear={() => change(noFilters)}
      >
        <SearchField label={f.searchJob} value={query} onChange={(q) => change({ q })} />
        <Select
          aria-label={f.area}
          size="sm"
          options={options(f.allAreas, areas)}
          value={area}
          onChange={(next) => change({ area: next })}
        />
        <Select
          aria-label={f.year}
          size="sm"
          options={options(f.allYears, years)}
          value={year}
          onChange={(next) => change({ year: next })}
        />
      </FilterBar>
      {rows.length ? (
        <DataTable
          className="hh-jobs-table"
          columns={columns}
          rows={rows}
          rowId={(row) => String(row.id)}
          initialSorting={[{ id: 'when', desc: true }]}
          pageSize={50}
        />
      ) : (
        <ListEmpty title={messages.empty.noMatch} onClear={() => change(noFilters)} />
      )}
    </>
  )
}

function FoundPeople({
  query,
  page,
  onPage,
}: {
  query: string
  page: number
  onPage: (page: number) => void
}) {
  const load = useMemo(() => loadPeople(query, page), [query, page])
  const resource = useResource(load)
  return (
    <ResourceView
      resource={resource}
      loading={messages.loading}
      shape="table"
      columns={5}
      rows={5}
      error={messages.error}
    >
      {(data) => (
        <>
          <p className="e-toolbar-count e-num hh-found" role="status">
            {plural(data.total, messages.count.people)}
          </p>
          <PeopleTable data={data} across empty={messages.empty.nobody} onPage={onPage} />
        </>
      )}
    </ResourceView>
  )
}

export const shortestSearch = 2

export function PeopleTab() {
  const [{ q: query, page }, change] = useUrlFilters({ q: '', page: '1' })
  const settled = useSettled(query.trim())
  return (
    <>
      <fieldset className="e-toolbar">
        <legend className="e-visually-hidden">{f.people}</legend>
        <SearchField
          className="hh-search"
          label={f.searchAnyone}
          value={query}
          onChange={(q) => change({ q, page: '1' })}
        />
      </fieldset>
      {settled.length < shortestSearch ? (
        <EmptyState icon={MagnifyingGlass} {...messages.empty.start} />
      ) : (
        <FoundPeople
          key={settled}
          query={settled}
          page={pageOf(page)}
          onPage={(next) => change({ page: String(next) })}
        />
      )}
    </>
  )
}

export function HistoryPage() {
  const resource = useResource(loadJobs)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'people' ? 'people' : 'jobs'
  const jobs = resource.status === 'ready' ? resource.data : null
  if (resource.status === 'error')
    return (
      <>
        <HistoryHeader />
        <div className="e-body">
          <HistoryFailure error={resource.error} retry={resource.retry} />
        </div>
      </>
    )
  return (
    <>
      <HistoryHeader />
      <div className="e-body">
        <ModelHead
          title={messages.title}
          pending={!jobs}
          summary={jobs?.length ? jobsSummary(jobs) : undefined}
        />
        {jobs && !jobs.length ? (
          <EmptyState icon={ClockCounterClockwise} {...messages.empty.noJobs} />
        ) : (
          <div className="hh-list">
            <FilterTabs
              label={messages.tabs.label}
              tabs={[
                { id: 'jobs', label: messages.tabs.jobs },
                { id: 'people', label: messages.tabs.people },
              ]}
              value={tab}
              onChange={(next) => setParams(next === 'people' ? { tab: 'people' } : {}, { replace: true })}
            />
            {tab === 'people' ? (
              <PeopleTab />
            ) : jobs ? (
              <JobsTab jobs={jobs} />
            ) : (
              <Skeleton shape="table" tabs filters columns={5} rows={8} label={messages.loading} />
            )}
          </div>
        )}
      </div>
    </>
  )
}
