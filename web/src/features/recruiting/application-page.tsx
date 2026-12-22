import type { Icon } from '@phosphor-icons/react'
import {
  CaretRight,
  Check,
  CheckCircle,
  Circle,
  Code,
  Exam,
  FilePdf,
  LinkedinLogo,
  MagnifyingGlass,
  PhoneCall,
  Question,
  UsersThree,
  VideoCamera,
  Warning,
  X,
  XCircle,
} from '@phosphor-icons/react'
import { type SyntheticEvent, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { isMissing, OutsideTeam } from '../../app/team-scope.js'
import { interpolate, plural } from '../../i18n/format.js'
import { followsHiring } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { Textarea } from '../../ui/input.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { sectionPath } from '../policies/view.js'
import { ApplicationReferralNote } from '../referrals/application-referral.js'
import { interviewRecordingPath, type RecruitingClient } from './api/client.js'
import type {
  Application,
  ContactDecision,
  ConversationHold,
  Interview,
  LiveAttempt,
  TimelineItem,
  TranscriptLine,
} from './api/schemas.js'
import { codingAttemptsPath } from './coding.js'
import { CodingPlanSection, type PlanClient } from './coding-plan.js'
import { ContactOfferNotice } from './contact-offer.js'
import {
  ConversationPanel,
  conversationChannel,
  type ReplyActions,
  replyActionsFor,
  type Talk,
  whoTalks,
} from './conversation-panel.js'
import {
  formatClock,
  formatCriterionScore,
  formatDay,
  formatDuration,
  formatRelativeTime,
  formatScore,
} from './format.js'
import { InsiderBadge, InsiderJourney, MarkInsider, useInsider } from './insider.js'
import { StageDecisionCard, Timeline } from './journey.js'
import { liveByTrial, liveRoomPath } from './live.js'
import { messages } from './messages.js'
import { suggestionDot } from './my-openings-page.js'
import { firstName } from './opening-page.js'
import {
  AgentMark,
  type CrumbBone,
  ExampleDataTag,
  LoadError,
  LoadingTop,
  useRecruiting,
} from './recruiting-context.js'
import { trialCallsPath } from './sales-call.js'
import { useLoader } from './use-loader.js'

const text = messages.application

type Step = Application['steps'][number]
type Evidence = Application['evidence']
type Call = Evidence['calls'][number]
type CodingTrial = NonNullable<Evidence['coding']>[number]

export type EvidenceTab = 'calls' | 'coding' | 'assessment' | 'group' | 'interviews'
export type Outcome = 'approved' | 'rejected'
export type Confirming = 'approve' | 'reject' | null

const stepIcons: Record<Step['status'], Icon> = {
  done: CheckCircle,
  current: Circle,
  pending: Circle,
  failed: XCircle,
}

export function evidenceTabs(evidence: Evidence): EvidenceTab[] {
  const tabs: EvidenceTab[] = []
  if (evidence.calls.length > 0) tabs.push('calls')
  if ((evidence.coding ?? []).length > 0) tabs.push('coding')
  if (evidence.assessment) tabs.push('assessment')
  if (evidence.groupSession) tabs.push('group')
  if ((evidence.interviews ?? []).length > 0) tabs.push('interviews')
  return tabs
}

function StepItem({ step }: { step: Step }) {
  const StepIcon = stepIcons[step.status]
  return (
    <li
      className={`rc-progress-item ${step.status}`}
      aria-current={step.status === 'current' ? 'step' : undefined}
    >
      <span className="rc-progress-name">
        <StepIcon
          className="rc-progress-icon"
          weight={step.status === 'done' ? 'fill' : 'regular'}
          aria-hidden="true"
        />
        {step.name}
        <span className="e-visually-hidden">, {text.stepStatus[step.status]}</span>
      </span>
      <span className="rc-progress-result">
        {step.result ? <b>{step.result}</b> : null}
        {step.detail ? <small>{step.result ? ` · ${step.detail}` : step.detail}</small> : null}
      </span>
    </li>
  )
}

export function ApplicationActions({
  name,
  allowed,
  busy,
  confirming,
  outcome,
  onConfirming,
  onApprove,
  onReject,
}: {
  name: string
  allowed: Application['allowedActions']
  busy: boolean
  confirming: Confirming
  outcome: Outcome | null
  onConfirming: (next: Confirming) => void
  onApprove: () => void
  onReject: () => void
}) {
  if (outcome) {
    return (
      <p className="rc-outcome" role="status">
        {text.outcome[outcome]}
      </p>
    )
  }
  if (confirming) {
    return (
      <fieldset className="rc-confirm">
        <legend className="rc-confirm-text">
          {interpolate(confirming === 'approve' ? text.confirmApprove : text.confirmReject, {
            name: firstName(name),
          })}
        </legend>
        <Button variant="primary" disabled={busy} onClick={confirming === 'approve' ? onApprove : onReject}>
          {text.confirm}
        </Button>
        <Button disabled={busy} onClick={() => onConfirming(null)}>
          {text.cancel}
        </Button>
      </fieldset>
    )
  }
  if (allowed.length === 0) return null
  return (
    <div className="rc-actions">
      {allowed.includes('reject_with_feedback') ? (
        <Button onClick={() => onConfirming('reject')}>{text.reject}</Button>
      ) : null}
      {allowed.includes('approve_for_offer') ? (
        <Button variant="primary" onClick={() => onConfirming('approve')}>
          {text.approve}
        </Button>
      ) : null}
    </div>
  )
}

type Closure = NonNullable<Application['closure']>

const leaveMs = 300
const undoWindowMs = 5000

function closureCause(closure: Closure): string | null {
  if (closure.cause === 'profile') return text.closure.cause.profile
  if (closure.cause === 'score' && closure.score !== null && closure.minScore !== null) {
    return interpolate(text.closure.cause.score, {
      score: formatScore(closure.score),
      min: formatScore(closure.minScore),
    })
  }
  return null
}

export function closureTitle(closure: Closure, name: string): string {
  const date = formatDay(closure.at)
  if (closure.status === 'hired') return `${interpolate(text.closure.hired, { name, date })}.`
  if (closure.status === 'withdrawn') return `${interpolate(text.closure.withdrawn, { name, date })}.`
  const by = closure.byAgent ? text.closure.byAgent : text.closure.byPerson
  const head = closure.stage
    ? interpolate(by.atStage, { stage: closure.stage, date })
    : interpolate(by.plain, { date })
  const cause = closureCause(closure)
  return cause ? `${head}: ${cause}.` : `${head}.`
}

export function closureFeedback(closure: Closure): string | null {
  if (closure.status !== 'rejected' || !closure.feedback) return null
  if (closure.feedback === 'sent') {
    return closure.feedbackAt
      ? interpolate(text.closure.feedbackSent, { date: formatDay(closure.feedbackAt) })
      : text.closure.feedbackSentUndated
  }
  return closure.undoId ? text.closure.feedbackPendingUndo : text.closure.feedbackPending
}

const closureDot: Record<Closure['status'], Status> = { rejected: 'risk', hired: 'ok', withdrawn: 'idle' }

export function flushOnLeave(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  flush: () => void,
) {
  target.addEventListener('pagehide', flush)
  return () => {
    target.removeEventListener('pagehide', flush)
    flush()
  }
}

export function firstAgentMessageAfter(application: Application, after: Date): Date | null {
  const sent = application.evidence.messages
    .filter((message) => message.from === 'agent' && new Date(message.at).getTime() >= after.getTime() - 1000)
    .map((message) => new Date(message.at))
    .sort((a, b) => a.getTime() - b.getTime())
  return sent[0] ?? null
}

export function Reopened({
  at,
  onUndo,
  busy = false,
  fresh = true,
  messageAt = null,
  aiWrites = false,
}: {
  at: Date
  onUndo?: () => void
  busy?: boolean
  fresh?: boolean
  messageAt?: Date | null
  aiWrites?: boolean
}) {
  return (
    <p className={fresh ? 'rc-reopened e-fresh' : 'rc-reopened'} role="status">
      {messageAt
        ? interpolate(text.closure.reopenedWithMessage, { time: formatClock(messageAt) })
        : interpolate(text.closure.reopened, { time: formatClock(at) })}
      {onUndo ? (
        <Button variant="quiet" size="sm" onClick={onUndo}>
          {text.closure.undo}
        </Button>
      ) : null}
      {busy ? (
        <span className={aiWrites ? 'rc-reopened-busy is-ai' : 'rc-reopened-busy'}>
          {aiWrites ? <AiMark state="working" /> : null}
          {text.closure.reopening}
        </span>
      ) : null}
    </p>
  )
}

export function ClosureNotice({
  closure,
  name,
  onBringBack,
  onReopened,
}: {
  closure: Closure
  name: string
  onBringBack?: (undoId: string) => Promise<void>
  onReopened?: (at: Date) => void
}) {
  const titleId = useId()
  const [phase, setPhase] = useState<'idle' | 'leaving' | 'waiting' | 'busy' | 'failed'>('idle')
  const [at, setAt] = useState<Date | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<(() => void) | null>(null)
  const feedback = closureFeedback(closure)
  const { undoId } = closure
  useEffect(
    () =>
      flushOnLeave(window, () => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = null
        pending.current?.()
      }),
    [],
  )
  const bringBack = () => {
    if (!undoId || !onBringBack) return
    const clicked = new Date()
    const run = () => {
      pending.current = null
      timer.current = null
      setPhase('busy')
      onBringBack(undoId).then(
        () => onReopened?.(clicked),
        () => setPhase('failed'),
      )
    }
    pending.current = run
    setAt(clicked)
    setPhase('leaving')
    timer.current = setTimeout(() => {
      setPhase('waiting')
      timer.current = setTimeout(run, undoWindowMs)
    }, leaveMs)
  }
  const undo = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    pending.current = null
    setPhase('idle')
  }
  if (at && (phase === 'waiting' || phase === 'busy')) {
    return (
      <Reopened
        at={at}
        onUndo={phase === 'waiting' ? undo : undefined}
        busy={phase === 'busy'}
        aiWrites={closure.aiWritesOnReopen}
      />
    )
  }
  return (
    <section
      className={`rc-closure ${closure.status}${phase === 'leaving' ? ' leaving' : ''}`}
      aria-labelledby={titleId}
    >
      <div className="rc-closure-text">
        <h2 id={titleId} className="rc-closure-title">
          <StatusDot status={closureDot[closure.status]} />
          {closure.byAgent ? <AgentMark /> : null}
          {closureTitle(closure, name)}
        </h2>
        {closure.cause === 'stated' && closure.reason ? (
          <p className="rc-closure-reason">{closure.reason}</p>
        ) : null}
        {feedback ? <p className="rc-closure-feedback">{feedback}</p> : null}
        {phase === 'failed' ? (
          <p className="rc-error" role="alert">
            {messages.actionFailed}
          </p>
        ) : null}
      </div>
      {undoId && onBringBack ? (
        <Button disabled={phase === 'leaving'} onClick={bringBack}>
          {text.closure.bringBack}
        </Button>
      ) : null}
    </section>
  )
}

type TeamQuestion = Application['teamQuestions'][number]

function TeamQuestionItem({
  question,
  onAnswer,
  onAnswered,
}: {
  question: TeamQuestion
  onAnswer: (questionId: string, answer: string) => Promise<void>
  onAnswered: () => void
}) {
  const inputId = useId()
  const problemId = useId()
  const draft = question.draft
  const [value, setValue] = useState(draft?.answer ?? '')
  const [state, setState] = useState<'idle' | 'short' | 'sending' | 'failed'>('idle')
  const approving = draft !== null && value.trim() === draft.answer
  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    const answer = value.trim()
    if (state === 'sending') return
    if (answer.length < 2) {
      setState('short')
      return
    }
    setState('sending')
    onAnswer(question.id, answer).then(onAnswered, () => setState('failed'))
  }
  const problem =
    state === 'failed' ? messages.actionFailed : state === 'short' ? text.teamQuestions.empty : null
  const field = (
    <Textarea
      id={inputId}
      className={draft ? 'e-ai-wash' : undefined}
      value={value}
      rows={2}
      maxLength={1000}
      placeholder={text.teamQuestions.placeholder}
      aria-invalid={state === 'short'}
      aria-describedby={problem ? problemId : undefined}
      onChange={(event) => {
        setValue(event.target.value)
        if (state === 'short') setState('idle')
      }}
    />
  )
  return (
    <li className="rc-team-question">
      <form className="rc-team-question-form" onSubmit={submit}>
        <label htmlFor={inputId} className="rc-team-question-text">
          {question.question}
        </label>
        {draft ? (
          <div
            className={
              approving ? 'rc-team-question-draft e-ai-draft' : 'rc-team-question-draft e-ai-draft is-owned'
            }
          >
            <p className="rc-team-question-source">
              <AgentMark />
              <span>{text.teamQuestions.draftFrom}</span>
              {draft.sources.map((source, index) => (
                <span key={`${source.policyId}:${source.section}`}>
                  {index > 0 ? '; ' : null}
                  <Link to={sectionPath(source.policyId, source.section)}>
                    {source.title} · {source.section}
                  </Link>
                </span>
              ))}
            </p>
            {draft.gap ? (
              <p className="rc-team-question-gap">
                {interpolate(text.teamQuestions.draftGap, { gap: draft.gap })}
              </p>
            ) : null}
            {field}
          </div>
        ) : (
          field
        )}
        {problem ? (
          <p id={problemId} className="rc-team-question-problem" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="rc-team-question-foot">
          <Button type="submit" variant="primary" size="sm" disabled={state === 'sending'}>
            {state === 'sending'
              ? text.teamQuestions.sending
              : approving
                ? text.teamQuestions.approve
                : text.teamQuestions.send}
          </Button>
        </div>
      </form>
    </li>
  )
}

export function TeamQuestions({
  questions,
  name,
  onAnswer,
  onAnswered,
  answeredAt = null,
}: {
  questions: readonly TeamQuestion[]
  name: string
  onAnswer?: (questionId: string, answer: string) => Promise<void>
  onAnswered?: (at: Date) => Promise<void> | void
  answeredAt?: Date | null
}) {
  const titleId = useId()
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const open = questions.filter((question) => question.answer === null)
  if (!onAnswer) return null
  if (open.length === 0) {
    return answeredAt ? (
      <p className="rc-reopened e-fresh" role="status">
        {interpolate(text.teamQuestions.answered, { time: formatClock(answeredAt), name })}
      </p>
    ) : null
  }
  const answered = () => {
    const finish = async () => {
      try {
        await onAnswered?.(new Date())
      } finally {
        setLeaving(false)
      }
    }
    if (open.length > 1) {
      void finish()
      return
    }
    setLeaving(true)
    timer.current = setTimeout(() => void finish(), 300)
  }
  return (
    <section
      className={leaving ? 'rc-team-questions leaving' : 'rc-team-questions'}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className="rc-team-questions-title">
        <StatusDot status="warn" />
        {interpolate(plural(open.length, text.teamQuestions.title), { name })}
      </h2>
      <p className="rc-team-questions-hint">{interpolate(text.teamQuestions.hint, { name })}</p>
      <ol className="rc-team-question-list">
        {open.map((question) => (
          <TeamQuestionItem key={question.id} question={question} onAnswer={onAnswer} onAnswered={answered} />
        ))}
      </ol>
    </section>
  )
}

function Brief({ brief, closed }: { brief: NonNullable<Application['brief']>; closed: boolean }) {
  const titleId = useId()
  const questionsId = useId()
  return (
    <section className="rc-brief" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-brief-context">
        <AgentMark />
        {brief.context}
      </h2>
      <p className="rc-brief-headline">{brief.headline}</p>
      {brief.interview ? (
        <p className="rc-brief-interview">
          <AgentMark />
          <span>
            <strong>{interpolate(text.interviews.fromStage, { stage: brief.interview.stage })}</strong>{' '}
            {brief.interview.summary}
          </span>
        </p>
      ) : null}
      {brief.facts.length > 0 ? (
        <dl className="rc-facts">
          {brief.facts.map((fact) => (
            <div key={fact.label} className="rc-fact">
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {brief.questions.length > 0 && !closed ? (
        <>
          <h3 id={questionsId} className="rc-brief-label">
            {text.questions}
          </h3>
          <ol className="rc-questions" aria-labelledby={questionsId}>
            {brief.questions.map((question) => (
              <li key={question.text} className="rc-question">
                <span>{question.text}</span>
                {question.why ? <small>{question.why}</small> : null}
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </section>
  )
}

export function sameOriginPath(url: string | null): string | null {
  return url?.startsWith('/') && !url.startsWith('//') ? url : null
}

function ApplicationForm({ form }: { form: Application['form'] }) {
  const titleId = useId()
  const linkedin = httpsOnly(form.linkedinUrl)
  const resume = sameOriginPath(form.resumeUrl)
  const facts = [
    ...(form.heardFrom
      ? [{ question: text.form.heardFrom, answer: text.form.heardFromOptions[form.heardFrom] }]
      : []),
    ...(form.referredBy ? [{ question: text.form.referredBy, answer: form.referredBy }] : []),
    ...form.answers,
  ]
  if (!linkedin && !resume && facts.length === 0) return null
  return (
    <section className="rc-brief" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-brief-label">
        {text.form.title}
      </h2>
      {linkedin || resume ? (
        <div className="rc-form-links">
          {resume ? (
            <a className="e-btn e-btn-default" href={resume} target="_blank" rel="noopener">
              <FilePdf aria-hidden="true" />
              {text.form.resume}
            </a>
          ) : null}
          {linkedin ? (
            <a className="e-btn e-btn-default" href={linkedin} target="_blank" rel="noopener noreferrer">
              <LinkedinLogo aria-hidden="true" />
              {text.form.linkedin}
            </a>
          ) : null}
        </div>
      ) : null}
      {facts.length > 0 ? (
        <dl className="rc-form-answers">
          {facts.map((item) => (
            <div key={item.question} className="rc-form-answer">
              <dt>{item.question}</dt>
              <dd>{item.answer}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}

function Score({ value }: { value: number | null }) {
  if (value === null) return null
  return (
    <span className="rc-card-score">
      <span className="e-visually-hidden">{text.score} </span>
      {formatScore(value)}
    </span>
  )
}

export function httpsOnly(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

function ChecksAndCriteria({ checks, criteria }: { checks: Call['checks']; criteria: Call['criteria'] }) {
  return (
    <>
      {checks.length > 0 ? (
        <ul className="rc-checks">
          {checks.map((check) => (
            <li key={check.text} className={check.passed ? 'rc-check' : 'rc-check missed'}>
              {check.passed ? (
                <Check className="rc-check-icon" aria-hidden="true" />
              ) : (
                <X className="rc-check-icon" aria-hidden="true" />
              )}
              <span className="e-visually-hidden">
                {check.passed ? text.check.passed : text.check.missed}:{' '}
              </span>
              {check.text}
            </li>
          ))}
        </ul>
      ) : null}
      {criteria.length > 0 ? (
        <dl className="rc-criteria">
          {criteria.map((criterion) => (
            <div key={criterion.label} className="rc-criterion">
              <dt>{criterion.label}</dt>
              <dd className="e-num">{formatCriterionScore(criterion.score)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  )
}

function CodingCard({ trial, href, live }: { trial: CodingTrial; href: string; live?: LiveAttempt }) {
  return (
    <article className="rc-card">
      <h3 className="rc-card-head">
        <Code aria-hidden="true" />
        <span className="rc-card-title">{trial.name}</span>
        {live ? (
          <Link
            className="rc-live-badge"
            to={liveRoomPath(live.id)}
            aria-label={interpolate(messages.live.watchFor, { name: live.candidateName })}
          >
            <StatusDot status="ok" />
            {messages.live.badge}
          </Link>
        ) : (
          <Score value={trial.score} />
        )}
      </h3>
      <p className="rc-card-meta">
        <Link
          className="rc-recording"
          to={href}
          aria-label={interpolate(messages.coding.openFor, { name: trial.name })}
        >
          {messages.coding.open}
        </Link>
        {live ? null : <span className="e-num">{formatDuration(trial.durationSeconds)}</span>}
      </p>
      <ChecksAndCriteria checks={trial.checks} criteria={trial.criteria} />
    </article>
  )
}

function CallCard({ call, href }: { call: Call; href: string }) {
  const recording = httpsOnly(call.recordingUrl)
  return (
    <article className="rc-card">
      <h3 className="rc-card-head">
        <PhoneCall aria-hidden="true" />
        <span className="rc-card-title">{call.scenario}</span>
        <Score value={call.score} />
      </h3>
      <p className="rc-card-meta">
        {recording ? (
          <a
            className="rc-recording"
            href={recording}
            target="_blank"
            rel="noreferrer"
            aria-label={interpolate(text.recording, { scenario: call.scenario })}
          >
            {text.listen}
          </a>
        ) : (
          <Link
            className="rc-recording"
            to={href}
            aria-label={interpolate(messages.salesCall.openFor, { scenario: call.scenario })}
          >
            {messages.salesCall.open}
          </Link>
        )}
        <span className="e-num">{formatDuration(call.durationSeconds)}</span>
      </p>
      <ChecksAndCriteria checks={call.checks} criteria={call.criteria} />
    </article>
  )
}

function AssessmentCard({
  assessment,
  candidateName,
}: {
  assessment: NonNullable<Evidence['assessment']>
  candidateName: string
}) {
  return (
    <article className="rc-card">
      <h3 className="rc-card-head">
        <Exam aria-hidden="true" />
        <span className="rc-card-title">{assessment.name}</span>
        <Score value={assessment.score} />
      </h3>
      {assessment.durationMinutes ? (
        <p className="rc-card-meta">{plural(assessment.durationMinutes, text.durationMinutes)}</p>
      ) : null}
      <h4 className="rc-brief-label">{text.answer}</h4>
      <p className="rc-answer">{assessment.answer}</p>
      {assessment.conversation.length > 0 ? (
        <>
          <h4 className="rc-brief-label">{text.conversation}</h4>
          <ol className="rc-chat">
            {assessment.conversation.map((turn) => (
              <li
                key={`${turn.role}:${turn.text}`}
                className={turn.role === 'ai' ? 'rc-bubble ours' : 'rc-bubble'}
              >
                <span className="rc-bubble-meta">
                  {turn.role === 'ai' ? text.ai : firstName(candidateName)}
                </span>
                {turn.text}
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </article>
  )
}

function GroupCard({ session }: { session: NonNullable<Evidence['groupSession']> }) {
  return (
    <article className="rc-card">
      <h3 className="rc-card-head">
        <UsersThree aria-hidden="true" />
        <span className="rc-card-title">{text.evidenceTabs.group}</span>
      </h3>
      <p className="rc-actor">
        <Avatar name={session.by.name} personId={session.by.id} size="sm" />
        {interpolate(text.group[session.outcome], { name: firstName(session.by.name) })}
      </p>
      {session.notes ? <p className="rc-answer">{session.notes}</p> : null}
    </article>
  )
}

export function clock(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(hours > 0 ? 2 : 1, '0')
  const rest = String(seconds % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`
}

export function interviewStatus(interview: Interview): string {
  const status = text.interviews.status
  if (interview.recording === 'failed') return interview.failure ?? status.failed
  if (interview.recording !== 'done') return status[interview.recording]
  if (!interview.summary && interview.signals.length === 0) return status.silent
  return plural(Math.round((interview.durationSeconds ?? 0) / 60), text.interviews.recorded)
}

const signalIcons: Record<Interview['signals'][number]['kind'], Icon> = {
  strength: CheckCircle,
  concern: Warning,
  to_check: Question,
}

const verdictStatus: Record<Interview['criteria'][number]['evidence'], Status> = {
  shown: 'ok',
  not_shown: 'risk',
  unclear: 'warn',
}

type TranscriptState = TranscriptLine[] | 'loading' | 'failed' | null

type Focus = { seconds: number; at: number }

function Moment({ seconds, onSeek }: { seconds: number | null; onSeek: ((seconds: number) => void) | null }) {
  if (seconds === null) return null
  const time = clock(seconds)
  if (!onSeek) return <span className="rc-moment">{time}</span>
  return (
    <button
      type="button"
      className="rc-moment rc-moment-seek"
      onClick={() => onSeek(seconds)}
      aria-label={interpolate(text.interviews.seek, { time })}
    >
      {time}
    </button>
  )
}

export function lineAt(lines: readonly TranscriptLine[], seconds: number): number {
  let found = 0
  lines.forEach((line, index) => {
    if (line.atSeconds <= seconds) found = index
  })
  return found
}

function Transcript({
  open,
  lines,
  focus,
  onToggle,
  onSeek,
}: {
  open: boolean
  lines: TranscriptState
  focus: Focus | null
  onToggle: (open: boolean) => void
  onSeek: ((seconds: number) => void) | null
}) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const box = list.current
    if (!focus || !box || !Array.isArray(lines) || lines.length === 0) return
    const row = box.children[lineAt(lines, focus.seconds)]
    if (!(row instanceof HTMLElement)) return
    box.scrollTop = row.offsetTop - box.offsetTop - 8
    row.classList.remove('e-flash')
    void row.offsetWidth
    row.classList.add('e-flash')
    const clear = () => row.classList.remove('e-flash')
    row.addEventListener('animationend', clear, { once: true })
    return () => row.removeEventListener('animationend', clear)
  }, [focus, lines])
  return (
    <details
      className="rc-interview-transcript"
      open={open}
      onToggle={(event: SyntheticEvent<HTMLDetailsElement>) => onToggle(event.currentTarget.open)}
    >
      <summary className="rc-interview-transcript-toggle">
        <CaretRight className="rc-interview-caret" aria-hidden="true" />
        {text.interviews.transcript}
      </summary>
      {lines === 'loading' || lines === null ? (
        <p className="e-muted">{text.interviews.transcriptLoading}</p>
      ) : null}
      {lines === 'failed' ? <p className="e-muted">{text.interviews.transcriptFailed}</p> : null}
      {Array.isArray(lines) ? (
        <ol ref={list} className="rc-interview-transcript-lines">
          {lines.map((line) => (
            <li key={`${line.atSeconds}:${line.speaker}:${line.text.slice(0, 24)}`}>
              <Moment seconds={line.atSeconds} onSeek={onSeek} />
              <p>
                <b className="rc-interview-speaker">{line.speaker}</b> {line.text}
              </p>
            </li>
          ))}
        </ol>
      ) : null}
    </details>
  )
}

function InterviewCard({ interview, now }: { interview: Interview; now: Date }) {
  const { client } = useRecruiting()
  const video = useRef<HTMLVideoElement>(null)
  const requested = useRef(false)
  const signalsId = useId()
  const criteriaId = useId()
  const [lines, setLines] = useState<TranscriptState>(null)
  const [open, setOpen] = useState(false)
  const [focus, setFocus] = useState<Focus | null>(null)
  const load = () => {
    if (requested.current) return
    requested.current = true
    setLines('loading')
    client.getInterviewTranscript(interview.id).then(setLines, () => {
      requested.current = false
      setLines('failed')
    })
  }
  const toggle = (next: boolean) => {
    setOpen(next)
    if (next) load()
  }
  const play = (seconds: number) => {
    const player = video.current
    if (!player) return
    player.currentTime = seconds
    player.play().catch(() => undefined)
  }
  const seek = interview.video ? play : null
  const jump =
    interview.video || interview.transcript
      ? (seconds: number) => {
          if (interview.video) {
            play(seconds)
            video.current?.scrollIntoView({ block: 'nearest' })
          }
          if (interview.transcript) {
            toggle(true)
            setFocus({ seconds, at: Date.now() })
          }
        }
      : null
  const opens = interview.video || interview.transcript
  return (
    <article className="rc-card" id={`interview-${interview.id}`} tabIndex={-1}>
      <h3 className="rc-card-head">
        <VideoCamera aria-hidden="true" />
        <span className="rc-card-title">{interview.stage}</span>
      </h3>
      <p className="rc-card-meta">
        <span>
          <time dateTime={interview.startsAt}>{formatRelativeTime(interview.startsAt, now)}</time>
          {interview.interviewers.length > 0
            ? ` · ${interpolate(text.interviews.with, { names: interview.interviewers.join(', ') })}`
            : null}
        </span>
        <span>{interviewStatus(interview)}</span>
      </p>
      {interview.summary ? (
        <p className="rc-interview-summary">
          <AgentMark />
          {interview.summary}
        </p>
      ) : null}
      {interview.signals.length > 0 ? (
        <>
          <h4 id={signalsId} className="rc-brief-label">
            {text.interviews.signals}
          </h4>
          <ul className="rc-signals" aria-labelledby={signalsId}>
            {interview.signals.map((signal) => {
              const SignalIcon = signalIcons[signal.kind]
              return (
                <li key={`${signal.kind}:${signal.text}`} className={`rc-signal ${signal.kind}`}>
                  <SignalIcon className="rc-signal-icon" aria-hidden="true" />
                  <span className="e-visually-hidden">{text.interviews.signalKinds[signal.kind]}: </span>
                  <span className="rc-signal-text">{signal.text}</span>
                  <Moment seconds={signal.atSeconds} onSeek={jump} />
                </li>
              )
            })}
          </ul>
        </>
      ) : null}
      {interview.criteria.length > 0 ? (
        <>
          <h4 id={criteriaId} className="rc-brief-label">
            {text.interviews.criteria}
          </h4>
          <dl className="rc-criteria" aria-labelledby={criteriaId}>
            {interview.criteria.map((row) => (
              <div key={row.criterion} className="rc-interview-criterion">
                <dt>{row.criterion}</dt>
                <dd>
                  <span className="rc-verdict">
                    <StatusDot status={verdictStatus[row.evidence]} />
                    {text.interviews.evidence[row.evidence]}
                  </span>
                  {row.note ? <span className="rc-verdict-note">{row.note}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      {interview.verdict ? (
        <p className="rc-interview-verdict">
          <StatusDot status={suggestionDot[interview.verdict.suggestion]} />
          <span>
            <b>{messages.interviewVerdict[interview.verdict.suggestion]}</b>
            {interview.verdict.reason ? ` ${interview.verdict.reason}` : null}
          </span>
        </p>
      ) : null}
      {interview.video ? (
        // biome-ignore lint/a11y/useMediaCaption: the transcript below the player is the text of this recording
        <video
          ref={video}
          className="rc-video"
          controls
          preload="metadata"
          src={interviewRecordingPath(interview.id)}
          aria-label={interpolate(text.interviews.video, { stage: interview.stage })}
        />
      ) : null}
      {interview.transcript ? (
        <Transcript open={open} lines={lines} focus={focus} onToggle={toggle} onSeek={seek} />
      ) : null}
      {!opens && interview.recording === 'done' ? (
        <p className="rc-card-note">{text.interviews.restricted}</p>
      ) : null}
    </article>
  )
}

const noLive: ReadonlyMap<string, LiveAttempt> = new Map()

export function useLiveTrials(watch: boolean): ReadonlyMap<string, LiveAttempt> {
  const { client } = useRecruiting()
  const [live, setLive] = useState<ReadonlyMap<string, LiveAttempt>>(noLive)
  useEffect(() => {
    if (!watch) return
    let alive = true
    client.listLiveAttempts().then(
      (attempts) => alive && setLive(liveByTrial(attempts)),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [client, watch])
  return live
}

function EvidencePanel({
  application,
  now,
  initialTab,
  live,
  request,
  base,
}: {
  base: string
  application: Application
  now: Date
  initialTab?: EvidenceTab
  live: ReadonlyMap<string, LiveAttempt>
  request?: { tab: EvidenceTab; at: number } | null
}) {
  const titleId = useId()
  const { evidence } = application
  const tabs = evidenceTabs(evidence)
  const [chosen, setChosen] = useState<EvidenceTab | undefined>(initialTab)
  useEffect(() => {
    if (request) setChosen(request.tab)
  }, [request])
  const tab = chosen && tabs.includes(chosen) ? chosen : tabs[0]
  const panel = useRef<HTMLElement>(null)
  const [clipped, setClipped] = useState(false)
  useEffect(() => {
    const strip = panel.current?.querySelector<HTMLElement>('.e-tabs')
    if (!strip) return
    const active = strip.querySelector<HTMLElement>('button.on')
    if (active && active.offsetLeft + active.offsetWidth > strip.clientWidth) {
      strip.scrollLeft = active.offsetLeft + active.offsetWidth - strip.clientWidth + 16
    }
    const measure = () => setClipped(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1)
    measure()
    strip.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(strip)
    return () => {
      strip.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [])
  return (
    <section
      ref={panel}
      id="rc-evidence"
      className={clipped ? 'rc-evidence is-clipped' : 'rc-evidence'}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className="e-visually-hidden">
        {text.evidenceLabel}
      </h2>
      {tab ? (
        <>
          {tabs.length > 1 ? (
            <FilterTabs
              label={text.evidenceLabel}
              tabs={tabs.map((id) => ({ id, label: text.evidenceTabs[id] }))}
              value={tab}
              onChange={setChosen}
            />
          ) : null}
          {tab === 'interviews'
            ? (evidence.interviews ?? []).map((interview) => (
                <InterviewCard key={interview.id} interview={interview} now={now} />
              ))
            : null}
          {tab === 'calls'
            ? evidence.calls.map((call) => (
                <CallCard
                  key={call.id}
                  call={call}
                  href={trialCallsPath(application.opening.id, application.id, call.id, base)}
                />
              ))
            : null}
          {tab === 'coding'
            ? (evidence.coding ?? []).map((trial) => (
                <CodingCard
                  key={trial.id}
                  trial={trial}
                  live={live.get(trial.id)}
                  href={codingAttemptsPath(application.opening.id, application.id, trial.id, base)}
                />
              ))
            : null}
          {tab === 'assessment' && evidence.assessment ? (
            <AssessmentCard assessment={evidence.assessment} candidateName={application.candidate.name} />
          ) : null}
          {tab === 'group' && evidence.groupSession ? <GroupCard session={evidence.groupSession} /> : null}
        </>
      ) : (
        <p className="e-muted">{text.evidenceEmpty}</p>
      )}
    </section>
  )
}

export type ConversationControls = {
  talk: Talk
  canHold: boolean
  busy?: boolean
  failed?: boolean
  onTakeOver: () => void
  onHandBack: () => void
  onWrite: (text: string) => Promise<string | null>
  replyActions?: ReplyActions
  note?: string | null
}

export function ApplicationView({
  application,
  now,
  busy = false,
  failed = false,
  outcome = null,
  initialEvidence,
  conversation,
  live = noLive,
  planClient,
  onApprove,
  onReject,
  onAsk,
  onBringBack,
  onSettleContact,
  onAnswerTeamQuestion,
  onTeamQuestionAnswered,
  mine = false,
  stage = { busy: false, failed: false },
  onDecideStage,
  onInsiderMarked,
}: {
  onInsiderMarked?: () => void
  mine?: boolean
  stage?: { busy: boolean; failed: boolean }
  onDecideStage?: (optionId: 'advance' | 'reject') => void
  live?: ReadonlyMap<string, LiveAttempt>
  planClient?: PlanClient
  application: Application
  now: Date
  busy?: boolean
  failed?: boolean
  outcome?: Outcome | null
  initialEvidence?: EvidenceTab
  conversation: ConversationControls
  onApprove: () => void
  onReject: () => void
  onAsk: (text: string) => Promise<void>
  onBringBack?: (undoId: string) => Promise<void>
  onSettleContact?: (decision: ContactDecision) => Promise<void>
  onAnswerTeamQuestion?: (questionId: string, answer: string) => Promise<void>
  onTeamQuestionAnswered?: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState<Confirming>(null)
  const [reopened, setReopened] = useState<Date | null>(null)
  const [answered, setAnswered] = useState<Date | null>(null)
  const [request, setRequest] = useState<{ tab: EvidenceTab; at: number } | null>(null)
  const { candidate, opening } = application
  const insider = useInsider(application.id)
  const meta = [opening.title, candidate.headline, candidate.city].filter(Boolean).join(' · ')
  const openingsPath = mine ? '/me/openings' : '/openings'
  const reveal = (elementId: string) => {
    window.setTimeout(() => {
      const element = document.getElementById(elementId)
      element?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      element?.focus({ preventScroll: true })
    }, 0)
  }
  const openRecord = (target: NonNullable<TimelineItem['target']>) => {
    const at = Date.now()
    if (target.tab === 'interview') {
      setRequest({ tab: 'interviews', at })
      reveal(target.id ? `interview-${target.id}` : 'rc-evidence')
    } else if (target.tab === 'assessment') {
      setRequest({ tab: 'assessment', at })
      reveal('rc-evidence')
    } else if (target.tab === 'trial') {
      const call = application.evidence.calls.some((item) => item.id === target.id)
      setRequest({ tab: call ? 'calls' : 'coding', at })
      reveal('rc-evidence')
    } else if (target.tab === 'messages') reveal('rc-conversation')
    else if (target.tab === 'screening') reveal('rc-brief')
    else reveal('rc-form')
  }

  return (
    <>
      <header className="e-top">
        <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to={openingsPath}>
            {mine ? messages.mine.crumb : messages.openings.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <Link className="rc-crumb-link" to={`${openingsPath}/${opening.id}`}>
            {opening.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{candidate.name}</span>
        </nav>
        <ExampleDataTag />
      </header>
      <div className="rc-hero rc-hero-person">
        <Avatar name={candidate.name} size="lg" />
        <div className="rc-hero-main">
          <h1 className={insider.insider ? 'e-h1 rc-insider-name' : 'e-h1'}>
            {candidate.name}
            <InsiderBadge insider={insider.insider} />
          </h1>
          <p className="rc-hero-meta">{meta}</p>
        </div>
        <ApplicationActions
          name={candidate.name}
          allowed={application.allowedActions}
          busy={busy}
          confirming={confirming}
          outcome={outcome}
          onConfirming={setConfirming}
          onApprove={onApprove}
          onReject={onReject}
        />
      </div>
      {failed ? (
        <p className="rc-error rc-error-bar" role="alert">
          {messages.actionFailed}
        </p>
      ) : null}
      <ol className="rc-progress" aria-label={text.stepsLabel}>
        {application.steps.map((step) => (
          <StepItem key={step.stageId} step={step} />
        ))}
      </ol>
      <div className="e-body rc-application">
        <div className="rc-application-main">
          {application.stageDecision && onDecideStage ? (
            <StageDecisionCard
              stage={application.stageDecision}
              busy={stage.busy}
              failed={stage.failed}
              onDecide={onDecideStage}
            />
          ) : null}
          {application.closure ? (
            <ClosureNotice
              closure={application.closure}
              name={firstName(candidate.name)}
              onBringBack={onBringBack}
              onReopened={setReopened}
            />
          ) : reopened ? (
            <Reopened at={reopened} messageAt={firstAgentMessageAfter(application, reopened)} />
          ) : null}
          {application.contactOffer && onSettleContact ? (
            <ContactOfferNotice
              offer={application.contactOffer}
              name={firstName(candidate.name)}
              onSettle={onSettleContact}
            />
          ) : null}
          {insider.people && insider.insider ? <InsiderJourney insider={insider.insider} /> : null}
          <TeamQuestions
            questions={application.teamQuestions}
            name={firstName(candidate.name)}
            onAnswer={onAnswerTeamQuestion}
            answeredAt={answered}
            onAnswered={async (at) => {
              setAnswered(at)
              await onTeamQuestionAnswered?.()
            }}
          />
          <div id="rc-conversation" className="rc-anchor" tabIndex={-1}>
            <ConversationPanel
              candidateName={candidate.name}
              talk={conversation.talk}
              canHold={conversation.canHold}
              channel={conversationChannel(application.evidence.messages)}
              history={application.evidence.messages}
              closed={application.closure !== null}
              now={now}
              busy={conversation.busy ?? false}
              failed={conversation.failed ?? false}
              onTakeOver={conversation.onTakeOver}
              onHandBack={conversation.onHandBack}
              onWrite={conversation.onWrite}
              onAsk={onAsk}
              reply={application.waitingReply}
              replyActions={conversation.replyActions}
              note={conversation.note}
            />
          </div>
          <div id="rc-brief" className="rc-anchor" tabIndex={-1}>
            {application.brief ? (
              <Brief brief={application.brief} closed={application.closure !== null} />
            ) : (
              <p className="e-muted">{text.briefEmpty}</p>
            )}
          </div>
          <div id="rc-form" className="rc-anchor" tabIndex={-1}>
            <ApplicationForm form={application.form} />
          </div>
          {planClient && application.codingTrial ? (
            <CodingPlanSection
              key={application.codingTrial.id}
              applicationId={application.id}
              trial={application.codingTrial}
              client={planClient}
            />
          ) : null}
          {insider.people && insider.ready && !insider.insider && !application.closure ? (
            <MarkInsider
              applicationId={application.id}
              onMarked={(marked) => {
                insider.setMarked(marked)
                onInsiderMarked?.()
              }}
            />
          ) : null}
        </div>
        <div className="rc-application-side">
          <EvidencePanel
            key={initialEvidence ?? 'first'}
            application={application}
            base={openingsPath}
            now={now}
            initialTab={initialEvidence}
            live={live}
            request={request}
          />
          <ApplicationReferralNote applicationId={application.id} />
          <Timeline items={application.timeline ?? []} now={now} onOpen={openRecord} />
        </div>
      </div>
    </>
  )
}

const applicationCrumbs: readonly CrumbBone[] = [
  { key: 'openings', width: 40 },
  { key: 'opening', width: 76 },
  { key: 'candidate', width: 92 },
]
const stepBones = ['first', 'second', 'third', 'fourth', 'fifth'] as const
const factBones = ['first', 'second', 'third'] as const
const questionBones = ['first', 'second', 'third'] as const
const evidenceBones = ['first', 'second'] as const

export function ApplicationLoading() {
  return (
    <>
      <LoadingTop crumbs={applicationCrumbs} />
      <div className="rc-hero rc-hero-person" aria-hidden="true">
        <i className="sk-bone sk-round rc-bone-avatar" />
        <div className="rc-hero-main">
          <i className="sk-bone rc-bone-name-lg" />
          <i className="sk-bone rc-bone-hero-meta" />
        </div>
        <span className="rc-actions">
          <i className="sk-bone rc-bone-button" />
          <i className="sk-bone rc-bone-button" />
        </span>
      </div>
      <ol className="rc-progress" aria-hidden="true">
        {stepBones.map((step) => (
          <li key={step} className="rc-progress-item">
            <i className="sk-bone rc-bone-step-name" />
            <i className="sk-bone rc-bone-step-result" />
          </li>
        ))}
      </ol>
      <div className="e-body rc-application" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <div className="rc-application-main" aria-hidden="true">
          <div className="rc-talk">
            <span className="rc-talk-head">
              <i className="sk-bone sk-round" />
              <span className="rc-talk-text">
                <i className="sk-bone rc-bone-talk-title" />
                <i className="sk-bone rc-bone-talk-hint" />
              </span>
            </span>
            <i className="sk-bone rc-bone-ask" />
          </div>
          <i className="sk-bone rc-bone-context" />
          <i className="sk-bone rc-bone-headline" />
          <span className="rc-facts">
            {factBones.map((fact) => (
              <span key={fact} className="rc-fact">
                <i className="sk-bone rc-bone-fact-label" />
                <i className="sk-bone rc-bone-fact-value" />
              </span>
            ))}
          </span>
          <span className="rc-questions">
            {questionBones.map((question) => (
              <span key={question} className="rc-bone-question">
                <i className="sk-bone rc-bone-question-text" />
                <i className="sk-bone rc-bone-question-note" />
              </span>
            ))}
          </span>
        </div>
        <div className="rc-evidence" aria-hidden="true">
          <i className="sk-bone rc-bone-tabs" />
          {evidenceBones.map((card) => (
            <span key={card} className="rc-bone-card">
              <i className="sk-bone rc-bone-card-title" />
              <i className="sk-bone rc-bone-card-line" />
              <i className="sk-bone rc-bone-card-line" />
            </span>
          ))}
        </div>
      </div>
    </>
  )
}

function NotFoundApplication({ openingId, base }: { openingId: string; base: string }) {
  return (
    <div className="e-body">
      <EmptyState
        icon={MagnifyingGlass}
        title={text.notFound.title}
        text={text.notFound.text}
        action={
          <ButtonLink to={openingId ? `${base}/${openingId}` : base}>
            {messages.opening.backToOpenings}
          </ButtonLink>
        }
      />
    </div>
  )
}

type Loaded = { application: Application; hold: ConversationHold }

export function writeFailure(error: unknown, channel: Message['channel'] | null, name: string): string {
  if (error instanceof ApiError && error.status === 409 && channel !== 'email') {
    return interpolate(text.talk.windowClosed, { name })
  }
  return messages.actionFailed
}

export function ApplicationPage({ mine = false }: { mine?: boolean }) {
  const { openingId = '', applicationId = '' } = useParams()
  const { client } = useRecruiting()
  const session = useSession()
  const load = useCallback(async (): Promise<Loaded> => {
    const [application, hold] = await Promise.all([
      client.getApplication(applicationId, mine ? 'team' : 'all'),
      client.getConversationHold(openingId, applicationId),
    ])
    return { application, hold }
  }, [client, openingId, applicationId, mine])
  const { state, reload, replace } = useLoader(load)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [holding, setHolding] = useState(false)
  const [holdFailed, setHoldFailed] = useState(false)
  const [stage, setStage] = useState({ busy: false, failed: false })
  const [note, setNote] = useState<string | null>(null)
  const title = state.status === 'ready' ? state.data.application.candidate.name : messages.openings.title
  const hasCoding = state.status === 'ready' && (state.data.application.evidence.coding ?? []).length > 0
  const live = useLiveTrials(hasCoding && session.roles.includes('people_team'))

  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])

  if (state.status === 'loading') return <ApplicationLoading />
  if (state.status === 'error') {
    if (isMissing(state)) {
      return (
        <OutsideTeam
          follows={(viewer) => mine && followsHiring(viewer)}
          to={`/openings/${encodeURIComponent(openingId)}/applications/${encodeURIComponent(applicationId)}`}
        >
          <NotFoundApplication openingId={openingId} base={mine ? '/me/openings' : '/openings'} />
        </OutsideTeam>
      )
    }
    return <LoadError onRetry={reload} />
  }

  const { application, hold } = state.data
  const viewer = { id: session.person.id, name: session.person.name }
  const canHold = session.roles.includes('people_team') || session.roles.includes('admin')
  const act = (send: () => Promise<void>, result: Outcome) => {
    setBusy(true)
    setFailed(false)
    send()
      .then(() => client.getApplication(application.id))
      .then(
        (next) => {
          replace({ application: next, hold })
          setOutcome(result)
          setBusy(false)
        },
        () => {
          setFailed(true)
          setBusy(false)
        },
      )
  }
  const changeHold = (send: () => Promise<ConversationHold>) => {
    setHolding(true)
    setHoldFailed(false)
    setNote(null)
    send()
      .then(async (next) => ({ application: await client.getApplication(application.id), hold: next }))
      .then(
        (next) => {
          replace(next)
          setHolding(false)
        },
        () => {
          setHoldFailed(true)
          setHolding(false)
        },
      )
  }
  const replyActions = canHold
    ? replyActionsFor(
        {
          approve: (draftId, body) => client.approveReply(application.id, draftId, body),
          discard: (draftId) => client.discardReply(application.id, draftId),
        },
        (next) => {
          setNote(next)
          client.getApplication(application.id).then((fresh) => replace({ application: fresh, hold }), reload)
        },
      )
    : undefined
  const write = async (body: string): Promise<string | null> => {
    try {
      await client.writeToCandidate(application.id, body)
    } catch (error) {
      return writeFailure(
        error,
        conversationChannel(application.evidence.messages),
        firstName(application.candidate.name),
      )
    }
    Promise.all([
      client.getApplication(application.id),
      client.getConversationHold(openingId, application.id),
    ]).then(([next, nextHold]) => replace({ application: next, hold: nextHold }), reload)
    return null
  }

  const decideStage = (optionId: 'advance' | 'reject') => {
    const decision = application.stageDecision
    if (!decision) return
    setStage({ busy: true, failed: false })
    client
      .decide(decision.id, optionId)
      .then(() => client.getApplication(application.id))
      .then(
        (next) => {
          replace({ application: next, hold })
          setStage({ busy: false, failed: false })
        },
        () => setStage({ busy: false, failed: true }),
      )
  }

  return (
    <ApplicationView
      application={application}
      mine={mine}
      stage={stage}
      onDecideStage={decideStage}
      onInsiderMarked={() => {
        client.getApplication(application.id).then((next) => replace({ application: next, hold }), reload)
      }}
      live={live}
      planClient={session.roles.includes('people_team') ? client : undefined}
      now={new Date()}
      busy={busy}
      failed={failed}
      outcome={outcome}
      conversation={{
        talk: whoTalks(hold, viewer, application.evidence.messages),
        canHold,
        busy: holding,
        failed: holdFailed,
        onTakeOver: () => changeHold(() => client.takeOverConversation(application.id)),
        onHandBack: () => changeHold(() => client.handBackConversation(application.id)),
        onWrite: write,
        replyActions,
        note,
      }}
      onApprove={() => act(() => client.approveForOffer(application.id), 'approved')}
      onReject={() => act(() => client.rejectWithFeedback(application.id), 'rejected')}
      onAsk={(request) => client.askAboutApplication(application.id, request)}
      onBringBack={async (undoId) => {
        await client.undoActivity(undoId)
        const [next, nextHold] = await Promise.all([
          client.getApplication(application.id),
          client.getConversationHold(openingId, application.id),
        ])
        replace({ application: next, hold: nextHold })
      }}
      onSettleContact={async (decision) => {
        await client.settleContact(application.id, decision)
        replace({ application: await client.getApplication(application.id), hold })
      }}
      onAnswerTeamQuestion={
        session.roles.includes('people_team')
          ? async (questionId, answer) => {
              await client.answerTeamQuestion(application.id, questionId, answer)
            }
          : undefined
      }
      onTeamQuestionAnswered={async () => {
        const [next, nextHold] = await Promise.all([
          client.getApplication(application.id),
          client.getConversationHold(openingId, application.id),
        ])
        replace({ application: next, hold: nextHold })
      }}
    />
  )
}
