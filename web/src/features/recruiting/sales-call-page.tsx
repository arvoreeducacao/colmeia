import { CaretRight, Check, LockKey, MagnifyingGlass, PhoneSlash, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { isMissing, OutsideTeam } from '../../app/team-scope.js'
import { interpolate, plural } from '../../i18n/format.js'
import { followsHiring } from '../../session/session.js'
import { pageTitle } from '../../shell/page-header.js'
import { AudioPlayer, type AudioPlayerHandle, clock } from '../../ui/audio-player.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import type {
  Application,
  CallBoardRow,
  Coaching,
  Scenario,
  TeamAverages,
  TrialCall,
  TrialCalls,
  TrialExercise,
} from './api/schemas.js'
import { CallExercise } from './call-exercise.js'
import { Figure } from './coding-overview-page.js'
import { formatCriterionScore, formatDuration, formatScore } from './format.js'
import { messages } from './messages.js'
import { firstName } from './opening-page.js'
import { ExampleDataTag, LoadError, ReviewLoading, useRecruiting } from './recruiting-context.js'
import { activeTurn, callTabs, defaultCallTab, parseTranscript, talkShare } from './sales-call.js'
import { averageOf, criterionAverage, gapInWords } from './team-averages.js'
import { useLoader } from './use-loader.js'

const text = messages.salesCall

export type SalesCallData = {
  application: Application
  review: TrialCalls
  personas: Record<string, string>
  exercise: TrialExercise | null
  row: CallBoardRow | null
  averages?: TeamAverages | null
}

const EXERCISE_TAB = 'exercise'

function ResultFigures({ row, review }: { row: CallBoardRow; review: TrialCalls }) {
  const { figures } = text
  const talk = talkShare(review)
  const calls = row.calls.filter((call) => call.durationSeconds !== null)
  const seconds = calls.reduce((total, call) => total + (call.durationSeconds ?? 0), 0)
  return (
    <dl className="rc-board-figures rc-call-figures">
      <Figure
        label={figures.score}
        value={row.score === null ? '—' : formatScore(row.score)}
        note={row.exercise ? figures.scoreNote : figures.scoreCalls}
      />
      {row.rank === null ? null : (
        <Figure
          label={figures.rank}
          value={interpolate(figures.rankValue, { rank: row.rank })}
          note={plural(row.ranked, figures.ranked)}
        />
      )}
      {talk === null ? null : <Figure label={figures.talk} value={`${talk}%`} note={figures.talkNote} />}
      {calls.length === 0 ? null : (
        <Figure
          label={figures.time}
          value={formatDuration(seconds)}
          note={plural(calls.length, figures.timeNote)}
        />
      )}
    </dl>
  )
}

function Transcript({
  call,
  candidateName,
  personaName,
  playingAt,
  onSeek,
}: {
  call: TrialCall
  candidateName: string
  personaName: string
  playingAt: number | null
  onSeek: (seconds: number) => void
}) {
  const turns = parseTranscript(call.transcript)
  const active = activeTurn(turns, playingAt)
  if (turns.length === 0) return <p className="e-muted">{text.noTranscript}</p>
  return (
    <ol className="rc-transcript" aria-label={text.transcript}>
      {turns.map((turn, index) => (
        <li
          key={`${turn.atSec}:${turn.speaker}:${turn.text}`}
          className={index === active ? 'rc-turn on' : 'rc-turn'}
          aria-current={index === active ? 'true' : undefined}
        >
          <button
            type="button"
            className="rc-turn-time e-num"
            aria-label={interpolate(text.seekTo, { time: clock(turn.atSec) })}
            onClick={() => onSeek(turn.atSec)}
          >
            {clock(turn.atSec)}
          </button>
          <b className="rc-turn-who">{turn.speaker === 'candidate' ? candidateName : personaName}</b>
          <span className="rc-turn-text">{turn.text}</span>
        </li>
      ))}
    </ol>
  )
}

function CoachingList({ title, items }: { title: string; items: readonly string[] }) {
  const titleId = useId()
  if (items.length === 0) return null
  return (
    <section className="rc-call-notes" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label">
        {title}
      </h3>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  )
}

function Grade({
  call,
  coaching,
  title,
  averages,
}: {
  call: TrialCall
  coaching: Coaching | null
  title: string
  averages: TeamAverages | null
}) {
  const scorecardId = useId()
  const team = averageOf(averages, title)
  return (
    <aside className="rc-call-side" aria-label={text.scorecard}>
      <p className="rc-call-score">
        {call.score === null ? (
          <span className="rc-call-noscore">{text.noScore}</span>
        ) : (
          <>
            <b className="e-num">{formatScore(call.score)}</b> <span>{text.scoreOf}</span>
          </>
        )}
      </p>
      {team ? (
        <p className="rc-call-team">
          <span>
            {messages.teamAverages.short}: <b className="e-num">{formatScore(team.overall.average)}</b>
            {call.score === null ? null : ` · ${gapInWords(call.score, team.overall.average)}`}
          </span>
          <HelpTip label={messages.teamAverages.short} text={messages.teamAverages.help} align="end" />
        </p>
      ) : null}
      {coaching && coaching.scorecard.length > 0 ? (
        <>
          <h3 id={scorecardId} className="e-visually-hidden">
            {text.scorecard}
          </h3>
          <dl className="rc-call-scorecard" aria-labelledby={scorecardId}>
            {coaching.scorecard.map((item) => {
              const average = criterionAverage(team, item.question)
              return (
                <div key={item.question} className="rc-call-criterion">
                  <dt>{item.question}</dt>
                  <dd className={average === null ? 'e-num' : 'e-num rc-team-gap'}>
                    {item.score === null ? text.noScore : formatCriterionScore(item.score)}
                    {average === null ? null : (
                      <small>
                        {interpolate(messages.teamAverages.criterion, { score: formatScore(average) })}
                      </small>
                    )}
                  </dd>
                  {item.justification ? <dd className="rc-call-why">{item.justification}</dd> : null}
                </div>
              )
            })}
          </dl>
        </>
      ) : null}
      {coaching ? (
        <section className={`rc-call-objective ${coaching.objective.outcome}`}>
          <h3 className="rc-brief-label">{text.objective}</h3>
          <p className="rc-call-outcome">
            {coaching.objective.outcome === 'met' ? (
              <Check aria-hidden="true" />
            ) : (
              <WarningCircle aria-hidden="true" />
            )}
            {text.outcome[coaching.objective.outcome]}
          </p>
          {coaching.objective.headline ? <b>{coaching.objective.headline}</b> : null}
          {coaching.objective.explanation ? <p>{coaching.objective.explanation}</p> : null}
        </section>
      ) : null}
      {coaching ? (
        <>
          <CoachingList title={text.strengths} items={coaching.strengths} />
          <CoachingList title={text.improvements} items={coaching.improvements} />
          <CoachingList title={text.missed} items={coaching.missed} />
        </>
      ) : null}
    </aside>
  )
}

export function SalesCallView({
  data,
  audioUrl,
  initialCall,
  base = '/openings',
}: {
  base?: string
  data: SalesCallData
  audioUrl: (callId: string) => string | null
  initialCall?: string
}) {
  const { application, review, personas, exercise, row, averages = null } = data
  const tabs = callTabs(review)
  const [chosen, setChosen] = useState<string | undefined>(initialCall)
  const tab = tabs.find((item) => item.id === chosen) ?? tabs.find((item) => item.id === defaultCallTab(tabs))
  const [playingAt, setPlayingAt] = useState<number | null>(null)
  const player = useRef<AudioPlayerHandle>(null)
  const candidateName = firstName(application.candidate.name)
  const { opening } = application
  const inExercise = exercise !== null && (chosen === EXERCISE_TAB || !tab)
  const applicationPath = `${base}/${opening.id}/applications/${application.id}`
  const choices = [
    ...tabs.map((item) => ({ id: item.id, label: item.label })),
    ...(exercise ? [{ id: EXERCISE_TAB, label: text.exercise.tab }] : []),
  ]
  const switcher =
    choices.length > 1 ? (
      <FilterTabs
        label={text.callsLabel}
        tabs={choices}
        value={inExercise ? EXERCISE_TAB : (tab?.id ?? '')}
        onChange={(id) => {
          setChosen(id)
          setPlayingAt(null)
        }}
      />
    ) : null

  return (
    <>
      <header className="e-top">
        <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to={`${base}/${opening.id}`}>
            {opening.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <Link className="rc-crumb-link" to={applicationPath}>
            {application.candidate.name}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{text.title}</span>
        </nav>
        <ExampleDataTag />
        {row ? (
          <ButtonLink to={applicationPath} size="sm" className="rc-call-decide">
            {text.decide}
          </ButtonLink>
        ) : null}
      </header>
      <h1 className="e-visually-hidden">
        {text.title} · {application.candidate.name}
      </h1>
      {row || switcher ? (
        <div className="rc-call-head">
          {row ? <ResultFigures row={row} review={review} /> : null}
          {switcher}
        </div>
      ) : null}
      {inExercise ? (
        <div className="e-body rc-call">
          <CallExercise exercise={exercise} />
        </div>
      ) : tab ? (
        <div className="e-body rc-call">
          <div className="rc-call-main">
            <h2 className="rc-call-title">{tabs.length > 1 ? tab.title : `${tab.label} · ${tab.title}`}</h2>
            {text.status[tab.call.status] ? (
              <p className="rc-call-status" role="status">
                {tab.call.status === 'failed' ? <PhoneSlash aria-hidden="true" /> : null}
                {text.status[tab.call.status]}
              </p>
            ) : null}
            {tab.call.conversationId ? (
              <AudioPlayer
                key={tab.id}
                ref={player}
                src={audioUrl(tab.call.id)}
                label={interpolate(text.recording, { step: tab.step })}
                duration={tab.call.durationSeconds ?? 0}
                onTimeChange={setPlayingAt}
              />
            ) : null}
            <Transcript
              call={tab.call}
              candidateName={candidateName}
              personaName={personas[tab.call.scenarioId] ?? text.contact}
              playingAt={playingAt}
              onSeek={(seconds) => {
                setPlayingAt(seconds)
                player.current?.seek(seconds)
              }}
            />
          </div>
          <Grade call={tab.call} coaching={tab.call.coaching} title={tab.title} averages={averages} />
        </div>
      ) : (
        <div className="e-body">
          <EmptyState icon={PhoneSlash} title={text.empty.title} text={text.empty.text} />
        </div>
      )}
    </>
  )
}

export function personaNames(scenarios: readonly Scenario[]): Record<string, string> {
  return Object.fromEntries(scenarios.map((scenario) => [scenario.id, scenario.personaName]))
}

function Blocked({ kind, back }: { kind: 'notFound' | 'forbidden'; back: string }) {
  return (
    <div className="e-body">
      <EmptyState
        icon={kind === 'forbidden' ? LockKey : MagnifyingGlass}
        title={text[kind].title}
        text={text[kind].text}
        action={<ButtonLink to={back}>{text.backToApplication}</ButtonLink>}
      />
    </div>
  )
}

export function SalesCallPage({ mine = false }: { mine?: boolean }) {
  const base = mine ? '/me/openings' : '/openings'
  const { openingId = '', applicationId = '', trialId = '' } = useParams()
  const { pathname } = useLocation()
  const { client } = useRecruiting()
  const load = useCallback(async (): Promise<SalesCallData> => {
    const [application, review, scenarios, exercise, board, averages] = await Promise.all([
      client.getApplication(applicationId, mine ? 'team' : 'all'),
      client.getTrialCalls(trialId),
      client.listScenarios().catch(() => []),
      client.getTrialExercise(trialId).catch(() => null),
      client.getCallBoard().catch(() => []),
      client.getTeamAverages().catch(() => null),
    ])
    return {
      application,
      review,
      personas: personaNames(scenarios),
      exercise,
      row: board.find((entry) => entry.trialId === trialId) ?? null,
      averages,
    }
  }, [client, applicationId, trialId, mine])
  const { state, reload } = useLoader(load)
  const name = state.status === 'ready' ? state.data.application.candidate.name : null

  useEffect(() => {
    document.title = pageTitle(name ? `${text.title} · ${name}` : text.title)
  }, [name])

  if (state.status === 'loading') return <ReviewLoading />
  if (state.status === 'error') {
    const back = `${base}/${openingId}/applications/${applicationId}`
    if (isMissing(state))
      return (
        <OutsideTeam follows={(viewer) => mine && followsHiring(viewer)} to={pathname.replace(/^\/me/, '')}>
          <Blocked kind="notFound" back={back} />
        </OutsideTeam>
      )
    if (state.error instanceof ApiError && state.error.status === 403)
      return <Blocked kind="forbidden" back={back} />
    return <LoadError onRetry={reload} />
  }
  return (
    <SalesCallView
      base={base}
      data={state.data}
      audioUrl={(callId) => client.callAudioUrl(trialId, callId)}
    />
  )
}
