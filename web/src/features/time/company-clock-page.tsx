import { CaretLeft, CaretRight, Clock, DownloadSimple, LockSimple } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Sheet } from '../../ui/sheet.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type CompanyMonth,
  type CompanyRow,
  closeMonth,
  loadCompanyMonth,
  loadPersonMonth,
  type PersonMonth,
  payrollFileHref,
  reopenMonth,
} from './clock-api.js'
import { clockText } from './clock-messages.js'
import { dayStatus, pendingStatus } from './clock-view.js'
import {
  dayAndMonth,
  formatDuration,
  lastDayOfMonth,
  lastWorkingDay,
  monthLabel,
  shiftMonth,
  todayIn,
  weekdayIndex,
} from './format.js'
import { AdjustmentList, pendingDatesOf } from './month-mirror.js'
import { useReloadable } from './use-reloadable.js'

const t = clockText.company
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

export const seesCompanyClock = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'payroll')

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

function companyColumns(open: (row: CompanyRow) => void, closed: boolean, balance: boolean) {
  const columns = column.columns([
    column.accessor((row) => row.name, {
      id: 'person',
      header: t.columns.person,
      sortFn: byText,
      meta: { label: t.columns.person },
      cell: ({ row }) => (
        <button
          type="button"
          className="ck-person-btn"
          aria-label={interpolate(t.open_person, { name: row.original.name })}
          onClick={() => open(row.original)}
        >
          {row.original.name}
        </button>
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

function LookDays({ data }: { data: PersonMonth }) {
  const pendingDates = pendingDatesOf(data.adjustments)
  const days = data.days
    .map((day) => (data.balance ? day : { ...day, flags: day.flags.filter((flag) => flag === 'incomplete') }))
    .filter((day) => !day.future && day.flags.length > 0)
  if (days.length === 0) return <p className="ck-muted">{t.sheet.noDays}</p>
  return (
    <table className="e-tbl ck-mini">
      <tbody>
        {days.map((day) => {
          const status = dayStatus(day, pendingDates)
          return (
            <tr key={day.date}>
              <th scope="row" className="ck-day">
                {weekdays[weekdayIndex(day.date)]} <span className="e-num">{Number(day.date.slice(8))}</span>
              </th>
              <td className="e-num">
                {day.punches.length
                  ? day.punches.map((punch) => punch.time).join(' · ')
                  : clockText.mirror.noPunches}
              </td>
              <td className="ck-r">
                {status ? (
                  <span className="ck-status">
                    <StatusDot status={status.status} />
                    {status.text}
                  </span>
                ) : null}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function PersonSheetBody({
  row,
  month,
  balance,
  onChanged,
}: {
  row: CompanyRow
  month: string
  balance: boolean
  onChanged: () => void
}) {
  const { resource, reload } = useReloadable(() => loadPersonMonth(row.personId, month))
  return (
    <div className="ck-sheet">
      <dl className="ck-numbers">
        {balance ? (
          <div>
            <dt>{t.sheet.numbers.expected}</dt>
            <dd className="e-num">{hours(row.expectedMinutes)}</dd>
          </div>
        ) : null}
        <div>
          <dt>{t.sheet.numbers.worked}</dt>
          <dd className="e-num">{hours(row.workedMinutes)}</dd>
        </div>
        {balance ? (
          <>
            <div>
              <dt>{t.sheet.numbers.overtime}</dt>
              <dd className="e-num">{hours(row.overtimeMinutes)}</dd>
            </div>
            <div>
              <dt>{t.sheet.numbers.absences}</dt>
              <dd className="e-num">{row.absences}</dd>
            </div>
          </>
        ) : null}
      </dl>
      <ResourceView
        resource={resource}
        loading={clockText.loading}
        shape="detail"
        error={{ ...clockText.failure, title: t.sheet.loadError }}
      >
        {(data) => (
          <>
            <AdjustmentList
              data={data}
              self={false}
              onChanged={() => {
                reload()
                onChanged()
              }}
            />
            <section className="ck-group" aria-labelledby="ck-look">
              <h3 className="ck-group-title" id="ck-look">
                {t.sheet.days}
              </h3>
              <LookDays data={data} />
            </section>
          </>
        )}
      </ResourceView>
      <Link className="ck-link" to={`/time-clock/people/${encodeURIComponent(row.personId)}?month=${month}`}>
        {t.sheet.wholeMonth}
        <CaretRight weight="bold" aria-hidden="true" />
      </Link>
    </div>
  )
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
  const [filter, setFilter] = useState<CompanyFilter>('all')
  const [query, setQuery] = useState('')
  const [person, setPerson] = useState<CompanyRow | null>(null)
  const [closing, setClosing] = useState(false)
  const closed = data.closing?.status === 'closed'
  const columns = useMemo(() => companyColumns(setPerson, closed, data.balance), [closed, data.balance])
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
          {data.source === 'external' ? null : (
            <p className="ck-state">
              <StatusDot status={closed ? 'ok' : 'idle'} />
              {closed && data.closing
                ? interpolate(t.closed, { date: dayAndMonth(data.closing.closedAt.slice(0, 10)) })
                : interpolate(t.open, { date: dayAndMonth(lastDayOfMonth(data.month)) })}
            </p>
          )}
          <p className="ck-lead">{lead}</p>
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
        className="ck-people"
        columns={columns}
        rows={shown}
        rowId={(row) => row.personId}
        rowClassName={(row) => (row.personId === person?.personId ? 'is-selected' : undefined)}
        pageSize={50}
        empty={<TableEmpty title={t.noMatch.title} text={t.noMatch.text} />}
      />
      <Sheet open={person !== null} title={person?.name ?? ''} onClose={() => setPerson(null)}>
        {person ? (
          <PersonSheetBody
            key={person.personId}
            row={person}
            month={data.month}
            balance={data.balance}
            onChanged={onChanged}
          />
        ) : null}
      </Sheet>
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
    <ResourceView
      resource={resource}
      loading={clockText.loading}
      shape="table"
      error={{ ...clockText.failure, title: t.loadError }}
    >
      {(data) => <CompanyView data={data} canConfigure={canConfigure} onChanged={reload} />}
    </ResourceView>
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
