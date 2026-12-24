import { Plus } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { useViewScope } from '../../app/team-scope.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  climateBase,
  loadSurveys,
  loadTeams,
  managesClimate,
  type SurveyStatus,
  type SurveySummary,
  type TeamOption,
} from './climate-api.js'
import { climateMessages } from './climate-messages.js'
import { dayOf } from './climate-progress.js'
import { ClimateSignalsSection } from './climate-signals.js'
import { audienceNames } from './climate-survey-page.js'

const text = climateMessages.list
const groups: SurveyStatus[] = ['open', 'draft', 'closed']
const dot: Record<SurveyStatus, Status> = { open: 'agent', draft: 'idle', closed: 'ok' }

export function groupSurveys(surveys: readonly SurveySummary[]) {
  return groups
    .map((status) => ({
      status,
      surveys: surveys
        .filter((survey) => survey.status === status)
        .sort((a, b) =>
          status === 'closed' ? b.closesOn.localeCompare(a.closesOn) : a.opensOn.localeCompare(b.opensOn),
        ),
    }))
    .filter((group) => group.surveys.length > 0)
}

export const shareOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

export function audienceLabel(teamIds: readonly string[] | null): string {
  return teamIds && teamIds.length > 0
    ? plural(teamIds.length, climateMessages.teams)
    : climateMessages.everyone
}

export function listDate(value: string, thisYear = new Date().getFullYear()): string {
  const year = Number(value.slice(0, 4))
  return year === thisYear ? formatCalendarDate(value) : `${formatCalendarDate(value)} de ${year}`
}

export function listPeriod(opensOn: string, closesOn: string, thisYear = new Date().getFullYear()): string {
  const sameYear = opensOn.slice(0, 4) === closesOn.slice(0, 4)
  return interpolate(climateMessages.period, {
    start: sameYear
      ? formatCalendarDate(opensOn)
      : `${formatCalendarDate(opensOn)} de ${opensOn.slice(0, 4)}`,
    end: listDate(closesOn, thisYear),
  })
}

const tabOrder: SurveyStatus[] = ['open', 'closed', 'draft']

export function firstTab(surveys: readonly SurveySummary[]): SurveyStatus {
  return tabOrder.find((status) => surveys.some((survey) => survey.status === status)) ?? 'open'
}

export function situationOf(survey: SurveySummary): string {
  const t = text.situation
  if (survey.status === 'draft') return interpolate(t.draft, { date: listDate(survey.opensOn) })
  if (survey.status === 'open') return interpolate(t.open, { date: listDate(survey.closesOn) })
  return interpolate(t.closed, { date: listDate(survey.closedAt ? dayOf(survey.closedAt) : survey.closesOn) })
}

function SurveyName({ survey }: { survey: SurveySummary }) {
  const scope = useViewScope()
  return (
    <Link className="cl-table-name" to={`${climateBase(scope)}/surveys/${survey.id}`}>
      {survey.name}
    </Link>
  )
}

function ParticipationCell({ survey }: { survey: SurveySummary }) {
  if (survey.status === 'draft') return <span className="e-muted">{text.notOpen}</span>
  const { answered, invited } = survey.counts
  const percent = shareOf(answered, invited)
  return (
    <span className="cl-table-part">
      <span className="cl-progress" aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
      </span>
      <span className="e-num">{interpolate(text.participation, { answered, invited, percent })}</span>
    </span>
  )
}

const column = dataColumns<SurveySummary>()

function surveyColumns(audience: (survey: SurveySummary) => string) {
  const c = text.columns
  return column.columns([
    column.accessor('name', {
      id: 'name',
      header: c.name,
      sortFn: byText,
      meta: { label: c.name },
      cell: ({ row }) => <SurveyName survey={row.original} />,
    }),
    column.accessor(
      (survey) =>
        `${climateMessages.kind[survey.kind]} · ${plural(survey.questionCount, climateMessages.questions)}`,
      { id: 'kind', header: c.kind, sortFn: byText, meta: { label: c.kind } },
    ),
    column.accessor(audience, {
      id: 'audience',
      header: c.audience,
      sortFn: byText,
      meta: { label: c.audience },
    }),
    column.accessor('opensOn', {
      id: 'period',
      header: c.period,
      sortFn: byText,
      meta: { label: c.period },
      cell: ({ row }) => (
        <span className="cl-nowrap">{listPeriod(row.original.opensOn, row.original.closesOn)}</span>
      ),
    }),
    column.accessor((survey) => shareOf(survey.counts.answered, survey.counts.invited), {
      id: 'participation',
      header: c.participation,
      sortFn: byNumber,
      meta: { label: c.participation, help: { label: c.participation, text: text.answeredHelp } },
      cell: ({ row }) => <ParticipationCell survey={row.original} />,
    }),
    column.accessor((survey) => survey.closedAt ?? survey.closesOn, {
      id: 'situation',
      header: c.situation,
      sortFn: byText,
      meta: { label: c.situation },
      cell: ({ row }) => (
        <span className="cl-name cl-nowrap">
          <StatusDot status={dot[row.original.status]} />
          {situationOf(row.original)}
        </span>
      ),
    }),
  ])
}

export function SurveyList({
  surveys,
  leader = false,
  teams = [],
  action,
}: {
  surveys: readonly SurveySummary[]
  leader?: boolean
  teams?: readonly TeamOption[]
  action?: ReactNode
}) {
  const [tab, setTab] = useState<SurveyStatus>(() => firstTab(surveys))
  const columns = useMemo(
    () =>
      surveyColumns((survey) =>
        teams.length > 0 ? audienceNames(survey.teamIds, teams) : audienceLabel(survey.teamIds),
      ),
    [teams],
  )
  const tabs = tabOrder.filter((status) => !leader || status !== 'draft')
  const grouped = groupSurveys(surveys)
  const shown = grouped.find((group) => group.status === tab)?.surveys ?? []
  const empty = surveys.length === 0 ? (leader ? text.leaderEmpty : text.empty) : text.tabEmpty[tab]
  return (
    <section className="cl-table" aria-label={text.title}>
      <FilterTabs
        label={text.tabs}
        value={tab}
        onChange={setTab}
        tabs={tabs.map((status) => ({
          id: status,
          label: text.groups[status],
          count: surveys.filter((survey) => survey.status === status).length,
        }))}
      />
      <DataTable
        className="e-stack"
        columns={columns}
        rows={shown}
        rowId={(survey) => survey.id}
        pageSize={50}
        empty={<TableEmpty title={empty.title} text={empty.text} action={leader ? undefined : action} />}
      />
    </section>
  )
}

function surveysSummary(surveys: readonly SurveySummary[]): string {
  const open = surveys.filter((survey) => survey.status === 'open').length
  return interpolate(text.summary.line, {
    open: plural(open, text.summary.open),
    total: plural(surveys.length, text.summary.total),
  })
}

export function ClimatePage() {
  const session = useSession()
  const manager = managesClimate(session)
  const scope = useViewScope()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [surveys, teams] = await Promise.all([
        loadSurveys(session, scope)(signal),
        manager ? loadTeams(signal).catch(() => [] as TeamOption[]) : [],
      ])
      return { surveys, teams }
    },
    [session, scope, manager],
  )
  const resource = useResource(load)
  const title = manager ? text.title : text.leaderTitle
  const create = manager ? (
    <ButtonLink size="sm" to="/climate/surveys/new">
      <Plus aria-hidden="true" />
      {text.newSurvey}
    </ButtonLink>
  ) : undefined
  return (
    <>
      <PageHeader
        title={title}
        meta={<HelpTip label={title} text={manager ? text.help : text.leaderHelp} side="below" />}
        actions={create}
      />
      <div className="e-body">
        <ModelHead
          eyebrow={manager ? text.eyebrow : text.leaderEyebrow}
          title={title}
          pending={resource.status === 'loading'}
          summary={resource.status === 'ready' ? surveysSummary(resource.data.surveys) : undefined}
        />
        {manager ? (
          <>
            <ClimateSignalsSection />
            <h2 className="cl-heading">{text.surveys}</h2>
          </>
        ) : null}
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="table"
          tabs
          columns={6}
          rows={4}
          error={climateMessages.failure}
        >
          {({ surveys, teams }) => (
            <SurveyList
              surveys={surveys}
              leader={!manager}
              teams={teams}
              action={
                manager ? (
                  <ButtonLink size="sm" to="/climate/surveys/new">
                    <Plus aria-hidden="true" />
                    {text.newSurvey}
                  </ButtonLink>
                ) : undefined
              }
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
