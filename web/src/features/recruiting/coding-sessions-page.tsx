import { Code } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ListLink, useUrlFilters } from '../../ui/list-link.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { SearchField } from '../../ui/search-field.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { CodingBoard, CodingBoardRow } from './api/schemas.js'
import { formatDollars } from './coding.js'
import {
  type BoardFilter,
  boardFilters,
  boardPath,
  challengeNames,
  expiresIn,
  rowsOf,
  stateDots,
  stateLabel,
} from './coding-board.js'
import { CodingNav } from './coding-nav.js'
import { CodingBoardPage } from './coding-overview-page.js'
import { formatWhen } from './format.js'
import { messages } from './messages.js'

const text = messages.codingBoard
const PAGE_SIZE = 25
const column = dataColumns<CodingBoardRow>()

const dateOf = (row: CodingBoardRow, now: Date) =>
  row.state === 'waiting'
    ? expiresIn(row, now).label
    : row.finishedAt
      ? interpolate(text.finished, { when: formatWhen(row.finishedAt, now) })
      : row.startedAt
        ? interpolate(text.started, { when: formatWhen(row.startedAt, now) })
        : interpolate(text.invitedAt, { when: formatWhen(row.invitedAt, now) })

const columnsAt = (now: Date) =>
  column.columns([
    column.accessor('candidateName', {
      id: 'candidate',
      header: text.columns.candidate,
      sortFn: byText,
      meta: { label: text.columns.candidate },
      cell: ({ row }) => (
        <span className="rc-board-who">
          <ListLink to={boardPath(row.original)}>{row.original.candidateName}</ListLink>
          <small>{row.original.openingTitle}</small>
        </span>
      ),
    }),
    column.accessor(challengeNames, {
      id: 'challenges',
      header: text.columns.challenges,
      sortFn: byText,
      meta: { label: text.columns.challenges },
    }),
    column.accessor(stateLabel, {
      id: 'state',
      header: text.columns.state,
      sortFn: byText,
      meta: { label: text.columns.state },
      cell: ({ row }) => (
        <span className="rc-check-status">
          <StatusDot status={stateDots[row.original.state]} />
          {stateLabel(row.original)}
        </span>
      ),
    }),
    column.accessor('spentUsd', {
      id: 'spend',
      header: text.columns.spend,
      sortFn: byNumber,
      meta: { label: text.columns.spend, numeric: true },
      cell: ({ row }) =>
        row.original.budgetUsd === null
          ? formatDollars(row.original.spentUsd)
          : interpolate(text.spentOf, {
              spent: formatDollars(row.original.spentUsd),
              budget: formatDollars(row.original.budgetUsd),
            }),
    }),
    column.accessor((row) => row.finishedAt ?? row.startedAt ?? row.invitedAt, {
      id: 'when',
      header: text.columns.when,
      sortFn: byText,
      meta: { label: text.columns.when },
      cell: ({ row }) => dateOf(row.original, now),
    }),
  ])

export function CodingSessionsView({
  board,
  now,
  filter,
  query,
  onChange,
}: {
  board: CodingBoard
  now: Date
  filter: BoardFilter
  query: string
  onChange: (next: { state?: string; q?: string }) => void
}) {
  const columns = useMemo(() => columnsAt(now), [now])
  const shown = useMemo(
    () =>
      rowsOf(board.rows, filter).filter((row) =>
        matches([row.candidateName, row.openingTitle, ...row.challenges].join(' '), query),
      ),
    [board, filter, query],
  )
  return (
    <div className="e-body rc-board">
      <ModelHead
        eyebrow={text.nav.title}
        title={text.nav.places.sessions}
        summary={plural(board.rows.length, text.total)}
      />
      <CodingNav place="sessions" />
      {board.rows.length === 0 ? (
        <EmptyState icon={Code} title={text.empty.title} text={text.empty.text} />
      ) : (
        <>
          <FilterTabs
            label={text.filter}
            tabs={boardFilters.map((id) => ({
              id,
              label: text.filters[id],
              count: rowsOf(board.rows, id).length,
            }))}
            value={filter}
            onChange={(state) => onChange({ state })}
          />
          <FilterBar
            label={text.filter}
            count={plural(shown.length, text.total)}
            filtering={query.trim() !== ''}
            onClear={() => onChange({ q: '' })}
          >
            <SearchField label={text.search} value={query} onChange={(q) => onChange({ q })} />
          </FilterBar>
          {shown.length === 0 ? (
            <ListEmpty
              title={text.none}
              clears="search"
              onClear={query.trim() ? () => onChange({ q: '' }) : undefined}
            />
          ) : (
            <DataTable
              className="e-stack"
              columns={columns}
              rows={shown}
              rowId={(row) => row.trialId}
              pageSize={PAGE_SIZE}
            />
          )}
        </>
      )}
    </div>
  )
}

function Sessions({ board }: { board: CodingBoard }) {
  const [filters, change] = useUrlFilters({ state: 'all', q: '' })
  const now = useMemo(() => (board ? new Date() : new Date(0)), [board])
  return (
    <CodingSessionsView
      board={board}
      now={now}
      filter={boardFilters.find((id) => id === filters.state) ?? 'all'}
      query={filters.q}
      onChange={change}
    />
  )
}

export function CodingSessionsPage() {
  return <CodingBoardPage place="sessions">{(board) => <Sessions board={board} />}</CodingBoardPage>
}
