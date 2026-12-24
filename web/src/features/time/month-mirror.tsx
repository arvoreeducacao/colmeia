import { CaretLeft, CaretRight, Clock } from '@phosphor-icons/react'
import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { useListSearch } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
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
import { canAskOn, dayStatus, seesCompanyClock } from './clock-view.js'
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

function shownFlags(day: MirrorDay, balance: boolean): MirrorDay {
  return balance ? day : { ...day, flags: day.flags.filter((flag) => flag === 'incomplete') }
}

export function lookDays(data: PersonMonth): MirrorDay[] {
  return data.days.filter((day) => !day.future && shownFlags(day, data.balance).flags.length > 0)
}

export function MirrorTable({
  data,
  days = data.days.filter((day) => !day.future || day.dayOff !== 'rest'),
  onAsk,
}: {
  data: PersonMonth
  days?: MirrorDay[]
  onAsk?: (day: MirrorDay) => void
}) {
  const pendingDates = pendingDatesOf(data.adjustments)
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
            const status = dayStatus(shownFlags(day, data.balance), pendingDates)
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

function OtherDays({ data }: { data: PersonMonth }) {
  const [shown, setShown] = useState<'all' | 'look'>('all')
  const look = lookDays(data)
  return (
    <>
      <FilterTabs
        label={t.days.label}
        value={shown}
        onChange={setShown}
        tabs={[
          { id: 'all', label: t.days.all },
          { id: 'look', label: t.days.look, count: look.length },
        ]}
      />
      {shown === 'all' ? (
        <MirrorTable data={data} />
      ) : look.length > 0 ? (
        <MirrorTable data={data} days={look} />
      ) : (
        <p className="ck-muted">{t.noLookDays}</p>
      )}
    </>
  )
}

const hasNothing = (data: PersonMonth) => !data.required && data.days.every((day) => day.punches.length === 0)

export function monthSummary(data: PersonMonth, self: boolean): string | undefined {
  if (hasNothing(data)) return undefined
  const line = data.balance ? (self ? t.lead : t.leadOther) : self ? t.leadWorked : t.leadOtherWorked
  return interpolate(line, {
    worked: formatDurationLong(data.totals.workedMinutes),
    expected: formatDurationLong(data.totals.expectedMinutes),
  })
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
  if (hasNothing(data)) {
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
      <MirrorFacts data={data} />
      {data.source === 'external' ? <p className="ck-muted">{t.externalNote}</p> : null}
      {self ? (
        <>
          <MirrorTable data={data} onAsk={setAsking} />
          <AdjustmentList data={data} self onChanged={onChanged} />
        </>
      ) : (
        <>
          <AdjustmentList data={data} self={false} onChanged={onChanged} />
          <OtherDays data={data} />
        </>
      )}
      <AdjustmentDialog day={asking} onClose={() => setAsking(null)} onSent={onChanged} />
    </div>
  )
}

export function MonthMirrorPage() {
  const session = useSession()
  const { personId: routePerson } = useParams()
  const [params] = useSearchParams()
  const asked = params.get('month') ?? ''
  const month = monthPattern.test(asked) ? asked : todayIn().slice(0, 7)
  const personId = routePerson ?? session.person.id
  return <PersonMirror key={`${personId}:${month}`} personId={personId} month={month} />
}

function PersonMirror({ personId, month }: { personId: string; month: string }) {
  const session = useSession()
  const { resource, reload } = useReloadable(() => loadPersonMonth(personId, month))
  const companySearch = useListSearch(`?month=${month}`)
  const self = personId === session.person.id
  const next = shiftMonth(month, 1)
  const name = !self && resource.status === 'ready' ? resource.data.personName : null
  const back = self ? '/me/time-clock' : seesCompanyClock(session) ? `/time-clock${companySearch}` : null
  return (
    <>
      <PageHeader
        title={name ? interpolate(t.personTitle, { name }) : t.title}
        actions={
          <>
            <ButtonLink to={`?month=${shiftMonth(month, -1)}`} aria-label={t.previous} title={t.previous}>
              <CaretLeft aria-hidden="true" />
            </ButtonLink>
            {next <= todayIn().slice(0, 7) ? (
              <ButtonLink to={`?month=${next}`} aria-label={t.next} title={t.next}>
                <CaretRight aria-hidden="true" />
              </ButtonLink>
            ) : null}
            {back ? <ButtonLink to={back}>{t.back}</ButtonLink> : null}
          </>
        }
      />
      <div className="e-body">
        <ModelHead
          eyebrow={name ?? t.title}
          title={monthLabel(month)}
          pending={resource.status === 'loading'}
          summary={resource.status === 'ready' ? monthSummary(resource.data, self) : undefined}
        />
        <ResourceView
          resource={resource}
          loading={clockText.loading}
          shape="table"
          columns={5}
          rows={12}
          error={{ ...clockText.failure, title: t.loadError }}
        >
          {(data) => <MirrorView data={data} self={self} onChanged={reload} />}
        </ResourceView>
      </div>
    </>
  )
}
