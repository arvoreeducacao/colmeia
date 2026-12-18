import { Link } from 'react-router'
import type { PeopleRow } from '../../../../src/profile/profile.js'
import { formatCalendarDate } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { messages } from './messages.js'

const text = messages.people

const column = dataColumns<PeopleRow>()

export const peoplePageSize = 50

export type ExtraColumn = 'startDate' | 'endDate' | null

function Muted() {
  return <span className="e-muted">—</span>
}

function Text({ value }: { value: string | null | undefined }) {
  return value ? <span title={value}>{value}</span> : <Muted />
}

export function peopleColumns(extra: ExtraColumn) {
  const columns = column.columns([
    column.accessor('name', {
      id: 'name',
      header: text.columns.person,
      sortFn: byText,
      meta: { label: text.columns.person },
      cell: ({ row }) => (
        <Link className="pp-who" to={`/people/${row.original.id}`} title={row.original.name}>
          <Avatar name={row.original.name} personId={row.original.id} size="sm" />
          <b>{row.original.name}</b>
        </Link>
      ),
    }),
    column.accessor((row) => row.positionTitle ?? undefined, {
      id: 'position',
      header: text.columns.position,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns.position },
      cell: ({ row }) => <Text value={row.original.positionTitle} />,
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
      meta: { label: text.columns.team },
      cell: ({ row }) => <Text value={row.original.teamName} />,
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
  ])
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

export function PeopleTable({ rows, extra }: { rows: PeopleRow[]; extra: ExtraColumn }) {
  return (
    <DataTable
      className="pp-table"
      columns={peopleColumns(extra)}
      rows={rows}
      rowId={(row) => row.id}
      pageSize={peoplePageSize}
    />
  )
}
