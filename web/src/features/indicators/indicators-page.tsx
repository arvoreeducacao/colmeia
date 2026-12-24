import { useCallback, useEffect, useRef, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { ReferralFunnelCard } from '../referrals/referral-funnel.js'
import {
  decideFinding,
  type Finding,
  type Indicators,
  loadInsights,
  type Note,
  type OpeningFunnel,
} from './api.js'
import { Bar } from './bar.js'
import { HiringPaceCard } from './hiring-pace.js'
import { indicatorsMessages as t } from './messages.js'
import { changeText, conversion, findingTitle, findingWhy } from './view.js'

const number = (value: number) => value.toLocaleString('pt-BR')

const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

export const LEAVE_MS = 300
export const UNDO_MS = 5000

export function sentLine(finding: Finding): string {
  const leader = finding.action?.leader.name ?? ''
  const time = finding.decidedAt ? timeFormat.format(new Date(finding.decidedAt)) : ''
  return interpolate(finding.sent ? t.note.sent : t.note.notSent, { leader, time })
}

type Phase = 'shown' | 'leaving' | 'undo' | 'gone'
type Row = { finding: Finding; phase: Phase; fresh: boolean }

export function initialRows(findings: readonly Finding[]): Row[] {
  return findings.map((finding) => ({
    finding,
    phase: finding.status === 'dismissed' ? 'gone' : 'shown',
    fresh: false,
  }))
}

export function pendingCount(rows: readonly Row[]): number {
  return rows.filter((row) => row.phase === 'shown' && row.finding.status === 'proposed').length
}

export function primaryId(rows: readonly Row[]): string | null {
  return rows.find((row) => row.phase === 'shown' && row.finding.status === 'proposed')?.finding.id ?? null
}

function MessageEditor({
  finding,
  value,
  edited,
  onChange,
}: {
  finding: Finding
  value: string
  edited: boolean
  onChange: (value: string) => void
}) {
  const ref = useAutoGrow(value)
  const label = interpolate(t.note.messageLabel, { leader: finding.action?.leader.name ?? '' })
  return (
    <textarea
      ref={ref}
      className={edited ? 'in-message' : 'in-message is-ai'}
      aria-label={label}
      value={value}
      rows={2}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

function ProposedFinding({
  finding,
  primary,
  busy,
  error,
  onApprove,
  onDismiss,
}: {
  finding: Finding
  primary: boolean
  busy: boolean
  error: boolean
  onApprove: (message: string | undefined) => void
  onDismiss: () => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(finding.message ?? '')
  const edited = text !== (finding.message ?? '')
  const leader = finding.action?.leader.name ?? ''
  return (
    <>
      <StatusDot status="warn" />
      <div className="in-finding-body">
        <b>{findingTitle(finding)}</b>
        <p>{findingWhy(finding)}</p>
        <p className="in-finding-nudge">
          <AiMark />
          {interpolate(t.note.nudge, { leader })}
        </p>
        {finding.message ? (
          <button
            type="button"
            className="in-text-link"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? t.note.hideMessage : t.note.showMessage}
          </button>
        ) : null}
        {open && finding.message ? (
          <MessageEditor finding={finding} value={text} edited={edited} onChange={setText} />
        ) : null}
        {error ? (
          <p className="e-field-error" role="alert">
            {t.note.failure}
          </p>
        ) : null}
      </div>
      <div className="in-finding-actions">
        <Button
          variant={primary ? 'primary' : 'default'}
          size="sm"
          disabled={busy || (text.trim() === '' && finding.message !== null)}
          onClick={() => {
            if (finding.message && !open) {
              setOpen(true)
              return
            }
            onApprove(edited ? text : undefined)
          }}
        >
          {busy ? t.note.working : t.note.approve}
        </Button>
        <Button variant="quiet" size="sm" disabled={busy} onClick={onDismiss}>
          {t.note.dismiss}
        </Button>
      </div>
    </>
  )
}

function FindingRow({
  row,
  primary,
  onApprove,
  onDismiss,
  onUndo,
  busy,
  error,
}: {
  row: Row
  primary: boolean
  onApprove: (message: string | undefined) => void
  onDismiss: () => void
  onUndo: () => void
  busy: boolean
  error: boolean
}) {
  const { finding, phase } = row
  if (phase === 'gone') return null
  if (phase === 'undo') {
    return (
      <li className="in-finding is-quiet">
        <p className="in-finding-line" role="status">
          {t.note.dismissedLine}
          <button type="button" className="in-text-link" onClick={onUndo} disabled={busy}>
            {t.note.undo}
          </button>
        </p>
      </li>
    )
  }
  const leaving = phase === 'leaving' ? ' is-leaving' : ''
  if (finding.status === 'approved') {
    return (
      <li className={`in-finding is-quiet${row.fresh ? ' e-fresh' : ''}`}>
        <p className="in-finding-line" role="status">
          {sentLine(finding)}
        </p>
      </li>
    )
  }
  if (finding.status === 'informed') {
    return (
      <li className="in-finding">
        <StatusDot status="agent" />
        <div className="in-finding-body">
          <b>{findingTitle(finding)}</b>
          <p>{findingWhy(finding)}</p>
        </div>
      </li>
    )
  }
  return (
    <li className={`in-finding${leaving}`} aria-hidden={phase === 'leaving' ? true : undefined}>
      <ProposedFinding
        finding={finding}
        primary={primary}
        busy={busy}
        error={error}
        onApprove={onApprove}
        onDismiss={onDismiss}
      />
    </li>
  )
}

function FindingList({ findings }: { findings: readonly Finding[] }) {
  const [rows, setRows] = useState(() => initialRows(findings))
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending.values()) clearTimeout(timer)
    }
  }, [])
  const patch = (id: string, change: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.finding.id === id ? { ...row, ...change } : row)))
  const later = (id: string, ms: number, run: () => void) => {
    const previous = timers.current.get(id)
    if (previous) clearTimeout(previous)
    timers.current.set(id, setTimeout(run, ms))
  }
  const move = async (id: string, kind: FindingMove, message?: string) => {
    setBusy(id)
    setFailed(null)
    try {
      const finding = await decideFinding(id, kind, message)
      if (kind === 'approve') {
        patch(id, { finding, fresh: true })
      } else if (kind === 'dismiss') {
        patch(id, { finding, phase: 'leaving' })
        later(id, LEAVE_MS, () => {
          patch(id, { phase: 'undo' })
          later(id, UNDO_MS, () => patch(id, { phase: 'gone' }))
        })
      } else {
        const timer = timers.current.get(id)
        if (timer) clearTimeout(timer)
        patch(id, { finding, phase: 'shown' })
      }
    } catch {
      setFailed(id)
    } finally {
      setBusy(null)
    }
  }
  const primary = primaryId(rows)
  const count = pendingCount(rows)
  return (
    <>
      <p className="in-note-count" aria-live="polite">
        {plural(count, t.note.pending)}
      </p>
      <ul className="in-findings">
        {rows.map((row) => (
          <FindingRow
            key={row.finding.id}
            row={row}
            primary={row.finding.id === primary}
            busy={busy === row.finding.id}
            error={failed === row.finding.id}
            onApprove={(message) => void move(row.finding.id, 'approve', message)}
            onDismiss={() => void move(row.finding.id, 'dismiss')}
            onUndo={() => void move(row.finding.id, 'undo')}
          />
        ))}
      </ul>
    </>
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
      {note && note.findings.length > 0 ? (
        <>
          <p className="in-note-text">
            {interpolate(t.note.week, { date: formatCalendarDate(note.week, 'long') })}
          </p>
          <FindingList findings={note.findings} />
        </>
      ) : note ? (
        <p className="in-note-text">
          {interpolate(t.note.empty, { date: formatCalendarDate(note.week, 'long') })}
        </p>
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
        <ListEmpty title={t.teams.none} />
      ) : (
        <div className="in-scroll">
          <table className="e-tbl in-tbl in-teams">
            <thead>
              <tr>
                <th scope="col">{t.teams.team}</th>
                <th scope="col">{t.teams.now}</th>
                <th scope="col" className="in-num in-wide">
                  {t.teams.admissions}
                </th>
                <th scope="col" className="in-num">
                  {t.teams.exits}
                </th>
                <th scope="col" className="in-num in-wide">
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
                    <th scope="row">
                      {team.name}
                      <span className="in-narrow">
                        {interpolate(t.teams.narrow, {
                          admissions: plural(team.admissions, t.teams.narrowAdmissions),
                          previous: plural(team.previousExits, t.teams.narrowPrevious),
                        })}
                      </span>
                    </th>
                    <td>
                      <span className="in-size">
                        <span className="e-num">{number(size)}</span>
                        <Bar value={size} max={max} />
                      </span>
                    </td>
                    <td className="in-num e-num in-wide">{number(team.admissions)}</td>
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
                    <td className="in-num e-num e-muted in-wide">{number(team.previousExits)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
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

function stageDays(stage: OpeningFunnel['stages'][number]): string {
  return stage.medianDays === null
    ? t.recruiting.noDays
    : interpolate(t.recruiting.daysValue, { days: Math.round(stage.medianDays) })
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
      <div className="in-scroll">
        <table className="e-tbl in-tbl">
          <thead>
            <tr>
              <th scope="col">{t.recruiting.stage}</th>
              <th scope="col">{t.recruiting.reached}</th>
              <th scope="col" className="in-num">
                {t.recruiting.conversion}
              </th>
              <th scope="col" className="in-num in-wide">
                {t.recruiting.days}
              </th>
              <th scope="col" className="in-num in-wide">
                {t.recruiting.stuck}
              </th>
            </tr>
          </thead>
          <tbody>
            {opening.stages.map((stage, index) => (
              <tr key={stage.key}>
                <th scope="row">
                  {stage.name}
                  {stage.owner ? <span className="in-owner">{t.recruiting.owners[stage.owner]}</span> : null}
                  <span className="in-narrow">
                    {interpolate(t.recruiting.narrow, {
                      days: stageDays(stage),
                      stuck: plural(stage.stuck, t.recruiting.stuckValue),
                    })}
                  </span>
                </th>
                <td>
                  <span className="in-size">
                    <span className="e-num">{number(stage.reached)}</span>
                    <Bar value={stage.reached} max={first} />
                  </span>
                </td>
                <td className="in-num e-num">{conversion(stage, opening.stages[index - 1]) ?? '–'}</td>
                <td className="in-num e-num in-wide">{stageDays(stage)}</td>
                <td className="in-num in-wide">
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
        <ListEmpty title={t.recruiting.none} />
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
        {data.indicators.recruiting.pace ? <HiringPaceCard pace={data.indicators.recruiting.pace} /> : null}
        <ReferralFunnelCard />
      </div>
    </>
  )
}

export function IndicatorsPage() {
  const load = useCallback((signal: AbortSignal) => loadInsights(signal), [])
  const resource = useResource(load)
  return (
    <>
      <PageHeader title={t.title} meta={<HelpTip label={t.title} text={t.help} side="below" />} />
      <div className="e-body in-body">
        <ModelHead
          eyebrow={t.eyebrow}
          title={t.title}
          pending={resource.status === 'loading'}
          summary={
            resource.status === 'ready'
              ? interpolate(t.summary, {
                  people: resource.data.indicators.headcount.now.toLocaleString('pt-BR'),
                  admissions: resource.data.indicators.movement.admissions.toLocaleString('pt-BR'),
                  exits: resource.data.indicators.movement.exits.toLocaleString('pt-BR'),
                  days: resource.data.indicators.windowDays,
                  date: formatCalendarDate(resource.data.indicators.asOf, 'long'),
                })
              : undefined
          }
        />
        <ResourceView
          resource={resource}
          loading={t.loading}
          shape="table"
          stats={3}
          columns={5}
          error={t.failure}
        >
          {(data) => <IndicatorsView data={data} />}
        </ResourceView>
      </div>
    </>
  )
}
