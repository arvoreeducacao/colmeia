import { Briefcase, Plus, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { matches } from '../../ui/listbox.js'
import { BusyBar } from '../../ui/resource-view.js'
import { SearchField, SearchFieldBone } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { OpeningRow, OpeningStatus, OpeningsList } from './api/schemas.js'
import { openingStatuses } from './api/schemas.js'
import { daysLate, formatDueDate, formatNumber, funnelHeights } from './format.js'
import { SettingsLink } from './guidance.js'
import { messages } from './messages.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { TalentPoolLink } from './talent-pool-page.js'
import { useLoader } from './use-loader.js'

const text = messages.openings

export function teamsOf(rows: readonly OpeningRow[]): string[] {
  return [...new Set(rows.map((row) => row.team))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

export function partnersOf(rows: readonly OpeningRow[]): { id: string; name: string }[] {
  const people = new Map<string, string>()
  for (const row of rows) if (row.peoplePartner) people.set(row.peoplePartner.id, row.peoplePartner.name)
  return [...people].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export function filterOpenings(
  rows: readonly OpeningRow[],
  team: string | null,
  partner: string | null,
): OpeningRow[] {
  return rows.filter((row) => (!team || row.team === team) && (!partner || row.peoplePartner?.id === partner))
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
  return (
    <p className={waiting ? 'rc-now you' : 'rc-now'}>
      {waiting ? <StatusDot status="warn" /> : <AiMark state="working" className="rc-now-icon" />}
      <span>
        <span className="e-visually-hidden">{waiting ? text.waitingOnYou : text.agentWorking}: </span>
        {waiting ? row.now.summary : <span className="e-ai-shimmer">{row.now.summary}</span>}
      </span>
    </p>
  )
}

export function searchOpenings(rows: readonly OpeningRow[], query: string): OpeningRow[] {
  return rows.filter((row) =>
    matches(
      [row.title, row.team, row.manager.name, row.peoplePartner?.name ?? '', row.badge ?? ''].join(' '),
      query,
    ),
  )
}

export function goalShare(row: Pick<OpeningRow, 'goal'>): number {
  return row.goal.target === 0 ? 0 : row.goal.reached / row.goal.target
}

export function nowRank(row: Pick<OpeningRow, 'now'>): number | undefined {
  if (!row.now) return undefined
  return row.now.kind === 'waiting_on_you' ? 0 : 1
}

const column = dataColumns<OpeningRow>()

export function openingColumns(now: Date) {
  return column.columns([
    column.accessor('title', {
      id: 'opening',
      header: text.columns.opening,
      sortFn: byText,
      meta: { label: text.columns.opening },
      cell: ({ row }) => {
        const headcount = plural(row.original.headcount, text.headcount)
        return (
          <>
            <Link className="rc-job" to={`/openings/${row.original.id}`}>
              <b className="rc-job-title">{row.original.title}</b>
            </Link>
            <span className="rc-job-meta">
              {row.original.team}
              {headcount ? ` · ${headcount}` : ''}
              {row.original.badge ? <Chip>{row.original.badge}</Chip> : null}
            </span>
          </>
        )
      },
    }),
    column.accessor((row) => row.manager.name, {
      id: 'manager',
      header: text.columns.manager,
      sortFn: byText,
      meta: { label: text.columns.manager },
      cell: ({ row }) => (
        <span className="rc-person">
          <Avatar name={row.original.manager.name} personId={row.original.manager.id} size="sm" />
          <span className="rc-person-name" title={row.original.manager.name}>
            {row.original.manager.name}
          </span>
        </span>
      ),
    }),
    column.accessor((row) => row.peoplePartner?.name, {
      id: 'partner',
      header: text.columns.partner,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns.partner },
      cell: ({ row }) => {
        const partner = row.original.peoplePartner
        if (!partner) return <span className="e-muted">—</span>
        return (
          <span className="rc-person">
            <Avatar name={partner.name} personId={partner.id} size="sm" />
            <span className="rc-person-name" title={partner.name}>
              {partner.name}
            </span>
          </span>
        )
      },
    }),
    column.accessor((row) => row.funnel[0]?.count ?? 0, {
      id: 'funnel',
      header: text.columns.funnel,
      sortFn: byNumber,
      meta: { label: text.columns.funnel },
      cell: ({ row }) => <Funnel row={row.original} />,
    }),
    column.accessor(goalShare, {
      id: 'goal',
      header: text.columns.goal,
      sortFn: byNumber,
      meta: { label: text.columns.goal },
      cell: ({ row }) => <Goal row={row.original} />,
    }),
    column.accessor((row) => row.dueDate ?? undefined, {
      id: 'due',
      header: text.columns.due,
      sortFn: byText,
      sortUndefined: 'last',
      meta: { label: text.columns.due },
      cell: ({ row }) => <Due row={row.original} now={now} />,
    }),
    column.accessor(nowRank, {
      id: 'now',
      header: text.columns.now,
      sortFn: byNumber,
      sortUndefined: 'last',
      meta: { label: text.columns.now },
      cell: ({ row }) => <Now row={row.original} />,
    }),
  ])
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
  const loading = counts === undefined
  return (
    <div className="rc-tabs">
      <FilterTabs
        label={text.statusFilter}
        value={status}
        onChange={onChange}
        countsLoading={loading}
        tabs={openingStatuses.map((id) => ({ id, label: text.statuses[id], count: counts?.[id] }))}
      />
    </div>
  )
}

const kpiSlots = ['open', 'days', 'applications', 'on-time'] as const
const loadingColumns = ['opening', 'manager', 'partner', 'funnel', 'goal', 'due', 'now'] as const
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
            {loadingColumns.map((column) => (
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
              <td data-label={text.columns.partner}>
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

function OpeningsActions({ disabled = false }: { disabled?: boolean }) {
  return (
    <>
      <TalentPoolLink />
      <SettingsLink />
      {disabled ? (
        <Button variant="primary" size="sm" disabled>
          <Plus aria-hidden="true" />
          {messages.openingRequest.open}
        </Button>
      ) : (
        <ButtonLink to="/openings/new" variant="primary" size="sm">
          <Plus aria-hidden="true" />
          {messages.openingRequest.open}
        </ButtonLink>
      )}
    </>
  )
}

function OpeningsFilters({
  teams,
  team,
  partners,
  partner,
  onTeamChange,
  onPartnerChange,
}: {
  teams: string[]
  team: string | null
  partners: { id: string; name: string }[]
  partner: string | null
  onTeamChange: (team: string | null) => void
  onPartnerChange: (partner: string | null) => void
}) {
  const teamSelectId = useId()
  const partnerSelectId = useId()
  return (
    <>
      <Select
        id={teamSelectId}
        label={text.teamFilter}
        hideLabel
        size="sm"
        className="rc-select"
        value={team ?? ''}
        options={[
          { value: '', label: text.allTeams },
          ...teams.map((name) => ({ value: name, label: name })),
        ]}
        onChange={(next) => onTeamChange(next || null)}
      />
      <Select
        id={partnerSelectId}
        label={text.partnerFilter}
        hideLabel
        size="sm"
        className="rc-select"
        value={partner ?? ''}
        options={[
          { value: '', label: text.allPartners },
          ...partners.map((person) => ({ value: person.id, label: person.name })),
        ]}
        onChange={(next) => onPartnerChange(next || null)}
      />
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
      <PageHeader title={text.title} meta={<ExampleDataTag />} actions={<OpeningsActions disabled />} />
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
        <SearchFieldBone />
        <OpeningsTableBones />
      </div>
    </>
  )
}

export function OpeningsView({
  list,
  status,
  team,
  partner = null,
  now,
  busy = false,
  onStatusChange,
  onTeamChange,
  onPartnerChange = () => {},
  initialQuery = '',
}: {
  list: OpeningsList
  status: OpeningStatus
  team: string | null
  partner?: string | null
  now: Date
  busy?: boolean
  onStatusChange: (status: OpeningStatus) => void
  onTeamChange: (team: string | null) => void
  onPartnerChange?: (partner: string | null) => void
  initialQuery?: string
}) {
  const teams = teamsOf(list.openings)
  const partners = partnersOf(list.openings)
  const rows = filterOpenings(list.openings, team, partner)
  const [query, setQuery] = useState(initialQuery)
  const shown = useMemo(() => searchOpenings(rows, query), [rows, query])
  const columns = useMemo(() => openingColumns(now), [now])
  const { metrics, counts } = list
  const filtering = Boolean(team || partner)
  const empty = team ? text.empty.team : text.empty.partner
  const clearFilters = () => {
    onTeamChange(null)
    onPartnerChange(null)
  }

  return (
    <>
      <PageHeader title={text.title} meta={<ExampleDataTag />} actions={<OpeningsActions />} />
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
        {list.openings.length === 0 ? (
          <EmptyState icon={Briefcase} title={text.empty[status].title} text={text.empty[status].text} />
        ) : (
          <>
            <FilterBar
              label={text.filters}
              count={plural(shown.length, text.searchCount)}
              filtering={filtering}
              onClear={clearFilters}
              className="rc-openings-toolbar"
            >
              <SearchField label={text.search} value={query} onChange={setQuery} />
              <OpeningsFilters
                teams={teams}
                team={team}
                partners={partners}
                partner={partner}
                onTeamChange={onTeamChange}
                onPartnerChange={onPartnerChange}
              />
            </FilterBar>
            {rows.length === 0 ? (
              <EmptyState icon={Briefcase} title={empty.title} text={empty.text} />
            ) : shown.length === 0 ? (
              <p className="e-muted rc-openings-none">{text.searchNone}</p>
            ) : (
              <DataTable className="rc-openings" columns={columns} rows={shown} rowId={(row) => row.id} />
            )}
          </>
        )}
      </div>
      {busy ? <BusyBar /> : null}
    </>
  )
}

const listRefreshMs = 5_000

export function OpeningsPage() {
  const { client } = useRecruiting()
  const [params, setParams] = useSearchParams()
  const status = parseStatus(params.get('status'))
  const [team, setTeam] = useState<string | null>(null)
  const [partner, setPartner] = useState<string | null>(null)
  const load = useCallback(() => client.listOpenings(status), [client, status])
  const { state, reload, replace } = useLoader(load)
  const ready = state.status === 'ready'

  useEffect(() => {
    if (!ready) return
    let alive = true
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      load().then(
        (list) => {
          if (alive) replace(list)
        },
        () => {},
      )
    }
    const id = setInterval(refresh, listRefreshMs)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      alive = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load, ready, replace])

  const changeStatus = (next: OpeningStatus) => {
    setTeam(null)
    setPartner(null)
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
      partner={partner}
      now={new Date()}
      busy={state.refreshing}
      onStatusChange={changeStatus}
      onTeamChange={setTeam}
      onPartnerChange={setPartner}
    />
  )
}
