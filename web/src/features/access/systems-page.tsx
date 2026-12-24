import { ArrowsClockwise } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListLink, useUrlChoice, useUrlValue } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { AccessBoard } from './api.js'
import { readLabel } from './board-view.js'
import { systemsPath } from './decision.js'
import { SystemIcon } from './icons.js'
import { messages } from './messages.js'
import {
  filterCounts,
  filterSystems,
  hasProblem,
  type SystemRow,
  systemRows,
  systemsFilters,
} from './systems-view.js'
import { type ReadState, useBoardReading } from './use-board-reading.js'

const t = messages.systemsPage

export function latestLine(value: string, now: Date = new Date()): string {
  const at = new Date(value)
  if (at.toDateString() === now.toDateString())
    return interpolate(t.latest, {
      time: at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    })
  return interpolate(t.latestBefore, {
    date: at.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
  })
}

function readingOf(board: AccessBoard, id: string) {
  return board.reading.find((item) => item.id === id)
}

function ReadingCell({ board, row }: { board: AccessBoard; row: SystemRow }) {
  const reading = readingOf(board, row.id)
  const problem = hasProblem(row)
  const label = reading ? (row.state === 'off' && row.reason ? row.reason : readLabel(reading)) : ''
  return (
    <span className="ac-sys-state">
      <StatusDot status={problem ? (row.state === 'failed' ? 'risk' : 'idle') : 'ok'} />
      {problem ? label : (label.split(' · ').at(-1) ?? label)}
    </span>
  )
}

const column = dataColumns<SystemRow>()

function systemColumns(board: AccessBoard) {
  const c = t.columns
  const count = (value: number, row: SystemRow) =>
    hasProblem(row) ? <span className="e-muted">–</span> : value
  return column.columns([
    column.accessor((row) => row.name, {
      id: 'system',
      header: c.system,
      sortFn: byText,
      meta: { label: c.system },
      cell: ({ row }) => (
        <ListLink
          className="ac-sys-open"
          aria-label={interpolate(t.open, { system: row.original.name })}
          to={`${systemsPath}/${encodeURIComponent(row.original.id)}`}
        >
          <SystemIcon icon={row.original.icon} />
          <span>{row.original.name}</span>
        </ListLink>
      ),
    }),
    column.accessor((row) => row.accounts, {
      id: 'accounts',
      header: c.accounts,
      sortFn: byNumber,
      meta: { label: c.accounts, numeric: true },
      cell: ({ row }) => count(row.original.accounts, row.original),
    }),
    column.accessor((row) => row.withPerson, {
      id: 'withPerson',
      header: c.withPerson,
      sortFn: byNumber,
      meta: { label: c.withPerson, numeric: true },
      cell: ({ row }) => count(row.original.withPerson, row.original),
    }),
    column.accessor((row) => row.withoutPerson, {
      id: 'withoutPerson',
      header: c.withoutPerson,
      sortFn: byNumber,
      meta: { label: c.withoutPerson, numeric: true },
      cell: ({ row }) => count(row.original.withoutPerson, row.original),
    }),
    column.accessor((row) => Number(hasProblem(row)), {
      id: 'reading',
      header: c.reading,
      sortFn: byNumber,
      meta: { label: c.reading },
      cell: ({ row }) => <ReadingCell board={board} row={row.original} />,
    }),
  ])
}

export function ReadNote({ state }: { state: ReadState }) {
  if (state === 'idle' || state === 'busy') return null
  return (
    <p className={state === 'failed' ? 'ac-error' : 'e-muted'} role="status">
      {state === 'failed' ? t.readFailed : state === 'off' ? t.readOff : t.readBusy}
    </p>
  )
}

export function SystemsView({ board, readState }: { board: AccessBoard; readState: ReadState }) {
  const [filter, setFilter] = useUrlChoice('filter', systemsFilters, 'all')
  const [query, setQuery] = useUrlValue('q')
  const rows = useMemo(() => systemRows(board), [board])
  const counts = filterCounts(rows)
  const shown = filterSystems(rows, filter, query)
  const columns = useMemo(() => systemColumns(board), [board])
  const latest = rows
    .map((row) => row.readAt)
    .filter((value): value is string => value !== null)
    .sort()
    .at(-1)
  const searching = query.trim() !== ''
  return (
    <>
      <div className="ac-sys-bar">
        <SearchField label={t.search} value={query} onChange={setQuery} className="ac-sys-search" />
        <FilterTabs
          label={t.filterLabel}
          tabs={systemsFilters.map((id) => ({
            id,
            label: t.filters[id],
            count: counts[id],
          }))}
          value={filter}
          onChange={setFilter}
        />
        {latest ? <span className="e-muted ac-sys-latest">{latestLine(latest)}</span> : null}
      </div>
      <ReadNote state={readState} />
      <DataTable
        className="ac-sys-table e-stack"
        columns={columns}
        rows={shown}
        rowId={(row) => row.id}
        empty={
          searching ? (
            <TableEmpty
              title={interpolate(t.noMatch, { query: query.trim() })}
              text={t.noMatchText}
              action={
                <Button size="sm" onClick={() => setQuery('')}>
                  {t.clear}
                </Button>
              }
            />
          ) : (
            <TableEmpty title={t.empty[filter]} />
          )
        }
      />
    </>
  )
}

export function SystemsPage() {
  const { resource, readState, read } = useBoardReading()
  return (
    <>
      <PageHeader
        title={t.title}
        actions={
          <Button disabled={readState === 'busy'} onClick={read}>
            <ArrowsClockwise aria-hidden="true" />
            {readState === 'busy' ? t.reading : t.readNow}
          </Button>
        }
      />
      <div className="e-body ac">
        <ModelHead
          eyebrow={messages.eyebrow}
          title={t.title}
          pending={resource.status === 'loading'}
          summary={t.summary}
        />
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          filters
          columns={5}
          error={messages.failure}
        >
          {(board) => <SystemsView board={board} readState={readState} />}
        </ResourceView>
      </div>
    </>
  )
}
