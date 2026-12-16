import { useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { StatusDot } from '../../ui/status-dot.js'
import { approveTimeOff, type Board, declineTimeOff, type PendingCard } from './api.js'
import { type BoardItem, barLook, dayClass, rowCells, showsDayNumber } from './calendar.js'
import { dayMonth, dayNumber, monthsBetween, rangeEnds, rangeLabel, shortDate } from './format.js'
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

export function BoardKpis({ board }: { board: Board }) {
  const { stats } = board
  return (
    <div className="e-kpis tf-kpis">
      <div>
        <b>{stats.approvedInWindow}</b>
        <span>
          {interpolate(plural(stats.approvedInWindow, t.kpis.approved), { date: dayMonth(board.to) })}
        </span>
      </div>
      <div>
        <b>{stats.pendingToDecide}</b>
        <span>{plural(stats.pendingToDecide, t.kpis.pending)}</span>
      </div>
      <div>
        <b>{stats.balancesDueSoon}</b>
        <span>{plural(stats.balancesDueSoon, t.kpis.balances)}</span>
      </div>
      <div>
        {board.minimum === null ? (
          <>
            <b>{stats.teamSize}</b>
            <span>{plural(stats.teamSize, t.kpis.people)}</span>
          </>
        ) : (
          <>
            <b>
              {board.minimum}{' '}
              <small className="tf-of">{interpolate(t.kpis.minimumOf, { count: stats.teamSize })}</small>
            </b>
            <span>{t.kpis.minimum}</span>
          </>
        )}
      </div>
    </div>
  )
}

export function TeamCalendar({ board }: { board: Board }) {
  if (board.people.length === 0) return <p className="e-muted">{t.calendar.empty}</p>
  const caption = interpolate(t.calendar.caption, { from: shortDate(board.from), to: shortDate(board.to) })
  return (
    <div className="tf-cal">
      <table>
        <caption className="e-visually-hidden">{caption}</caption>
        <colgroup>
          <col className="tf-name-col" />
          {board.dates.map((date) => (
            <col key={date.date} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="tf-dh tf-months">
              {monthsBetween(board.from, board.to)}
            </th>
            {board.dates.map((date, index) => (
              <th key={date.date} scope="col" className={cx('tf-dh', dayClass(date))}>
                {showsDayNumber(date, index) ? <span aria-hidden="true">{dayNumber(date.date)}</span> : null}
                <span className="e-visually-hidden">{shortDate(date.date)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {board.people.map((person) => (
            <tr key={person.id}>
              <th scope="row" className="tf-nm">
                <span className="tf-name">
                  <Avatar name={person.name} size="sm" />
                  {person.name}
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
        <tfoot>
          <tr>
            <th scope="row" className="tf-cov-h">
              {t.calendar.present}
            </th>
            {board.coverage.map((day) => {
              const low = day.present !== null && board.minimum !== null && day.present < board.minimum
              return (
                <td key={day.date} className="tf-cov">
                  {day.present === null ? null : (
                    <>
                      <span aria-hidden="true" className={low ? 'tf-lo' : undefined}>
                        {day.present}
                      </span>
                      <span className="e-visually-hidden">
                        {interpolate(low ? t.calendar.belowMinimum : t.calendar.presentLabel, {
                          count: day.present,
                        })}
                      </span>
                    </>
                  )}
                </td>
              )
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function Legend() {
  return (
    <ul className="tf-legend" aria-label={t.legend.label}>
      <li className="tf-lg">
        <b className="tf-sw tf-ok" />
        {t.legend.approved}
      </li>
      <li className="tf-lg">
        <b className="tf-sw tf-pend" />
        {t.legend.pending}
      </li>
      <li className="tf-lg">
        <b className="tf-sw tf-conf" />
        {t.legend.belowMinimum}
      </li>
      <li className="tf-lg">
        <b className="tf-sw tf-off" />
        {t.legend.dayOff}
      </li>
      <li className="tf-lg">
        <b className="tf-sw tf-hol" />
        {t.legend.holiday}
      </li>
    </ul>
  )
}

export function PendingRequest({ card, onDecided }: { card: PendingCard; onDecided: () => void }) {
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
    <article className="tf-req" aria-labelledby={`tf-req-${card.id}`}>
      <div className="e-who">
        <Avatar name={card.name} />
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
                choice.primary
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
  return (
    <section aria-labelledby="tf-pending" className="tf-group">
      <h2 className="tf-side-h" id="tf-pending">
        {waitingForViewer ? t.waiting : t.yourRequests}
        <span className="e-num tf-count">{board.pending.length}</span>
      </h2>
      {board.pending.length === 0 ? <p className="e-muted">{t.noPending}</p> : null}
      {board.pending.map((card) => (
        <PendingRequest key={card.id} card={card} onDecided={onDecided} />
      ))}
    </section>
  )
}

export function BalancesDue({ board }: { board: Board }) {
  return (
    <section aria-labelledby="tf-balances" className="tf-group">
      <h2 className="tf-side-h" id="tf-balances">
        {t.balances}
        <HelpTip label={t.balancesHelpLabel} text={t.balancesHelp} align="end" />
      </h2>
      {board.balancesDue.length === 0 ? (
        <p className="e-muted">{t.noBalances}</p>
      ) : (
        <ul className="tf-due">
          {board.balancesDue.map((balance) => (
            <li key={balance.personId} className="tf-due-row">
              <Avatar name={balance.name} size="sm" />
              <div>
                {balance.name}
                <small className="tf-due-sub">
                  {balance.scheduled
                    ? interpolate(
                        t.scheduled,
                        rangeEnds(balance.scheduled.startDate, balance.scheduled.endDate),
                      )
                    : t.noDate}
                </small>
              </div>
              <p className="tf-due-n">
                {plural(balance.remainingDays, t.remaining)}
                <span className="e-muted">{interpolate(t.until, { date: dayMonth(balance.deadline) })}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function TimeOffBoard({ board, onDecided }: { board: Board; onDecided: () => void }) {
  return (
    <div className="tf">
      <section className="tf-main" aria-label={t.calendarLabel}>
        <BoardKpis board={board} />
        <TeamCalendar board={board} />
        <Legend />
      </section>
      <aside className="tf-side" aria-label={t.sideLabel}>
        <PendingList board={board} onDecided={onDecided} />
        <BalancesDue board={board} />
      </aside>
    </div>
  )
}
