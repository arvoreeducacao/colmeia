import { ChatsCircle, NotePencil, Ruler } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  type ConductAlert,
  type LeaderSummary,
  type Leaders,
  loadConductAlerts,
  loadLeaders,
  markConductSeen,
  type PeriodKey,
} from './api.js'
import { messages } from './messages.js'
import { NoteForm } from './note-form.js'
import { ContactSquares, PeriodSwitch, ScoreBar, TopBar, usePeriod } from './parts.js'
import { alertText, alertTone, clock, percent, scoreText } from './view.js'

const t = messages.list

export function LeadersKpis({ data }: { data: Leaders }) {
  const { totals } = data
  if (data.leaders.length === 0) return null
  return (
    <div className="e-kpis ld-kpis">
      <div>
        <b>
          {totals.talkedWithEveryone.toLocaleString('pt-BR')}
          <small> {interpolate(t.kpis.everyoneOf, { total: totals.leaders.toLocaleString('pt-BR') })}</small>
        </b>
        <span>{t.kpis.everyoneLabel}</span>
      </div>
      <div>
        <b>{scoreText(totals.averageScore) ?? t.kpis.none}</b>
        <span className="ld-kpi-help">
          {t.kpis.score}
          <HelpTip label={t.kpis.score} text={t.kpis.scoreHelp} side="below" />
        </span>
      </div>
      <div>
        <b>{percent(totals.feedbacks.withExample, totals.feedbacks.given) ?? t.kpis.none}</b>
        <span>{t.kpis.example}</span>
      </div>
      <div>
        <b>{percent(totals.agenda.withAgenda, totals.agenda.oneOnOnes) ?? t.kpis.none}</b>
        <span>{t.kpis.agenda}</span>
      </div>
    </div>
  )
}

function LeaderRow({ row, period }: { row: LeaderSummary; period: PeriodKey }) {
  const query = period === '15d' ? '' : `?period=${period}`
  const team = row.leader.teamName ?? row.leader.positionTitle
  return (
    <tr>
      <td data-label={t.columns.leader}>
        <Link className="ld-row-link" to={`/leadership/${row.leader.id}${query}`}>
          <b>{row.leader.name}</b>
          <span>
            {team
              ? interpolate(t.team, { team, people: plural(row.people, t.people) })
              : plural(row.people, t.people)}
          </span>
        </Link>
      </td>
      <td data-label={interpolate(t.columns.talked, { period: messages.periodPhrase[period] })}>
        <span className="ld-talked">
          <ContactSquares contacts={row.contacts} />
          <span className="e-num e-muted">
            {interpolate(t.talked, { count: row.talkedWith, total: row.people })}
          </span>
        </span>
      </td>
      <td data-label={t.columns.score}>
        {row.score === null ? (
          <span className="e-muted">{t.noScore}</span>
        ) : (
          <span className="ld-score">
            <b className="e-num">{scoreText(row.score)}</b>
            <ScoreBar score={row.score} />
          </span>
        )}
      </td>
      <td className="e-num" data-label={t.columns.feedbacks}>
        {interpolate(t.feedbacks, { count: row.feedbacks.given, example: row.feedbacks.withExample })}
      </td>
      <td className="e-num" data-label={t.columns.agenda}>
        {percent(row.agenda.withAgenda, row.agenda.oneOnOnes) ?? (
          <span className="e-muted">{t.noAgenda}</span>
        )}
      </td>
      <td data-label={t.columns.alerts}>
        <ul className="ld-alerts">
          {row.alerts.map((alert) => (
            <li key={alert.kind === 'weak_criterion' ? `${alert.part}-${alert.key}` : alert.kind}>
              <StatusDot status={alertTone(alert)} />
              {alertText(alert)}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  )
}

function RubricLink() {
  return (
    <Link className="ld-foot-link" to="/leadership/rubric">
      <Ruler aria-hidden="true" />
      {t.rubric}
    </Link>
  )
}

export function LeadersTable({ data, period }: { data: Leaders; period: PeriodKey }) {
  if (data.leaders.length === 0) {
    return <EmptyState icon={ChatsCircle} title={t.empty.title} text={t.empty.text} action={<RubricLink />} />
  }
  return (
    <div className="ld-tbl-wrap">
      <table className="e-tbl ld-tbl">
        <caption className="e-visually-hidden">{t.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t.columns.leader}</th>
            <th scope="col">
              <span className="ld-th-help">
                {interpolate(t.columns.talked, { period: messages.periodPhrase[period] })}
                <HelpTip label={t.columns.talked} text={t.columns.talkedHelp} side="below" />
              </span>
            </th>
            <th scope="col">{t.columns.score}</th>
            <th scope="col">{t.columns.feedbacks}</th>
            <th scope="col">{t.columns.agenda}</th>
            <th scope="col">{t.columns.alerts}</th>
          </tr>
        </thead>
        <tbody>
          {data.leaders.map((row) => (
            <LeaderRow key={row.leader.id} row={row} period={period} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ConductItem({ alert, onSeen }: { alert: ConductAlert; onSeen: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const c = messages.conduct
  const seen = async () => {
    setState('busy')
    try {
      await markConductSeen(alert.id)
      onSeen()
    } catch {
      setState('failed')
    }
  }
  return (
    <li className="ld-conduct-item">
      <StatusDot status="risk" />
      <div className="ld-conduct-body">
        <b>{alert.participants.map((person) => person.name).join(' e ')}</b>
        <span className="e-muted">
          {interpolate(c.heldAt, { date: formatCalendarDate(alert.heldAt.slice(0, 10)) })}
          {alert.atSecond === null ? '' : ` · ${interpolate(c.at, { time: clock(alert.atSecond) })}`}
        </span>
        {state === 'failed' ? (
          <span className="ld-problem" role="alert">
            {c.failed}
          </span>
        ) : null}
      </div>
      {alert.link ? (
        <a
          className="e-btn e-btn-default e-btn-sm"
          href={alert.link}
          target="_blank"
          rel="noreferrer noopener"
        >
          {c.open}
        </a>
      ) : null}
      <Button size="sm" onClick={() => void seen()} disabled={state === 'busy'}>
        {state === 'busy' ? c.saving : c.seen}
      </Button>
    </li>
  )
}

export function ConductAlerts({ alerts, onSeen }: { alerts: readonly ConductAlert[]; onSeen: () => void }) {
  const open = alerts.filter((alert) => alert.seenAt === null)
  if (open.length === 0) return null
  return (
    <section className="e-card ld-conduct" aria-labelledby="ld-conduct-title">
      <h2 id="ld-conduct-title" className="e-h2 ld-th-help">
        {messages.conduct.title}
        <HelpTip label={messages.conduct.title} text={messages.conduct.help} />
      </h2>
      <ul>
        {open.map((alert) => (
          <ConductItem key={alert.id} alert={alert} onSeen={onSeen} />
        ))}
      </ul>
    </section>
  )
}

function PeopleTeamConduct() {
  const { resource, reload } = useReloadable(() => loadConductAlerts)
  if (resource.status !== 'ready') return null
  return <ConductAlerts alerts={resource.data} onSeen={reload} />
}

export function LeadersPage() {
  const session = useSession()
  const isPeopleTeam = session.roles.includes('people_team')
  const [period, setPeriod] = usePeriod()
  const [noting, setNoting] = useState(false)
  const [saved, setSaved] = useState(false)
  const load = useCallback((signal: AbortSignal) => loadLeaders(period, signal), [period])
  const resource = useResource(load)
  return (
    <>
      <TopBar
        title={t.title}
        help={<HelpTip label={t.title} text={t.help} side="below" />}
        actions={
          <>
            {isPeopleTeam ? (
              <Button
                size="sm"
                onClick={() => {
                  setNoting(true)
                  setSaved(false)
                }}
                disabled={noting}
              >
                <NotePencil aria-hidden="true" />
                {t.note}
              </Button>
            ) : null}
            <PeriodSwitch value={period} onChange={setPeriod} />
          </>
        }
      />
      <div className="e-body ld-body">
        {noting ? (
          <NoteForm
            onDone={(done) => {
              setNoting(false)
              setSaved(done)
            }}
          />
        ) : null}
        {saved ? (
          <p className="ld-saved" role="status">
            {messages.note.saved}
          </p>
        ) : null}
        <ResourceView resource={resource} loading={t.loading} shape="table" error={messages.failure}>
          {(data) => (
            <>
              {data.rubric === null ? (
                <p className="e-card ld-banner">
                  <span>{t.noRubric}</span>
                  <ButtonLink size="sm" to="/leadership/rubric">
                    {t.openRubric}
                  </ButtonLink>
                </p>
              ) : null}
              <LeadersKpis data={data} />
              {isPeopleTeam ? <PeopleTeamConduct /> : null}
              <LeadersTable data={data} period={period} />
              {data.leaders.length > 0 ? (
                <div className="ld-foot">
                  <RubricLink />
                </div>
              ) : null}
            </>
          )}
        </ResourceView>
      </div>
    </>
  )
}
