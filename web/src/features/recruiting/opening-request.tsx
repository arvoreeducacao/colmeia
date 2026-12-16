import './opening-request.css'
import {
  ArrowUp,
  CaretRight,
  Check,
  CheckCircle,
  Command,
  KeyReturn,
  PencilSimple,
  UsersThree,
} from '@phosphor-icons/react'
import { type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark, AiTag, AiWork, prefersReducedMotion, StreamText } from '../../ui/ai.js'
import { Button, ButtonLink } from '../../ui/button.js'
import type { IntakeAnswer } from './api/client.js'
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

const draftLabels = new Set(
  [text.draft.workplace, text.draft.contract, text.draft.pay, text.draft.role, text.draft.team].map((label) =>
    label.toLowerCase(),
  ),
)

export function extraQuestions(opening: RequestedOpening): IntakeQuestion[] {
  if (!opening.draft) return opening.questions
  return opening.questions.filter((question) => !draftLabels.has((question.field ?? '').toLowerCase()))
}

type Work = {
  label: string
  doneLabel: string
  startedAt: number | null
  seconds: number | null
  steps: string[]
}

type Phase = 'compose' | 'reading' | 'asking' | 'answering' | 'drafting' | 'revealing' | 'ready'

const revealGap = 300

function useReveal(total: number, active: boolean): number {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (!active) {
      setShown(0)
      return
    }
    if (prefersReducedMotion()) {
      setShown(total)
      return
    }
    setShown(0)
    let count = 0
    const id = setInterval(() => {
      count += 1
      setShown(count)
      if (count >= total) clearInterval(id)
    }, revealGap)
    return () => clearInterval(id)
  }, [total, active])
  return shown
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
      <dt className="orq-key">{label}</dt>
      <dd className="orq-value">{children}</dd>
      <dd className="orq-source">{source ?? ''}</dd>
    </div>
  )
}

export function DraftCard({
  opening,
  asking,
  preview,
  flashed,
  revealed,
  sent,
  onAboutDone,
}: {
  opening: RequestedOpening | null
  asking: string | null
  preview: { questionId: string; value: string } | null
  flashed: string | null
  revealed: number
  sent: boolean
  onAboutDone?: () => void
}) {
  const draft = opening?.draft ?? null
  const draftRows = draft
    ? [
        { key: 'workplace', label: text.draft.workplace, value: workplaceOf(draft.workplace) },
        ...(draft.contract
          ? [{ key: 'contract', label: text.draft.contract, value: text.contract[draft.contract] }]
          : []),
        { key: 'pay', label: text.draft.pay, value: draft.pay ? formatPay(draft.pay) : text.draft.payOpen },
      ]
    : []
  const aboutShown = draft !== null && revealed > draftRows.length
  const complete = draft !== null && revealed > draftRows.length
  return (
    <article
      className={`orq-draft e-ai-draft e-rise${sent ? ' is-owned' : ''}`}
      aria-label={text.draft.label}
      aria-busy={opening ? undefined : true}
    >
      <header className="orq-draft-head e-ai-wash">
        <p className="orq-draft-tag">
          {sent ? <CheckCircle aria-hidden="true" /> : <AiMark state={complete ? 'idle' : 'working'} />}
          {sent ? text.draft.sent : complete ? text.draft.complete : text.draft.label}
        </p>
        <h2 className="orq-draft-title">
          {opening ? (
            <span className="e-enter">{opening.title}</span>
          ) : (
            <i className="sk-bone orq-bone-title" />
          )}
        </h2>
        <p className="orq-draft-sub">
          {opening ? (
            <span className="e-enter">{subtitleOf(opening)}</span>
          ) : (
            <i className="sk-bone orq-bone-sub" />
          )}
        </p>
      </header>
      <dl className="orq-rows">
        <Row label={text.draft.role} source={opening ? text.draft.fromRequest : null}>
          {opening ? <span className="e-enter">{opening.title}</span> : <i className="sk-bone orq-bone" />}
        </Row>
        <Row label={text.draft.team} source={opening?.teamName ? text.draft.fromRequest : null}>
          {!opening ? (
            <i className="sk-bone orq-bone-short" />
          ) : opening.teamName ? (
            <span className="e-enter">{opening.teamName}</span>
          ) : (
            <Missing asking={false} />
          )}
        </Row>
        {draftRows.slice(0, revealed).map((row) => (
          <Row key={row.key} label={row.label} className="e-enter">
            {row.value}
          </Row>
        ))}
        {opening
          ? extraQuestions(opening).map((question) => {
              const answer = answerOf(opening, question.id)
              const showing = preview?.questionId === question.id ? preview.value : null
              const classes = [
                asking === question.id ? 'is-asking' : '',
                flashed === question.id ? 'e-flash' : '',
              ]
                .filter(Boolean)
                .join(' ')
              return (
                <Row
                  key={question.id}
                  label={question.field ?? question.question}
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
            })
          : null}
        <Row label={text.draft.stages}>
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
            <i className="sk-bone orq-bone-long" />
          )}
        </Row>
      </dl>
      {draft ? (
        <section className="orq-about">
          <h3 className="orq-key">{text.draft.about}</h3>
          <p>{aboutShown ? <StreamText text={draft.summary} onDone={onAboutDone} /> : null}</p>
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

export function ReadyCard({ opening, onAnother }: { opening: RequestedOpening; onAnother: () => void }) {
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
      <p>{text.ready.body}</p>
      <div className="orq-ready-actions">
        <ButtonLink to={`/openings/${opening.id}`} variant="primary">
          {text.ready.see}
        </ButtonLink>
        <Button variant="quiet" onClick={onAnother}>
          {text.ready.another}
        </Button>
      </div>
    </section>
  )
}

export function Composer({
  value,
  sent,
  busy,
  onChange,
  onSubmit,
}: {
  value: string
  sent: boolean
  busy: boolean
  onChange: (value: string) => void
  onSubmit: () => void
}) {
  const inputId = useId()
  const hintId = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const ready = value.trim().length >= openingRequestMinLength
  useEffect(() => {
    if (!sent) input.current?.focus()
  }, [sent])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready && !busy && !sent) onSubmit()
  }
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event)
  }
  return (
    <form className={`orq-composer${sent ? ' is-sent' : ''}`} onSubmit={submit}>
      <label htmlFor={inputId} className="e-visually-hidden">
        {text.label}
      </label>
      <textarea
        ref={input}
        id={inputId}
        className="orq-composer-text"
        rows={3}
        maxLength={openingRequestMaxLength}
        placeholder={text.placeholder}
        aria-describedby={hintId}
        readOnly={sent || busy}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={keyDown}
      />
      {sent ? null : (
        <div className="orq-composer-foot">
          <span id={hintId} className="orq-composer-hint">
            <kbd className="e-kbd">
              <Command aria-hidden="true" />
              <KeyReturn aria-hidden="true" />
            </kbd>
            {text.sendHint}
          </span>
          <button type="submit" className="orq-send" aria-label={text.send} disabled={!ready || busy}>
            <ArrowUp aria-hidden="true" weight="bold" />
          </button>
        </div>
      )}
    </form>
  )
}

export function OpeningRequestPage() {
  const { client } = useRecruiting()
  const [value, setValue] = useState('')
  const [phase, setPhase] = useState<Phase>('compose')
  const [opening, setOpening] = useState<RequestedOpening | null>(null)
  const [failure, setFailure] = useState<RequestFailure | null>(null)
  const [work, setWork] = useState<Work | null>(null)
  const [preview, setPreview] = useState<{ questionId: string; value: string } | null>(null)
  const [flashed, setFlashed] = useState<string | null>(null)
  const [toast, setToast] = useState(false)
  const rows = opening?.draft ? (opening.draft.contract ? 3 : 2) : 0
  const revealed = useReveal(rows + 1, phase === 'revealing' || phase === 'ready')
  const pending = opening ? openQuestions(opening) : []
  const current = phase === 'asking' || phase === 'answering' ? (pending[0] ?? null) : null
  const total = opening?.questions.length ?? 0

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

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
    client.requestOpening(value.trim()).then(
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
      client.answerIntake(opening.id, payload).then(landed, (error: unknown) => {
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
    setPhase('compose')
  }

  const sent = phase !== 'compose'
  return (
    <>
      <header className="e-top">
        <nav className="orq-crumbs" aria-label={text.crumbs}>
          <Link to="/openings">{text.back}</Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{text.current}</span>
        </nav>
      </header>
      <div className="orq-body">
        <section className="orq-left">
          <div>
            <h1 className="orq-title">{text.title}</h1>
            <p className="orq-lead">{text.lead}</p>
          </div>
          <Composer
            value={value}
            sent={sent}
            busy={phase === 'reading'}
            onChange={setValue}
            onSubmit={send}
          />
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
          {phase === 'ready' && opening ? <ReadyCard opening={opening} onAnother={reset} /> : null}
        </section>
        <section className="orq-right">
          {sent ? (
            <DraftCard
              opening={opening}
              asking={current?.id ?? null}
              preview={preview}
              flashed={flashed}
              revealed={revealed}
              sent={phase === 'ready'}
              onAboutDone={() => {
                setPhase('ready')
                setToast(true)
              }}
            />
          ) : (
            <div className="orq-empty">
              <AiMark size="lg" />
              <p>{text.empty}</p>
            </div>
          )}
        </section>
      </div>
      {toast ? (
        <div className="e-toast" role="status">
          {text.ready.toast}
        </div>
      ) : null}
    </>
  )
}
