import { EnvelopeSimple, Warning } from '@phosphor-icons/react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { emailSubject } from '../../../../src/admission/email-starter.js'
import { scheduledEmail } from '../../../../src/flows/model.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { canRunAdmissions } from './access.js'
import { type AdmissionData, Crumb, firstOf, loadAdmissionData } from './admission-page.js'
import { approveJourneyStep, runStep, type StepView } from './api.js'
import { emailOutput, emailState, emailTitle, isEmail } from './emails.js'
import { Editor, markedParts, templateLink, unfinished } from './journey-step.js'
import { messages } from './messages.js'
import { dayLabel, fullName, localDate, personName } from './view.js'
import '../recruiting/my-openings.css'

const text = messages.emails.page
const PAY_MARK = '{remuneracao}'

const lowerDay = (date: string) => {
  const label = dayLabel(date)
  return label.charAt(0).toLowerCase() + label.slice(1)
}

export function emailSummary(step: StepView, name: string, today: string): string {
  const state = emailState(step)
  const { sentAt } = emailOutput(step)
  if (sentAt) return interpolate(text.summary.sent, { name, date: lowerDay(localDate(sentAt)) })
  if (state === 'byHand') return text.summary.byHand
  if (state === 'failed') return interpolate(text.summary.failed, { name })
  if (state === 'later' || state === 'skipped') return text.summary.later
  const ahead = scheduledEmail(step.definition) && step.dueDate !== null && step.dueDate >= today
  if (state === 'scheduled' && step.dueDate)
    return interpolate(text.summary.scheduled, { name, date: lowerDay(step.dueDate) })
  if (!step.canDecide) return interpolate(text.summary.others, { name })
  return ahead && step.dueDate
    ? interpolate(text.summary.onDate, { name, date: lowerDay(step.dueDate) })
    : interpolate(text.summary.now, { name })
}

function Body({ value }: { value: string }) {
  return (
    <div className="adm-email-text">
      {markedParts(value).map((part) =>
        part.mark ? <mark key={part.start}>{part.text}</mark> : <span key={part.start}>{part.text}</span>,
      )}
    </div>
  )
}

function CopyText({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    >
      {copied ? text.copied : text.copy}
    </Button>
  )
}

export function EmailView({
  data,
  step,
  today,
  onChanged,
  runs = true,
  fetcher = fetch,
}: {
  data: AdmissionData
  step: StepView
  today: string
  runs?: boolean
  onChanged: () => void
  fetcher?: typeof fetch
}) {
  const { view, record } = data
  const output = emailOutput(step)
  const draft = output.draft ?? ''
  const state = emailState(step)
  const name = firstOf(personName(view.request, record))
  const decides = step.status === 'awaiting_approval' && step.canDecide
  const editable = decides || (state === 'scheduled' && runs)
  const [value, setValue] = useState(draft)
  const [editing, setEditing] = useState(decides && unfinished(draft))
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tried, setTried] = useState(false)
  const edited = value.trim() !== draft.trim()
  const missing = unfinished(value)
  const send = async (run: () => Promise<unknown>) => {
    setBusy(true)
    setFailed(false)
    try {
      await run()
      setEditing(false)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const approve = () => {
    if (missing || value.trim() === '') {
      setEditing(true)
      setTried(true)
      return
    }
    void send(() => approveJourneyStep(view.request.id, step.key, edited ? value.trim() : null, fetcher))
  }
  const side = text.side
  return (
    <>
      <Crumb
        name={fullName(view.request, record)}
        to={`/admissions/${encodeURIComponent(view.request.id)}`}
        page={emailTitle(step.definition.name)}
      />
      <div className="e-body">
        <ModelHead
          title={emailTitle(step.definition.name)}
          summary={emailSummary(step, name, today)}
          actions={
            <>
              {editable ? (
                <Button
                  disabled={busy}
                  onClick={() => {
                    if (editing) setValue(draft)
                    setEditing(!editing)
                  }}
                >
                  {editing ? (edited ? text.undo : text.closeEditing) : text.adjust}
                </Button>
              ) : null}
              {state === 'failed' && draft ? <CopyText value={draft} /> : null}
              {state === 'failed' && step.status === 'waiting' && draft && runs ? (
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => void send(() => runStep(view.request.id, step.key, 'complete', fetcher))}
                >
                  {text.done}
                </Button>
              ) : null}
              {decides ? (
                <Button variant="primary" disabled={busy} onClick={approve}>
                  {busy ? text.approving : text.approve}
                </Button>
              ) : null}
              {state === 'scheduled' && editing ? (
                <Button variant="primary" disabled={busy || !edited} onClick={approve}>
                  {busy ? text.saving : text.save}
                </Button>
              ) : null}
            </>
          }
        />
        {failed ? (
          <p className="adm-error" role="alert">
            {text.failed}
          </p>
        ) : null}
        <div className="adm-email-page">
          <article className="adm-email-main">
            {draft ? (
              <>
                <p className="adm-email-subject">
                  {interpolate(text.subject, { subject: emailSubject(step.definition.name) })}
                </p>
                {editing ? (
                  <Editor label={text.field} value={value} edited={edited} onChange={setValue} />
                ) : (
                  <Body value={value.replaceAll(PAY_MARK, text.payInText)} />
                )}
                {editable && missing ? (
                  <p className="adm-hint" role={tried ? 'alert' : undefined}>
                    <Warning aria-hidden="true" weight="bold" />
                    {messages.journeyStep.missing}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="mo-muted">{text.noText}</p>
            )}
          </article>
          <aside className="adm-email-side">
            <section>
              <h3>{side.to}</h3>
              <p>{interpolate(side.toText, { name })}</p>
            </section>
            {draft.includes(PAY_MARK) ? (
              <section>
                <h3>{side.pay}</h3>
                <p>{side.payText}</p>
              </section>
            ) : null}
            {output.agenda && !output.sentAt ? (
              <section>
                <h3>{side.agenda}</h3>
                <p>{side.agendaText}</p>
              </section>
            ) : null}
            {view.template && editable ? (
              <section>
                <h3>{side.template}</h3>
                <p>{interpolate(side.templateText, { name })}</p>
                <ButtonLink size="sm" to={templateLink(view.template.id, step.definition.name)}>
                  {side.openTemplate}
                </ButtonLink>
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </>
  )
}

export function EmailPage() {
  const { requestId = '', stepKey = '' } = useParams()
  const session = useSession()
  const { resource, reload } = useReloadable(() => (signal) => loadAdmissionData(requestId, signal))
  if (resource.status === 'ready') {
    const step = resource.data.view.steps.find((item) => item.key === stepKey && isEmail(item))
    if (step) {
      return (
        <EmailView
          key={`${step.key}:${step.status}:${emailOutput(step).draft ?? ''}`}
          data={resource.data}
          step={step}
          today={localDate(new Date())}
          onChanged={reload}
          runs={canRunAdmissions(session)}
        />
      )
    }
    return (
      <>
        <Crumb />
        <div className="e-body">
          <EmptyState
            icon={EnvelopeSimple}
            title={text.notFound.title}
            text={text.notFound.text}
            action={<ButtonLink to={`/admissions/${requestId}`}>{text.back}</ButtonLink>}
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
          shape="person"
          error={messages.page.failure}
        >
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
