import { CaretRight, LockSimple } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  ClimateRequestError,
  closeSurvey,
  deleteSurvey,
  isForbidden,
  loadResults,
  loadSurvey,
  loadTeams,
  managesClimate,
  openSurvey,
  readsIdentified,
  refreshThemes,
  type SurveyDetail,
  type SurveyStatus,
  type TeamOption,
} from './climate-api.js'
import { climateMessages } from './climate-messages.js'
import { SurveyResultsView } from './climate-results.js'

const text = climateMessages.survey
const statusDot: Record<SurveyStatus, Status> = { draft: 'idle', open: 'agent', closed: 'ok' }

type Asking = 'open' | 'close' | 'remove'

export function actionError(error: unknown): string {
  if (error instanceof ClimateRequestError && error.code === 'audience_too_small')
    return text.failure.audience_too_small
  if (error instanceof ClimateRequestError && error.code === 'invalid_state')
    return text.failure.invalid_state
  return text.failure.generic
}

function SurveyActions({
  survey,
  onChanged,
}: {
  survey: SurveyDetail
  onChanged: (next: SurveyDetail) => void
}) {
  const navigate = useNavigate()
  const [asking, setAsking] = useState<Asking | null>(null)
  const [returnTo, setReturnTo] = useState<Asking | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const target = asking
      ? box.current?.querySelector<HTMLElement>(
          asking === 'remove' ? '[data-focus="back"]' : '[data-focus="confirm"]',
        )
      : returnTo
        ? box.current?.querySelector<HTMLElement>(`[data-action="${returnTo}"]`)
        : null
    target?.focus()
  }, [asking, returnTo])
  const ask = (action: Asking) => {
    setReturnTo(action)
    setAsking(action)
  }
  if (!survey.canEdit && !survey.canOpen && !survey.canClose) return null
  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      if (asking === 'remove') {
        await deleteSurvey(survey.id)
        navigate('/climate')
        return
      }
      onChanged(await (asking === 'open' ? openSurvey(survey.id) : closeSurvey(survey.id)))
      setAsking(null)
    } catch (caught) {
      setError(actionError(caught))
    } finally {
      setBusy(false)
    }
  }
  if (asking) {
    const title = { open: text.openConfirm, close: text.closeConfirm, remove: text.removeConfirm }[asking]
    const detail = {
      open: interpolate(text.openText, { date: formatCalendarDate(survey.opensOn, 'long') }),
      close: text.closeText,
      remove: text.removeText,
    }[asking]
    return (
      <div
        ref={box}
        className="cl-confirm"
        role="alertdialog"
        aria-labelledby="cl-confirm-title"
        aria-describedby="cl-confirm-text"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) setAsking(null)
        }}
      >
        <b id="cl-confirm-title">{title}</b>
        <p id="cl-confirm-text" className="e-muted">
          {detail}
        </p>
        {error ? (
          <p className="e-field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="cl-actions">
          <Button variant="primary" data-focus="confirm" disabled={busy} onClick={run}>
            {busy
              ? text.working
              : { open: text.openYes, close: text.closeYes, remove: text.removeYes }[asking]}
          </Button>
          <Button data-focus="back" disabled={busy} onClick={() => setAsking(null)}>
            {text.back}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div ref={box} className="cl-actions">
      {survey.canEdit ? (
        <>
          <Button variant="quiet" data-action="remove" onClick={() => ask('remove')}>
            {text.remove}
          </Button>
          <ButtonLink to={`/climate/surveys/${survey.id}/edit`}>{text.edit}</ButtonLink>
        </>
      ) : null}
      {survey.canOpen ? (
        <Button variant="primary" data-action="open" onClick={() => ask('open')}>
          {text.open}
        </Button>
      ) : null}
      {survey.canClose ? (
        <Button data-action="close" onClick={() => ask('close')}>
          {text.close}
        </Button>
      ) : null}
    </div>
  )
}

export function audienceNames(teamIds: readonly string[] | null, teams: readonly TeamOption[]): string {
  if (!teamIds || teamIds.length === 0) return climateMessages.everyone
  const names = new Map(teams.map((team) => [team.id, team.name]))
  const known = teamIds.map((id) => names.get(id)).filter((name): name is string => Boolean(name))
  return known.length === teamIds.length ? known.join(', ') : plural(teamIds.length, climateMessages.teams)
}

export function countsLine(survey: SurveyDetail): string[] {
  const { invited, answered, answering, waiting, unreachable } = survey.counts
  const c = text.counts
  return [
    interpolate(c.answered, { answered, invited }),
    answering > 0 ? interpolate(c.answering, { count: answering }) : null,
    waiting > 0 ? interpolate(survey.status === 'closed' ? c.missed : c.waiting, { count: waiting }) : null,
    unreachable > 0 ? interpolate(c.unreachable, { count: unreachable }) : null,
  ].filter((item): item is string => item !== null)
}

function CountsLine({ parts }: { parts: readonly string[] }) {
  const last = parts.at(-1) ?? ''
  return (
    <span className="cl-counts e-num">
      {parts.length > 1 ? `${parts.slice(0, -1).join(' · ')} · ` : null}
      <span className="cl-counts-tail">
        {last}
        <HelpTip label={text.counts.label} text={text.counts.help} />
      </span>
    </span>
  )
}

function Summary({ survey, teams }: { survey: SurveyDetail; teams: readonly TeamOption[] }) {
  const period = interpolate(climateMessages.period, {
    start: formatCalendarDate(survey.opensOn),
    end: formatCalendarDate(survey.closesOn),
  })
  return (
    <div className="cl-summary">
      <span className="cl-name">
        <StatusDot status={statusDot[survey.status]} />
        <b>{climateMessages.status[survey.status]}</b>
      </span>
      <span className="e-muted">
        {[
          climateMessages.kind[survey.kind],
          period,
          audienceNames(survey.teamIds, teams),
          plural(survey.questions.length, climateMessages.questions),
        ].join(' · ')}
      </span>
      {survey.status === 'draft' ? null : <CountsLine parts={countsLine(survey)} />}
    </div>
  )
}

function DraftQuestions({ survey }: { survey: SurveyDetail }) {
  return (
    <section className="cl-draft" aria-labelledby="cl-draft-title">
      <h2 className="cl-section-h" id="cl-draft-title">
        {text.draftTitle}
      </h2>
      <p className="e-muted cl-small">
        {interpolate(text.draftNote, { date: formatCalendarDate(survey.opensOn, 'long') })}
      </p>
      <ol className="cl-question-list">
        {survey.questions.map((question, index) => (
          <li key={question.key}>
            <span className="cl-q-number e-num" aria-hidden="true">
              {index + 1}
            </span>
            <span className="cl-q-text">{question.text}</span>
            <span className="e-muted cl-q-meta">
              {[climateMessages.questionKind[question.kind], question.topic].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function RereadThemes({ surveyId, again }: { surveyId: string; again: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')
  const reread = async () => {
    setState('busy')
    try {
      await refreshThemes(surveyId)
      setState('done')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="cl-reread">
      <Button size="sm" disabled={state === 'busy' || state === 'done'} onClick={reread}>
        {again ? climateMessages.results.rereadThemes : climateMessages.results.readThemesNow}
      </Button>
      {state === 'done' ? (
        <p className="e-muted cl-small" role="status">
          {climateMessages.results.rereading}
        </p>
      ) : null}
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          {climateMessages.results.rereadFailed}
        </p>
      ) : null}
    </div>
  )
}

function Results({ survey }: { survey: SurveyDetail }) {
  const session = useSession()
  const load = useCallback(
    (signal: AbortSignal) => loadResults(survey.id, session)(signal),
    [survey.id, session],
  )
  const resource = useResource(load)
  if (resource.status === 'error' && isForbidden(resource.error)) {
    const forbidden = climateMessages.results.forbidden
    return <EmptyState icon={LockSimple} title={forbidden.title} text={forbidden.text} />
  }
  return (
    <ResourceView
      resource={resource}
      loading={climateMessages.results.loading}
      shape="results"
      error={climateMessages.failure}
    >
      {(results) => (
        <SurveyResultsView
          results={results}
          rereadThemes={
            readsIdentified(session)
              ? (again) => <RereadThemes surveyId={survey.id} again={again} />
              : undefined
          }
        />
      )}
    </ResourceView>
  )
}

export function SurveyView({
  survey,
  teams,
  onChanged,
}: {
  survey: SurveyDetail
  teams: readonly TeamOption[]
  onChanged: (next: SurveyDetail) => void
}) {
  const session = useSession()
  const crumb = managesClimate(session) ? climateMessages.crumb : climateMessages.leaderCrumb
  useEffect(() => {
    document.title = pageTitle(survey.name)
  }, [survey.name])
  return (
    <>
      <header className="e-top cl-top">
        <nav aria-label={crumb} className="pp-crumb">
          <Link className="pp-crumb-link" to="/climate">
            {crumb}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{survey.name}</span>
        </nav>
        <SurveyActions survey={survey} onChanged={onChanged} />
      </header>
      <div className="e-body cl-survey">
        <h1 className="e-visually-hidden">{survey.name}</h1>
        <Summary survey={survey} teams={teams} />
        {survey.status === 'open' ? (
          <p className="cl-partial cl-small">
            {interpolate(text.partial, { date: formatCalendarDate(survey.closesOn, 'long') })}
          </p>
        ) : null}
        {survey.status === 'draft' ? <DraftQuestions survey={survey} /> : <Results survey={survey} />}
      </div>
    </>
  )
}

export function ClimateSurveyPage() {
  const { surveyId = '' } = useParams()
  const session = useSession()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [survey, teams] = await Promise.all([
        loadSurvey(surveyId, session)(signal),
        managesClimate(session) ? loadTeams(signal).catch(() => [] as TeamOption[]) : [],
      ])
      return { survey, teams }
    },
    [surveyId, session],
  )
  const resource = useResource(load)
  const [local, setLocal] = useState<SurveyDetail | null>(null)
  const crumb = managesClimate(session) ? climateMessages.crumb : climateMessages.leaderCrumb
  if (resource.status === 'ready') {
    const survey = local && local.id === resource.data.survey.id ? local : resource.data.survey
    return <SurveyView key={survey.status} survey={survey} teams={resource.data.teams} onChanged={setLocal} />
  }
  if (resource.status === 'error' && isForbidden(resource.error)) {
    const forbidden = climateMessages.results.forbidden
    return (
      <>
        <header className="e-top">
          <nav aria-label={crumb} className="pp-crumb">
            <Link className="pp-crumb-link" to="/climate">
              {crumb}
            </Link>
          </nav>
        </header>
        <div className="e-body">
          <EmptyState icon={LockSimple} title={forbidden.title} text={forbidden.text} />
        </div>
      </>
    )
  }
  return (
    <>
      <header className="e-top">
        <nav aria-label={crumb} className="pp-crumb">
          <Link className="pp-crumb-link" to="/climate">
            {crumb}
          </Link>
        </nav>
      </header>
      <div className="e-body cl-survey">
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="results"
          error={climateMessages.failure}
        >
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
