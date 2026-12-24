import { EnvelopeSimple } from '@phosphor-icons/react'
import { useParams } from 'react-router'
import { emailSubject } from '../../../../src/admission/email-starter.js'
import { scheduledEmail } from '../../../../src/flows/model.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { canRunAdmissions } from './access.js'
import { type AdmissionData, Crumb, firstOf, loadAdmissionData } from './admission-page.js'
import { approveJourneyStep, runStep, type StepView } from './api.js'
import {
  CopyText,
  EditButton,
  EmailSheet,
  lowerDay,
  SideSection,
  TemplateSection,
  useLetter,
} from './email-sheet.js'
import { emailOutput, emailState, emailTitle, isEmail } from './emails.js'
import { messages } from './messages.js'
import { fullName, localDate, personName } from './view.js'

const text = messages.emails.page
const PAY_MARK = '{remuneracao}'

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
  const letter = useLetter(draft, decides, onChanged)
  const { busy, edited, editing } = letter
  const approve = () =>
    letter.submit((changed) => approveJourneyStep(view.request.id, step.key, changed, fetcher))
  const side = text.side
  return (
    <EmailSheet
      crumb={
        <Crumb
          name={fullName(view.request, record)}
          to={`/admissions/${encodeURIComponent(view.request.id)}`}
          page={emailTitle(step.definition.name)}
        />
      }
      title={emailTitle(step.definition.name)}
      summary={emailSummary(step, name, today)}
      subject={emailSubject(step.definition.name)}
      letter={letter}
      editable={editable}
      shown={(value) => value.replaceAll(PAY_MARK, text.payInText)}
      actions={
        <>
          {editable ? <EditButton letter={letter} /> : null}
          {state === 'failed' && draft ? <CopyText value={draft} /> : null}
          {state === 'failed' && step.status === 'waiting' && draft && runs ? (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => letter.run(() => runStep(view.request.id, step.key, 'complete', fetcher))}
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
    >
      <SideSection title={side.to}>
        <p>{interpolate(side.toText, { name })}</p>
      </SideSection>
      {draft.includes(PAY_MARK) ? (
        <SideSection title={side.pay}>
          <p>{side.payText}</p>
        </SideSection>
      ) : null}
      {output.agenda && !output.sentAt ? (
        <SideSection title={side.agenda}>
          <p>{side.agendaText}</p>
        </SideSection>
      ) : null}
      {view.template && editable ? (
        <TemplateSection templateId={view.template.id} stepName={step.definition.name} name={name} />
      ) : null}
    </EmailSheet>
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
