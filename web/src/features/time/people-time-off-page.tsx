import { Export, LockSimple, MagnifyingGlass } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { ChartArea, OrgChart } from '../../../../src/org/chart.js'
import { useResource } from '../../api/use-resource.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { compareText } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { loadOrgChart } from '../org/load-org-chart.js'
import { exportHref, loadBoard, loadPayroll } from './api.js'
import { messages } from './messages.js'
import { PayrollHistory } from './payroll-history.js'
import { PayrollPanel } from './payroll-panel.js'
import { BoardHead, TimeOffBoard } from './time-off-board.js'
import { useReloadable } from './use-reloadable.js'

const t = messages.timeOff

export function canExport(session: Session): boolean {
  return session.roles.some((role) => role === 'people_team' || role === 'payroll')
}

export function canSeeCompanyBoard(session: Session): boolean {
  return canExport(session)
}

export type TeamOption = { value: string; label: string }

function flatten(areas: readonly ChartArea[]): ChartArea[] {
  return areas.flatMap((area) => [area, ...flatten(area.areas)])
}

export function teamOptions(chart: Pick<OrgChart, 'areas' | 'people'>): TeamOption[] {
  const staffed = new Set(chart.people.map((person) => person.teamId))
  return flatten(chart.areas)
    .filter((area) => staffed.has(area.id))
    .map((area) => ({ value: area.id, label: area.name }))
    .sort((a, b) => compareText(a.label, b.label))
}

export function boardQuery(teamId: string | null) {
  return teamId ? { scope: 'team' as const, teamId } : { scope: 'company' as const }
}

function TeamFilter({
  teams,
  teamId,
  onTeam,
}: {
  teams: readonly TeamOption[]
  teamId: string | null
  onTeam: (teamId: string | null) => void
}) {
  return (
    <Select
      label={t.team}
      hideLabel
      className="tf-team"
      value={teamId ?? ''}
      options={[{ value: '', label: t.allTeams }, ...teams]}
      onChange={(value) => onTeam(value || null)}
    />
  )
}

function CompanyBoard({ session }: { session: Session }) {
  const [params, setParams] = useSearchParams()
  const teamId = params.get('team')
  const [query, setQuery] = useState('')
  const { resource, reload } = useReloadable(() => loadBoard(boardQuery(teamId)))
  const shown = useRef(teamId)
  useEffect(() => {
    if (shown.current === teamId) return
    shown.current = teamId
    reload()
  }, [teamId, reload])
  const chart = useResource(loadOrgChart)
  const teams = chart.status === 'ready' ? teamOptions(chart.data) : []
  const onTeam = (next: string | null) => {
    const updated = new URLSearchParams(params)
    if (next) updated.set('team', next)
    else updated.delete('team')
    setParams(updated, { replace: true })
  }
  const board = resource.status === 'ready' ? resource.data : undefined
  const filters = (
    <>
      <label className="tf-search">
        <MagnifyingGlass aria-hidden="true" />
        <span className="e-visually-hidden">{t.search}</span>
        <input
          type="search"
          placeholder={t.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {teams.length > 0 ? <TeamFilter teams={teams} teamId={teamId} onTeam={onTeam} /> : null}
    </>
  )
  const payroll = useReloadable(() => (signal: AbortSignal) => loadPayroll(signal))
  return (
    <>
      <PageHeader
        title={t.peopleTitle}
        actions={
          <>
            {canExport(session) ? <PayrollHistory /> : null}
            {board && canExport(session) ? (
              <a className="e-btn e-btn-default" href={exportHref(board.from, board.to)} download>
                <Export aria-hidden="true" />
                {t.toPayroll}
              </a>
            ) : null}
          </>
        }
      />
      <div className="e-body tf-body">
        <BoardHead board={board} loading={resource.status === 'loading'} />
        {payroll.resource.status === 'ready' ? (
          <PayrollPanel list={payroll.resource.data} onMarked={payroll.reload} />
        ) : null}
        <div className="tf-filters">{filters}</div>
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          tabs
          avatar
          columns={3}
          error={{ ...messages.failure, title: t.loadError }}
        >
          {(data) => <TimeOffBoard board={data} query={query} onDecided={reload} />}
        </ResourceView>
      </div>
    </>
  )
}

export function PeopleTimeOffPage() {
  const session = useSession()
  if (canSeeCompanyBoard(session)) return <CompanyBoard session={session} />
  return (
    <>
      <PageHeader title={t.peopleTitle} />
      <div className="e-body">
        <EmptyState
          icon={LockSimple}
          title={t.companyOnly.title}
          text={t.companyOnly.text}
          action={<ButtonLink to="/me/time-off">{t.companyOnly.mine}</ButtonLink>}
        />
      </div>
    </>
  )
}
