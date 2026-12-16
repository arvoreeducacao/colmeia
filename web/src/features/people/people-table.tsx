import { ArrowDown, ArrowsDownUp, ArrowUp } from '@phosphor-icons/react'
import {
  createColumnHelper,
  createSortedRowModel,
  type Row,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  useTable,
} from '@tanstack/react-table'
import { type ReactNode, useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { PeopleRow } from '../../../../src/profile/profile.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { messages } from './messages.js'

const text = messages.people

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  columnMeta: {} as { label: string; numeric?: boolean; title?: (row: PeopleRow) => string | undefined },
})

type PeopleFeatures = typeof features

const column = createColumnHelper<PeopleFeatures, PeopleRow>()
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

export function compareText(a: unknown, b: unknown): number {
  return collator.compare(String(a ?? ''), String(b ?? ''))
}

const byText = (a: Row<PeopleFeatures, PeopleRow>, b: Row<PeopleFeatures, PeopleRow>, id: string) =>
  compareText(a.getValue(id), b.getValue(id))

export type ExtraColumn = 'startDate' | 'endDate' | null

function Muted() {
  return <span className="e-muted">—</span>
}

export function peopleColumns(extra: ExtraColumn) {
  const columns = [
    column.accessor('name', {
      id: 'name',
      header: text.columns.person,
      sortFn: byText,
      meta: { label: text.columns.person },
      cell: ({ row }) => (
        <Link className="pp-who" to={`/people/${row.original.id}`} title={row.original.name}>
          <Avatar name={row.original.name} size="sm" />
          <b>{row.original.name}</b>
        </Link>
      ),
    }),
    column.accessor((row) => row.positionTitle ?? undefined, {
      id: 'position',
      header: text.columns.position,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns.position, title: (row) => row.positionTitle ?? undefined },
      cell: ({ row }) => row.original.positionTitle ?? <Muted />,
    }),
    column.accessor((row) => row.level ?? undefined, {
      id: 'level',
      header: text.columns.level,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns.level },
      cell: ({ row }) =>
        row.original.level ? (
          <span className="pp-level" title={row.original.level}>
            {row.original.level}
          </span>
        ) : (
          <Muted />
        ),
    }),
    column.accessor((row) => row.teamName ?? undefined, {
      id: 'team',
      header: text.columns.team,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns.team, title: (row) => row.teamName ?? undefined },
      cell: ({ row }) => row.original.teamName ?? <Muted />,
    }),
    column.accessor((row) => row.leader?.name, {
      id: 'leader',
      header: text.columns.leader,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns.leader },
      cell: ({ row }) =>
        row.original.leader ? (
          <Link className="pp-link" to={`/people/${row.original.leader.id}`} title={row.original.leader.name}>
            {row.original.leader.name}
          </Link>
        ) : (
          <Muted />
        ),
    }),
  ]
  if (!extra) return columns
  return [
    ...columns,
    column.accessor((row) => row[extra] ?? undefined, {
      id: extra,
      header: text.columns[extra],
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns[extra], numeric: true },
      cell: ({ row }) => {
        const value = row.original[extra]
        return value ? formatCalendarDate(value) : <Muted />
      },
    }),
  ]
}

export function sortLabel(label: string, sorted: false | 'asc' | 'desc'): string {
  if (sorted === 'asc') return interpolate(text.sort.ascending, { column: label })
  if (sorted === 'desc') return interpolate(text.sort.descending, { column: label })
  return interpolate(text.sort.none, { column: label })
}

function SortIcon({ sorted }: { sorted: false | 'asc' | 'desc' }): ReactNode {
  if (sorted === 'asc') return <ArrowUp aria-hidden="true" />
  if (sorted === 'desc') return <ArrowDown aria-hidden="true" />
  return <ArrowsDownUp aria-hidden="true" className="pp-sort-idle" />
}

export function PeopleTable({ rows, extra }: { rows: PeopleRow[]; extra: ExtraColumn }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const columns = useMemo(() => peopleColumns(extra), [extra])
  const table = useTable({
    features,
    columns,
    data: rows,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (row) => row.id,
  })
  return (
    <table className="e-tbl pp-table">
      <thead>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id}>
            {group.headers.map((header) => {
              const sorted = header.column.getIsSorted()
              const label = header.column.columnDef.meta?.label ?? header.id
              return (
                <th
                  key={header.id}
                  scope="col"
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                >
                  <button
                    type="button"
                    className="pp-sort"
                    title={sortLabel(label, sorted)}
                    onClick={header.column.getToggleSortingHandler()}
                  >
                    {label}
                    <SortIcon sorted={sorted} />
                  </button>
                </th>
              )
            })}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id}>
            {row.getAllCells().map((cell) => {
              const meta = cell.column.columnDef.meta
              return (
                <td
                  key={cell.id}
                  data-label={meta?.label}
                  className={meta?.numeric ? 'e-num' : undefined}
                  title={meta?.title?.(row.original)}
                >
                  <table.FlexRender cell={cell} />
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
