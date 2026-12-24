import { CalendarBlank } from '@phosphor-icons/react'
import { type CSSProperties, useState } from 'react'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { StatusDot } from '../../ui/status-dot.js'
import { approveTimeOff, type Board, declineTimeOff, type PendingCard } from './api.js'
import {
  type AwayDay,
  awayDays,
  type BarLook,
  type BoardDate,
  type BoardItem,
  barLook,
  dayClass,
  hasAnyItem,
  monthSpans,
  rowCells,
  weekdayInitial,
} from './calendar.js'
import { dayMonth, dayNumber, listJoin, numericDate, rangeLabel, shortDate, todayIn } from './format.js'
import { messages } from './messages.js'
import { cardLines, type Decision, decisions } from './pending.js'

const t = messages.timeOff

function cx(...names: (string | undefined | false)[]): string {
  return names.filter(Boolean).join(' ')
}

function barText(item: BoardItem): string {
  const days = plural(item.days, t.calendar.days)
  if (item.status === 'pending') return interpolate(t.calendar.pending, { days })
  if (item.kind === 'leave') return t.calendar.leave
  if (item.kind === 'day_off') return t.calendar.dayOff
  return interpolate(t.calendar.vacation, { days })
}

export function BoardSummary({ board }: { board: Board }) {
  const { stats } = board
  const summary = t.summary
  return (
    <p className="tf-head-summary">
      <b>{plural(stats.pendingToDecide, summary.pending)}</b>
      {interpolate(plural(stats.approvedInWindow, summary.approved), { date: dayMonth(board.to) })}
      {plural(stats.balancesDueSoon, summary.balances)}
      {board.minimum === null
        ? plural(stats.teamSize, summary.people)
        : interpolate(summary.minimum, { minimum: board.minimum, count: stats.teamSize })}
    </p>
  )
}

export function BoardHead({ board, loading = false }: { board?: Board; loading?: boolean }) {
  return (
    <header className="tf-head">
      <p className="tf-head-eyebrow">{t.eyebrow}</p>
      <h2 className="tf-head-title">{t.peopleTitle}</h2>
      {board ? <BoardSummary board={board} /> : null}
      {!board && loading ? (
        <span className="tf-head-bones" aria-hidden="true">
          <span className="tf-head-bone" />
          <span className="tf-head-bone tf-head-bone-short" />
        </span>
      ) : null}
    </header>
  )
}

const nameWidth = 200
const dayWidth = 30

export function matchesName(name: string, query: string): boolean {
  const wanted = normalize(query)
  return wanted === '' || normalize(name).includes(wanted)
}

function DayHead({ date, today }: { date: BoardDate; today: string }) {
  const label = [
    shortDate(date.date),
    date.holiday ? t.calendar.holiday : null,
    date.date === today ? t.calendar.today : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <th
      scope="col"
      className={cx('tf-dh', dayClass(date), date.date === today && 'is-today')}
      title={date.holiday ? t.calendar.holidayTitle : undefined}
    >
      <span className="tf-wd" aria-hidden="true">
        {weekdayInitial(date.date)}
      </span>
      <span className="tf-dn" aria-hidden="true">
        {dayNumber(date.date)}
      </span>
      <span className="e-visually-hidden">{label}</span>
    </th>
  )
}

function CoverageRow({ board, away }: { board: Board; away: Map<string, AwayDay> }) {
  return (
    <tfoot>
      <tr>
        <th scope="row" className="tf-cov-h">
          <span className="tf-cov-label">
            {t.calendar.present}
            <HelpTip label={t.calendar.presentHelpLabel} text={t.calendar.presentHelp} side="below" />
          </span>
        </th>
        {board.dates.map((date) => {
          const day = away.get(date.date)
          return (
            <td key={date.date} className={cx('tf-cov', dayClass(date))}>
              {day ? (
                <>
                  <span aria-hidden="true" className={day.low ? 'tf-lo' : undefined}>
                    {day.present}
                  </span>
                  <span className="e-visually-hidden">
                    {interpolate(day.low ? t.calendar.belowMinimum : t.calendar.presentLabel, {
                      count: day.present,
                    })}
                  </span>
                </>
              ) : null}
            </td>
          )
        })}
      </tr>
    </tfoot>
  )
}

export function holidaysIn(board: Board): string[] {
  return board.dates.filter((date) => date.holiday).map((date) => dayMonth(date.date))
}

export function EmptyCalendar({ board, vacationOnly }: { board: Board; vacationOnly?: boolean }) {
  const holidays = holidaysIn(board)
  const nobody = vacationOnly ? t.calendar.nobodyOnVacation : t.calendar.nobodyAway
  return (
    <div className="tf-empty">
      <CalendarBlank aria-hidden="true" className="tf-empty-icon" />
      <div className="tf-empty-text">
        <b>{interpolate(nobody, { date: dayMonth(board.to) })}</b>
        <span className="e-muted">
          {holidays.length > 0
            ? interpolate(t.calendar.holidays, { dates: listJoin(holidays) })
            : t.calendar.noHolidays}
        </span>
      </div>
      {board.people.length > 0 ? (
        <div className="tf-empty-people" title={board.people.map((person) => person.name).join(', ')}>
          <span className="tf-stack" aria-hidden="true">
            {board.people.slice(0, 5).map((person) => (
              <Avatar key={person.id} name={person.name} personId={person.id} size="sm" />
            ))}
          </span>
          <span className="e-muted">{plural(board.stats.teamSize, t.people)}</span>
        </div>
      ) : null}
    </div>
  )
}

export function TeamCalendar({
  board,
  people = board.people,
  today = todayIn(),
  vacationOnly,
}: {
  board: Board
  people?: Board['people']
  today?: string
  vacationOnly?: boolean
}) {
  if (board.people.length === 0) return <ListEmpty title={t.calendar.empty} />
  if (!hasAnyItem(board.people)) return <EmptyCalendar board={board} vacationOnly={vacationOnly} />
  const caption = interpolate(t.calendar.caption, { from: shortDate(board.from), to: shortDate(board.to) })
  const width: CSSProperties = { minWidth: nameWidth + board.dates.length * dayWidth }
  const away = awayDays(board.coverage, board.stats.teamSize, board.minimum)
  return (
    <div className="tf-cal">
      <table style={width}>
        <caption className="e-visually-hidden">{caption}</caption>
        <colgroup>
          <col className="tf-name-col" />
          {board.dates.map((date) => (
            <col key={date.date} />
          ))}
        </colgroup>
        <thead>
          <tr className="tf-months-row">
            <th scope="col" rowSpan={2} className="tf-corner">
              {t.calendar.person}
            </th>
            {monthSpans(board.dates).map((month) => (
              <th key={month.month} scope="colgroup" colSpan={month.span} className="tf-month">
                {month.span >= 3 ? month.label : null}
              </th>
            ))}
          </tr>
          <tr>
            {board.dates.map((date) => (
              <DayHead key={date.date} date={date} today={today} />
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.id}>
              <th scope="row" className="tf-nm">
                <span className="tf-name" title={person.name}>
                  <Avatar name={person.name} personId={person.id} size="sm" />
                  <span className="tf-name-text">{person.name}</span>
                </span>
              </th>
              {rowCells(board.dates, person.items).map((cell) =>
                cell.type === 'day' ? (
                  <td key={cell.date.date} className={cx('tf-cell', dayClass(cell.date))} />
                ) : (
                  <td key={cell.item.id} colSpan={cell.span} className="tf-cell">
                    <span className={`tf-bar tf-${barLook(cell.item)}`} title={barText(cell.item)}>
                      {barText(cell.item)}
                      {cell.item.belowMinimum ? (
                        <span className="e-visually-hidden">, {t.legend.belowMinimum}</span>
                      ) : null}
                    </span>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
        {away.size > 0 ? <CoverageRow board={board} away={away} /> : null}
      </table>
    </div>
  )
}

export function legendLooks(board: Board): Set<BarLook> {
  return new Set(board.people.flatMap((person) => person.items.map((item) => barLook(item))))
}

export function Legend({ board }: { board: Board }) {
  const looks = legendLooks(board)
  const entries: { look: string; label: string }[] = [
    ...(['ok', 'pend', 'conf', 'off'] as const)
      .filter((look) => looks.has(look))
      .map((look) => ({ look, label: t.legend[look] })),
    { look: 'we', label: t.legend.weekend },
    ...(board.dates.some((date) => date.holiday) ? [{ look: 'hol', label: t.legend.holiday }] : []),
  ]
  return (
    <ul className="tf-legend" aria-label={t.legend.label}>
      {entries.map((entry) => (
        <li key={entry.look} className="tf-lg">
          <b className={`tf-sw tf-${entry.look}`} />
          {entry.label}
        </li>
      ))}
    </ul>
  )
}

export function PendingRequest({
  card,
  onDecided,
  lead,
}: {
  card: PendingCard
  onDecided: () => void
  lead?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const decide = async (decision: Decision) => {
    setBusy(true)
    setFailed(false)
    try {
      if (decision.type === 'decline') await declineTimeOff(card.id)
      else await approveTimeOff(card.id, decision.dates)
      onDecided()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const choices = decisions(card)
  return (
    <article className={lead ? 'tf-req is-lead' : 'tf-req'} aria-labelledby={`tf-req-${card.id}`}>
      <div className="e-who">
        <Avatar name={card.name} personId={card.personId} />
        <div>
          <b id={`tf-req-${card.id}`}>{card.name}</b>
          <span>
            {rangeLabel(card.startDate, card.endDate)} · {plural(card.days, t.calendar.days)}
          </span>
        </div>
      </div>
      {cardLines(card).map((line) => (
        <p key={line.text} className="tf-line">
          <StatusDot status={line.tone} />
          {line.text}
        </p>
      ))}
      {choices.length > 0 ? (
        <div className="tf-actions">
          {choices.map((choice) => (
            <Button
              key={choice.label}
              size="sm"
              variant={
                choice.primary && lead !== false
                  ? 'primary'
                  : choice.type === 'decline' && choices.length > 2
                    ? 'quiet'
                    : 'default'
              }
              disabled={busy}
              onClick={() => void decide(choice)}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      ) : null}
      {failed ? (
        <p className="tf-error" role="alert">
          {t.decisionFailed}
        </p>
      ) : null}
    </article>
  )
}

export function PendingList({ board, onDecided }: { board: Board; onDecided: () => void }) {
  const waitingForViewer = board.pending.some((card) => card.canDecide)
  const leadIndex = board.pending.findIndex((card) => card.canDecide)
  return (
    <section aria-labelledby="tf-pending" className="tf-group">
      <h2 className="tf-side-h" id="tf-pending">
        {waitingForViewer ? t.waiting : t.yourRequests}
        <span className="e-num tf-count">{board.pending.length}</span>
      </h2>
      {board.pending.length === 0 ? <p className="e-muted">{t.noPending}</p> : null}
      {board.pending.map((card, index) => (
        <PendingRequest key={card.id} card={card} onDecided={onDecided} lead={index === leadIndex} />
      ))}
    </section>
  )
}

type Balance = Board['balancesDue'][number]

const isOverdue = (deadline: string) => deadline < todayIn()

const deadlineLabel = (deadline: string) =>
  isOverdue(deadline) ? interpolate(t.overdue, { date: numericDate(deadline) }) : dayMonth(deadline)

const balanceColumn = dataColumns<Balance>()

export const balanceColumns = balanceColumn.columns([
  balanceColumn.accessor('name', {
    id: 'name',
    header: t.columns.person,
    sortFn: byText,
    meta: { label: t.columns.person },
    cell: ({ row }) => (
      <span className="tf-who" title={row.original.name}>
        <Avatar name={row.original.name} personId={row.original.personId} size="sm" />
        <b>{row.original.name}</b>
      </span>
    ),
  }),
  balanceColumn.accessor('remainingDays', {
    id: 'remaining',
    header: t.columns.remaining,
    sortFn: byNumber,
    meta: {
      label: t.columns.remaining,
      numeric: true,
      help: { label: t.estimatedHelpLabel, text: t.estimatedHelp },
    },
    cell: ({ row }) => (
      <span className="tf-estimated">
        {row.original.estimated ? <Chip outlined>{t.estimated}</Chip> : null}
        {plural(row.original.remainingDays, t.remaining)}
      </span>
    ),
  }),
  balanceColumn.accessor('deadline', {
    id: 'deadline',
    header: t.columns.deadline,
    sortFn: byText,
    meta: {
      label: t.columns.deadline,
      numeric: true,
      help: { label: t.balancesHelpLabel, text: t.balancesHelp },
    },
    cell: ({ row }) => deadlineLabel(row.original.deadline),
  }),
  balanceColumn.accessor((row) => row.scheduled?.startDate, {
    id: 'scheduled',
    header: t.columns.scheduled,
    sortFn: byText,
    sortUndefined: 'last',
    meta: { label: t.columns.scheduled },
    cell: ({ row }) =>
      row.original.scheduled ? (
        rangeLabel(row.original.scheduled.startDate, row.original.scheduled.endDate)
      ) : (
        <span className="e-muted">{t.noDate}</span>
      ),
  }),
])

export const balancesPageSize = 50

export function BalancesTable({ balances }: { balances: Balance[] }) {
  return (
    <DataTable
      className="tf-balances e-stack"
      columns={balanceColumns}
      rows={balances}
      rowId={(row) => `${row.personId}:${row.deadline}`}
      initialSorting={[{ id: 'deadline', desc: false }]}
      pageSize={balancesPageSize}
    />
  )
}

export type BoardView = 'calendar' | 'balances'

export function unscheduledBalances(board: Board): Balance[] {
  return board.balancesDue
    .filter((balance) => balance.scheduled === null)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
}

const shownDue = 3

export function BalancesDue({
  board,
  primary,
  onShow,
}: {
  board: Board
  primary: boolean
  onShow: () => void
}) {
  const due = unscheduledBalances(board)
  if (due.length === 0) return null
  const rest = due.length - shownDue
  return (
    <article className="tf-req tf-due" aria-labelledby="tf-due-title">
      <div className="tf-due-body">
        <b id="tf-due-title" className="tf-due-title">
          {plural(due.length, t.due.title)}
        </b>
        <p className="tf-due-people">
          {due.slice(0, shownDue).map((balance) => (
            <span key={`${balance.personId}:${balance.deadline}`} className="tf-line">
              <StatusDot status="warn" />
              {interpolate(isOverdue(balance.deadline) ? t.due.overdueLine : t.due.line, {
                name: balance.name,
                days: balance.estimated
                  ? interpolate(t.estimatedLine, { days: plural(balance.remainingDays, t.remaining) })
                  : plural(balance.remainingDays, t.remaining),
                date: isOverdue(balance.deadline)
                  ? numericDate(balance.deadline)
                  : dayMonth(balance.deadline),
              })}
            </span>
          ))}
          {rest > 0 ? <span className="tf-line tf-due-more">{plural(rest, t.due.more)}</span> : null}
        </p>
        <p className="tf-due-note">{t.due.note}</p>
      </div>
      <Button size="sm" variant={primary ? 'primary' : 'default'} onClick={onShow}>
        {t.due.action}
      </Button>
    </article>
  )
}

export function BoardPanel({
  board,
  query = '',
  initialView = 'calendar',
  view: shownView,
  onView,
  today,
  vacationOnly = false,
}: {
  board: Board
  query?: string
  initialView?: BoardView
  view?: BoardView
  onView?: (view: BoardView) => void
  today?: string
  vacationOnly?: boolean
}) {
  const [ownView, setOwnView] = useState<BoardView>(initialView)
  const view = vacationOnly ? 'calendar' : (shownView ?? ownView)
  const setView = (next: BoardView) => {
    setOwnView(next)
    onView?.(next)
  }
  const searching = query.trim().length > 0
  const people = board.people.filter((person) => matchesName(person.name, query))
  const balances = board.balancesDue.filter((balance) => matchesName(balance.name, query))
  const found = view === 'calendar' ? people.length : balances.length
  const noMatch = <ListEmpty title={interpolate(t.noMatch, { query: query.trim() })} />
  const showCalendar = view === 'calendar'
  return (
    <div className="tf-panel">
      <div className="tf-panel-head">
        {vacationOnly ? null : (
          <FilterTabs
            label={t.views.label}
            value={view}
            onChange={setView}
            tabs={[
              { id: 'calendar', label: t.views.calendar },
              { id: 'balances', label: t.views.balances, count: balances.length },
            ]}
          />
        )}
        {showCalendar && hasAnyItem(board.people) ? <Legend board={board} /> : null}
      </div>
      <p className="e-visually-hidden" role="status">
        {searching ? plural(found, t.results) : ''}
      </p>
      {showCalendar ? (
        searching && people.length === 0 ? (
          noMatch
        ) : (
          <TeamCalendar board={board} people={people} today={today} vacationOnly={vacationOnly} />
        )
      ) : board.balancesDue.length === 0 ? (
        <ListEmpty title={t.noBalances} />
      ) : balances.length === 0 ? (
        noMatch
      ) : (
        <BalancesTable balances={balances} />
      )}
    </div>
  )
}

export function TimeOffBoard({
  board,
  query = '',
  initialView = 'calendar',
  today,
  onDecided,
}: {
  board: Board
  query?: string
  initialView?: BoardView
  today?: string
  onDecided: () => void
}) {
  return (
    <div className="tf">
      <section className="tf-main" aria-label={t.calendarLabel}>
        <BoardPanel board={board} query={query} initialView={initialView} today={today} />
      </section>
      <aside className="tf-side" aria-label={t.sideLabel}>
        <PendingList board={board} onDecided={onDecided} />
      </aside>
    </div>
  )
}
