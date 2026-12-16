import { ArrowSquareOut, PlugsConnected } from '@phosphor-icons/react'
import { interpolate } from '../../i18n/format.js'
import { EmptyState } from '../../ui/empty-state.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import type { Clock, ClockDay } from './api.js'
import { formatBalance, formatClock, formatHours, shortDate, weekdayIndex } from './format.js'
import { messages } from './messages.js'

const t = messages.clock

const statusDot: Record<Clock['status'], Status> = {
  not_started: 'idle',
  working: 'ok',
  on_break: 'warn',
  done: 'idle',
}

type Action = keyof typeof t.actions

export function nextActions(clock: Pick<Clock, 'status' | 'punches'>): Action[] {
  if (clock.status === 'not_started') return ['start']
  if (clock.status === 'on_break') return ['back']
  if (clock.status === 'done') return []
  return clock.punches.length === 1 ? ['lunch', 'end'] : ['end']
}

export function punchLabel(index: number): string {
  if (index === 0) return t.punch.first
  return index % 2 === 1 ? t.punch.out : t.punch.back
}

function weekLine(day: ClockDay, today: string): { text: string; warn: boolean } {
  if (day.incomplete) return { text: t.missingPunch, warn: true }
  if (day.dayOff) return { text: t.dayOff, warn: false }
  if (day.workedMinutes > 0) return { text: formatHours(day.workedMinutes), warn: false }
  return { text: day.date > today ? '' : '—', warn: false }
}

export function NotConnected({ punchUrl }: { punchUrl: string | null }) {
  return (
    <section className="tc-card tc-not-connected">
      <EmptyState
        icon={PlugsConnected}
        title={t.notConnected.title}
        text={t.notConnected.text}
        action={
          punchUrl ? (
            <a className="e-btn e-btn-default" href={punchUrl} target="_blank" rel="noopener noreferrer">
              {t.notConnected.open}
              <ArrowSquareOut aria-hidden="true" />
              <span className="e-visually-hidden">({t.opensProvider})</span>
            </a>
          ) : null
        }
      />
    </section>
  )
}

export function TimeClockPanel({ clock }: { clock: Clock }) {
  if (!clock.connected) return <NotConnected punchUrl={clock.punchUrl} />
  const firstIn = clock.punches[0]
  const week = clock.week.filter((day) => {
    const weekday = weekdayIndex(day.date)
    return (weekday !== 0 && weekday !== 6) || day.workedMinutes > 0
  })
  return (
    <div className="tc-panel">
      <section className="tc-card" aria-labelledby="tc-state">
        <p className="tc-state" id="tc-state">
          <StatusDot status={statusDot[clock.status]} />
          {t.status[clock.status]}
        </p>
        <p className="tc-big">
          <span className="e-num tc-time">{formatClock(clock.workedMinutes)}</span>
          <small className="tc-since">
            {firstIn && clock.status !== 'done'
              ? interpolate(t.since, { time: firstIn.time })
              : t.workedToday}
          </small>
        </p>
        {clock.punchUrl ? (
          <div className="tc-actions">
            {nextActions(clock).map((action, index) => (
              <a
                key={action}
                className={`e-btn ${index === 0 ? 'e-btn-primary' : 'e-btn-default'}`}
                href={clock.punchUrl ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.actions[action]}
                <ArrowSquareOut aria-hidden="true" />
                <span className="e-visually-hidden">({t.opensProvider})</span>
              </a>
            ))}
          </div>
        ) : null}
      </section>

      <section className="tc-card" aria-labelledby="tc-today">
        <h2 className="tc-lbl" id="tc-today">
          {t.today}
        </h2>
        {clock.punches.length === 0 ? (
          <p className="e-muted tc-none">{t.noPunches}</p>
        ) : (
          <ol className="tc-hits">
            {clock.punches.map((punch, index) => (
              <li key={`${punch.time}-${punch.kind}`} className="tc-row">
                <time className="e-num">{punch.time}</time>
                <span>{punchLabel(index)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="tc-card" aria-labelledby="tc-week">
        <h2 className="tc-lbl" id="tc-week">
          {t.week}
          <span className="tc-lbl-aside">
            {interpolate(t.monthBalance, { value: formatBalance(clock.monthBalanceMinutes) })}
          </span>
        </h2>
        <ul className="tc-week">
          {week.map((day) => {
            const line = weekLine(day, clock.date)
            return (
              <li
                key={day.date}
                className={['tc-row', day.date === clock.date ? 'on' : day.dayOff ? 'off' : '']
                  .join(' ')
                  .trim()}
              >
                <b className="tc-wd">{t.weekdays[weekdayIndex(day.date)]}</b>
                <span className="e-visually-hidden">{shortDate(day.date)}</span>
                <span className={line.warn ? 'tc-wh tc-warn' : 'tc-wh'}>{line.text}</span>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
