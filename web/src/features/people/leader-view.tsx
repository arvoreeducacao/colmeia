import { LockSimple } from '@phosphor-icons/react'
import { type ReactNode, useCallback } from 'react'
import { Link } from 'react-router'
import type { TimelineEvent } from '../../../../src/core/types.js'
import type { HistoryPart } from '../../../../src/profile/history.js'
import type { Profile } from '../../../../src/profile/profile.js'
import type { Resource } from '../../api/use-resource.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { Chip } from '../../ui/chip.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import type { SkeletonShape } from '../../ui/skeleton.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { PersonMonth } from '../time/clock-api.js'
import { formatDuration, formatSignedDuration, monthLabel, numericDate } from '../time/format.js'
import { dateRange } from './format.js'
import {
  isForbidden,
  loadHistory,
  loadPersonMonth,
  loadPersonTimeOff,
  type PersonTimeOff,
} from './leader-load.js'
import { messages } from './messages.js'

const text = messages.leader

type PartText = {
  title: string
  loading: string
  forbidden: string
  error: { title: string; text: string; retry: string }
}

export function Part<T>({
  id,
  copy,
  help,
  action,
  resource,
  shape,
  rows,
  children,
}: {
  id: string
  copy: PartText
  help?: ReactNode
  action?: ReactNode
  resource: Resource<T>
  shape: SkeletonShape
  rows?: number
  children: (data: T) => ReactNode
}) {
  const forbidden = resource.status === 'error' && isForbidden(resource.error)
  return (
    <section className="pp-section" aria-labelledby={`pp-${id}`}>
      <div className="pp-h-row">
        <h2 className="pp-h" id={`pp-${id}`}>
          {copy.title}
          {forbidden ? null : help}
        </h2>
        {action}
      </div>
      {forbidden ? (
        <p className="pp-note pp-locked">
          <LockSimple aria-hidden="true" />
          {copy.forbidden}
        </p>
      ) : (
        <ResourceView resource={resource} loading={copy.loading} shape={shape} rows={rows} error={copy.error}>
          {children}
        </ResourceView>
      )}
    </section>
  )
}

function balanceHelp(periods: PersonTimeOff['periods']): string {
  const t = text.timeOff
  const base = periods.some((period) => period.deadline !== null) ? t.balanceHelp : t.balanceHelpNoDeadline
  return periods.some((period) => period.estimated) ? `${base} ${t.balanceHelpEstimated}` : base
}

export function TimeOffContent({ data, decides = true }: { data: PersonTimeOff; decides?: boolean }) {
  const t = text.timeOff
  const pending = decides && data.requests.some((request) => request.status === 'pending')
  return (
    <>
      {data.requests.length === 0 ? (
        <p className="pp-note">{t.empty}</p>
      ) : (
        <ol className="pp-timeline">
          {data.requests.map((request) => (
            <li key={request.id}>
              <span className="pp-when e-num">{dateRange(request.startDate, request.endDate)}</span>
              <p>
                {t.kinds[request.kind]}, {plural(request.days, t.days)}
                <Chip outlined={request.status === 'pending'}>{t.status[request.status]}</Chip>
              </p>
            </li>
          ))}
        </ol>
      )}
      <dl className="pp-facts">
        <div className="pp-fact">
          <dt className="pp-dt-help">
            {t.balance}
            <HelpTip label={t.balanceHelpLabel} text={balanceHelp(data.periods)} />
          </dt>
          <dd>
            {data.periods.length === 0 ? (
              <span className="e-muted">{t.noBalance}</span>
            ) : (
              data.periods.map((period) => (
                <span key={period.acquiredFrom} className="pp-balance-line e-num">
                  {period.deadline === null
                    ? interpolate(t.periodLine, {
                        days: plural(period.remainingDays, t.days),
                        date: numericDate(period.acquiredTo),
                      })
                    : interpolate(t.balanceLine, {
                        days: plural(period.remainingDays, t.days),
                        date: formatCalendarDate(period.deadline, 'long'),
                      })}
                  {period.estimated ? <Chip outlined>{t.estimated}</Chip> : null}
                </span>
              ))
            )}
          </dd>
        </div>
      </dl>
      {pending ? (
        <Link className="pp-link pp-part-link" to="/me/time-off">
          {t.decide}
        </Link>
      ) : null}
    </>
  )
}

export function HoursContent({ data, self = false }: { data: PersonMonth; self?: boolean }) {
  const t = text.hours
  if (!data.required && data.days.every((day) => day.punches.length === 0)) {
    return <p className="pp-note">{self ? t.notRequiredSelf : t.notRequired}</p>
  }
  if (data.days.every((day) => day.punches.length === 0)) return <p className="pp-note">{t.empty}</p>
  const missing = plural(data.totals.incompleteDays, t.missing)
  return (
    <div className="pp-stat">
      <b className="pp-stat-value e-num">
        {data.balance
          ? formatSignedDuration(data.totals.workedMinutes - data.totals.expectedMinutes)
          : formatDuration(data.totals.workedMinutes)}
      </b>
      <span className="pp-note">
        {interpolate(data.balance ? t.balanceOf : t.workedOf, {
          month: monthLabel(data.month).toLowerCase(),
        })}
      </span>
      {missing ? (
        <span className="pp-note pp-warn">
          <StatusDot status="warn" />
          {missing}
        </span>
      ) : null}
      <Link
        className="pp-link"
        to={`/time-clock/people/${encodeURIComponent(data.personId)}?month=${data.month}`}
      >
        {t.mirror}
      </Link>
    </div>
  )
}

export function HistoryContent({ events, empty }: { events: TimelineEvent[]; empty: string }) {
  if (events.length === 0) return <p className="pp-note">{empty}</p>
  return (
    <ol className="pp-timeline">
      {events.map((event) => (
        <li key={event.id}>
          <time className="e-num" dateTime={event.occurredAt}>
            {formatCalendarDate(event.occurredAt.slice(0, 10), 'long')}
          </time>
          <p>{event.summary}</p>
        </li>
      ))}
    </ol>
  )
}

function HistorySection({
  personId,
  part,
  session,
}: {
  personId: string
  part: HistoryPart
  session: Session
}) {
  const load = useCallback(
    (signal: AbortSignal) => loadHistory(personId, part, session)(signal),
    [personId, part, session],
  )
  const resource = useResource(load)
  return (
    <Part id={part} copy={text[part]} resource={resource} shape="list" rows={2}>
      {(data) => <HistoryContent events={data.events} empty={text[part].empty} />}
    </Part>
  )
}

type PartsProps = { personId: string; session: Session; relation: Profile['relation'] }

export function AbsenceParts({ personId, session, relation }: PartsProps) {
  const loadTimeOff = useCallback(
    (signal: AbortSignal) => loadPersonTimeOff(personId, session)(signal),
    [personId, session],
  )
  const loadMonth = useCallback(
    (signal: AbortSignal) => loadPersonMonth(personId, session)(signal),
    [personId, session],
  )
  const timeOff = useResource(loadTimeOff)
  const month = useResource(loadMonth)
  return (
    <>
      <Part id="time-off" copy={text.timeOff} resource={timeOff} shape="list" rows={3}>
        {(data) => <TimeOffContent data={data} decides={relation === 'leader'} />}
      </Part>
      <Part
        id="hours"
        copy={text.hours}
        help={<HelpTip label={text.hours.helpLabel} text={text.hours.help} />}
        resource={month}
        shape="stat"
      >
        {(data) => <HoursContent data={data} self={relation === 'self'} />}
      </Part>
    </>
  )
}

export function CareerParts({ personId, session, relation }: PartsProps) {
  return (
    <>
      <HistorySection personId={personId} part="positions" session={session} />
      {relation !== 'other' || session.roles.includes('people_team') ? (
        <HistorySection personId={personId} part="reviews" session={session} />
      ) : null}
    </>
  )
}
