import { Plus, UserPlus } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input, Textarea } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { formatDay, stageInSentence } from '../recruiting/format.js'
import { MineLoading } from '../recruiting/my-openings-page.js'
import {
  loadMyReferrals,
  type MyReferrals,
  type ReferableOpening,
  type Referral,
  type ReferralInput,
  refer,
  resendLink,
} from './api.js'
import { referralMessages as t } from './messages.js'

export const referralsBase = '/me/referrals'

const dots: Record<Referral['state'], Status> = {
  invited: 'warn',
  active: 'info',
  hired: 'ok',
  stopped: 'idle',
  withdrawn: 'idle',
}

export const isOpen = (referral: Referral) => referral.state === 'invited' || referral.state === 'active'

export function stateLine(referral: Referral): string {
  const date = referral.at ? formatDay(referral.at) : ''
  const stage = referral.stage ? stageInSentence(referral.stage) : ''
  if (referral.state === 'invited') return t.state.invited
  if (referral.state === 'active') return interpolate(t.state.active, { stage })
  if (referral.state === 'hired') return interpolate(t.state.hired, { date })
  if (referral.state === 'withdrawn') return interpolate(t.state.withdrawn, { date })
  return stage ? interpolate(t.state.stopped, { stage, date }) : interpolate(t.state.stoppedNoStage, { date })
}

export function summaryOf(referrals: readonly Referral[]): { active: string; total: string } {
  return {
    active: plural(referrals.filter(isOpen).length, t.active),
    total: plural(referrals.length, t.total),
  }
}

const stepKeys = (steps: number) => Array.from({ length: steps }, (_, index) => `step-${index + 1}`)

function Progress({ step, steps }: { step: number; steps: number }) {
  if (steps === 0) return null
  return (
    <span
      className="ref-progress"
      role="img"
      aria-label={interpolate(t.progress, { step, steps })}
      style={{ gridTemplateColumns: `repeat(${steps}, 1fr)` }}
    >
      {stepKeys(steps).map((key, index) => (
        <i key={key} className={index < step ? 'is-done' : undefined} />
      ))}
    </span>
  )
}

function ReferralRow({ referral, onResent }: { referral: Referral; onResent: (referral: Referral) => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const resend = async () => {
    setBusy(true)
    setFailed(false)
    try {
      onResent(await resendLink(referral.id))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="mo-row ref-row">
      <div className="mo-text">
        <p className="mo-eyebrow">
          {interpolate(t.referredOn, { title: referral.openingTitle, date: formatDay(referral.invitedAt) })}
        </p>
        <h4 className="mo-title">{referral.name}</h4>
        {isOpen(referral) ? <Progress step={referral.step} steps={referral.steps} /> : null}
        <ul className="mo-facts">
          <li className="mo-fact is-strong">
            <StatusDot status={dots[referral.state]} />
            {stateLine(referral)}
          </li>
          {referral.state === 'invited' && referral.linkSentAt ? (
            <li className="mo-fact">{interpolate(t.linkSent, { date: formatDay(referral.linkSentAt) })}</li>
          ) : null}
        </ul>
        {referral.state === 'stopped' && referral.feedbackSent ? (
          <p className="ref-note">{t.feedbackSent}</p>
        ) : null}
        {failed ? (
          <p className="ref-error" role="alert">
            {t.resendFailed}
          </p>
        ) : null}
      </div>
      {referral.state === 'invited' ? (
        <Button variant="tertiary" className="mo-action" disabled={busy} onClick={() => void resend()}>
          {busy ? t.resending : t.resend}
        </Button>
      ) : referral.at ? (
        <time className="ref-when" dateTime={referral.at}>
          {formatDay(referral.at)}
        </time>
      ) : null}
    </li>
  )
}

function Group({
  title,
  referrals,
  onResent,
}: {
  title: string
  referrals: readonly Referral[]
  onResent: (referral: Referral) => void
}) {
  if (referrals.length === 0) return null
  return (
    <section className="mo-group">
      <h3 className="mo-group-title">
        {title}
        <span className="e-num">{referrals.length}</span>
      </h3>
      <ul className="mo-list">
        {referrals.map((referral) => (
          <ReferralRow key={referral.id} referral={referral} onResent={onResent} />
        ))}
      </ul>
    </section>
  )
}

function Side({ openings }: { openings: readonly ReferableOpening[] }) {
  return (
    <aside className="mo-side" aria-label={t.side.openings}>
      <h3 className="mo-side-title">{t.side.openings}</h3>
      {openings.length === 0 ? (
        <p className="mo-muted">{t.side.noOpenings}</p>
      ) : (
        <ul className="ref-openings">
          {openings.map((opening) => (
            <li key={opening.id}>
              <span>
                <span className="ref-opening-title">{opening.title}</span>
                {opening.teamName ? <span className="mo-muted">{opening.teamName}</span> : null}
              </span>
              <Link
                className="ref-link"
                to={`${referralsBase}/new?opening=${encodeURIComponent(opening.id)}`}
                aria-label={interpolate(t.side.referTo, { title: opening.title })}
              >
                {t.side.refer}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <h3 className="mo-side-title ref-follow">{t.side.follow}</h3>
      <p className="ref-follow-text">{t.side.followText}</p>
    </aside>
  )
}

export function MyReferralsView({
  data,
  notice,
  onResent,
}: {
  data: MyReferrals
  notice?: string | null
  onResent: (referral: Referral) => void
}) {
  const summary = summaryOf(data.referrals)
  const ask = (
    <Link className="e-btn e-btn-primary" to={`${referralsBase}/new`}>
      <Plus aria-hidden="true" />
      {t.refer}
    </Link>
  )
  return (
    <div className="mo">
      <header className="mo-head">
        <p className="mo-eyebrow">{t.eyebrow}</p>
        <h2 className="mo-h1">{t.title}</h2>
        <div className="mo-summary-row">
          <p className="mo-summary">
            <b>{summary.active}</b>
            {summary.total}
          </p>
          {ask}
        </div>
        {notice ? (
          <p className="ref-notice" role="status">
            {notice}
          </p>
        ) : null}
      </header>
      {data.referrals.length === 0 ? (
        <div className="mo-empty">
          <EmptyState icon={UserPlus} title={t.empty.title} text={t.empty.text} action={ask} />
        </div>
      ) : (
        <div className="mo-main">
          <Group title={t.groups.open} referrals={data.referrals.filter(isOpen)} onResent={onResent} />
          <Group
            title={t.groups.closed}
            referrals={data.referrals.filter((referral) => !isOpen(referral))}
            onResent={onResent}
          />
        </div>
      )}
      <Side openings={data.openings} />
    </div>
  )
}

function TextField({
  label,
  name,
  value,
  hint,
  error,
  type = 'text',
  placeholder,
  multiline = false,
  autoComplete,
  onChange,
}: {
  label: string
  name: string
  value: string
  hint?: string
  error?: string
  type?: 'text' | 'email'
  placeholder?: string
  multiline?: boolean
  autoComplete?: string
  onChange: (value: string) => void
}) {
  const ids = useFieldIds({ label, hint, error })
  const common = {
    id: ids.controlId,
    name,
    value,
    placeholder,
    'aria-describedby': ids.describedBy,
    'aria-invalid': error ? true : undefined,
  }
  return (
    <div className="e-field">
      <FieldLabel ids={ids} label={label} />
      {multiline ? (
        <Textarea {...common} rows={3} maxLength={1000} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <Input
          {...common}
          type={type}
          autoComplete={autoComplete}
          maxLength={type === 'email' ? 200 : 300}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}

type FormErrors = Partial<Record<'openingId' | 'name' | 'email', string>>

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateReferral(input: ReferralInput): FormErrors {
  const errors: FormErrors = {}
  if (!input.openingId) errors.openingId = t.form.errors.opening
  if (input.name.trim().length < 2) errors.name = t.form.errors.name
  if (!emailPattern.test(input.email.trim())) errors.email = t.form.errors.email
  return errors
}

export function failureOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return t.form.errors.duplicate
    if (error.status === 400) return t.form.errors.self
    if (error.status === 404) return t.form.errors.closed
  }
  return t.form.errors.unknown
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

export function ReferralForm({
  openings,
  openingId,
  onCancel,
  onSent,
  send = refer,
}: {
  openings: readonly ReferableOpening[]
  openingId: string | null
  onCancel: () => void
  onSent: (referral: Referral) => void
  send?: (input: ReferralInput) => Promise<Referral>
}) {
  const [input, setInput] = useState<ReferralInput>({
    openingId: openingId ?? (openings.length === 1 ? (openings[0]?.id ?? '') : ''),
    name: '',
    email: '',
    linkedinUrl: null,
    note: null,
  })
  const [errors, setErrors] = useState<FormErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const failureId = useId()
  const set = (key: keyof ReferralInput) => (value: string) => {
    setInput((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const found = validateReferral(input)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSending(true)
    setFailure(null)
    try {
      onSent(
        await send({
          openingId: input.openingId,
          name: input.name.trim(),
          email: input.email.trim(),
          linkedinUrl: input.linkedinUrl?.trim() || null,
          note: input.note?.trim() || null,
        }),
      )
    } catch (error) {
      setFailure(failureOf(error))
    } finally {
      setSending(false)
    }
  }
  const first = firstName(input.name)
  return (
    <form className="ref-form" noValidate onSubmit={(event) => void submit(event)}>
      <Select
        label={t.form.opening}
        name="openingId"
        placeholder={t.form.openingPlaceholder}
        options={openings.map((opening) => ({ value: opening.id, label: opening.title }))}
        value={input.openingId || null}
        error={errors.openingId}
        onChange={set('openingId')}
      />
      <TextField
        label={t.form.name}
        name="name"
        value={input.name}
        error={errors.name}
        autoComplete="off"
        onChange={set('name')}
      />
      <TextField
        label={t.form.email}
        name="email"
        type="email"
        value={input.email}
        hint={t.form.emailHint}
        error={errors.email}
        autoComplete="off"
        onChange={set('email')}
      />
      <TextField
        label={t.form.linkedin}
        name="linkedinUrl"
        value={input.linkedinUrl ?? ''}
        placeholder={t.form.linkedinPlaceholder}
        onChange={set('linkedinUrl')}
      />
      <TextField
        label={t.form.note}
        name="note"
        value={input.note ?? ''}
        hint={t.form.noteHint}
        multiline
        onChange={set('note')}
      />
      {failure ? (
        <p id={failureId} className="ref-error" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="ref-form-actions">
        <Button type="submit" variant="primary" disabled={sending}>
          {sending ? t.form.sending : first ? interpolate(t.form.sendTo, { name: first }) : t.form.send}
        </Button>
        <Button type="button" onClick={onCancel}>
          {t.form.cancel}
        </Button>
      </div>
    </form>
  )
}

export function MyReferralsPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [round, setRound] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const load = useCallback(
    (signal: AbortSignal) => {
      void round
      return loadMyReferrals(signal)
    },
    [round],
  )
  const resource = useResource(load)
  const asking = location.pathname.endsWith('/new')
  const close = () => navigate(referralsBase)

  useEffect(() => {
    document.title = pageTitle(t.title)
  }, [])

  return (
    <>
      <header className="e-top">
        <span className="rc-crumb" aria-current="page">
          {t.title}
        </span>
      </header>
      <div className="e-body">
        {resource.status === 'loading' ? (
          <MineLoading eyebrow={t.eyebrow} title={t.title} label={t.loading} />
        ) : (
          <ResourceView resource={resource} loading={t.loading} shape="groups" error={t.failure}>
            {(data) => (
              <>
                <MyReferralsView
                  data={data}
                  notice={notice}
                  onResent={(referral) => {
                    setNotice(interpolate(t.resent, { name: firstName(referral.name) }))
                    setRound((current) => current + 1)
                  }}
                />
                <Dialog
                  open={asking}
                  onClose={close}
                  title={t.form.title}
                  description={t.form.description}
                  side="right"
                  className="ref-sheet"
                >
                  <ReferralForm
                    key={params.get('opening') ?? 'any'}
                    openings={data.openings}
                    openingId={params.get('opening')}
                    onCancel={close}
                    onSent={(referral) => {
                      setNotice(interpolate(t.form.sent, { name: firstName(referral.name) }))
                      setRound((current) => current + 1)
                      close()
                    }}
                  />
                </Dialog>
              </>
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}
