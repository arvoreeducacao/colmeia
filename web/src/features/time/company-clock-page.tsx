import { CaretLeft, CaretRight, Clock, DownloadSimple, LockSimple } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListLink, useUrlChoice, useUrlValue } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type CompanyMonth,
  type CompanyRow,
  closeMonth,
  loadCompanyMonth,
  payrollFileHref,
  reopenMonth,
} from './clock-api.js'
import { clockText } from './clock-messages.js'
import { pendingStatus, seesCompanyClock } from './clock-view.js'
import {
  dayAndMonth,
  formatDuration,
  lastDayOfMonth,
  lastWorkingDay,
  monthLabel,
  shiftMonth,
  todayIn,
} from './format.js'
import { useReloadable } from './use-reloadable.js'

const t = clockText.company
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/

export const companyFilters = ['all', 'absence', 'incomplete', 'overtime', 'adjustment'] as const
export type CompanyFilter = (typeof companyFilters)[number]

const matches: Record<CompanyFilter, (row: CompanyRow) => boolean> = {
  all: () => true,
  absence: (row) => row.absences > 0,
  incomplete: (row) => row.incompleteDays > 0,
  overtime: (row) => row.overtimeMinutes > 0,
  adjustment: (row) => row.pendingAdjustments > 0,
}

export function filterRows(rows: readonly CompanyRow[], filter: CompanyFilter, query: string): CompanyRow[] {
  const needle = normalize(query.trim())
  return rows.filter((row) => matches[filter](row) && (!needle || normalize(row.name).includes(needle)))
}

export function closeIsPrimary(month: string, today: string): boolean {
  return month < today.slice(0, 7) || today >= lastWorkingDay(month)
}

function pendingText(row: CompanyRow): string | null {
  if (!row.pending) return null
  if (row.pending.kind === 'time_off') {
    return interpolate(t.pendingKinds.time_off, {
      date: row.pending.date ? dayAndMonth(row.pending.date) : '',
    })
  }
  return t.pendingKinds[row.pending.kind]
}

const hours = (minutes: number) => (minutes > 0 ? formatDuration(minutes) : '0')

const column = dataColumns<CompanyRow>()

const balanceColumns = new Set(['expected', 'overtime', 'absences', 'short'])
const externalPending = new Set<string>(['incomplete', 'time_off'])

function visiblePending(row: CompanyRow, balance: boolean): CompanyRow['pending'] {
  return balance || !row.pending || externalPending.has(row.pending.kind) ? row.pending : null
}

function companyColumns(month: string, closed: boolean, balance: boolean) {
  const columns = column.columns([
    column.accessor((row) => row.name, {
      id: 'person',
      header: t.columns.person,
      sortFn: byText,
      meta: { label: t.columns.person },
      cell: ({ row }) => (
        <ListLink
          className="ck-person-link"
          aria-label={interpolate(t.open_person, { name: row.original.name })}
          to={`/time-clock/people/${encodeURIComponent(row.original.personId)}?month=${month}`}
        >
          {row.original.name}
        </ListLink>
      ),
    }),
    column.accessor((row) => row.expectedMinutes, {
      id: 'expected',
      header: t.columns.expected,
      sortFn: byNumber,
      meta: { label: t.columns.expected, numeric: true },
      cell: ({ row }) => hours(row.original.expectedMinutes),
    }),
    column.accessor((row) => row.workedMinutes, {
      id: 'worked',
      header: t.columns.worked,
      sortFn: byNumber,
      meta: { label: t.columns.worked, numeric: true },
      cell: ({ row }) => hours(row.original.workedMinutes),
    }),
    column.accessor((row) => row.overtimeMinutes, {
      id: 'overtime',
      header: t.columns.overtime,
      sortFn: byNumber,
      meta: { label: t.columns.overtime, numeric: true },
      cell: ({ row }) => hours(row.original.overtimeMinutes),
    }),
    column.accessor((row) => row.absences, {
      id: 'absences',
      header: t.columns.absences,
      sortFn: byNumber,
      meta: { label: t.columns.absences, numeric: true },
      cell: ({ row }) => String(row.original.absences),
    }),
    column.accessor((row) => row.shortMinutes, {
      id: 'short',
      header: t.columns.short,
      sortFn: byNumber,
      meta: { label: t.columns.short, numeric: true },
      cell: ({ row }) => hours(row.original.shortMinutes),
    }),
    column.accessor((row) => pendingText({ ...row, pending: visiblePending(row, balance) }) ?? '', {
      id: 'pending',
      header: t.columns.pending,
      sortFn: byText,
      meta: { label: t.columns.pending },
      cell: ({ row }) => {
        const pending = visiblePending(row.original, balance)
        const text = pendingText({ ...row.original, pending })
        if (!pending || !text || (closed && pending.kind === 'adjustment_pending')) {
          return <span className="ck-muted">—</span>
        }
        return (
          <span className="ck-status">
            <StatusDot status={pendingStatus[pending.kind]} />
            {text}
          </span>
        )
      },
    }),
  ])
  return balance ? columns : columns.filter((item) => !balanceColumns.has(String(item.id)))
}

function CloseDialog({
  data,
  open,
  onClose,
  onClosed,
  onSeePending,
}: {
  data: CompanyMonth
  open: boolean
  onClose: () => void
  onClosed: () => void
  onSeePending: () => void
}) {
  const d = t.closeDialog
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const label = monthLabel(data.month)
  const confirm = async () => {
    setState('busy')
    try {
      await closeMonth(data.month)
      setState('idle')
      onClosed()
      onClose()
    } catch {
      setState('failed')
    }
  }
  return (
    <Dialog
      open={open}
      title={interpolate(d.title, { month: label.toLowerCase() })}
      onClose={onClose}
      className="ck-dialog"
    >
      <p className="ck-dialog-text">
        {interpolate(d.text, {
          people: plural(data.totals.people, t.people).toLowerCase(),
          absences: plural(data.totals.absences, t.absences),
          overtime: formatDuration(data.totals.overtimeMinutes),
          short: formatDuration(data.totals.shortMinutes),
          monthName: label.split(' ')[0]?.toLowerCase() ?? label,
        })}
      </p>
      {data.totals.pendingAdjustments > 0 ? (
        <div className="ck-warn">
          <StatusDot status="warn" />
          <span>{plural(data.totals.pendingAdjustments, d.pending)}</span>
          <Button variant="tertiary" size="sm" onClick={onSeePending}>
            {d.seePending}
          </Button>
        </div>
      ) : null}
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          {d.failed}
        </p>
      ) : null}
      <div className="ck-dialog-actions">
        <Button onClick={onClose} disabled={state === 'busy'}>
          {d.cancel}
        </Button>
        <Button variant="primary" disabled={state === 'busy'} onClick={() => void confirm()}>
          {state === 'busy' ? d.busy : d.confirm}
        </Button>
      </div>
    </Dialog>
  )
}

function ReopenButton({ month, onDone }: { month: string; onDone: () => void }) {
  const r = t.reopenConfirm
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <ConfirmPopover
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant="tertiary">{t.reopen}</Button>}
      title={interpolate(r.title, { month: monthLabel(month).toLowerCase() })}
      text={r.text}
      confirmLabel={r.yes}
      cancelLabel={r.no}
      busy={busy}
      error={error}
      onConfirm={async () => {
        setBusy(true)
        setError(null)
        try {
          await reopenMonth(month)
          setOpen(false)
          onDone()
        } catch {
          setError(r.failed)
        } finally {
          setBusy(false)
        }
      }}
    />
  )
}

export function NotStarted({
  data,
  canConfigure,
}: {
  data: Pick<CompanyMonth, 'startsOn'>
  canConfigure: boolean
}) {
  const starts = data.startsOn && data.startsOn > todayIn() ? data.startsOn : null
  return (
    <div className="ck-empty">
      <EmptyState
        icon={Clock}
        title={
          starts ? interpolate(t.notStarted.startsTitle, { date: dayAndMonth(starts) }) : t.notStarted.title
        }
        text={t.notStarted.text}
        action={
          canConfigure ? (
            <ButtonLink variant="primary" to="/settings/time-clock">
              {t.notStarted.action}
            </ButtonLink>
          ) : null
        }
      />
    </div>
  )
}

export function CompanyView({
  data,
  canConfigure,
  onChanged,
  today = todayIn(),
}: {
  data: CompanyMonth
  canConfigure: boolean
  onChanged: () => void
  today?: string
}) {
  const [filter, setFilter] = useUrlChoice('filter', companyFilters, 'all')
  const [query, setQuery] = useUrlValue('q')
  const [closing, setClosing] = useState(false)
  const closed = data.closing?.status === 'closed'
  const columns = useMemo(
    () => companyColumns(data.month, closed, data.balance),
    [data.month, closed, data.balance],
  )
  const shown = useMemo(() => filterRows(data.rows, filter, query), [data.rows, filter, query])
  if (!data.enabled && data.rows.length === 0) return <NotStarted data={data} canConfigure={canConfigure} />
  if (data.rows.length === 0) {
    const empty = data.source === 'external' ? t.nobodyExternal : t.nobody
    return (
      <div className="ck-empty">
        <EmptyState
          icon={Clock}
          title={empty.title}
          text={empty.text}
          action={
            canConfigure ? (
              <ButtonLink variant="primary" to="/settings/time-clock">
                {empty.action}
              </ButtonLink>
            ) : null
          }
        />
      </div>
    )
  }
  const label = monthLabel(data.month)
  const lead = closed
    ? interpolate(t.leadClosed, {
        people: plural(data.totals.people, t.people),
        absences: plural(data.totals.absences, t.absencesClosed),
        overtime: formatDuration(data.totals.overtimeMinutes),
        short: formatDuration(data.totals.shortMinutes),
      })
    : !data.balance
      ? interpolate(t.leadExternal, {
          people: plural(data.totals.people, t.people),
          incomplete: plural(data.totals.incompleteDays, t.incompleteDays),
        })
      : interpolate(t.lead, {
          people: plural(data.totals.people, t.people),
          absences: plural(data.totals.absences, t.absences),
          overtime: formatDuration(data.totals.overtimeMinutes),
          pending: plural(data.totals.pendingAdjustments, t.pending),
        })
  const tabs = companyFilters
    .filter((id) => !((closed || data.source === 'external') && id === 'adjustment'))
    .filter((id) => data.balance || id === 'all' || id === 'incomplete')
    .map((id) => ({ id, label: t.filters[id], count: data.rows.filter(matches[id]).length }))
  return (
    <div className="ck-company">
      <div className="ck-company-head">
        <div>
          <ModelHead eyebrow={shellMessages.nav.bundles.time} title={t.title} summary={lead} />
          {data.source === 'external' ? null : (
            <p className="ck-state">
              <StatusDot status={closed ? 'ok' : 'idle'} />
              {closed && data.closing
                ? interpolate(t.closed, { date: dayAndMonth(data.closing.closedAt.slice(0, 10)) })
                : interpolate(t.open, { date: dayAndMonth(lastDayOfMonth(data.month)) })}
            </p>
          )}
          {data.source === 'external' ? <p className="ck-muted">{t.externalNote}</p> : null}
        </div>
        <div className="ck-company-actions">
          {closed ? (
            <>
              <ReopenButton month={data.month} onDone={onChanged} />
              <a className="e-btn e-btn-primary" href={payrollFileHref(data.month)} download>
                <DownloadSimple weight="bold" aria-hidden="true" />
                {t.download}
              </a>
            </>
          ) : data.canClose ? (
            <Button
              variant={closeIsPrimary(data.month, today) ? 'primary' : 'default'}
              onClick={() => setClosing(true)}
            >
              <LockSimple weight="bold" aria-hidden="true" />
              {interpolate(t.close, { month: label.split(' ')[0]?.toLowerCase() ?? label })}
            </Button>
          ) : null}
        </div>
      </div>
      <fieldset className="e-toolbar ck-toolbar">
        <legend className="e-visually-hidden">{t.filters.label}</legend>
        <FilterTabs label={t.filters.label} value={filter} onChange={setFilter} tabs={tabs} />
        <SearchField label={t.search} value={query} onChange={setQuery} />
      </fieldset>
      <DataTable
        className="ck-people e-stack"
        columns={columns}
        rows={shown}
        rowId={(row) => row.personId}
        pageSize={50}
        empty={<TableEmpty title={t.noMatch.title} text={t.noMatch.text} />}
      />
      <CloseDialog
        data={data}
        open={closing}
        onClose={() => setClosing(false)}
        onClosed={onChanged}
        onSeePending={() => {
          setClosing(false)
          setFilter('adjustment')
        }}
      />
    </div>
  )
}

function CompanyBody({ month, canConfigure }: { month: string; canConfigure: boolean }) {
  const { resource, reload } = useReloadable(() => loadCompanyMonth(month))
  return (
    <>
      {resource.status === 'ready' ? null : (
        <ModelHead
          eyebrow={shellMessages.nav.bundles.time}
          title={t.title}
          pending={resource.status === 'loading'}
        />
      )}
      <ResourceView
        resource={resource}
        loading={clockText.loading}
        shape="table"
        tabs
        columns={3}
        error={{ ...clockText.failure, title: t.loadError }}
      >
        {(data) => <CompanyView data={data} canConfigure={canConfigure} onChanged={reload} />}
      </ResourceView>
    </>
  )
}

export function CompanyClockPage() {
  const session = useSession()
  const [params] = useSearchParams()
  const current = todayIn().slice(0, 7)
  const asked = params.get('month') ?? ''
  const month = monthPattern.test(asked) ? asked : current
  const next = shiftMonth(month, 1)
  const canConfigure = session.roles.includes('people_team')
  if (!seesCompanyClock(session)) {
    return (
      <>
        <PageHeader title={t.title} />
        <div className="e-body">
          <div className="ck-empty">
            <EmptyState
              icon={LockSimple}
              title={t.companyOnly.title}
              text={t.companyOnly.text}
              action={<ButtonLink to="/me/time-clock">{t.companyOnly.mine}</ButtonLink>}
            />
          </div>
        </div>
      </>
    )
  }
  return (
    <>
      <PageHeader
        title={t.title}
        meta={monthLabel(month)}
        actions={
          <>
            <ButtonLink to={`?month=${shiftMonth(month, -1)}`} aria-label={t.previous} title={t.previous}>
              <CaretLeft aria-hidden="true" />
            </ButtonLink>
            {next <= current ? (
              <ButtonLink to={`?month=${next}`} aria-label={t.next} title={t.next}>
                <CaretRight aria-hidden="true" />
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <div className="e-body">
        <CompanyBody key={month} month={month} canConfigure={canConfigure} />
      </div>
    </>
  )
}
