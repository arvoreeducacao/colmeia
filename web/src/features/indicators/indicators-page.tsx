import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  decideFinding,
  type Finding,
  type Indicators,
  loadInsights,
  type Note,
  type OpeningFunnel,
} from './api.js'
import { indicatorsMessages as t } from './messages.js'
import { changeText, conversion, findingTitle, findingWhy } from './view.js'

const number = (value: number) => value.toLocaleString('pt-BR')

function decidedText(finding: Finding): string {
  if (finding.status === 'dismissed') return t.note.dismissed
  if (finding.status === 'informed') return t.note.informed
  const leader = finding.action?.leader.name ?? ''
  return interpolate(finding.sent ? t.note.approved : t.note.approvedNotSent, { leader })
}

function FindingItem({ initial }: { initial: Finding }) {
  const [finding, setFinding] = useState(initial)
  const [busy, setBusy] = useState<'approve' | 'dismiss' | null>(null)
  const [error, setError] = useState(false)
  const decide = async (decision: 'approve' | 'dismiss') => {
    setBusy(decision)
    setError(false)
    try {
      setFinding(await decideFinding(finding.id, decision))
    } catch {
      setError(true)
    } finally {
      setBusy(null)
    }
  }
  const proposed = finding.status === 'proposed'
  return (
    <li className="in-finding e-enter">
      <StatusDot status={finding.action ? 'warn' : 'agent'} />
      <div className="in-finding-body">
        <b>{findingTitle(finding)}</b>
        <p>{findingWhy(finding)}</p>
        {proposed && finding.action ? (
          <p className="in-finding-nudge">
            <AiMark />
            {interpolate(t.note.nudge, { leader: finding.action.leader.name })}
          </p>
        ) : (
          <p className="in-finding-done" role="status">
            {decidedText(finding)}
          </p>
        )}
        {error ? (
          <p className="e-field-error" role="alert">
            {t.note.failure}
          </p>
        ) : null}
      </div>
      {proposed ? (
        <div className="in-finding-actions">
          <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => void decide('approve')}>
            {busy === 'approve' ? t.note.working : t.note.approve}
          </Button>
          <Button size="sm" disabled={busy !== null} onClick={() => void decide('dismiss')}>
            {t.note.dismiss}
          </Button>
        </div>
      ) : null}
    </li>
  )
}

export function WeeklyNote({ note }: { note: Note | null }) {
  return (
    <section className="in-note" aria-labelledby="in-note-title">
      <header className="in-note-head">
        <AiMark />
        <AiTag>{t.note.tag}</AiTag>
      </header>
      <h2 className="in-note-title" id="in-note-title">
        {t.note.title}
      </h2>
      {note ? (
        <>
          <p className="in-note-text">
            {interpolate(t.note.week, { date: formatCalendarDate(note.week, 'long') })}
          </p>
          {note.findings.length > 0 ? (
            <ul className="in-findings">
              {note.findings.map((finding) => (
                <FindingItem key={finding.id} initial={finding} />
              ))}
            </ul>
          ) : (
            <p className="in-note-text">{t.note.empty}</p>
          )}
        </>
      ) : (
        <p className="in-note-text">{t.note.none}</p>
      )}
    </section>
  )
}

function Kpi({ label, help, value, detail }: { label: string; help: string; value: string; detail: string }) {
  return (
    <div>
      <b className="e-num">{value}</b>
      <span className="in-kpi-label">
        {label}
        <HelpTip label={label} text={help} side="below" />
      </span>
      <span className="in-kpi-detail">{detail}</span>
    </div>
  )
}

export function Kpis({ indicators }: { indicators: Indicators }) {
  const { headcount, movement, tenure, vacations, leadership, climate, windowDays: days } = indicators
  const types = movement.exitTypes
  return (
    <section aria-label={t.kpis.label} className="e-kpis in-kpis">
      <Kpi
        label={t.kpis.people}
        help={interpolate(t.kpis.peopleHelp, { days })}
        value={number(headcount.now)}
        detail={changeText(headcount.now, headcount.before, days)}
      />
      <Kpi
        label={t.kpis.movement}
        help={interpolate(t.kpis.movementHelp, { days })}
        value={interpolate(t.kpis.movementValue, {
          admissions: number(movement.admissions),
          exits: number(movement.exits),
        })}
        detail={
          types
            ? interpolate(t.kpis.exitTypes, { voluntary: types.voluntary, involuntary: types.involuntary })
            : t.kpis.exitTypesHidden
        }
      />
      <Kpi
        label={t.kpis.tenure}
        help={t.kpis.tenureHelp}
        value={
          tenure.medianMonths === null
            ? t.kpis.tenureNone
            : interpolate(t.kpis.tenureValue, { months: Math.round(tenure.medianMonths) })
        }
        detail={interpolate(t.kpis.tenureDetail, { count: number(tenure.underOneYear) })}
      />
      <Kpi
        label={t.kpis.vacations}
        help={t.kpis.vacationsHelp}
        value={number(vacations.due)}
        detail={interpolate(t.kpis.vacationsValue, {
          soon: vacations.soon,
          unscheduled: vacations.unscheduled,
        })}
      />
      <Kpi
        label={t.kpis.leaders}
        help={interpolate(t.kpis.leadersHelp, { days: leadership.limitDays })}
        value={number(leadership.leadersLate)}
        detail={interpolate(t.kpis.leadersValue, {
          leaders: leadership.leaders,
          people: leadership.peopleLate,
        })}
      />
      <Kpi
        label={t.kpis.climate}
        help={t.kpis.climateHelp}
        value={
          climate.latest && climate.latest.invited > 0
            ? `${Math.round((climate.latest.answered / climate.latest.invited) * 100)}%`
            : '–'
        }
        detail={
          climate.latest
            ? interpolate(t.kpis.climateValue, {
                answered: climate.latest.answered,
                invited: climate.latest.invited,
                survey: climate.latest.name,
              })
            : t.kpis.climateNone
        }
      />
    </section>
  )
}

function Bar({ value, max }: { value: number; max: number }) {
  const width = max === 0 ? 0 : Math.max(2, Math.round((value / max) * 100))
  return (
    <span className="in-bar" aria-hidden="true">
      <span style={{ width: `${width}%` }} />
    </span>
  )
}

export function Teams({ indicators }: { indicators: Indicators }) {
  const rows = indicators.movement.teams
  const sizes = new Map(indicators.headcount.teams.map((team) => [team.id, team.now]))
  const max = Math.max(0, ...sizes.values())
  return (
    <section className="e-card in-card" aria-labelledby="in-teams-title">
      <h2 id="in-teams-title" className="e-h2 in-h2">
        {t.teams.title}
        <HelpTip label={t.teams.title} text={t.teams.help} />
      </h2>
      {rows.length === 0 ? (
        <p className="e-muted">{t.teams.none}</p>
      ) : (
        <table className="e-tbl in-tbl">
          <thead>
            <tr>
              <th scope="col">{t.teams.team}</th>
              <th scope="col">{t.teams.now}</th>
              <th scope="col" className="in-num">
                {t.teams.admissions}
              </th>
              <th scope="col" className="in-num">
                {t.teams.exits}
              </th>
              <th scope="col" className="in-num">
                <span className="in-th-help">
                  {t.teams.previous}
                  <HelpTip
                    label={t.teams.previous}
                    text={interpolate(t.teams.previousHelp, { days: indicators.windowDays })}
                    align="end"
                  />
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((team) => {
              const size = sizes.get(team.id) ?? 0
              return (
                <tr key={team.id}>
                  <th scope="row">{team.name}</th>
                  <td>
                    <span className="in-size">
                      <span className="e-num">{number(size)}</span>
                      <Bar value={size} max={max} />
                    </span>
                  </td>
                  <td className="in-num e-num">{number(team.admissions)}</td>
                  <td className="in-num e-num">
                    {team.exits > team.previousExits && team.exits >= 2 ? (
                      <span className="in-warn">
                        <StatusDot status="warn" />
                        {number(team.exits)}
                      </span>
                    ) : (
                      number(team.exits)
                    )}
                  </td>
                  <td className="in-num e-num e-muted">{number(team.previousExits)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <h3 className="in-h3">{t.tenureBands.title}</h3>
      <dl className="in-bands">
        {(
          [
            [t.tenureBands.under, indicators.tenure.underOneYear],
            [t.tenureBands.middle, indicators.tenure.oneToThreeYears],
            [t.tenureBands.over, indicators.tenure.overThreeYears],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <span className="e-num">{number(value)}</span>
              <Bar value={value} max={indicators.headcount.now} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function OpeningFunnelTable({ opening }: { opening: OpeningFunnel }) {
  const first = opening.stages[0]?.reached ?? 0
  return (
    <div className="in-opening">
      <h3 className="in-h3">
        {opening.title}
        {opening.team ? <span className="e-muted"> · {opening.team}</span> : null}
      </h3>
      <p className="e-muted in-opening-meta">
        {interpolate(t.recruiting.summary, {
          applications: plural(opening.applications, t.recruiting.applications),
          active: number(opening.active),
          hired: plural(opening.hired, t.recruiting.hired),
        })}
        {opening.medianDaysToHire !== null
          ? ` · ${interpolate(t.recruiting.toHire, { days: Math.round(opening.medianDaysToHire) })}`
          : ''}
      </p>
      <table className="e-tbl in-tbl">
        <thead>
          <tr>
            <th scope="col">{t.recruiting.stage}</th>
            <th scope="col">{t.recruiting.reached}</th>
            <th scope="col" className="in-num">
              {t.recruiting.conversion}
            </th>
            <th scope="col" className="in-num">
              {t.recruiting.days}
            </th>
            <th scope="col" className="in-num">
              {t.recruiting.stuck}
            </th>
          </tr>
        </thead>
        <tbody>
          {opening.stages.map((stage, index) => (
            <tr key={stage.key}>
              <th scope="row">{stage.name}</th>
              <td>
                <span className="in-size">
                  <span className="e-num">{number(stage.reached)}</span>
                  <Bar value={stage.reached} max={first} />
                </span>
              </td>
              <td className="in-num e-num">{conversion(stage, opening.stages[index - 1]) ?? '–'}</td>
              <td className="in-num e-num">
                {stage.medianDays === null
                  ? t.recruiting.noDays
                  : interpolate(t.recruiting.daysValue, { days: Math.round(stage.medianDays) })}
              </td>
              <td className="in-num">
                {stage.stuck > 0 ? (
                  <span className="in-warn">
                    <StatusDot status="warn" />
                    {plural(stage.stuck, t.recruiting.stuckValue)}
                  </span>
                ) : (
                  <span className="e-muted e-num">0</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Recruiting({ indicators }: { indicators: Indicators }) {
  const { openings } = indicators.recruiting
  return (
    <section className="e-card in-card" aria-labelledby="in-recruiting-title">
      <h2 id="in-recruiting-title" className="e-h2 in-h2">
        {t.recruiting.title}
        <HelpTip label={t.recruiting.title} text={t.recruiting.help} />
      </h2>
      {openings.length === 0 ? (
        <p className="e-muted">{t.recruiting.none}</p>
      ) : (
        openings.map((opening) => <OpeningFunnelTable key={opening.id} opening={opening} />)
      )}
    </section>
  )
}

export function IndicatorsView({ data }: { data: Awaited<ReturnType<typeof loadInsights>> }) {
  return (
    <>
      <WeeklyNote note={data.note} />
      <Kpis indicators={data.indicators} />
      <div className="in-grid">
        <Teams indicators={data.indicators} />
        <Recruiting indicators={data.indicators} />
      </div>
    </>
  )
}

export function IndicatorsPage() {
  const load = useCallback((signal: AbortSignal) => loadInsights(signal), [])
  const resource = useResource(load)
  return (
    <>
      <PageHeader
        title={t.title}
        meta={
          <>
            <HelpTip label={t.title} text={t.help} side="below" />
            {resource.status === 'ready' ? (
              <span className="in-asof">
                {interpolate(t.asOf, { date: formatCalendarDate(resource.data.indicators.asOf, 'long') })}
              </span>
            ) : null}
          </>
        }
      />
      <div className="e-body in-body">
        <ResourceView resource={resource} loading={t.loading} shape="list" error={t.failure}>
          {(data) => <IndicatorsView data={data} />}
        </ResourceView>
      </div>
    </>
  )
}
