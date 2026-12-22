import { CaretRight, Check, Code, LockKey, MagnifyingGlass, WarningCircle, X } from '@phosphor-icons/react'
import { Fragment, useCallback, useEffect, useId, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { isMissing, OutsideTeam } from '../../app/team-scope.js'
import { interpolate, plural } from '../../i18n/format.js'
import { followsHiring } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import type { RecruitingClient } from './api/client.js'
import type {
  Application,
  CodingAttempt,
  CodingCheckResult,
  CodingDecisionResult,
  CodingEvaluation,
  CodingPrepReport,
  CodingReviews,
} from './api/schemas.js'
import { BroughtSetupButton } from './brought-setup.js'
import {
  attemptTabs,
  type DiffFile,
  defaultAttemptTab,
  formatDollars,
  minutesBetween,
  parseDiff,
  usedMinutes,
} from './coding.js'
import { DefenseSection } from './coding-defense.js'
import { codingInvitePath } from './coding-nav.js'
import { challengeGroups, plannedTotal, trialScore } from './coding-plan.js'
import { RecordingSection, RemarksSection } from './coding-recording.js'
import { MinuteSection, ParallelSection, PrepSection } from './coding-report.js'
import { CodingReviewForm, canReview, OtherReviews } from './coding-review.js'
import { formatCriterionScore, formatScore } from './format.js'
import { InlineCode } from './inline-code.js'
import { isOpenAttempt, liveRoomPath } from './live.js'
import { agentLabel, agentNames } from './live-agents.js'
import { TurnList } from './live-requests.js'
import { messages } from './messages.js'
import { trapsFound } from './parallel.js'
import { ExampleDataTag, LoadError, ReviewLoading, useRecruiting } from './recruiting-context.js'
import { groupTurns } from './turns.js'
import { useLoader } from './use-loader.js'

const text = messages.coding

export type CodingData = {
  application: Application
  attempts: CodingAttempt[]
  prep?: CodingPrepReport | null
}

function Stat({ label, value, of }: { label: string; value: string; of?: string }) {
  return (
    <div className="rc-coding-stat">
      <dt>{label}</dt>
      <dd className="e-num">
        <b>{value}</b>
        {of ? (
          <>
            {' '}
            <span className="rc-coding-stat-of">{of}</span>
          </>
        ) : null}
      </dd>
    </div>
  )
}

function Stats({ attempt, asked, now }: { attempt: CodingAttempt; asked: number; now: Date }) {
  const found = trapsFound(attempt)
  const checks = attempt.checks ?? []
  const passed = checks.reduce((sum, check) => sum + (check.tests?.passed ?? Number(check.passed)), 0)
  const total = checks.reduce((sum, check) => sum + (check.tests?.total ?? 1), 0)
  return (
    <dl className="rc-coding-stats">
      <Stat
        label={text.stats.time}
        value={String(usedMinutes(attempt, now))}
        of={interpolate(text.stats.timeOf, { total: minutesBetween(attempt.startedAt, attempt.deadlineAt) })}
      />
      <Stat
        label={text.stats.ai}
        value={formatDollars(attempt.spentUsd)}
        of={interpolate(text.stats.aiOf, { budget: formatDollars(attempt.budgetUsd) })}
      />
      <Stat
        label={text.stats.checks}
        value={checks.length > 0 ? String(passed) : '—'}
        of={checks.length > 0 ? interpolate(text.stats.checksOf, { total }) : undefined}
      />
      <Stat label={plural(asked, text.stats.requests)} value={String(asked)} />
      {found === null ? null : (
        <Stat
          label={text.stats.traps}
          value={String(found)}
          of={interpolate(text.stats.trapsOf, { total: attempt.traps.length })}
        />
      )}
    </dl>
  )
}

const longSegment = 28

export function PathSegments({ path }: { path: string }) {
  const segments = path.split('/')
  return segments.map((segment, index) => (
    <Fragment key={segments.slice(0, index + 1).join('/')}>
      <span className={segment.length > longSegment ? 'rc-path-part long' : 'rc-path-part'}>
        {segment}
        {index < segments.length - 1 ? '/' : ''}
      </span>
      {index < segments.length - 1 ? <wbr /> : null}
    </Fragment>
  ))
}

export function DiffFileView({ file }: { file: DiffFile }) {
  const [open, setOpen] = useState(true)
  const bodyId = useId()
  return (
    <li className="rc-diff-file">
      <div className="rc-diff-head">
        <code className="rc-diff-path">
          <PathSegments path={file.path} />
        </code>
        <span className="rc-diff-facts">
          {file.change === 'added' ? <Chip outlined>{text.newFile}</Chip> : null}
          {file.change === 'removed' ? <Chip outlined>{text.removedFile}</Chip> : null}
          <span className="rc-diff-count e-num">
            {interpolate(text.lines, { added: file.added, removed: file.removed })}
          </span>
        </span>
        <Button
          size="sm"
          variant="quiet"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={interpolate(open ? text.hideFile : text.showFile, { path: file.path })}
          onClick={() => setOpen(!open)}
        >
          <CaretRight className={open ? 'rc-diff-caret on' : 'rc-diff-caret'} aria-hidden="true" />
        </Button>
      </div>
      {open ? (
        <pre id={bodyId} className="rc-diff-body">
          {file.lines.map((line) => (
            <span key={line.id} className={`rc-diff-line ${line.kind}`}>
              <span className="rc-diff-mark" aria-hidden="true">
                {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
              </span>
              {line.kind === 'add' ? <span className="e-visually-hidden">+ </span> : null}
              {line.kind === 'del' ? <span className="e-visually-hidden">− </span> : null}
              {line.text || ' '}
              {'\n'}
            </span>
          ))}
        </pre>
      ) : null}
    </li>
  )
}

function Changes({ attempt }: { attempt: CodingAttempt }) {
  const titleId = useId()
  const files = parseDiff(attempt.diff)
  return (
    <section className="rc-coding-section" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label">
        {text.changes}
      </h3>
      {attempt.diff === null ? (
        <p className="e-muted">{isOpenAttempt(attempt) ? messages.live.changesInRoom : text.noDiff}</p>
      ) : files.length === 0 ? (
        <p className="e-muted">{text.noChanges}</p>
      ) : (
        <ul className="rc-diff">
          {files.map((file) => (
            <DiffFileView key={file.path} file={file} />
          ))}
        </ul>
      )}
    </section>
  )
}

function Requests({ attempt, turns, internal }: { attempt: CodingAttempt } & ReturnType<typeof groupTurns>) {
  const titleId = useId()
  const names = agentNames(attempt.agents)
  return (
    <section className="rc-coding-section" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label">
        {text.requests}
      </h3>
      {attempt.aiCalls.length === 0 ? (
        <p className="e-muted">{text.noRequests}</p>
      ) : (
        <TurnList
          turns={turns}
          internal={internal}
          startedAt={attempt.startedAt}
          tag={(key) => (attempt.agents.length ? agentLabel(names, key) : null)}
        />
      )}
    </section>
  )
}

function CheckItem({ check }: { check: CodingCheckResult }) {
  const [open, setOpen] = useState(false)
  const outputId = useId()
  return (
    <li className={check.passed ? 'rc-coding-check-item' : 'rc-coding-check-item missed'}>
      <div className="rc-coding-check">
        {check.passed ? (
          <Check className="rc-coding-check-icon" aria-hidden="true" />
        ) : (
          <X className="rc-coding-check-icon" aria-hidden="true" />
        )}
        <span>
          <span className="e-visually-hidden">{check.passed ? text.checkPassed : text.checkFailed}: </span>
          {check.name}
        </span>
        <Button
          size="sm"
          variant="quiet"
          aria-expanded={open}
          aria-controls={outputId}
          onClick={() => setOpen(!open)}
        >
          {open ? text.hideOutput : text.showOutput}
        </Button>
      </div>
      {open ? (
        <pre id={outputId} className="rc-coding-output">
          {check.output.trim() || text.noOutput}
        </pre>
      ) : null}
    </li>
  )
}

function SideList({ title, items }: { title: string; items: readonly string[] }) {
  const titleId = useId()
  if (items.length === 0) return null
  return (
    <section className="rc-call-notes" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label">
        {title}
      </h3>
      <ul>
        {items.map((item) => (
          <li key={item}>
            <InlineCode text={item} />
          </li>
        ))}
      </ul>
    </section>
  )
}

export type ReviewAccess = {
  client: Pick<
    RecruitingClient,
    'reviewCodingAttempt' | 'decideCodingAttempt' | 'getCodingRecording' | 'generateCodingDefense'
  >
  viewerId: string
}

function Grade({
  attempt,
  evaluation,
  review,
}: {
  attempt: CodingAttempt
  evaluation: CodingEvaluation | null
  review?: ReviewAccess
}) {
  const criteriaId = useId()
  const checksId = useId()
  const checks = attempt.checks ?? []
  return (
    <aside
      className="rc-call-side"
      aria-label={review && canReview(attempt) ? text.evaluationWithTeam : text.evaluation}
    >
      <p className="rc-call-score">
        {attempt.score === null ? (
          <span className="rc-call-noscore">{text.noScore}</span>
        ) : (
          <>
            <b className="e-num">{formatScore(attempt.score)}</b> <span>{text.scoreOf}</span>
          </>
        )}
      </p>
      {evaluation ? (
        <>
          <p className="rc-coding-split e-num">
            <span className="rc-coding-split-part">
              {text.aiScore} {formatScore(evaluation.aiScore)}
            </span>{' '}
            <span className="rc-coding-split-part">
              · {text.checksScore} {formatScore(evaluation.checksScore)}
            </span>
            {attempt.reviewerScore === null ? null : (
              <>
                {' '}
                <span className="rc-coding-split-part">
                  · {text.teamScore} {formatScore(attempt.reviewerScore)}
                </span>
              </>
            )}
          </p>
          <p className="rc-coding-summary">
            <InlineCode text={evaluation.summary} />
          </p>
        </>
      ) : null}
      {checks.length > 0 ? (
        <section aria-labelledby={checksId}>
          <h3 id={checksId} className="rc-brief-label">
            {text.checks}
          </h3>
          <ul className="rc-coding-checks">
            {checks.map((check) => (
              <CheckItem key={check.name} check={check} />
            ))}
          </ul>
        </section>
      ) : null}
      {review && canReview(attempt) ? null : evaluation && evaluation.criteria.length > 0 ? (
        <section aria-labelledby={criteriaId}>
          <h3 id={criteriaId} className="rc-brief-label">
            {text.criteria}
          </h3>
          <dl className="rc-call-scorecard">
            {evaluation.criteria.map((item) => (
              <div key={item.label} className="rc-call-criterion">
                <dt>{item.label}</dt>
                <dd className="e-num">{formatCriterionScore(item.score)}</dd>
                {item.comment ? (
                  <dd className="rc-call-why">
                    <InlineCode text={item.comment} />
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      {evaluation ? (
        <>
          <SideList title={text.strengths} items={evaluation.strengths} />
          <SideList title={text.concerns} items={evaluation.concerns} />
        </>
      ) : null}
      {review && canReview(attempt) ? (
        <OtherReviews
          reviews={attempt.reviews.filter((item) => item.reviewerId !== review.viewerId)}
          total={attempt.traps.length}
        />
      ) : null}
    </aside>
  )
}

export function CodingAttemptsView({
  data,
  now,
  initialAttempt,
  review,
  base = '/openings',
}: {
  base?: string
  data: CodingData
  now: Date
  initialAttempt?: string
  review?: ReviewAccess
}) {
  const { application } = data
  const [attempts, setAttempts] = useState(data.attempts)
  const patch = (attemptId: string, change: Partial<CodingAttempt>) =>
    setAttempts((current) =>
      current.map((attempt) => (attempt.id === attemptId ? { ...attempt, ...change } : attempt)),
    )
  const allTabs = attemptTabs(attempts)
  const [chosen, setChosen] = useState<string | undefined>(initialAttempt)
  const tabAll =
    allTabs.find((item) => item.id === chosen) ??
    allTabs.find((item) => item.id === defaultAttemptTab(allTabs))
  const groups = challengeGroups(attempts)
  const total = plannedTotal(attempts, application.codingTrial?.plan ?? null)
  const summary = total > 1 ? trialScore(attempts, total) : null
  const group = groups.find((item) => item.position === tabAll?.attempt.position)
  const tabs = total > 1 && group ? attemptTabs(group.attempts) : allTabs
  const tab = tabs.find((item) => item.id === tabAll?.id)
  const { turns, internal } = groupTurns(tab?.attempt.aiCalls ?? [])
  const pickGroup = (key: string) => {
    const next = groups.find((item) => groupKey(item.position) === key)
    if (next) setChosen(defaultAttemptTab(attemptTabs(next.attempts)))
  }
  const { opening } = application

  return (
    <>
      <header className="e-top">
        <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to={`${base}/${opening.id}`}>
            {opening.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <Link className="rc-crumb-link" to={`${base}/${opening.id}/applications/${application.id}`}>
            {application.candidate.name}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{text.title}</span>
        </nav>
        <ExampleDataTag />
      </header>
      <h1 className="e-visually-hidden">
        {text.title} · {application.candidate.name}
      </h1>
      {tab ? (
        <div className="e-body rc-call">
          <div className="rc-call-main">
            {summary ? (
              <TrialScore
                score={summary.score}
                done={summary.done}
                total={total}
                partial={
                  application.codingTrial?.status === 'invited' ||
                  attempts.some((item) => isOpenAttempt(item))
                }
              />
            ) : null}
            {total > 1 && groups.length > 1 ? (
              <FilterTabs
                label={text.challengesLabel}
                tabs={groups.map((item) => ({
                  id: groupKey(item.position),
                  label: interpolate(text.challengeTab, {
                    number: item.position + 1,
                    title: item.title ?? text.untitled,
                  }),
                }))}
                value={groupKey(group?.position ?? 0)}
                onChange={pickGroup}
              />
            ) : null}
            {tabs.length > 1 ? (
              <FilterTabs
                label={text.tabsLabel}
                tabs={tabs.map((item) => ({ id: item.id, label: item.label }))}
                value={tab.id}
                onChange={setChosen}
              />
            ) : null}
            <h2 className="rc-call-title">{tab.attempt.challengeTitle ?? text.untitled}</h2>
            {text.status[tab.attempt.status] ? (
              <p className="rc-call-status" role="status">
                {tab.attempt.status === 'failed' ? <WarningCircle aria-hidden="true" /> : null}
                {text.status[tab.attempt.status]}
                {isOpenAttempt(tab.attempt) ? (
                  <ButtonLink size="sm" to={liveRoomPath(tab.attempt.id)}>
                    {messages.live.openRoom}
                  </ButtonLink>
                ) : null}
              </p>
            ) : null}
            <Stats attempt={tab.attempt} asked={turns.length} now={now} />
            <PrepSection prep={data.prep ?? null} />
            {tab.attempt.status === 'failed' ? null : (
              <>
                <MinuteSection attempt={tab.attempt} turns={turns} now={now} />
                <ParallelSection attempt={tab.attempt} turns={turns} now={now} />
              </>
            )}
            {review ? (
              <div className="rc-plan-foot">
                <BroughtSetupButton
                  key={`setup-${tab.attempt.id}`}
                  installed={tab.attempt.setup}
                  sessionId={tab.attempt.id}
                  client={review.client}
                />
                {application.codingTrial ? (
                  <ButtonLink size="sm" to={`${codingInvitePath}?repeat=${application.codingTrial.id}`}>
                    {messages.codingInvite.repeat}
                  </ButtonLink>
                ) : null}
              </div>
            ) : null}
            {review && tab.attempt.hasRecording ? (
              <RecordingSection
                key={`recording-${tab.attempt.id}`}
                attempt={tab.attempt}
                client={review.client}
              />
            ) : (
              <RemarksSection remarks={tab.attempt.remarks} />
            )}
            <Changes attempt={tab.attempt} />
            <Requests attempt={tab.attempt} turns={turns} internal={internal} />
            {review && canReview(tab.attempt) ? (
              <DefenseSection
                key={`defense-${tab.attempt.id}`}
                attempt={tab.attempt}
                client={review.client}
                now={now}
                onDefense={(defense) => patch(tab.attempt.id, { defense })}
              />
            ) : null}
            {review && canReview(tab.attempt) ? (
              <CodingReviewForm
                key={tab.attempt.id}
                attempt={tab.attempt}
                candidateName={application.candidate.name}
                viewerId={review.viewerId}
                client={review.client}
                onReviewed={(reviews: CodingReviews) => patch(tab.attempt.id, reviews)}
                onDecided={(result: CodingDecisionResult) => patch(tab.attempt.id, result)}
              />
            ) : null}
          </div>
          <Grade attempt={tab.attempt} evaluation={tab.attempt.evaluation} review={review} />
        </div>
      ) : (
        <div className="e-body">
          <EmptyState icon={Code} title={text.empty.title} text={text.empty.text} />
        </div>
      )}
    </>
  )
}

const groupKey = (position: number) => `challenge-${position}`

function TrialScore({
  score,
  done,
  total,
  partial,
}: {
  score: number
  done: number
  total: number
  partial: boolean
}) {
  return (
    <p className="rc-trial-score">
      <span className="rc-trial-score-label">{partial ? text.trialScorePartial : text.trialScore}</span>
      <strong className="e-num">{formatScore(score)}</strong>
      <HelpTip label={text.trialScoreHelp} text={text.trialScoreRule} side="below" />
      <span className="rc-trial-score-of">{interpolate(text.trialScoreOf, { done, total })}</span>
    </p>
  )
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

export function CodingPage({ mine = false }: { mine?: boolean }) {
  const base = mine ? '/me/openings' : '/openings'
  const { openingId = '', applicationId = '', trialId = '' } = useParams()
  const { pathname } = useLocation()
  const { client } = useRecruiting()
  const session = useSession()
  const load = useCallback(async (): Promise<CodingData> => {
    const [application, { attempts, prep }] = await Promise.all([
      client.getApplication(applicationId, mine ? 'team' : 'all'),
      client.getCodingTrial(trialId),
    ])
    return { application, attempts, prep }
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
    <CodingAttemptsView
      base={base}
      data={state.data}
      now={new Date()}
      review={{ client, viewerId: session.person.id }}
    />
  )
}
