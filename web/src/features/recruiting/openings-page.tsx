import { Briefcase, Hand, Plus, Sparkle, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { BusyBar } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import type { OpeningRow, OpeningStatus, OpeningsList } from './api/schemas.js'
import { openingStatuses } from './api/schemas.js'
import { daysLate, formatDueDate, formatNumber, funnelHeights } from './format.js'
import { SettingsLink } from './guidance.js'
import { messages } from './messages.js'
import { OpeningRequestDialog } from './opening-request.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.openings

export function teamsOf(rows: readonly OpeningRow[]): string[] {
  return [...new Set(rows.map((row) => row.team))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

export function parseStatus(value: string | null): OpeningStatus {
  return openingStatuses.find((status) => status === value) ?? 'open'
}

export function goalSegments(
  rowId: string,
  reached: number,
  target: number,
): { key: string; done: boolean }[] {
  return Array.from({ length: target }, (_, position) => ({
    key: `${rowId}-${position + 1}`,
    done: position < reached,
  }))
}

function Funnel({ row }: { row: OpeningRow }) {
  const heights = funnelHeights(row.funnel.map((step) => step.count))
  const first = row.funnel[0]?.count ?? 0
  const last = row.funnel.length - 1
  return (
    <div>
      <ul className="rc-funnel" aria-label={text.columns.funnel}>
        {row.funnel.map((step, index) => (
          <li key={step.stageId} className={index === last && step.count > 0 ? 'rc-step last' : 'rc-step'}>
            <i className="rc-bar" style={{ height: `${heights[index]}px` }} aria-hidden="true" />
            <span className="e-visually-hidden">
              {interpolate(text.funnelStep, { stage: step.name, count: formatNumber(step.count) })}
            </span>
          </li>
        ))}
      </ul>
      <p className="rc-funnel-cap e-num" aria-hidden="true">
        {plural(first, text.sourced[row.sourcing])}
      </p>
    </div>
  )
}

function Goal({ row }: { row: OpeningRow }) {
  const { reached, target, stageName } = row.goal
  return (
    <div className="rc-goal">
      <p>
        <b className="rc-goal-count e-num">{interpolate(text.goal, { reached, target })}</b>{' '}
        {interpolate(text.goalStage, { stage: stageName })}
      </p>
      <span className="rc-goal-segs" aria-hidden="true">
        {goalSegments(row.id, reached, target).map((segment) => (
          <i key={segment.key} className={segment.done ? 'rc-seg done' : 'rc-seg'} />
        ))}
      </span>
    </div>
  )
}

function Due({ row, now }: { row: OpeningRow; now: Date }) {
  if (!row.dueDate) return <span className="rc-due e-muted">{text.noDueDate}</span>
  const late = daysLate(row.dueDate, now)
  if (late > 0) {
    return (
      <span className="rc-due rc-late">
        <WarningCircle weight="fill" aria-hidden="true" />
        {plural(late, text.late)}
      </span>
    )
  }
  return <span className="rc-due">{formatDueDate(row.dueDate)}</span>
}

function Now({ row }: { row: OpeningRow }) {
  if (!row.now) return <span className="e-muted">—</span>
  const waiting = row.now.kind === 'waiting_on_you'
  const Icon = waiting ? Hand : Sparkle
  return (
    <p className={waiting ? 'rc-now you' : 'rc-now'}>
      <Icon className="rc-now-icon" weight="fill" aria-hidden="true" />
      <span>
        <span className="e-visually-hidden">{waiting ? text.waitingOnYou : text.agentWorking}: </span>
        {row.now.summary}
      </span>
    </p>
  )
}

function Row({ row, now }: { row: OpeningRow; now: Date }) {
  const headcount = plural(row.headcount, text.headcount)
  return (
    <tr>
      <td className="rc-opening-cell" data-label={text.columns.opening}>
        <Link className="rc-job" to={`/openings/${row.id}`}>
          <b className="rc-job-title">{row.title}</b>
        </Link>
        <span className="rc-job-meta">
          {row.team}
          {headcount ? ` · ${headcount}` : ''}
          {row.badge ? <Chip>{row.badge}</Chip> : null}
        </span>
      </td>
      <td data-label={text.columns.manager}>
        <span className="rc-person">
          <Avatar name={row.manager.name} size="sm" />
          {row.manager.name}
        </span>
      </td>
      <td data-label={text.columns.funnel}>
        <Funnel row={row} />
      </td>
      <td data-label={text.columns.goal}>
        <Goal row={row} />
      </td>
      <td data-label={text.columns.due}>
        <Due row={row} now={now} />
      </td>
      <td data-label={text.columns.now}>
        <Now row={row} />
      </td>
    </tr>
  )
}

function StatusTabs({
  status,
  counts,
  onChange,
}: {
  status: OpeningStatus
  counts?: OpeningsList['counts']
  onChange: (status: OpeningStatus) => void
}) {
  return (
    <div className="rc-tabs">
      <FilterTabs
        label={text.statusFilter}
        value={status}
        onChange={onChange}
        tabs={openingStatuses.map((id) => ({ id, label: text.statuses[id], count: counts?.[id] }))}
      />
    </div>
  )
}

const kpiSlots = ['open', 'days', 'applications', 'on-time'] as const
const openingColumns = ['opening', 'manager', 'funnel', 'goal', 'due', 'now'] as const
const boneRows = ['first', 'second', 'third', 'fourth'] as const
const funnelBones = [
  { key: 'sourced', height: 18 },
  { key: 'screened', height: 13 },
  { key: 'tested', height: 10 },
  { key: 'talked', height: 8 },
  { key: 'hired', height: 4 },
] as const
const goalBones = ['first', 'second', 'third'] as const

export function OpeningsTableBones() {
  return (
    <div className="rc-openings-loading" role="status" aria-busy="true">
      <span className="e-visually-hidden">{messages.loading}</span>
      <table className="e-tbl rc-openings" aria-hidden="true">
        <thead>
          <tr>
            {openingColumns.map((column) => (
              <th key={column} scope="col">
                {text.columns[column]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {boneRows.map((row) => (
            <tr key={row}>
              <td className="rc-opening-cell">
                <i className="sk-bone rc-bone-title" />
                <i className="sk-bone rc-bone-meta" />
              </td>
              <td data-label={text.columns.manager}>
                <span className="rc-person">
                  <i className="sk-bone sk-round" />
                  <i className="sk-bone rc-bone-name" />
                </span>
              </td>
              <td data-label={text.columns.funnel}>
                <span className="rc-bone-funnel">
                  {funnelBones.map((bone) => (
                    <i key={bone.key} className="sk-bone" style={{ height: `${bone.height}px` }} />
                  ))}
                </span>
                <i className="sk-bone rc-bone-caption" />
              </td>
              <td data-label={text.columns.goal}>
                <i className="sk-bone rc-bone-goal" />
                <span className="rc-bone-segs">
                  {goalBones.map((bone) => (
                    <i key={bone} className="sk-bone" />
                  ))}
                </span>
              </td>
              <td data-label={text.columns.due}>
                <i className="sk-bone rc-bone-due" />
              </td>
              <td data-label={text.columns.now}>
                <i className="sk-bone rc-bone-now" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OpeningsActions({
  teams,
  team,
  disabled = false,
  onTeamChange,
  onRequest,
}: {
  teams: string[]
  team: string | null
  disabled?: boolean
  onTeamChange: (team: string | null) => void
  onRequest: () => void
}) {
  const teamSelectId = useId()
  return (
    <>
      <Select
        id={teamSelectId}
        label={text.teamFilter}
        hideLabel
        size="sm"
        className="rc-select"
        disabled={disabled}
        value={team ?? ''}
        options={[
          { value: '', label: text.allTeams },
          ...teams.map((name) => ({ value: name, label: name })),
        ]}
        onChange={(next) => onTeamChange(next || null)}
      />
      <SettingsLink />
      <Button variant="primary" size="sm" aria-haspopup="dialog" disabled={disabled} onClick={onRequest}>
        <Plus aria-hidden="true" />
        {messages.openingRequest.open}
      </Button>
    </>
  )
}

export function OpeningsLoading({
  status,
  onStatusChange,
}: {
  status: OpeningStatus
  onStatusChange: (status: OpeningStatus) => void
}) {
  return (
    <>
      <PageHeader
        title={text.title}
        meta={<ExampleDataTag />}
        actions={
          <OpeningsActions teams={[]} team={null} disabled onTeamChange={() => {}} onRequest={() => {}} />
        }
      />
      <StatusTabs status={status} onChange={onStatusChange} />
      <div className="rc-kpis rc-kpis-loading" aria-hidden="true">
        {kpiSlots.map((slot) => (
          <div key={slot}>
            <span className="rc-kpi-label">
              <i className="sk-bone rc-kpi-label-bone" />
            </span>
            <span className="rc-kpi-value">
              <i className="sk-bone rc-kpi-value-bone" />
            </span>
          </div>
        ))}
      </div>
      <div className="e-body">
        <OpeningsTableBones />
      </div>
    </>
  )
}

export function OpeningsView({
  list,
  status,
  team,
  now,
  busy = false,
  onStatusChange,
  onTeamChange,
  onRequested = () => {},
}: {
  list: OpeningsList
  status: OpeningStatus
  team: string | null
  now: Date
  busy?: boolean
  onStatusChange: (status: OpeningStatus) => void
  onTeamChange: (team: string | null) => void
  onRequested?: () => void
}) {
  const [requesting, setRequesting] = useState(false)
  const closeRequest = useCallback(() => setRequesting(false), [])
  const teams = teamsOf(list.openings)
  const rows = team ? list.openings.filter((row) => row.team === team) : list.openings
  const { metrics, counts } = list
  const empty = team && list.openings.length > 0 ? text.empty.team : text.empty[status]

  return (
    <>
      <PageHeader
        title={text.title}
        meta={<ExampleDataTag />}
        actions={
          <OpeningsActions
            teams={teams}
            team={team}
            onTeamChange={onTeamChange}
            onRequest={() => setRequesting(true)}
          />
        }
      />
      <OpeningRequestDialog open={requesting} onClose={closeRequest} onSent={onRequested} />
      <StatusTabs status={status} counts={counts} onChange={onStatusChange} />
      <dl className="rc-kpis">
        <div>
          <dt className="rc-kpi-label">{plural(counts.open, text.metrics.open)}</dt>
          <dd className="rc-kpi-value e-num">{formatNumber(counts.open)}</dd>
        </div>
        <div>
          <dt className="rc-kpi-label">{text.metrics.averageDaysToOffer}</dt>
          <dd className="rc-kpi-value e-num">
            {metrics.averageDaysToOffer === null ? (
              <span className="rc-kpi-unknown">{text.metrics.unknown}</span>
            ) : (
              <>
                {formatNumber(metrics.averageDaysToOffer)}{' '}
                <small className="rc-kpi-unit">{text.metrics.days}</small>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="rc-kpi-label">{text.metrics.applicationsThisMonth}</dt>
          <dd className="rc-kpi-value e-num">{formatNumber(metrics.applicationsThisMonth)}</dd>
        </div>
        <div>
          <dt className="rc-kpi-label">{text.metrics.onTime}</dt>
          <dd className="rc-kpi-value e-num">
            {formatNumber(metrics.onTime)}{' '}
            <small className="rc-kpi-unit">
              {interpolate(text.metrics.onTimeOf, { total: formatNumber(counts.open) })}
            </small>
          </dd>
        </div>
      </dl>
      <div className="e-body e-busy" aria-busy={busy || undefined}>
        {rows.length === 0 ? (
          <EmptyState icon={Briefcase} title={empty.title} text={empty.text} />
        ) : (
          <table className="e-tbl rc-openings">
            <thead>
              <tr>
                <th scope="col">{text.columns.opening}</th>
                <th scope="col">{text.columns.manager}</th>
                <th scope="col">{text.columns.funnel}</th>
                <th scope="col">{text.columns.goal}</th>
                <th scope="col">{text.columns.due}</th>
                <th scope="col">{text.columns.now}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Row key={row.id} row={row} now={now} />
              ))}
            </tbody>
          </table>
        )}
      </div>
      {busy ? <BusyBar /> : null}
    </>
  )
}

export function OpeningsPage() {
  const { client } = useRecruiting()
  const [params, setParams] = useSearchParams()
  const status = parseStatus(params.get('status'))
  const [team, setTeam] = useState<string | null>(null)
  const load = useCallback(() => client.listOpenings(status), [client, status])
  const { state, reload } = useLoader(load)

  const changeStatus = (next: OpeningStatus) => {
    setTeam(null)
    setParams(next === 'open' ? {} : { status: next })
  }

  if (state.status === 'loading') {
    return <OpeningsLoading status={status} onStatusChange={changeStatus} />
  }
  if (state.status === 'error') {
    return (
      <>
        <PageHeader title={text.title} />
        <LoadError onRetry={reload} />
      </>
    )
  }
  return (
    <OpeningsView
      list={state.data}
      status={status}
      team={team}
      now={new Date()}
      busy={state.refreshing}
      onStatusChange={changeStatus}
      onTeamChange={setTeam}
      onRequested={reload}
    />
  )
}
