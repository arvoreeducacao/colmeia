import { EnvelopeSimple } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { exitEmailSubject } from '../../../../src/offboarding/email-starter.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { canRunAdmissions } from '../admission/access.js'
import type { StepView } from '../admission/api.js'
import { emailSummary } from '../admission/email-page.js'
import {
  CopyText,
  EditButton,
  EmailSheet,
  SideSection,
  TemplateSection,
  useLetter,
} from '../admission/email-sheet.js'
import { emailOutput, emailState, emailTitle, isEmail } from '../admission/emails.js'
import { messages as admissionMessages } from '../admission/messages.js'
import { localDate } from '../admission/view.js'
import type { Mailbox } from '../recruiting/api/schemas.js'
import { MailboxNotice, needsConnect, startMailboxConnect } from '../recruiting/mailbox.js'
import { useRecruiting } from '../recruiting/recruiting-context.js'
import { useReloadable } from '../time/use-reloadable.js'
import { approveExitEmail, confirmContact, ExitEmailProblem } from './api.js'
import { messages } from './messages.js'
import { Crumb, loadOffboardingData, type OffboardingData } from './offboarding-page.js'
import { ContactLine, contactIsConfirmed } from './registration.js'
import { firstName } from './view.js'

const t = messages.emails
const page = admissionMessages.emails.page

export type SenderState = 'ready' | 'connect' | 'reconnect' | 'off'

export function senderState(mailbox: Mailbox | null): SenderState {
  if (!mailbox) return 'ready'
  if (!mailbox.available) return 'off'
  if (mailbox.needsReconnect) return 'reconnect'
  return needsConnect(mailbox) ? 'connect' : 'ready'
}

const storageKey = (letterId: string) => `colmeia.exitEmail:${letterId}`

function keptText(letterId: string): string | null {
  try {
    return sessionStorage.getItem(storageKey(letterId))
  } catch {
    return null
  }
}

function keepText(letterId: string, text: string | null): void {
  if (text === null) return
  try {
    sessionStorage.setItem(storageKey(letterId), text)
  } catch {}
}

function forgetText(letterId: string): void {
  try {
    sessionStorage.removeItem(storageKey(letterId))
  } catch {}
}

const problemOf = (error: unknown): string =>
  error instanceof ExitEmailProblem && error.code in t.problems
    ? t.problems[error.code as keyof typeof t.problems]
    : page.failed

function summaryOf(
  step: StepView,
  name: string,
  today: string,
  facts: { confirmed: boolean; sender: SenderState; acts: boolean },
): string {
  const s = t.summary
  const state = emailState(step)
  if (state === 'skipped') return s.skipped
  if (state === 'byHand') return s.byHand
  if (state === 'later') return step.status === 'waiting' && step.note ? step.note : s.later
  if (facts.acts && !facts.confirmed) return interpolate(s.confirmFirst, { name })
  if (facts.acts && (facts.sender === 'connect' || facts.sender === 'reconnect')) return s.connectFirst
  if (facts.acts && facts.sender === 'off') return s.noChannel
  if (state === 'failed') return interpolate(s.failed, { name })
  return emailSummary(step, name, today)
}

function Sender({ mailbox, state }: { mailbox: Mailbox | null; state: SenderState }) {
  if (state === 'ready')
    return mailbox?.email ? <p>{interpolate(t.fromText, { email: mailbox.email })}</p> : null
  return (
    <p>
      <StatusDot status="warn" /> {state === 'off' ? t.off : state === 'connect' ? t.notConnected : t.expired}
    </p>
  )
}

export function ExitEmailView({
  data,
  step,
  mailbox,
  today,
  runs,
  onChanged,
  onConnect,
  kept = null,
  approve = approveExitEmail,
}: {
  data: OffboardingData
  step: StepView
  mailbox: Mailbox | null
  today: string
  runs: boolean
  onChanged: () => void
  onConnect: (edited: string | null) => void
  kept?: string | null
  approve?: typeof approveExitEmail
}) {
  const { view, details } = data
  const { request } = view
  const fullName = details?.person.name ?? ''
  const name = firstName(fullName)
  const draft = emailOutput(step).draft ?? ''
  const state = emailState(step)
  const decides = step.status === 'awaiting_approval' && step.canDecide
  const failed = state === 'failed' && step.status === 'waiting' && draft !== '' && runs
  const acts = decides || failed
  const editable = acts || (state === 'scheduled' && runs)
  const confirmed = details !== null && contactIsConfirmed(details)
  const sender = senderState(mailbox)
  const letter = useLetter(draft, decides, onChanged, problemOf, kept)
  const { busy, edited, editing } = letter
  const send = (byHand = false) => letter.submit((text) => approve(request.id, step.key, { text, byHand }))
  const byHand = acts && confirmed && (failed || sender !== 'ready')
  return (
    <EmailSheet
      crumb={
        <Crumb
          name={fullName}
          inside={{
            to: `/offboardings/${encodeURIComponent(request.id)}?phase=last_day`,
            label: emailTitle(step.definition.name),
          }}
        />
      }
      title={emailTitle(step.definition.name)}
      summary={summaryOf(step, name, today, { confirmed, sender, acts })}
      subject={exitEmailSubject(step.definition.name)}
      letter={letter}
      editable={editable}
      byAi={false}
      empty={state === 'skipped' ? t.summary.skipped : page.noText}
      actions={
        <>
          {editable ? <EditButton letter={letter} /> : null}
          {byHand ? (
            <>
              <CopyText value={letter.value} />
              <Button
                variant={sender === 'off' ? 'primary' : 'default'}
                disabled={busy}
                onClick={() => send(true)}
              >
                {t.sentByHand}
              </Button>
            </>
          ) : null}
          {acts && confirmed && (sender === 'connect' || sender === 'reconnect') ? (
            <Button variant="primary" disabled={busy} onClick={() => onConnect(edited ? letter.value : null)}>
              {sender === 'connect' ? t.connect : t.reconnect}
            </Button>
          ) : null}
          {acts && (sender === 'ready' || !confirmed) ? (
            <Button variant="primary" disabled={busy || !confirmed} onClick={() => send()}>
              {failed ? (busy ? t.sending : t.resend) : busy ? page.approving : page.approve}
            </Button>
          ) : null}
          {state === 'scheduled' && editing ? (
            <Button variant="primary" disabled={busy || !edited} onClick={() => send()}>
              {busy ? page.saving : page.save}
            </Button>
          ) : null}
        </>
      }
    >
      {details ? (
        <SideSection title={page.side.to}>
          <ContactLine
            contact={details.contact}
            canChange={editable}
            save={async (email) => {
              await confirmContact(request.id, email)
              onChanged()
            }}
          />
        </SideSection>
      ) : null}
      {editable && (sender !== 'ready' || mailbox?.email) ? (
        <SideSection title={t.from}>
          <Sender mailbox={mailbox} state={sender} />
        </SideSection>
      ) : null}
      {view.template && editable ? (
        <TemplateSection templateId={view.template.id} stepName={step.definition.name} name={name} />
      ) : null}
    </EmailSheet>
  )
}

export function ExitEmailPage() {
  const { requestId = '', stepKey = '' } = useParams()
  const session = useSession()
  const { client } = useRecruiting()
  const letterId = `${requestId}:${stepKey}`
  const [kept] = useState(() => keptText(letterId))
  useEffect(() => forgetText(letterId), [letterId])
  const { resource, reload } = useReloadable(() => async (signal) => {
    const [data, mailbox] = await Promise.all([
      loadOffboardingData(requestId, signal),
      client.getMailbox().catch(() => null),
    ])
    return { data, mailbox }
  })
  if (resource.status === 'ready') {
    const { data, mailbox } = resource.data
    const step = data.details
      ? data.view.steps.find((item) => item.key === stepKey && isEmail(item))
      : undefined
    if (step)
      return (
        <>
          <MailboxNotice connected={t.connected} />
          <ExitEmailView
            key={`${step.key}:${step.status}:${emailOutput(step).draft ?? ''}`}
            data={data}
            step={step}
            mailbox={mailbox}
            today={localDate(new Date())}
            runs={canRunAdmissions(session)}
            onChanged={reload}
            kept={kept}
            onConnect={(text) => {
              keepText(letterId, text)
              startMailboxConnect(client)
            }}
          />
        </>
      )
    return (
      <>
        <Crumb />
        <div className="e-body">
          <EmptyState
            icon={EnvelopeSimple}
            title={t.notFound.title}
            text={t.notFound.text}
            action={<ButtonLink to={`/offboardings/${requestId}`}>{t.notFound.back}</ButtonLink>}
          />
        </div>
      </>
    )
  }
  return (
    <>
      <Crumb />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={messages.page.loading}
          shape="detail"
          heading
          rows={2}
          error={messages.page.failure}
        >
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
