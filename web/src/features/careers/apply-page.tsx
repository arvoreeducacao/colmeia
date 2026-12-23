import {
  CheckCircle,
  Circle,
  CircleHalf,
  FileDoc,
  FilePdf,
  PaperPlaneTilt,
  WarningCircle,
} from '@phosphor-icons/react'
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { z } from 'zod'
import type { PublishedOpening } from '../../../../src/careers/types.js'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { FileDrop } from '../../ui/file-drop.js'
import { Input, Textarea } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { Select } from '../../ui/select.js'
import { formatPay } from '../recruiting/format.js'
import { useLoader } from '../recruiting/use-loader.js'
import { type ApplicationDraft, clearDraft, readDraft, saveDraft } from './application-draft.js'
import { applicationSource } from './application-source.js'
import {
  type ApplicationInput,
  type ApplicationQuestion,
  type HeardFrom,
  heardFromOptions,
  type OpeningAssessment,
} from './careers-client.js'
import { PublicFrame, PublicLoadError, PublicLoading, useCareers } from './careers-context.js'
import { workplaceLabel } from './format.js'
import { messages } from './messages.js'
import { NotFoundOpening } from './public-opening-page.js'
import { type Invitation, loadInvitation, referralToken } from './referral-invitation.js'

const text = messages.applyPage

export type ApplyStep = 'details' | 'case' | 'done'
export const applySteps: readonly ApplyStep[] = ['details', 'case', 'done']

export type ResumeFile = { name: string; size: number; data: string; kind: 'pdf' | 'docx' }

export const resumeAccept =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export const resumeKind = (file: { name: string; type: string }): ResumeFile['kind'] =>
  file.name.toLowerCase().endsWith('.docx') || file.type.includes('wordprocessingml') ? 'docx' : 'pdf'

export type Details = {
  name: string
  email: string
  phone: string
  city: string
  linkedin: string
  resume: string
  resumeFile: ResumeFile | null
  heardFrom: HeardFrom | null
  referredBy: string
  answers: Record<string, string>
}
type TextField = 'name' | 'email' | 'phone' | 'city' | 'linkedin' | 'resume' | 'referredBy'
export type DetailErrors = Partial<Record<TextField | 'resumeFile', string>> & {
  answers?: Record<string, string>
}

export const emptyDetails: Details = {
  name: '',
  email: '',
  phone: '',
  city: '',
  linkedin: '',
  resume: '',
  resumeFile: null,
  heardFrom: null,
  referredBy: '',
  answers: {},
}

export const resumeMaxBytes = 5 * 1024 * 1024

const emailSchema = z.email()

const linkedinPattern = /^(https?:\/\/)?([a-z0-9-]+\.)*linkedin\.com(\/\S*)?$/i

export function validateDetails(
  details: Details,
  questions: readonly ApplicationQuestion[] = [],
): DetailErrors {
  const errors: DetailErrors = {}
  if (!details.name.trim()) errors.name = text.errors.name
  if (!emailSchema.safeParse(details.email.trim()).success) errors.email = text.errors.email
  const phone = details.phone.trim()
  if (phone && phone.replace(/\D/g, '').length < 8) errors.phone = text.errors.phone
  const linkedin = details.linkedin.trim()
  if (linkedin && !linkedinPattern.test(linkedin)) errors.linkedin = text.errors.linkedin
  if (!details.resume.trim() && !details.resumeFile) errors.resume = text.errors.resume
  const missing = questions.filter((question) => question.required && !details.answers[question.id]?.trim())
  if (missing.length > 0) {
    errors.answers = Object.fromEntries(missing.map((question) => [question.id, text.errors.question]))
  }
  return errors
}

export function clearError(errors: DetailErrors, field: TextField | 'resumeFile'): DetailErrors {
  if (!(field in errors)) return errors
  const { [field]: _cleared, ...rest } = errors
  return rest
}

export function clearAnswerError(errors: DetailErrors, questionId: string): DetailErrors {
  if (!errors.answers?.[questionId]) return errors
  const { answers: current, ...rest } = errors
  const { [questionId]: _cleared, ...answers } = current ?? {}
  return Object.keys(answers).length > 0 ? { ...rest, answers } : rest
}

export function focusFirstError(form: HTMLElement): void {
  const error = form.querySelector<HTMLElement>('.e-field-error[id]')
  if (!error) return
  const owner = form.querySelector<HTMLElement>(`[aria-describedby~="${CSS.escape(error.id)}"]`)
  const target =
    owner?.getAttribute('role') === 'radiogroup' ? owner.querySelector<HTMLElement>('[tabindex="0"]') : owner
  target?.focus()
}

export function hasErrors(errors: DetailErrors): boolean {
  return Object.keys(errors).length > 0
}

export function toApplication(
  details: Details,
  answer: string,
  questions: readonly ApplicationQuestion[] = [],
): ApplicationInput {
  const optional = (value: string) => value.trim() || null
  return {
    name: details.name.trim(),
    email: details.email.trim(),
    phone: optional(details.phone),
    city: optional(details.city),
    linkedinUrl: optional(details.linkedin),
    resumeText: details.resume.trim(),
    resumePdf: details.resumeFile?.kind === 'pdf' ? details.resumeFile.data : null,
    resumeDocx: details.resumeFile?.kind === 'docx' ? details.resumeFile.data : null,
    heardFrom: details.heardFrom,
    referredBy: details.heardFrom === 'referral' ? optional(details.referredBy) : null,
    answers: questions.flatMap((question) => {
      const value = details.answers[question.id]?.trim()
      return value ? [{ questionId: question.id, answer: value }] : []
    }),
    assessmentAnswer: answer.trim(),
  }
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 400) return text.errors.invalid
  if (error instanceof ApiError && error.status === 404) return text.errors.closed
  if (error instanceof ApiError && error.status === 413) return text.errors.resumeTooLarge
  return text.errors.generic
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safe / 60)
  return `${String(minutes).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

function useElapsedSeconds(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt === null) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])
  return startedAt === null ? 0 : (now - startedAt) / 1000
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

function InvitationNote({ invitation }: { invitation: Invitation }) {
  const first = invitation.referrerName.trim().split(/\s+/)[0] ?? invitation.referrerName
  return (
    <div className="cp-invitation">
      <span className="cp-invitation-avatar" aria-hidden="true">
        {initials(invitation.referrerName)}
      </span>
      <div>
        <p className="cp-invitation-title">
          {interpolate(text.details.invited, { name: invitation.referrerName })}
        </p>
        <p className="cp-invitation-text">{interpolate(text.details.invitedText, { first })}</p>
      </div>
    </div>
  )
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  return `${parts[0]?.[0] ?? ''}${parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : ''}`.toUpperCase()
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
        <span id={errorId} className="e-field-error">
          <WarningCircle weight="fill" aria-hidden="true" />
          {error}
        </span>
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
  initialStartedAt = null,
  resumeFileLost = false,
  invitation = null,
  onDraft,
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
  initialStartedAt?: number | null
  resumeFileLost?: boolean
  invitation?: Invitation | null
  onDraft?: (draft: ApplicationDraft) => void
  onSubmit: (input: ApplicationInput) => Promise<void>
}) {
  const [step, setStep] = useState<ApplyStep>(initialStep)
  const [details, setDetails] = useState<Details>(() =>
    invitation && initialDetails.heardFrom === null
      ? { ...initialDetails, heardFrom: 'referral', referredBy: invitation.referrerName }
      : initialDetails,
  )
  const [errors, setErrors] = useState<DetailErrors>(initialErrors)
  const [answer, setAnswer] = useState(initialAnswer)
  const [answerMissing, setAnswerMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(initialFailure)
  const firstRender = useRef(true)
  const [startedAt, setStartedAt] = useState<number | null>(initialStartedAt)
  const elapsed = useElapsedSeconds(startedAt)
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

  useEffect(() => {
    if (!onDraft || step === 'done') return
    const { resumeFile, ...typed } = details
    onDraft({
      case: assessment.case,
      step,
      startedAt,
      answer,
      resumeFileLost: resumeFile !== null || (resumeFileLost && !details.resume.trim()),
      details: typed,
    })
  }, [onDraft, step, details, startedAt, answer, assessment.case, resumeFileLost])

  const update = (field: TextField) => (value: string) => {
    setDetails((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => clearError(prev, field))
  }

  const updateAnswer = (questionId: string) => (value: string) => {
    setDetails((prev) => ({ ...prev, answers: { ...prev.answers, [questionId]: value } }))
    setErrors((prev) => clearAnswerError(prev, questionId))
  }

  const takeResume = (file: File) => {
    if (file.size > resumeMaxBytes) {
      setErrors((prev) => ({ ...prev, resumeFile: text.errors.resumeTooLarge }))
      return
    }
    readBase64(file).then(
      (data) => {
        setDetails((prev) => ({
          ...prev,
          resumeFile: { name: file.name, size: file.size, data, kind: resumeKind(file) },
        }))
        setErrors((prev) => clearError(clearError(prev, 'resumeFile'), 'resume'))
      },
      () => setErrors((prev) => ({ ...prev, resumeFile: text.errors.resumeUnreadable })),
    )
  }

  const continueToCase = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const found = validateDetails(details, assessment.questions)
    setErrors(found)
    if (!hasErrors(found)) {
      setStartedAt((current) => current ?? Date.now())
      setStep('case')
      return
    }
    const form = event.currentTarget
    window.requestAnimationFrame(() => focusFirstError(form))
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
    onSubmit({
      ...toApplication(details, answer, assessment.questions),
      referral: invitation?.token ?? null,
    }).then(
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
              {invitation ? <InvitationNote invitation={invitation} /> : null}
              {resumeFileLost && !details.resumeFile ? (
                <p className="cp-hint" role="status">
                  {text.details.resumeAgain}
                </p>
              ) : null}
              <Field label={text.details.name} error={errors.name}>
                {(props) => (
                  <Input
                    size="lg"
                    {...props}
                    autoComplete="name"
                    required
                    value={details.name}
                    onChange={(event) => update('name')(event.target.value)}
                  />
                )}
              </Field>
              <Field label={text.details.email} hint={text.details.emailHint} error={errors.email}>
                {(props) => (
                  <Input
                    size="lg"
                    {...props}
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
                    <Input
                      size="lg"
                      {...props}
                      type="tel"
                      autoComplete="tel"
                      value={details.phone}
                      onChange={(event) => update('phone')(event.target.value)}
                    />
                  )}
                </Field>
                <Field label={text.details.city}>
                  {(props) => (
                    <Input
                      size="lg"
                      {...props}
                      autoComplete="address-level2"
                      value={details.city}
                      onChange={(event) => update('city')(event.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Field label={text.details.linkedin} error={errors.linkedin}>
                {(props) => (
                  <Input
                    size="lg"
                    {...props}
                    type="url"
                    inputMode="url"
                    placeholder={text.details.linkedinPlaceholder}
                    value={details.linkedin}
                    onChange={(event) => update('linkedin')(event.target.value)}
                  />
                )}
              </Field>
              <div className="cp-field">
                <p className="cp-label">{text.details.resume}</p>
                {details.resumeFile ? (
                  <div className="cp-file">
                    {details.resumeFile.kind === 'docx' ? (
                      <FileDoc aria-hidden="true" className="cp-file-icon" />
                    ) : (
                      <FilePdf aria-hidden="true" className="cp-file-icon" />
                    )}
                    <span className="cp-file-name">{details.resumeFile.name}</span>
                    <span className="cp-file-size e-num">{formatSize(details.resumeFile.size)}</span>
                    <Button
                      variant="quiet"
                      onClick={() => setDetails((prev) => ({ ...prev, resumeFile: null }))}
                    >
                      {text.details.resumeRemove}
                    </Button>
                  </div>
                ) : (
                  <FileDrop
                    label={text.details.resumePick}
                    prompt={text.details.resumeDrop}
                    hint={text.details.resumeFileHint}
                    error={
                      errors.resumeFile ??
                      (errors.resume && !details.resume.trim() ? errors.resume : undefined)
                    }
                    accept={resumeAccept}
                    onFile={takeResume}
                  />
                )}
              </div>
              <Field label={text.details.resumeText} hint={text.details.resumeTextHint}>
                {(props) => (
                  <Textarea
                    {...props}
                    className="cp-textarea"
                    rows={details.resumeFile ? 3 : 4}
                    maxLength={20000}
                    value={details.resume}
                    onChange={(event) => update('resume')(event.target.value)}
                  />
                )}
              </Field>
              <div className="cp-form-row">
                <Select
                  className="cp-select"
                  label={text.details.heardFrom}
                  size="lg"
                  placeholder={text.details.heardFromPlaceholder}
                  options={heardFromOptions.map((option) => ({
                    value: option,
                    label: text.details.heardFromOptions[option],
                  }))}
                  value={details.heardFrom}
                  onChange={(heardFrom) => setDetails((prev) => ({ ...prev, heardFrom }))}
                />
                {details.heardFrom === 'referral' ? (
                  <Field label={text.details.referredBy}>
                    {(props) => (
                      <Input
                        size="lg"
                        {...props}
                        maxLength={200}
                        value={details.referredBy}
                        onChange={(event) => update('referredBy')(event.target.value)}
                      />
                    )}
                  </Field>
                ) : null}
              </div>
              {assessment.questions.length > 0 ? (
                <fieldset className="cp-questions">
                  <legend className="cp-questions-title">{text.details.questions}</legend>
                  {assessment.questions.map((question) => {
                    const label = question.required
                      ? question.text
                      : interpolate(text.details.optional, { label: question.text })
                    const error = errors.answers?.[question.id]
                    const value = details.answers[question.id] ?? ''
                    return question.options.length > 0 ? (
                      <RadioGroup
                        key={question.id}
                        className="cp-choice"
                        label={label}
                        options={question.options.map((option) => ({ value: option, label: option }))}
                        value={value || null}
                        required={question.required}
                        error={error}
                        onChange={updateAnswer(question.id)}
                      />
                    ) : (
                      <Field key={question.id} label={label} error={error}>
                        {(props) => (
                          <Textarea
                            {...props}
                            className="cp-textarea"
                            rows={3}
                            maxLength={2000}
                            required={question.required}
                            value={value}
                            onChange={(event) => updateAnswer(question.id)(event.target.value)}
                          />
                        )}
                      </Field>
                    )
                  })}
                </fieldset>
              ) : null}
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
                <Textarea
                  id={answerId}
                  className="cp-textarea cp-answer"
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
                  <span id={answerErrorId} className="e-field-error">
                    <WarningCircle weight="fill" aria-hidden="true" />
                    {text.errors.answer}
                  </span>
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
  const { search } = useLocation()
  const { client, example } = useCareers()
  const token = useMemo(() => referralToken(slug, search), [slug, search])
  const source = useMemo(() => applicationSource(slug, search), [slug, search])
  const load = useCallback(
    () =>
      Promise.all([
        client.getOpening(slug),
        client.getAssessment(slug),
        client.getPage(),
        loadInvitation(token, slug, example),
      ] as const),
    [client, slug, token, example],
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
  const [data, assessment, page, invitation] = state.data
  return (
    <ApplyDraftView
      key={slug}
      slug={slug}
      invitation={invitation}
      opening={data.opening}
      companyName={data.companyName}
      assessment={assessment}
      responseDays={page.content.responseDays}
      example={example}
      onSubmit={(input) => client.apply(slug, input, source)}
    />
  )
}

type ApplyViewProps = Parameters<typeof ApplyView>[0]

function ApplyDraftView({ slug, onSubmit, ...props }: ApplyViewProps & { slug: string }) {
  const [draft] = useState(() => readDraft(slug, props.assessment.case))
  const keep = useCallback((next: ApplicationDraft) => saveDraft(slug, next), [slug])
  return (
    <ApplyView
      {...props}
      initialStep={draft?.step}
      initialDetails={draft ? { ...draft.details, resumeFile: null } : undefined}
      initialAnswer={draft?.answer}
      initialStartedAt={draft?.startedAt}
      resumeFileLost={draft?.resumeFileLost}
      onDraft={keep}
      onSubmit={(input) => onSubmit(input).then(() => clearDraft(slug))}
    />
  )
}
