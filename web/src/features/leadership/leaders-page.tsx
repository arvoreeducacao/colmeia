import { ChatsCircle, NotePencil, Ruler, X } from '@phosphor-icons/react'
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { byNumber, byText, compareText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type LeaderSummary, type Leaders, loadLeaders, type PeriodKey } from './api.js'
import { messages } from './messages.js'
import { NoteForm } from './note-form.js'
import { ContactSquares, PeriodSwitch, ScoreBar, TopBar, usePeriod } from './parts.js'
import { alertsByWeight, alertText, alertTone, percent, scoreText } from './view.js'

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
        <span className="ld-kpi-help">
          {t.kpis.everyoneLabel}
          <HelpTip label={t.kpis.everyoneLabel} text={t.kpis.everyoneHelp} side="below" />
        </span>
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
        <span className="ld-kpi-help">
          {t.kpis.example}
          <HelpTip label={t.kpis.example} text={t.kpis.exampleHelp} side="below" />
        </span>
      </div>
      <div>
        <b>{percent(totals.agenda.withAgenda, totals.agenda.oneOnOnes) ?? t.kpis.none}</b>
        <span className="ld-kpi-help">
          {t.kpis.agenda}
          <HelpTip label={t.kpis.agenda} text={t.kpis.agendaHelp} side="below" align="end" />
        </span>
      </div>
    </div>
  )
}

function LeaderCell({ row, period }: { row: LeaderSummary; period: PeriodKey }) {
  const query = period === '15d' ? '' : `?period=${period}`
  const team = row.leader.teamName ?? row.leader.positionTitle
  return (
    <Link className="ld-row-link" to={`/leadership/${row.leader.id}${query}`}>
      <b>{row.leader.name}</b>
      <span>
        {team
          ? interpolate(t.team, { team, people: plural(row.people, t.people) })
          : plural(row.people, t.people)}
      </span>
    </Link>
  )
}

function ratio(part: number, whole: number): number | undefined {
  return whole === 0 ? undefined : part / whole
}

const column = dataColumns<LeaderSummary>()

export function leaderColumns(period: PeriodKey) {
  const talked = interpolate(t.columns.talked, { period: messages.periodPhrase[period] })
  return column.columns([
    column.accessor((row) => row.leader.name, {
      id: 'leader',
      header: t.columns.leader,
      sortFn: byText,
      meta: { label: t.columns.leader },
      cell: ({ row }) => <LeaderCell row={row.original} period={period} />,
    }),
    column.accessor((row) => ratio(row.talkedWith, row.people), {
      id: 'talked',
      header: talked,
      sortFn: byNumber,
      sortUndefined: 'last',
      meta: { label: talked, help: { label: talked, text: t.columns.talkedHelp } },
      cell: ({ row }) => (
        <span className="ld-talked">
          <ContactSquares contacts={row.original.contacts} />
          <span className="e-num e-muted">
            {interpolate(t.talked, { count: row.original.talkedWith, total: row.original.people })}
          </span>
        </span>
      ),
    }),
    column.accessor((row) => row.score ?? undefined, {
      id: 'score',
      header: t.columns.score,
      sortFn: byNumber,
      sortUndefined: 'last',
      meta: { label: t.columns.score },
      cell: ({ row }) =>
        row.original.score === null ? (
          <span className="e-muted">{t.noScore}</span>
        ) : (
          <span className="ld-score">
            <b className="e-num">{scoreText(row.original.score)}</b>
            <ScoreBar score={row.original.score} />
          </span>
        ),
    }),
    column.accessor((row) => row.feedbacks.given, {
      id: 'feedbacks',
      header: t.columns.feedbacks,
      sortFn: byNumber,
      meta: { label: t.columns.feedbacks, numeric: true },
      cell: ({ row }) =>
        interpolate(t.feedbacks, {
          count: row.original.feedbacks.given,
          example: row.original.feedbacks.withExample,
        }),
    }),
    column.accessor((row) => ratio(row.agenda.withAgenda, row.agenda.oneOnOnes), {
      id: 'agenda',
      header: t.columns.agenda,
      sortFn: byNumber,
      sortUndefined: 'last',
      meta: { label: t.columns.agenda, numeric: true },
      cell: ({ row }) =>
        percent(row.original.agenda.withAgenda, row.original.agenda.oneOnOnes) ?? (
          <span className="e-muted">{t.noAgenda}</span>
        ),
    }),
    column.accessor((row) => row.alerts.length, {
      id: 'alerts',
      header: t.columns.alerts,
      sortFn: byNumber,
      meta: { label: t.columns.alerts, help: { label: t.columns.alerts, text: t.columns.alertsHelp } },
      cell: ({ row }) => {
        const [first, ...rest] = alertsByWeight(row.original.alerts)
        if (!first) return <ul className="ld-alerts" />
        return (
          <ul
            className="ld-alerts"
            title={row.original.alerts.length > 1 ? row.original.alerts.map(alertText).join('\n') : undefined}
          >
            <li>
              <StatusDot status={alertTone(first)} />
              <span className="ld-alert-text">{alertText(first)}</span>
              {rest.length > 0 ? (
                <span className="ld-alert-more">{interpolate(t.moreAlerts, { count: rest.length })}</span>
              ) : null}
            </li>
          </ul>
        )
      },
    }),
  ])
}

export type LeaderFilter = { query: string; team: string | null }

export const noLeaderFilter: LeaderFilter = { query: '', team: null }

export function teamsOfLeaders(rows: readonly LeaderSummary[]): string[] {
  const teams = rows.flatMap((row) => (row.leader.teamName ? [row.leader.teamName] : []))
  return [...new Set(teams)].sort(compareText)
}

export function filterLeaders(rows: readonly LeaderSummary[], filter: LeaderFilter): LeaderSummary[] {
  return rows.filter(
    (row) =>
      (filter.team === null || row.leader.teamName === filter.team) &&
      matches(
        [row.leader.name, row.leader.teamName ?? '', row.leader.positionTitle ?? ''].join(' '),
        filter.query,
      ),
  )
}

function LeadersToolbar({
  teams,
  filter,
  onFilter,
  count,
}: {
  teams: readonly string[]
  filter: LeaderFilter
  onFilter: (filter: LeaderFilter) => void
  count: number
}) {
  const f = t.filters
  const filtering = filter.query.trim() !== '' || filter.team !== null
  return (
    <fieldset className="e-toolbar ld-toolbar">
      <legend className="e-visually-hidden">{f.label}</legend>
      <SearchField
        label={f.search}
        value={filter.query}
        onChange={(query) => onFilter({ ...filter, query })}
      />
      {teams.length > 1 ? (
        <Select
          label={f.team}
          hideLabel
          size="sm"
          className="ld-team-filter"
          value={filter.team ?? ''}
          options={[{ value: '', label: f.allTeams }, ...teams.map((team) => ({ value: team, label: team }))]}
          onChange={(team) => onFilter({ ...filter, team: team === '' ? null : team })}
        />
      ) : null}
      {filtering ? (
        <button type="button" className="e-toolbar-clear" onClick={() => onFilter(noLeaderFilter)}>
          <X aria-hidden="true" />
          {f.clear}
        </button>
      ) : null}
      <span className="e-toolbar-count e-num" role="status">
        {plural(count, f.count)}
      </span>
    </fieldset>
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

export function LeadersTable({
  data,
  period,
  initialFilter = noLeaderFilter,
}: {
  data: Leaders
  period: PeriodKey
  initialFilter?: LeaderFilter
}) {
  const [filter, setFilter] = useState(initialFilter)
  const columns = useMemo(() => leaderColumns(period), [period])
  const teams = useMemo(() => teamsOfLeaders(data.leaders), [data.leaders])
  const shown = useMemo(() => filterLeaders(data.leaders, filter), [data.leaders, filter])
  if (data.leaders.length === 0) {
    return (
      <EmptyState
        icon={ChatsCircle}
        title={t.empty.title}
        text={t.empty.text}
        action={data.rubric === null ? undefined : <RubricLink />}
      />
    )
  }
  return (
    <section className="ld-list" aria-label={t.caption}>
      <LeadersToolbar teams={teams} filter={filter} onFilter={setFilter} count={shown.length} />
      {shown.length === 0 ? (
        <ListEmpty title={t.filters.none} onClear={() => setFilter(noLeaderFilter)} />
      ) : (
        <div className="ld-tbl-wrap">
          <DataTable
            className="ld-tbl"
            columns={columns}
            rows={shown}
            rowId={(row) => row.leader.id}
            pageSize={50}
          />
        </div>
      )}
    </section>
  )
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
        <ModelHead
          eyebrow={t.eyebrow}
          title={t.title}
          pending={resource.status === 'loading'}
          summary={
            resource.status === 'ready'
              ? interpolate(t.summary, {
                  talked: resource.data.totals.talkedWithEveryone.toLocaleString('pt-BR'),
                  total: plural(resource.data.totals.leaders, t.summaryLeaders),
                })
              : undefined
          }
        />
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
        <ResourceView
          resource={resource}
          loading={t.loading}
          shape="table"
          stats={3}
          filters
          columns={5}
          error={messages.failure}
        >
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
