import { Plus, Thermometer } from '@phosphor-icons/react'
import { useCallback } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { useViewScope } from '../../app/team-scope.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  climateBase,
  loadSurveys,
  managesClimate,
  type SurveyStatus,
  type SurveySummary,
} from './climate-api.js'
import { climateMessages } from './climate-messages.js'
import { ClimateSignalsSection } from './climate-signals.js'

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

function describe(survey: SurveySummary): string {
  return [
    climateMessages.kind[survey.kind],
    plural(survey.questionCount, climateMessages.questions),
    audienceLabel(survey.teamIds),
  ].join(' · ')
}

function OpenSurvey({ survey }: { survey: SurveySummary }) {
  const scope = useViewScope()
  const { answered, invited } = survey.counts
  const share = shareOf(answered, invited)
  return (
    <li>
      <Link className="cl-open" to={`${climateBase(scope)}/surveys/${survey.id}`}>
        <span className="cl-open-head">
          <span className="cl-name">
            <StatusDot status="agent" />
            <b>{survey.name}</b>
          </span>
          <span className="e-muted">
            {interpolate(text.closesOn, { date: formatCalendarDate(survey.closesOn) })}
          </span>
        </span>
        <span className="e-muted cl-meta">{describe(survey)}</span>
        <span className="cl-progress" aria-hidden="true">
          <i style={{ width: `${share}%` }} />
        </span>
        <span className="cl-progress-label">
          {interpolate(text.answered, { answered, invited })} ({share}%)
        </span>
      </Link>
    </li>
  )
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

function SurveyRow({ survey }: { survey: SurveySummary }) {
  const scope = useViewScope()
  const period = listPeriod(survey.opensOn, survey.closesOn)
  return (
    <li>
      <Link className="cl-row" to={`${climateBase(scope)}/surveys/${survey.id}`}>
        <span className="cl-name">
          <StatusDot status={dot[survey.status]} />
          <b>{survey.name}</b>
        </span>
        <span className="e-muted">{describe(survey)}</span>
        <span className="e-muted cl-row-end">
          {survey.status === 'draft'
            ? interpolate(text.opensOn, { date: listDate(survey.opensOn) })
            : `${period} · ${interpolate(text.share, { percent: shareOf(survey.counts.answered, survey.counts.invited) })}`}
        </span>
      </Link>
    </li>
  )
}

export function SurveyList({
  surveys,
  leader = false,
}: {
  surveys: readonly SurveySummary[]
  leader?: boolean
}) {
  if (surveys.length === 0) {
    const empty = leader ? text.leaderEmpty : text.empty
    return <EmptyState look="card" icon={Thermometer} title={empty.title} text={empty.text} />
  }
  return (
    <div className="cl-groups">
      {groupSurveys(surveys).map((group) => (
        <section key={group.status} aria-labelledby={`cl-group-${group.status}`}>
          <h2 className="cl-group-h" id={`cl-group-${group.status}`}>
            {text.groups[group.status]}
            {group.status === 'draft' ? null : (
              <HelpTip label={text.groups[group.status]} text={text.answeredHelp} />
            )}
          </h2>
          <ul className={group.status === 'open' ? 'cl-open-list' : 'cl-list'}>
            {group.surveys.map((survey) =>
              group.status === 'open' ? (
                <OpenSurvey key={survey.id} survey={survey} />
              ) : (
                <SurveyRow key={survey.id} survey={survey} />
              ),
            )}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function ClimatePage() {
  const session = useSession()
  const manager = managesClimate(session)
  const scope = useViewScope()
  const load = useCallback((signal: AbortSignal) => loadSurveys(session, scope)(signal), [session, scope])
  const resource = useResource(load)
  const title = manager ? text.title : text.leaderTitle
  return (
    <>
      <PageHeader
        title={title}
        meta={<HelpTip label={title} text={manager ? text.help : text.leaderHelp} side="below" />}
        actions={
          manager ? (
            <ButtonLink to="/climate/surveys/new">
              <Plus aria-hidden="true" />
              {text.newSurvey}
            </ButtonLink>
          ) : undefined
        }
      />
      <div className="e-body">
        {manager ? <ClimateSignalsSection /> : null}
        <ResourceView resource={resource} loading={text.loading} shape="list" error={climateMessages.failure}>
          {(surveys) => <SurveyList surveys={surveys} leader={!manager} />}
        </ResourceView>
      </div>
    </>
  )
}
