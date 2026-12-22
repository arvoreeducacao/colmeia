import { Info, WarningCircle } from '@phosphor-icons/react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { HelpTip } from '../../ui/help-tip.js'
import type { OverviewStep, TrackOverview } from './api.js'
import { emailMessages } from './email-messages.js'
import { planShort, planSummary } from './email-plan.js'
import {
  type EmailAction,
  type EmailBoard,
  type EmailErrorCode,
  type EmailStatus,
  errorCode,
  type Funnel,
  runEmails,
  type TrackEmails,
} from './emails-api.js'
import './emails.css'

const text = emailMessages

const funnelSteps: (keyof Funnel)[] = ['planned', 'sent', 'clicked', 'submitted', 'reported']

export function formatMoment(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })
    .format(new Date(value))
    .replace('.', '')
}

export function actionsFor(status: EmailStatus): EmailAction[] {
  if (status === 'idle' || status === 'finished') return ['start']
  if (status === 'running') return ['pause', 'finish']
  return ['resume', 'finish']
}

export function sendingNote(sending: EmailBoard['sending']): string {
  if (!sending.enabled) return text.sending.off
  return sending.testOnly ? text.sending.testOnly : text.sending.on
}

export function emailStepTitle(
  step: Extract<OverviewStep, { kind: 'email' }>,
  scenarios: EmailBoard['scenarios'] | undefined,
): string {
  if (step.email.type === 'plain') return interpolate(text.steps.plainTitle, { subject: step.email.subject })
  if (!scenarios) return text.steps.baitPending
  const names = step.email.scenarioKeys.map(
    (key) => scenarios.find((scenario) => scenario.key === key)?.label ?? key,
  )
  return interpolate(text.steps.baitTitle, { names: names.join(', ') })
}

export function emailTiming(track: Pick<TrackOverview, 'units'>, stepId: string, plan: TrackEmails['plan']) {
  const steps = track.units.flatMap((unit) => unit.steps)
  const index = steps.findIndex((step) => step.id === stepId)
  const before = steps.slice(0, Math.max(0, index))
  const previousEmail = [...before].reverse().find((step) => step.kind === 'email')
  const lessonsBetween = before
    .slice(previousEmail ? before.lastIndexOf(previousEmail) + 1 : 0)
    .some((step) => step.kind !== 'email')
  if (lessonsBetween) return text.steps.afterLessons
  if (!previousEmail) return interpolate(text.steps.first, { days: plan.windowDays })
  return interpolate(text.steps.next, { days: plan.gapDays })
}

function FunnelList({ funnel, logged }: { funnel: Funnel; logged: boolean }) {
  return (
    <dl className="ph-funnel">
      {funnelSteps.map((step) => (
        <div key={step} className={`ph-step ph-${step}`}>
          <dt>{logged && step === 'sent' ? text.panel.logged : text.panel.funnel[step]}</dt>
          <dd className="e-num">
            {funnel[step] ?? (
              <>
                <span aria-hidden="true">—</span>
                <span className="e-visually-hidden">{text.panel.hidden}</span>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function EmailsPanel({
  trackId,
  emails,
  sending,
  afterLessons,
  onChanged,
}: {
  trackId: string
  emails: TrackEmails
  sending: EmailBoard['sending'] | null
  afterLessons: boolean
  onChanged: () => void
}) {
  const [confirming, setConfirming] = useState<'start' | 'finish' | null>(null)
  const askRef = useRef<HTMLParagraphElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const lastAsked = useRef<'start' | 'finish' | null>(null)
  useEffect(() => {
    if (confirming) {
      lastAsked.current = confirming
      askRef.current?.focus()
      return
    }
    if (!lastAsked.current) return
    actionsRef.current?.querySelector<HTMLElement>(`[data-action="${lastAsked.current}"]`)?.focus()
    lastAsked.current = null
  }, [confirming])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<EmailErrorCode | null>(null)
  const run = async (action: EmailAction) => {
    setBusy(true)
    setProblem(null)
    try {
      await runEmails(trackId, action)
      setConfirming(null)
      onChanged()
    } catch (error) {
      setProblem(errorCode(error))
    } finally {
      setBusy(false)
    }
  }
  const meta = [
    planShort(emails.plan, emails.steps),
    emails.status !== 'idle' ? interpolate(text.panel.round, { round: emails.round }) : null,
    emails.nextSendAt ? interpolate(text.panel.next, { date: formatMoment(emails.nextSendAt) }) : null,
    emails.nextRoundAt ? interpolate(text.panel.nextRound, { date: formatMoment(emails.nextRoundAt) }) : null,
  ].filter(Boolean)
  const actions = actionsFor(emails.status)
  return (
    <section className="e-card ph-campaign" aria-labelledby={`emails-${trackId}`}>
      <div className="ph-campaign-head">
        <h2 className="ph-campaign-name ph-h" id={`emails-${trackId}`}>
          {text.panel.title}
          <HelpTip label={text.panel.helpLabel} text={text.panel.help} />
        </h2>
        <Chip outlined={emails.status !== 'running'}>{text.panel.status[emails.status]}</Chip>
      </div>
      <p className="e-muted ph-campaign-meta">
        {meta.map((part, index) => (
          <Fragment key={part}>
            {index > 0 ? ' · ' : null}
            <span>{part}</span>
          </Fragment>
        ))}
      </p>
      {sending ? (
        <p className={sending.enabled ? 'ph-sending' : 'ph-sending ph-sending-off'}>
          {sending.enabled ? <Info aria-hidden="true" /> : <WarningCircle aria-hidden="true" />}
          {sendingNote(sending)}
        </p>
      ) : null}
      {emails.status === 'idle' ? null : (
        <FunnelList funnel={emails.funnel} logged={sending !== null && !sending.enabled} />
      )}
      {confirming ? (
        <div
          className="ph-confirm"
          role="alertdialog"
          aria-modal="false"
          aria-labelledby={`emails-ask-${trackId}`}
        >
          <p id={`emails-ask-${trackId}`} ref={askRef} tabIndex={-1} className="ph-confirm-text">
            {confirming === 'start'
              ? interpolate(text.panel.confirmStart, {
                  summary: planSummary(emails.plan, emails.steps, afterLessons),
                })
              : text.panel.confirmFinish}
          </p>
          <div className="ph-actions">
            <Button variant="primary" disabled={busy} onClick={() => void run(confirming)}>
              {confirming === 'start' ? text.panel.confirmYes : text.panel.confirmFinishYes}
            </Button>
            <Button disabled={busy} onClick={() => setConfirming(null)}>
              {text.panel.confirmNo}
            </Button>
          </div>
        </div>
      ) : (
        <div className="ph-actions" ref={actionsRef}>
          {actions.map((action) => (
            <Button
              key={action}
              data-action={action}
              variant={action === 'start' ? 'primary' : 'default'}
              disabled={busy}
              onClick={() =>
                action === 'start' || action === 'finish' ? setConfirming(action) : void run(action)
              }
            >
              {text.panel.actions[action]}
            </Button>
          ))}
        </div>
      )}
      {problem ? (
        <p className="ph-error" role="alert">
          {text.panel.failed[problem]}
        </p>
      ) : null}
    </section>
  )
}
