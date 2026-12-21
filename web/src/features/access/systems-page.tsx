import { ArrowsClockwise } from '@phosphor-icons/react'
import { useCallback, useMemo, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Sheet } from '../../ui/sheet.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type AccessBoard, loadBoard, readNow } from './api.js'
import { readLabel } from './board-view.js'
import { SystemIcon } from './icons.js'
import { messages } from './messages.js'
import {
  type AccountsTab,
  filterAccounts,
  filterCounts,
  filterSystems,
  hasProblem,
  type KindFilter,
  kindCounts,
  type SystemRow,
  type SystemsFilter,
  systemAccounts,
  systemRows,
} from './systems-view.js'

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

function systemColumns(board: AccessBoard, onOpen: (id: string) => void) {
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
        <button
          type="button"
          className="ac-sys-open"
          aria-label={interpolate(t.open, { system: row.original.name })}
          onClick={() => onOpen(row.original.id)}
        >
          <SystemIcon icon={row.original.icon} />
          <span>{row.original.name}</span>
        </button>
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

const pageSize = 50

function SystemAccounts({ board, row }: { board: AccessBoard; row: SystemRow }) {
  const d = t.drawer
  const accounts = useMemo(() => systemAccounts(board, row.id), [board, row.id])
  const [tab, setTab] = useState<AccountsTab>(row.withoutPerson > 0 ? 'stray' : 'all')
  const [kind, setKind] = useState<KindFilter>('any')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const kinds = kindCounts(accounts)
  const shown = filterAccounts(accounts, tab, kind, query)
  const strays = accounts.filter((account) => account.stray).length
  return (
    <div className="ac-sys-drawer">
      <FilterTabs
        label={d.tabs}
        tabs={[
          { id: 'all', label: d.all, count: accounts.length },
          { id: 'person', label: d.person, count: accounts.length - strays },
          { id: 'stray', label: d.stray, count: strays },
        ]}
        value={tab}
        onChange={(next) => {
          setTab(next)
          setLimit(pageSize)
        }}
      />
      {tab === 'stray' && strays > 0 ? (
        <FilterTabs
          label={d.kinds}
          tabs={[
            { id: 'any' as const, label: d.anyKind, count: strays },
            ...(['company', 'outside', 'service'] as const).map((id) => ({
              id,
              label: d.kind[id],
              count: kinds[id],
            })),
          ]}
          value={kind}
          onChange={(next) => {
            setKind(next)
            setLimit(pageSize)
          }}
        />
      ) : null}
      <SearchField label={d.search} value={query} onChange={setQuery} />
      {shown.length === 0 ? (
        <p className="e-muted ac-sys-none">{d.none}</p>
      ) : (
        <ul className="ac-sys-accounts">
          {shown.slice(0, limit).map((account) => (
            <li key={account.key} className="ac-sys-account">
              <span className="ac-sys-account-title">{account.title}</span>
              {account.detail ? <span className="ac-sys-account-detail">{account.detail}</span> : null}
              {account.kind ? <span className="ac-sys-account-kind">{d.kind[account.kind]}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {shown.length > limit ? (
        <p className="ac-hero-more">
          <span className="e-muted">
            {interpolate(d.count, { shown: String(limit), total: String(shown.length) })}
          </span>
          <Button variant="tertiary" size="sm" onClick={() => setLimit(limit + pageSize)}>
            {d.more}
          </Button>
        </p>
      ) : null}
    </div>
  )
}

function ProblemDetail({ row, onRead }: { row: SystemRow; onRead: () => void }) {
  return (
    <div className="ac-sys-drawer">
      <p className="ac-sys-problem-title">{t.drawer.problemTitle}</p>
      {row.reason ? <p className="e-muted">{row.reason}</p> : null}
      <div>
        <Button onClick={onRead}>{t.drawer.retry}</Button>
      </div>
    </div>
  )
}

type ReadState = 'idle' | 'busy' | 'already' | 'off' | 'failed'

export function SystemsView({
  board,
  onRead,
  readState,
}: {
  board: AccessBoard
  onRead: () => void
  readState: ReadState
}) {
  const [filter, setFilter] = useState<SystemsFilter>('all')
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const rows = useMemo(() => systemRows(board), [board])
  const counts = filterCounts(rows)
  const shown = filterSystems(rows, filter, query)
  const columns = useMemo(() => systemColumns(board, setOpenId), [board])
  const latest = rows
    .map((row) => row.readAt)
    .filter((value): value is string => value !== null)
    .sort()
    .at(-1)
  const open = rows.find((row) => row.id === openId) ?? null
  const searching = query.trim() !== ''
  return (
    <>
      <div className="ac-sys-bar">
        <SearchField label={t.search} value={query} onChange={setQuery} className="ac-sys-search" />
        <FilterTabs
          label={t.filterLabel}
          tabs={(['all', 'strays', 'problem'] as const).map((id) => ({
            id,
            label: t.filters[id],
            count: counts[id],
          }))}
          value={filter}
          onChange={setFilter}
        />
        {latest ? <span className="e-muted ac-sys-latest">{latestLine(latest)}</span> : null}
      </div>
      {readState === 'already' || readState === 'off' || readState === 'failed' ? (
        <p className={readState === 'failed' ? 'ac-error' : 'e-muted'} role="status">
          {readState === 'failed' ? t.readFailed : readState === 'off' ? t.readOff : t.readBusy}
        </p>
      ) : null}
      <DataTable
        className="ac-sys-table"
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
      <Sheet
        open={open !== null}
        title={open?.name ?? ''}
        description={open ? (hasProblem(open) ? undefined : accountsLine(open)) : undefined}
        onClose={() => setOpenId(null)}
        className="ac-sys-sheet"
      >
        {open ? (
          hasProblem(open) ? (
            <ProblemDetail row={open} onRead={onRead} />
          ) : (
            <SystemAccounts key={open.id} board={board} row={open} />
          )
        ) : null}
      </Sheet>
    </>
  )
}

function accountsLine(row: SystemRow) {
  return `${row.accounts} ${t.columns.accounts.toLowerCase()} · ${row.withPerson} ${t.columns.withPerson.toLowerCase()} · ${row.withoutPerson} ${t.columns.withoutPerson.toLowerCase()}`
}

export function SystemsPage() {
  const [load, setLoad] = useState(() => loadBoard)
  const resource = useResource(load)
  const reload = useCallback(() => setLoad(() => (signal: AbortSignal) => loadBoard(signal)), [])
  const [readState, setReadState] = useState<ReadState>('idle')
  const read = async () => {
    setReadState('busy')
    try {
      const state = await readNow()
      setReadState(state === 'read' ? 'idle' : state === 'busy' ? 'already' : 'off')
      reload()
    } catch {
      setReadState('failed')
    }
  }
  return (
    <>
      <PageHeader
        title={t.title}
        actions={
          <Button disabled={readState === 'busy'} onClick={() => void read()}>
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
        <ResourceView resource={resource} loading={messages.loading} shape="table" error={messages.failure}>
          {(board) => <SystemsView board={board} onRead={() => void read()} readState={readState} />}
        </ResourceView>
      </div>
    </>
  )
}
