import { ArrowDown, ArrowsDownUp, ArrowUp } from '@phosphor-icons/react'
import {
  type ColumnDef,
  createColumnHelper,
  createSortedRowModel,
  type Row,
  type RowData,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  useTable,
} from '@tanstack/react-table'
import { useState } from 'react'
import { interpolate } from '../i18n/format.js'
import { HelpTip } from './help-tip.js'
import { messages } from './messages.js'

export type DataColumnMeta = { label: string; numeric?: boolean; help?: { label: string; text: string } }

export const dataFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  columnMeta: {} as DataColumnMeta,
})

export type DataFeatures = typeof dataFeatures

export type DataColumn<TData extends RowData> = ColumnDef<DataFeatures, TData>

export function dataColumns<TData extends RowData>() {
  return createColumnHelper<DataFeatures, TData>()
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

export function compareText(a: unknown, b: unknown): number {
  return collator.compare(String(a ?? ''), String(b ?? ''))
}

export function byText<TData extends RowData>(
  a: Row<DataFeatures, TData>,
  b: Row<DataFeatures, TData>,
  id: string,
): number {
  return compareText(a.getValue(id), b.getValue(id))
}

export function byNumber<TData extends RowData>(
  a: Row<DataFeatures, TData>,
  b: Row<DataFeatures, TData>,
  id: string,
): number {
  return Number(a.getValue(id)) - Number(b.getValue(id))
}

type Sorted = false | 'asc' | 'desc'

export function sortLabel(label: string, sorted: Sorted): string {
  if (sorted === 'asc') return interpolate(messages.table.sort.ascending, { column: label })
  if (sorted === 'desc') return interpolate(messages.table.sort.descending, { column: label })
  return interpolate(messages.table.sort.none, { column: label })
}

function SortIcon({ sorted }: { sorted: Sorted }) {
  if (sorted === 'asc') return <ArrowUp aria-hidden="true" className="e-sort-icon" />
  if (sorted === 'desc') return <ArrowDown aria-hidden="true" className="e-sort-icon" />
  return <ArrowsDownUp aria-hidden="true" className="e-sort-icon e-sort-idle" />
}

export function DataTable<TData extends RowData>({
  columns,
  rows,
  rowId,
  className,
  initialSorting = [],
}: {
  columns: readonly DataColumn<TData>[]
  rows: TData[]
  rowId: (row: TData) => string
  className?: string
  initialSorting?: SortingState
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting)
  const table = useTable({
    features: dataFeatures,
    columns,
    data: rows,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: rowId,
  })
  return (
    <table className={['e-tbl', 'e-data', className].filter(Boolean).join(' ')}>
      <thead>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id}>
            {group.headers.map((header) => {
              const sorted = header.column.getIsSorted()
              const meta = header.column.columnDef.meta
              const label = meta?.label ?? header.id
              return (
                <th
                  key={header.id}
                  scope="col"
                  className={meta?.numeric ? 'e-num' : undefined}
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                >
                  <button
                    type="button"
                    className="e-sort"
                    title={sortLabel(label, sorted)}
                    onClick={header.column.getToggleSortingHandler()}
                  >
                    {label}
                    <SortIcon sorted={sorted} />
                  </button>
                  {meta?.help ? <HelpTip label={meta.help.label} text={meta.help.text} side="below" /> : null}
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
                <td key={cell.id} data-label={meta?.label} className={meta?.numeric ? 'e-num' : undefined}>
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
