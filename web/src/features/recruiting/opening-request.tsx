import './opening-request.css'
import { CaretRight, Check, CheckCircle, PencilSimple, UsersThree } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useMaybeSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark, AiTag, AiWork, prefersReducedMotion, StreamText } from '../../ui/ai.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Composer } from '../../ui/composer.js'
import type { DraftListener, IntakeAnswer } from './api/client.js'
import {
  type IntakeQuestion,
  type OpeningDraft,
  openingRequestMaxLength,
  openingRequestMinLength,
  type RequestedOpening,
} from './api/schemas.js'
import { formatPay } from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'

const text = messages.openingRequest

export type RequestFailure = keyof typeof text.failed

export function failureOf(error: unknown): RequestFailure {
  if (error instanceof ApiError && error.status === 403) return 'forbidden'
  if (error instanceof ApiError && error.status === 503) return 'agent'
  return 'other'
}

export function openQuestions(opening: RequestedOpening): IntakeQuestion[] {
  if (opening.status !== 'intake') return []
  const answered = new Set(opening.answers.map((answer) => answer.questionId))
  return opening.questions.filter((question) => !answered.has(question.id))
}

export function answerOf(opening: RequestedOpening, questionId: string): string | null {
  return opening.answers.find((answer) => answer.questionId === questionId)?.answer ?? null
}

export function subtitleOf(opening: RequestedOpening): string {
  return [
    opening.teamName,
    plural(opening.headcount, text.draft.headcount),
    opening.hiringManager ? interpolate(text.draft.leader, { name: opening.hiringManager.name }) : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function leaderFromRequest(opening: RequestedOpening): boolean {
  return (
    opening.hiringManager !== null &&
    opening.requestedBy !== null &&
    opening.hiringManager.id !== opening.requestedBy.id
  )
}

export function workplaceOf(workplace: OpeningDraft['workplace']): string {
  const days =
    workplace.mode === 'hybrid' && workplace.onsiteDays !== null
      ? plural(workplace.onsiteDays, text.draft.onsiteDays)
      : null
  const place = [text.workplace[workplace.mode], workplace.city].filter(Boolean).join(' em ')
  return days ? `${place}, ${days}` : place
}

export function readSteps(opening: RequestedOpening): string[] {
  return [
    interpolate(text.steps.read, { title: opening.title }),
    opening.teamName ? interpolate(text.steps.team, { team: opening.teamName }) : null,
    plural(openQuestions(opening).length, text.steps.missing),
  ].filter((step): step is string => step !== null)
}

export function draftSteps(opening: RequestedOpening): string[] {
  const draft = opening.draft
  if (!draft) return []
  return [
    opening.answers.length > 0 ? text.steps.answers : null,
    draft.pay ? interpolate(text.steps.pay, { pay: formatPay(draft.pay) }) : text.steps.noPay,
    text.steps.summary,
    plural(opening.stages.length, text.steps.stages),
  ].filter((step): step is string => step !== null)
}

const draftLabels: [string, keyof OpeningDraft][] = [
  [text.draft.workplace, 'workplace'],
  [text.draft.contract, 'contract'],
  [text.draft.pay, 'pay'],
  [text.draft.role, 'title'],
  [text.draft.team, 'teamName'],
]

const outlineFields = ['workplace', 'contract', 'pay'] as const
type OutlineField = (typeof outlineFields)[number]

const outlineLabel: Record<OutlineField, string> = {
  workplace: text.draft.workplace,
  contract: text.draft.contract,
  pay: text.draft.pay,
}

const sameLabel = (left: string | null | undefined, right: string) =>
  (left ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase() ===
  right
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()

export function extraQuestions(
  opening: RequestedOpening,
  pieces: Partial<OpeningDraft> = {},
): IntakeQuestion[] {
  const draft: Partial<OpeningDraft> = opening.draft ?? pieces
  const covered = [
    ...outlineFields.map((field) => outlineLabel[field]),
    ...draftLabels.filter(([, field]) => draft[field] !== undefined).map(([label]) => label),
  ]
  return opening.questions.filter((question) => !covered.some((label) => sameLabel(question.field, label)))
}

export function questionFor(opening: RequestedOpening, label: string): IntakeQuestion | null {
  return opening.questions.find((candidate) => sameLabel(candidate.field, label)) ?? null
}

export function answeredFor(opening: RequestedOpening, label: string): boolean {
  const question = questionFor(opening, label)
  return question ? opening.answers.some((answer) => answer.questionId === question.id) : false
}

function outlineValue(draft: Partial<OpeningDraft>, field: OutlineField): string | null {
  if (field === 'workplace') return draft.workplace ? workplaceOf(draft.workplace) : null
  if (field === 'contract') {
    if (draft.contract === undefined) return null
    return draft.contract ? text.contract[draft.contract] : text.draft.notSet
  }
  if (draft.pay === undefined) return null
  return draft.pay ? formatPay(draft.pay) : text.draft.payOpen
}

type Work = {
  label: string
  doneLabel: string
  startedAt: number | null
  seconds: number | null
  steps: string[]
}

type Phase = 'compose' | 'reading' | 'asking' | 'answering' | 'drafting' | 'revealing' | 'ready'

export function Examples({ onPick }: { onPick: (example: string) => void }) {
  return (
    <div className="orq-examples">
      <p className="orq-examples-label">{text.examples.label}</p>
      <ul className="orq-examples-list">
        {text.examples.items.map((item) => (
          <li key={item}>
            <button type="button" className="orq-example" onClick={() => onPick(item)}>
              {item}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Missing({ asking }: { asking: boolean }) {
  return <span className={`orq-missing${asking ? ' is-asking' : ''}`}>{text.draft.missing}</span>
}

function Row({
  label,
  source,
  className,
  children,
}: {
  label: string
  source?: string | null
  className?: string
  children: ReactNode
}) {
  return (
    <div className={`orq-row${className ? ` ${className}` : ''}`}>
      <dt className="orq-key">
        {label}
        {source ? <span className="orq-source">{source}</span> : null}
      </dt>
      <dd className="orq-value">{children}</dd>
    </div>
  )
}

export function DraftOutline() {
  const labels = [text.draft.role, text.draft.team, text.draft.workplace, text.draft.pay, text.draft.stages]
  return (
    <section className="orq-draft orq-outline" aria-label={text.draft.label}>
      <p className="orq-outline-lead">
        <AiMark state="idle" />
        {text.empty}
      </p>
      <dl className="orq-rows">
        {labels.map((label) => (
          <Row key={label} label={label}>
            <i className="orq-dash" />
          </Row>
        ))}
      </dl>
    </section>
  )
}

export function DraftCard({
  opening,
  asking,
  preview,
  flashed,
  pieces = {},
  sent,
  approves = false,
  onAboutDone,
}: {
  opening: RequestedOpening | null
  asking: string | null
  preview: { questionId: string; value: string } | null
  flashed: string | null
  sent: boolean
  approves?: boolean
  onAboutDone?: () => void
}) {
  const draft: Partial<OpeningDraft> = opening?.draft ?? pieces
  const title = draft.title ?? opening?.title ?? null
  const teamName = draft.teamName !== undefined ? draft.teamName : (opening?.teamName ?? null)
  const known = opening !== null || draft.title !== undefined
  const sourceOf = (label: string) =>
    opening && answeredFor(opening, label) ? text.draft.yours : text.draft.suggested
  const questionRow = (question: IntakeQuestion, label: string) => {
    if (!opening) return null
    const answer = answerOf(opening, question.id)
    const showing = preview?.questionId === question.id ? preview.value : null
    const classes = [asking === question.id ? 'is-asking' : '', flashed === question.id ? 'e-flash' : '']
      .filter(Boolean)
      .join(' ')
    return (
      <Row
        key={question.id}
        label={label}
        source={answer ? text.draft.yours : null}
        className={classes || undefined}
      >
        {answer ? (
          <span className="e-enter">{answer}</span>
        ) : showing ? (
          <span className="orq-preview">{showing}</span>
        ) : (
          <Missing asking={asking === question.id} />
        )}
      </Row>
    )
  }
  const outlineRows = outlineFields.map((field) => {
    const label = outlineLabel[field]
    const value = outlineValue(draft, field)
    if (value !== null) {
      return (
        <Row key={field} label={label} source={sourceOf(label)}>
          <span key={value} className="e-enter">
            {value}
          </span>
        </Row>
      )
    }
    const question = opening ? questionFor(opening, label) : null
    if (question) return questionRow(question, label)
    return (
      <Row key={field} label={label}>
        <i className="orq-dash" />
      </Row>
    )
  })
  const complete = Boolean(opening?.draft)
  return (
    <article
      className={`orq-draft e-ai-draft${sent ? ' is-owned' : ''}`}
      aria-label={text.draft.label}
      aria-busy={opening ? undefined : true}
    >
      <header className="orq-draft-head e-ai-wash">
        <p className="orq-draft-tag">
          {sent ? <CheckCircle aria-hidden="true" /> : <AiMark state={complete ? 'asking' : 'working'} />}
          {sent
            ? approves
              ? text.draft.waitingYou
              : text.draft.sent
            : complete
              ? text.draft.complete
              : text.draft.label}
        </p>
        <h2 className="orq-draft-title">
          {title ? (
            <span key={title} className="e-enter">
              {title}
            </span>
          ) : (
            <i className="sk-bone orq-bone-title" />
          )}
        </h2>
        <p className="orq-draft-sub">
          {opening ? (
            <span className="e-enter">
              {subtitleOf(opening)}
              {leaderFromRequest(opening) ? (
                <span className="orq-draft-origin"> · {text.draft.fromRequest}</span>
              ) : null}
            </span>
          ) : (
            <i className="sk-bone orq-bone-sub" />
          )}
        </p>
      </header>
      <dl className="orq-rows">
        <Row label={text.draft.role} source={title ? text.draft.fromRequest : null}>
          {title ? (
            <span key={title} className="e-enter">
              {title}
            </span>
          ) : (
            <i className="sk-bone orq-bone" />
          )}
        </Row>
        <Row label={text.draft.team} source={teamName ? text.draft.fromRequest : null}>
          {!known ? (
            <i className="sk-bone orq-bone-short" />
          ) : teamName ? (
            <span key={teamName} className="e-enter">
              {teamName}
            </span>
          ) : (
            <Missing asking={false} />
          )}
        </Row>
        {outlineRows}
        {opening
          ? extraQuestions(opening, pieces).map((question) =>
              questionRow(question, question.field ?? question.question),
            )
          : null}
        <Row
          label={text.draft.stages}
          source={opening && opening.stages.length > 0 ? text.draft.fromProcess : null}
        >
          {opening && opening.stages.length > 0 ? (
            <span className="orq-stages e-enter">
              {opening.stages.map((stage) =>
                stage.owner === 'agent' ? (
                  <AiTag key={stage.key}>{interpolate(text.draft.aiStage, { name: stage.name })}</AiTag>
                ) : (
                  <span key={stage.key} className="e-chip">
                    {stage.name}
                  </span>
                ),
              )}
            </span>
          ) : (
            <i className="orq-dash" />
          )}
        </Row>
      </dl>
      {draft.summary ? (
        <section className="orq-about e-enter">
          <h3 className="orq-key">{text.draft.about}</h3>
          <p>
            <StreamText text={draft.summary} onDone={onAboutDone} />
          </p>
          <AiTag>
            <span className="orq-about-by">
              <AiMark />
              {text.draft.aboutBy}
            </span>
          </AiTag>
        </section>
      ) : null}
      <footer className="orq-draft-foot">
        <UsersThree aria-hidden="true" />
        {text.draft.approver}
      </footer>
    </article>
  )
}

export function QuestionCard({
  question,
  index,
  total,
  busy,
  onAnswer,
  onPreview,
}: {
  question: IntakeQuestion
  index: number
  total: number
  busy: boolean
  onAnswer: (answer: string) => void
  onPreview: (value: string | null) => void
}) {
  const [chosen, setChosen] = useState<number | null>(null)
  const [writing, setWriting] = useState(false)
  const [own, setOwn] = useState('')
  const headingId = useId()
  const otherId = useId()
  const suggested = question.suggestion?.option ?? null
  const choose = (option: string, position: number) => {
    if (busy || chosen !== null) return
    setChosen(position)
    onPreview(null)
    onAnswer(option)
  }
  const sendOwn = (event: FormEvent) => {
    event.preventDefault()
    if (busy || !own.trim()) return
    onAnswer(own.trim())
  }
  return (
    <section className="orq-question e-card e-rise" aria-labelledby={headingId}>
      <p className="orq-question-count">
        <AiMark />
        {interpolate(text.question.count, { index: String(index + 1), total: String(total) })}
      </p>
      <h3 id={headingId} className="orq-question-title">
        {question.question}
      </h3>
      <div className="orq-choices">
        {question.options.map((option, position) => (
          <button
            key={option}
            type="button"
            className={[
              'e-choice',
              'e-enter',
              position === suggested ? 'is-suggested' : '',
              chosen === position ? 'is-on' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ animationDelay: `${position * 60}ms` }}
            disabled={busy || (chosen !== null && chosen !== position)}
            aria-pressed={chosen === position}
            onMouseEnter={() => onPreview(option)}
            onMouseLeave={() => onPreview(null)}
            onFocus={() => onPreview(option)}
            onBlur={() => onPreview(null)}
            onClick={() => choose(option, position)}
          >
            <span>{option}</span>
            {position === suggested && question.suggestion ? (
              <>
                <span className="e-choice-why">{question.suggestion.reason}</span>
                <span className="e-choice-badge">{text.question.suggested}</span>
              </>
            ) : null}
          </button>
        ))}
      </div>
      {writing ? (
        <form className="orq-own" onSubmit={sendOwn}>
          <label htmlFor={otherId} className="e-visually-hidden">
            {text.question.otherLabel}
          </label>
          <input
            id={otherId}
            className="e-control e-control-md e-input"
            value={own}
            maxLength={1000}
            readOnly={busy}
            onChange={(event) => setOwn(event.target.value)}
          />
          <Button type="submit" size="sm" variant="primary" disabled={busy || !own.trim()}>
            {text.question.otherSend}
          </Button>
        </form>
      ) : null}
      <div className="orq-question-foot">
        {writing ? (
          <span />
        ) : (
          <Button
            size="sm"
            variant="quiet"
            disabled={busy || chosen !== null}
            onClick={() => setWriting(true)}
          >
            <PencilSimple aria-hidden="true" />
            {text.question.other}
          </Button>
        )}
        <Button
          size="sm"
          variant="quiet"
          disabled={busy || chosen !== null}
          onClick={() => onAnswer(text.question.skipAnswer)}
        >
          {text.question.skip}
        </Button>
      </div>
    </section>
  )
}

export function ReadyCard({
  opening,
  onAnother,
  approves = false,
  base = '/openings',
}: {
  opening: RequestedOpening
  onAnother: () => void
  approves?: boolean
  base?: string
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <section className="orq-ready e-card e-rise" aria-labelledby={headingId}>
      <h3 ref={heading} id={headingId} className="orq-ready-title" tabIndex={-1}>
        <span className="orq-ready-icon">
          <Check aria-hidden="true" />
        </span>
        {text.ready.title}
      </h3>
      <p>{approves ? text.ready.yourBody : text.ready.body}</p>
      <div className="orq-ready-actions">
        <ButtonLink to={`${base}/${opening.id}`} variant="primary">
          {approves ? text.ready.yourSee : text.ready.see}
        </ButtonLink>
        <Button variant="quiet" onClick={onAnother}>
          {text.ready.another}
        </Button>
      </div>
    </section>
  )
}

export function OpeningRequestPage({ back = '/openings' }: { back?: string }) {
  const { client } = useRecruiting()
  const session = useMaybeSession()
  const approves = session?.roles.some((role) => role === 'people_team' || role === 'admin') ?? false
  const [value, setValue] = useState('')
  const [phase, setPhase] = useState<Phase>('compose')
  const [opening, setOpening] = useState<RequestedOpening | null>(null)
  const [failure, setFailure] = useState<RequestFailure | null>(null)
  const [work, setWork] = useState<Work | null>(null)
  const [preview, setPreview] = useState<{ questionId: string; value: string } | null>(null)
  const [flashed, setFlashed] = useState<string | null>(null)
  const [toast, setToast] = useState(false)
  const [pieces, setPieces] = useState<Partial<OpeningDraft>>({})
  const [aboutDone, setAboutDone] = useState(false)
  const onDraft: DraftListener = (piece) => setPieces((before) => ({ ...before, [piece.field]: piece.value }))
  const pending = opening ? openQuestions(opening) : []
  const current = phase === 'asking' || phase === 'answering' ? (pending[0] ?? null) : null
  const total = opening?.questions.length ?? 0

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  const [resumed, setResumed] = useState(false)
  const [search] = useSearchParams()
  const resumeId = search.get('opening')
  const inTeam = back === '/me/openings'
  const [outside, setOutside] = useState(false)
  useEffect(() => {
    if (!resumeId) return
    let live = true
    client.getRequestedOpening(resumeId, inTeam ? 'team' : 'all').then(
      (found) => {
        if (!live || found.status !== 'intake') return
        setResumed(true)
        setOpening(found)
        setPhase('asking')
      },
      (error: unknown) => {
        if (live && inTeam && error instanceof ApiError && error.status === 404) setOutside(true)
      },
    )
    return () => {
      live = false
    }
  }, [client, resumeId, inTeam])

  useEffect(() => {
    if (phase !== 'revealing' || !aboutDone || !opening?.draft) return
    setPhase('ready')
    setToast(true)
  }, [phase, aboutDone, opening])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(false), 4000)
    return () => clearTimeout(id)
  }, [toast])

  const startWork = (label: string, doneLabel: string, steps: string[]) =>
    setWork({ label, doneLabel, startedAt: Date.now(), seconds: null, steps })

  const finishWork = (steps: string[]) =>
    setWork((before) =>
      before
        ? {
            ...before,
            seconds: Math.max(1, Math.round((Date.now() - (before.startedAt ?? Date.now())) / 1000)),
            startedAt: null,
            steps: [...before.steps, ...steps],
          }
        : before,
    )

  const landed = (next: RequestedOpening) => {
    setOpening(next)
    if (next.draft) {
      finishWork(draftSteps(next))
      setPhase('revealing')
    } else setPhase('asking')
  }

  const send = () => {
    setFailure(null)
    setPhase('reading')
    startWork(text.work.reading, text.work.read, [])
    client.requestOpening(value.trim(), onDraft).then(
      (next) => {
        finishWork(next.draft ? [...readSteps(next), ...draftSteps(next)] : readSteps(next))
        setOpening(next)
        setPhase(next.draft ? 'revealing' : 'asking')
      },
      (error: unknown) => {
        setWork(null)
        setPhase('compose')
        setFailure(failureOf(error))
      },
    )
  }

  const answer = (question: IntakeQuestion, reply: string) => {
    if (!opening) return
    const last = pending.length === 1
    const payload: IntakeAnswer[] = [{ questionId: question.id, answer: reply }]
    setPreview(null)
    setPhase('answering')
    const local: RequestedOpening = { ...opening, answers: [...opening.answers, payload[0] as IntakeAnswer] }
    const wait = prefersReducedMotion() ? 0 : 260
    setTimeout(() => {
      setOpening(local)
      setFlashed(question.id)
      if (last) startWork(text.work.drafting, text.work.drafted, work?.steps ?? [])
      client.answerIntake(opening.id, payload, onDraft).then(landed, (error: unknown) => {
        setOpening(opening)
        setPhase('asking')
        setFailure(failureOf(error))
      })
    }, wait)
  }

  const reset = () => {
    setValue('')
    setOpening(null)
    setWork(null)
    setFailure(null)
    setPreview(null)
    setFlashed(null)
    setPieces({})
    setAboutDone(false)
    setResumed(false)
    setPhase('compose')
  }

  const sent = phase !== 'compose'
  if (outside && approves)
    return <Navigate to={`/openings/new?opening=${encodeURIComponent(resumeId ?? '')}`} replace />
  return (
    <>
      <header className="e-top">
        <nav className="orq-crumbs" aria-label={text.crumbs}>
          <Link to={back}>{text.back}</Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{text.current}</span>
        </nav>
      </header>
      <div className="orq-body">
        <section className="orq-left">
          <div>
            <h1 className="orq-title">{text.title}</h1>
            <p className="orq-lead">
              {resumed && opening && !opening.draft
                ? interpolate(text.resumeLead, { title: opening.title })
                : text.lead}
            </p>
          </div>
          {resumed ? null : (
            <Composer
              value={value}
              onChange={setValue}
              onSubmit={send}
              label={text.label}
              sendLabel={text.send}
              placeholder={text.placeholder}
              hint={text.sendHint}
              minLength={openingRequestMinLength}
              maxLength={openingRequestMaxLength}
              busy={phase === 'reading'}
              locked={sent}
              autoFocus
            />
          )}
          {!sent && value.trim() === '' ? <Examples onPick={setValue} /> : null}
          <p className={failure ? 'orq-error' : 'e-visually-hidden'} role="status">
            {failure ? text.failed[failure] : ''}
          </p>
          {work ? (
            <AiWork
              key={work.label}
              working={work.startedAt !== null}
              label={work.label}
              doneLabel={work.doneLabel}
              startedAt={work.startedAt}
              seconds={work.seconds}
              steps={work.steps}
            />
          ) : null}
          {current ? (
            <QuestionCard
              key={current.id}
              question={current}
              index={total - pending.length}
              total={total}
              busy={phase === 'answering'}
              onAnswer={(reply) => answer(current, reply)}
              onPreview={(next) => setPreview(next ? { questionId: current.id, value: next } : null)}
            />
          ) : null}
          {phase === 'ready' && opening ? (
            <ReadyCard opening={opening} onAnother={reset} approves={approves} base={back} />
          ) : null}
        </section>
        <section className="orq-right">
          {sent ? (
            <DraftCard
              opening={opening}
              asking={current?.id ?? null}
              preview={preview}
              flashed={flashed}
              pieces={pieces}
              sent={phase === 'ready'}
              approves={approves}
              onAboutDone={() => setAboutDone(true)}
            />
          ) : (
            <DraftOutline />
          )}
        </section>
      </div>
      {toast ? (
        <div className="e-toast" role="status">
          {approves ? text.ready.yourToast : text.ready.toast}
        </div>
      ) : null}
    </>
  )
}
