import { ArrowDown, ArrowsDownUp, ArrowUp, CaretLeft, CaretRight } from '@phosphor-icons/react'
import {
  type ColumnDef,
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  type PaginationState,
  type Row,
  type RowData,
  rowPaginationFeature,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  useTable,
} from '@tanstack/react-table'
import { type ReactNode, useState } from 'react'
import { interpolate, plural } from '../i18n/format.js'
import { HelpTip } from './help-tip.js'
import { messages } from './messages.js'

export type DataColumnMeta = { label: string; numeric?: boolean; help?: { label: string; text: string } }

export const dataFeatures = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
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

export function pageRange(
  pageIndex: number,
  pageSize: number,
  total: number,
): { first: number; last: number } {
  if (total === 0) return { first: 0, last: 0 }
  const first = pageIndex * pageSize + 1
  return { first, last: Math.min(total, first + pageSize - 1) }
}

export function Pager({
  pageIndex,
  pageSize,
  total,
  onPrevious,
  onNext,
}: {
  pageIndex: number
  pageSize: number
  total: number
  onPrevious: () => void
  onNext: () => void
}) {
  const { first, last } = pageRange(pageIndex, pageSize, total)
  return (
    <nav className="e-pager" aria-label={messages.table.pager.label}>
      <span className="e-pager-range e-num">
        {interpolate(plural(total, messages.table.pager.range), { first, last })}
      </span>
      {pageIndex > 0 ? (
        <button
          type="button"
          className="e-btn e-btn-sm e-btn-quiet"
          aria-label={messages.table.pager.previous}
          title={messages.table.pager.previous}
          onClick={onPrevious}
        >
          <CaretLeft aria-hidden="true" />
        </button>
      ) : null}
      {last < total ? (
        <button
          type="button"
          className="e-btn e-btn-sm e-btn-quiet"
          aria-label={messages.table.pager.next}
          title={messages.table.pager.next}
          onClick={onNext}
        >
          <CaretRight aria-hidden="true" />
        </button>
      ) : null}
    </nav>
  )
}

function SortIcon({ sorted }: { sorted: Sorted }) {
  if (sorted === 'asc') return <ArrowUp aria-hidden="true" className="e-sort-icon" />
  if (sorted === 'desc') return <ArrowDown aria-hidden="true" className="e-sort-icon" />
  return <ArrowsDownUp aria-hidden="true" className="e-sort-icon e-sort-idle" />
}

export function TableEmpty({ title, text, action }: { title: ReactNode; text?: string; action?: ReactNode }) {
  return (
    <div className="e-data-empty-body">
      <p>
        <b className="e-data-empty-title">{title}</b>
        {text ? <span className="e-muted"> {text}</span> : null}
      </p>
      {action ? <div className="e-data-empty-action">{action}</div> : null}
    </div>
  )
}

export function DataTable<TData extends RowData>({
  columns,
  rows,
  rowId,
  rowClassName,
  className,
  initialSorting = [],
  pageSize,
  empty,
}: {
  columns: readonly DataColumn<TData>[]
  rows: TData[]
  rowId: (row: TData) => string
  rowClassName?: (row: TData) => string | undefined
  className?: string
  initialSorting?: SortingState
  pageSize?: number
  empty?: ReactNode
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting)
  const size = pageSize ?? Math.max(rows.length, 1)
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: size })
  const [shown, setShown] = useState(rows)
  if (shown !== rows) {
    setShown(rows)
    if (pagination.pageIndex !== 0) setPagination({ pageIndex: 0, pageSize: size })
  }
  const lastPage = Math.max(0, Math.ceil(rows.length / size) - 1)
  const current = { pageIndex: Math.min(pagination.pageIndex, lastPage), pageSize: size }
  const table = useTable({
    features: dataFeatures,
    columns,
    data: rows,
    state: { sorting, pagination: current },
    onSortingChange: (updater) => {
      setSorting(updater)
      setPagination((state) => ({ ...state, pageIndex: 0 }))
    },
    onPaginationChange: setPagination,
    autoResetPageIndex: false,
    getRowId: rowId,
  })
  const paged = pageSize !== undefined && rows.length > pageSize
  const body = (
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
        {rows.length === 0 && empty ? (
          <tr className="e-data-empty">
            <td colSpan={table.getAllLeafColumns().length}>{empty}</td>
          </tr>
        ) : null}
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id} className={rowClassName?.(row.original)}>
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
  if (!paged) return body
  return (
    <div className="e-data-paged">
      {body}
      <Pager
        pageIndex={current.pageIndex}
        pageSize={size}
        total={rows.length}
        onPrevious={() => table.previousPage()}
        onNext={() => table.nextPage()}
      />
    </div>
  )
}
