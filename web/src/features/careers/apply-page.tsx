import { CheckCircle, Circle, CircleHalf, PaperPlaneTilt } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { z } from 'zod'
import type { PublishedOpening } from '../../../../src/careers/types.js'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { formatPay } from '../recruiting/format.js'
import { useLoader } from '../recruiting/use-loader.js'
import type { ApplicationInput, OpeningAssessment } from './careers-client.js'
import { PublicFrame, PublicLoadError, PublicLoading, useCareers } from './careers-context.js'
import { workplaceLabel } from './format.js'
import { messages } from './messages.js'
import { NotFoundOpening } from './public-opening-page.js'

const text = messages.applyPage

export type ApplyStep = 'details' | 'case' | 'done'
export const applySteps: readonly ApplyStep[] = ['details', 'case', 'done']

export type Details = { name: string; email: string; phone: string; city: string; resume: string }
export type DetailErrors = Partial<Record<keyof Details, string>>

export const emptyDetails: Details = { name: '', email: '', phone: '', city: '', resume: '' }

const emailSchema = z.email()

export function validateDetails(details: Details): DetailErrors {
  const errors: DetailErrors = {}
  if (!details.name.trim()) errors.name = text.errors.name
  if (!emailSchema.safeParse(details.email.trim()).success) errors.email = text.errors.email
  const phone = details.phone.trim()
  if (phone && phone.replace(/\D/g, '').length < 8) errors.phone = text.errors.phone
  if (!details.resume.trim()) errors.resume = text.errors.resume
  return errors
}

export function clearError(errors: DetailErrors, field: keyof Details): DetailErrors {
  if (!(field in errors)) return errors
  const { [field]: _cleared, ...rest } = errors
  return rest
}

export function toApplication(details: Details, answer: string): ApplicationInput {
  const optional = (value: string) => value.trim() || null
  return {
    name: details.name.trim(),
    email: details.email.trim(),
    phone: optional(details.phone),
    city: optional(details.city),
    resumeText: details.resume.trim(),
    assessmentAnswer: answer.trim(),
  }
}

export function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 400) return text.errors.invalid
  if (error instanceof ApiError && error.status === 404) return text.errors.closed
  return text.errors.generic
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safe / 60)
  return `${String(minutes).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

function useElapsedSeconds(running: boolean): number {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!running) return
    const started = Date.now()
    setElapsed(0)
    const timer = window.setInterval(() => setElapsed((Date.now() - started) / 1000), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  return elapsed
}

function StepIcon({ state }: { state: 'done' | 'current' | 'pending' }) {
  if (state === 'done') return <CheckCircle aria-hidden="true" />
  if (state === 'current') return <CircleHalf aria-hidden="true" />
  return <Circle aria-hidden="true" />
}

function Steps({ step, responseDays }: { step: ApplyStep; responseDays: number | null }) {
  const current = applySteps.indexOf(step)
  const labels: Record<ApplyStep, string> = {
    details: text.steps.details,
    case: text.steps.case,
    done: responseDays ? plural(responseDays, text.steps.doneIn) : text.steps.done,
  }
  return (
    <ol className="cp-steps" aria-label={text.stepsLabel}>
      {applySteps.map((id, index) => {
        const state = index < current || step === 'done' ? 'done' : index === current ? 'current' : 'pending'
        return (
          <li key={id} className={`cp-step ${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <StepIcon state={state} />
            {labels[id]}
          </li>
        )
      })}
    </ol>
  )
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined
  return (
    <div className="cp-field">
      <label className="cp-label" htmlFor={id}>
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="cp-hint">
          {hint}
        </p>
      ) : null}
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <p id={errorId} className="cp-field-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function ApplyView({
  opening,
  companyName,
  assessment,
  responseDays,
  example = false,
  initialStep = 'details',
  initialDetails = emptyDetails,
  initialAnswer = '',
  initialErrors = {},
  initialFailure = null,
  onSubmit,
}: {
  opening: PublishedOpening
  companyName: string
  assessment: OpeningAssessment
  responseDays: number | null
  example?: boolean
  initialStep?: ApplyStep
  initialDetails?: Details
  initialAnswer?: string
  initialErrors?: DetailErrors
  initialFailure?: string | null
  onSubmit: (input: ApplicationInput) => Promise<void>
}) {
  const [step, setStep] = useState<ApplyStep>(initialStep)
  const [details, setDetails] = useState<Details>(initialDetails)
  const [errors, setErrors] = useState<DetailErrors>(initialErrors)
  const [answer, setAnswer] = useState(initialAnswer)
  const [answerMissing, setAnswerMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(initialFailure)
  const firstRender = useRef(true)
  const elapsed = useElapsedSeconds(step === 'case')
  const answerId = useId()
  const counterId = useId()
  const answerErrorId = useId()

  const focusHeading = useCallback((node: HTMLHeadingElement | null) => {
    if (!node) return
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    node.focus()
  }, [])

  const update = (field: keyof Details) => (value: string) => {
    setDetails((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => clearError(prev, field))
  }

  const continueToCase = (event: FormEvent) => {
    event.preventDefault()
    const found = validateDetails(details)
    setErrors(found)
    if (Object.keys(found).length === 0) setStep('case')
  }

  const send = (event: FormEvent) => {
    event.preventDefault()
    if (!answer.trim()) {
      setAnswerMissing(true)
      return
    }
    setAnswerMissing(false)
    setBusy(true)
    setFailure(null)
    onSubmit(toApplication(details, answer)).then(
      () => {
        setBusy(false)
        setStep('done')
      },
      (error: unknown) => {
        setBusy(false)
        setFailure(failureMessage(error))
      },
    )
  }

  const limit = formatClock(assessment.timeLimitMinutes * 60)
  const aside =
    step === 'case' ? (
      <p className="cp-timer">
        <span className="e-visually-hidden">{text.timerLabel}: </span>
        {interpolate(text.timer, { elapsed: formatClock(elapsed), limit })}
      </p>
    ) : (
      <Link className="cp-top-link" to={`/careers/${opening.slug}`}>
        {text.backToOpening}
      </Link>
    )

  return (
    <PublicFrame companyName={companyName} example={example} aside={aside}>
      <div className="cp-wrap cp-apply-page">
        <aside className="cp-apply-side" aria-label={text.summaryLabel}>
          <p className="cp-eyebrow">{text.eyebrow}</p>
          <p className="cp-apply-title">{opening.title}</p>
          <ul className="cp-apply-chips">
            <li className="e-chip e-chip-line">
              {opening.pay ? formatPay(opening.pay) : messages.payUnknown}
            </li>
            <li className="e-chip e-chip-line">{workplaceLabel(opening.workplace)}</li>
            {opening.contract ? (
              <li className="e-chip e-chip-line">{messages.contract[opening.contract]}</li>
            ) : null}
          </ul>
          <Steps step={step} responseDays={responseDays} />
          {step === 'case' ? (
            <div className="cp-apply-note">
              <p className="cp-eyebrow">{text.aiTitle}</p>
              <p className="cp-apply-note-text">{text.aiText}</p>
            </div>
          ) : null}
        </aside>
        <section className="cp-card cp-apply-main" aria-labelledby="cp-apply-heading">
          {step === 'details' ? (
            <form className="cp-form" noValidate onSubmit={continueToCase}>
              <h1 id="cp-apply-heading" ref={focusHeading} tabIndex={-1} className="cp-apply-heading">
                {text.details.title}
              </h1>
              <Field label={text.details.name} error={errors.name}>
                {(props) => (
                  <input
                    {...props}
                    className="cp-input"
                    autoComplete="name"
                    required
                    value={details.name}
                    onChange={(event) => update('name')(event.target.value)}
                  />
                )}
              </Field>
              <Field label={text.details.email} hint={text.details.emailHint} error={errors.email}>
                {(props) => (
                  <input
                    {...props}
                    className="cp-input"
                    type="email"
                    autoComplete="email"
                    required
                    value={details.email}
                    onChange={(event) => update('email')(event.target.value)}
                  />
                )}
              </Field>
              <div className="cp-form-row">
                <Field label={text.details.phone} error={errors.phone}>
                  {(props) => (
                    <input
                      {...props}
                      className="cp-input"
                      type="tel"
                      autoComplete="tel"
                      value={details.phone}
                      onChange={(event) => update('phone')(event.target.value)}
                    />
                  )}
                </Field>
                <Field label={text.details.city}>
                  {(props) => (
                    <input
                      {...props}
                      className="cp-input"
                      autoComplete="address-level2"
                      value={details.city}
                      onChange={(event) => update('city')(event.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Field label={text.details.resume} hint={text.details.resumeHint} error={errors.resume}>
                {(props) => (
                  <textarea
                    {...props}
                    className="cp-input cp-textarea"
                    rows={8}
                    maxLength={20000}
                    required
                    value={details.resume}
                    onChange={(event) => update('resume')(event.target.value)}
                  />
                )}
              </Field>
              <p className="cp-consent">{interpolate(text.details.consent, { company: companyName })}</p>
              <div className="cp-form-actions">
                <Button type="submit" variant="primary">
                  {text.details.next}
                </Button>
              </div>
            </form>
          ) : null}
          {step === 'case' ? (
            <form className="cp-form" noValidate onSubmit={send}>
              <h1 id="cp-apply-heading" ref={focusHeading} tabIndex={-1} className="cp-apply-heading">
                {text.case.title}
              </h1>
              <p className="cp-case">{assessment.case}</p>
              <div className="cp-field">
                <label className="cp-label" htmlFor={answerId}>
                  {text.case.answer}
                </label>
                <textarea
                  id={answerId}
                  className="cp-input cp-textarea cp-answer"
                  rows={10}
                  maxLength={assessment.maxChars}
                  required
                  aria-describedby={answerMissing ? `${counterId} ${answerErrorId}` : counterId}
                  aria-invalid={answerMissing ? true : undefined}
                  value={answer}
                  onChange={(event) => {
                    setAnswer(event.target.value)
                    setAnswerMissing(false)
                  }}
                />
                {answerMissing ? (
                  <p id={answerErrorId} className="cp-field-error">
                    {text.errors.answer}
                  </p>
                ) : null}
              </div>
              {failure ? (
                <p className="cp-form-error" role="alert">
                  {failure}
                </p>
              ) : null}
              <div className="cp-form-actions">
                <p id={counterId} className="cp-counter e-num">
                  {interpolate(text.case.counter, { count: answer.length, max: assessment.maxChars })}
                </p>
                <Button variant="quiet" disabled={busy} onClick={() => setStep('details')}>
                  {text.case.back}
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  <PaperPlaneTilt aria-hidden="true" />
                  {busy ? text.case.sending : text.case.send}
                </Button>
              </div>
            </form>
          ) : null}
          {step === 'done' ? (
            <div className="cp-done">
              <h1 id="cp-apply-heading" ref={focusHeading} tabIndex={-1} className="cp-apply-heading">
                {text.done.title}
              </h1>
              <p className="cp-done-text">
                {responseDays
                  ? interpolate(plural(responseDays, text.done.textIn), { email: details.email.trim() })
                  : interpolate(text.done.text, { email: details.email.trim() })}
              </p>
              <ButtonLink to="/careers">{text.done.more}</ButtonLink>
            </div>
          ) : null}
        </section>
      </div>
    </PublicFrame>
  )
}

export function ApplyPage() {
  const { slug = '' } = useParams()
  const { client, example } = useCareers()
  const load = useCallback(
    () => Promise.all([client.getOpening(slug), client.getAssessment(slug), client.getPage()] as const),
    [client, slug],
  )
  const { state, reload } = useLoader(load)
  const title =
    state.status === 'ready'
      ? `${text.documentTitle} · ${state.data[0].opening.title} · ${state.data[0].companyName}`
      : null

  useEffect(() => {
    if (title) document.title = title
  }, [title])

  if (state.status === 'loading') {
    return (
      <PublicFrame companyName={null} example={example} loading>
        <PublicLoading shape="form" />
      </PublicFrame>
    )
  }
  if (state.status === 'error') {
    if (state.error instanceof ApiError && state.error.status === 404) {
      return <NotFoundOpening companyName={null} example={example} />
    }
    return (
      <PublicFrame companyName={null} example={example}>
        <PublicLoadError onRetry={reload} />
      </PublicFrame>
    )
  }
  const [data, assessment, page] = state.data
  return (
    <ApplyView
      opening={data.opening}
      companyName={data.companyName}
      assessment={assessment}
      responseDays={page.content.responseDays}
      example={example}
      onSubmit={(input) => client.apply(slug, input)}
    />
  )
}
