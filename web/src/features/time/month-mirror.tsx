import { CaretLeft, CaretRight, Clock } from '@phosphor-icons/react'
import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { AdjustmentDialog } from './adjustment-dialog.js'
import {
  type Adjustment,
  cancelAdjustment,
  decideAdjustment,
  loadPersonMonth,
  type MirrorDay,
  type PersonMonth,
} from './clock-api.js'
import { clockText } from './clock-messages.js'
import { canAskOn, dayStatus } from './clock-view.js'
import {
  formatDuration,
  formatDurationLong,
  formatSignedDuration,
  longDate,
  monthLabel,
  shiftMonth,
  todayIn,
  weekdayIndex,
} from './format.js'
import { useReloadable } from './use-reloadable.js'

const t = clockText.mirror
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

export function pendingDatesOf(adjustments: readonly Adjustment[]): Set<string> {
  return new Set(adjustments.filter((item) => item.status === 'pending').map((item) => item.date))
}

export function MirrorFacts({ data }: { data: PersonMonth }) {
  const pending = data.adjustments.filter((item) => item.status === 'pending').length
  const facts: { key: string; dot: 'risk' | 'warn' | 'person' | 'idle' | 'ok'; text: string }[] = []
  if (data.closing?.status === 'closed') facts.push({ key: 'closed', dot: 'ok', text: t.facts.closed })
  if (data.balance && data.totals.absences > 0)
    facts.push({ key: 'absences', dot: 'risk', text: plural(data.totals.absences, t.facts.absences) })
  if (data.totals.incompleteDays > 0) {
    facts.push({
      key: 'incomplete',
      dot: 'warn',
      text: plural(data.totals.incompleteDays, t.facts.incomplete),
    })
  }
  if (pending > 0) facts.push({ key: 'pending', dot: 'person', text: plural(pending, t.facts.pending) })
  if (data.balance && data.totals.overtimeMinutes > 0) {
    facts.push({
      key: 'overtime',
      dot: 'idle',
      text: interpolate(t.facts.overtime, { value: formatDurationLong(data.totals.overtimeMinutes) }),
    })
  }
  if (facts.length === 0) return null
  return (
    <ul className="ck-facts">
      {facts.map((fact) => (
        <li key={fact.key}>
          <StatusDot status={fact.dot} />
          {fact.text}
        </li>
      ))}
    </ul>
  )
}

function PunchTimes({ day }: { day: MirrorDay }) {
  if (day.punches.length === 0) return <span className="ck-muted">{t.noPunches}</span>
  return (
    <span className="ck-times-line">
      {day.punches.map((punch) => (
        <span
          key={punch.id}
          className={punch.channel === 'adjustment' ? 'e-num ck-adjusted' : 'e-num'}
          title={punch.channel === 'adjustment' ? t.adjustedPunch : undefined}
        >
          {punch.time}
          {punch.channel === 'adjustment' ? (
            <span className="e-visually-hidden"> ({t.adjustedPunch})</span>
          ) : null}
        </span>
      ))}
    </span>
  )
}

export function MirrorTable({ data, onAsk }: { data: PersonMonth; onAsk?: (day: MirrorDay) => void }) {
  const pendingDates = pendingDatesOf(data.adjustments)
  const days = data.days.filter((day) => !day.future || day.dayOff !== 'rest')
  return (
    <div className="ck-scroll">
      <table className="e-tbl ck-mirror">
        <caption className="e-visually-hidden">
          {interpolate(t.caption, { month: monthLabel(data.month) })}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t.columns.day}</th>
            <th scope="col">{t.columns.punches}</th>
            <th scope="col" className="ck-r">
              {t.columns.worked}
            </th>
            {data.balance ? (
              <th scope="col" className="ck-r">
                {t.columns.balance}
              </th>
            ) : null}
            <th scope="col">{t.columns.status}</th>
            <th scope="col">
              <span className="e-visually-hidden">{t.columns.action}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => {
            const label = (
              <th scope="row" className="ck-day">
                <span className="ck-wd">{weekdays[weekdayIndex(day.date)]}</span>{' '}
                <span className="e-num">{Number(day.date.slice(8))}</span>
              </th>
            )
            if (day.dayOff === 'rest' && day.punches.length === 0) {
              return (
                <tr key={day.date} className="ck-rest">
                  {label}
                  <td colSpan={data.balance ? 5 : 4} className="ck-muted">
                    {t.dayOff.rest}
                  </td>
                </tr>
              )
            }
            const status = dayStatus(
              data.balance ? day : { ...day, flags: day.flags.filter((flag) => flag === 'incomplete') },
              pendingDates,
            )
            const counts = !day.future && !day.dayOff
            return (
              <tr key={day.date} className={day.today ? 'ck-today' : day.future ? 'ck-future' : undefined}>
                {label}
                <td>{day.future ? null : <PunchTimes day={day} />}</td>
                <td className="e-num ck-r">
                  {counts || day.workedMinutes ? formatDuration(day.workedMinutes) : null}
                </td>
                {data.balance ? (
                  <td className="e-num ck-r">
                    {counts && !day.today ? formatSignedDuration(day.balanceMinutes) : null}
                  </td>
                ) : null}
                <td>
                  {status ? (
                    <span className="ck-status">
                      <StatusDot status={status.status} />
                      {status.text}
                    </span>
                  ) : null}
                </td>
                <td className="ck-r">
                  {onAsk && data.canRequest && canAskOn(day, pendingDates) ? (
                    <Button variant="tertiary" size="sm" onClick={() => onAsk(day)}>
                      {t.ask}
                    </Button>
                  ) : null}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function adjustmentLine(item: Adjustment): string {
  const day = longDate(item.date)
  return item.kind === 'missing_punch' && item.time
    ? interpolate(t.adjustments.missing, { day, label: t.adjustments.punch, time: item.time })
    : interpolate(t.adjustments.excused, { day })
}

const statusDot = { pending: 'person', approved: 'ok', declined: 'risk', cancelled: 'idle' } as const

export function AdjustmentList({
  data,
  self,
  onChanged,
}: {
  data: PersonMonth
  self: boolean
  onChanged: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  if (data.adjustments.length === 0) return null
  const act = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id)
    setFailed(false)
    try {
      await run()
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="ck-group" aria-labelledby="ck-adjustments">
      <h3 className="ck-group-title" id="ck-adjustments">
        {t.adjustments.title}
      </h3>
      {failed ? (
        <p className="e-field-error" role="alert">
          {t.adjustments.failed}
        </p>
      ) : null}
      <ul className="ck-adj-list">
        {data.adjustments.map((item) => (
          <li key={item.id} className="ck-adj">
            <div className="ck-adj-text">
              <p className="ck-adj-title">{adjustmentLine(item)}</p>
              <p className="ck-muted">“{item.reason}”</p>
            </div>
            <span className="ck-status">
              <StatusDot status={statusDot[item.status]} />
              {t.adjustments.status[item.status]}
            </span>
            {item.status === 'pending' ? (
              <div className="ck-adj-actions">
                {self ? (
                  <Button
                    variant="tertiary"
                    size="sm"
                    disabled={busy === item.id}
                    onClick={() => void act(item.id, () => cancelAdjustment(item.id))}
                  >
                    {t.adjustments.cancel}
                  </Button>
                ) : null}
                {data.canDecide && !self ? (
                  <>
                    <Button
                      variant="tertiary"
                      size="sm"
                      disabled={busy === item.id}
                      onClick={() => void act(item.id, () => decideAdjustment(item.id, false))}
                    >
                      {t.adjustments.decline}
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy === item.id}
                      onClick={() => void act(item.id, () => decideAdjustment(item.id, true))}
                    >
                      {t.adjustments.approve}
                    </Button>
                  </>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function MirrorView({
  data,
  self,
  onChanged,
}: {
  data: PersonMonth
  self: boolean
  onChanged: () => void
}) {
  const [asking, setAsking] = useState<MirrorDay | null>(null)
  if (!data.required && data.days.every((day) => day.punches.length === 0)) {
    return (
      <div className="ck-empty">
        <EmptyState
          icon={Clock}
          title={data.source === 'external' && !data.sourceRead ? t.waiting.title : t.notRequired.title}
          text={
            data.source === 'external'
              ? data.sourceRead
                ? t.notRequired.textExternal
                : t.waiting.text
              : t.notRequired.text
          }
        />
      </div>
    )
  }
  return (
    <div className="ck-month">
      <p className="ck-lead">
        {interpolate(data.balance ? (self ? t.lead : t.leadOther) : self ? t.leadWorked : t.leadOtherWorked, {
          worked: formatDurationLong(data.totals.workedMinutes),
          expected: formatDurationLong(data.totals.expectedMinutes),
        })}
      </p>
      <MirrorFacts data={data} />
      {data.source === 'external' ? <p className="ck-muted">{t.externalNote}</p> : null}
      <MirrorTable data={data} onAsk={self ? setAsking : undefined} />
      <AdjustmentList data={data} self={self} onChanged={onChanged} />
      <AdjustmentDialog day={asking} onClose={() => setAsking(null)} onSent={onChanged} />
    </div>
  )
}

export function MonthMirrorPage() {
  const session = useSession()
  const { personId: routePerson } = useParams()
  const [params] = useSearchParams()
  const current = todayIn().slice(0, 7)
  const asked = params.get('month') ?? ''
  const month = monthPattern.test(asked) ? asked : current
  const personId = routePerson ?? session.person.id
  const self = personId === session.person.id
  const next = shiftMonth(month, 1)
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
            {self ? <ButtonLink to="/me/time-clock">{t.back}</ButtonLink> : null}
          </>
        }
      />
      <div className="e-body">
        <MirrorBody key={`${personId}:${month}`} personId={personId} month={month} self={self} />
      </div>
    </>
  )
}

function MirrorBody({ personId, month, self }: { personId: string; month: string; self: boolean }) {
  const { resource, reload } = useReloadable(() => loadPersonMonth(personId, month))
  return (
    <ResourceView
      resource={resource}
      loading={clockText.loading}
      shape="table"
      error={{ ...clockText.failure, title: t.loadError }}
    >
      {(data) => <MirrorView data={data} self={self} onChanged={reload} />}
    </ResourceView>
  )
}
