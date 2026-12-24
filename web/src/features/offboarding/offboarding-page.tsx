import { CaretRight, Check, ExclamationMark, HourglassMedium, Minus } from '@phosphor-icons/react'
import { useEffect } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { z } from 'zod'
import { approvalIsClosed, askedByLeaver } from '../../../../src/offboarding/model.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { AiMark } from '../../ui/ai.js'
import { ButtonLink } from '../../ui/button.js'
import { ResourceView } from '../../ui/resource-view.js'
import { canRunAdmissions } from '../admission/access.js'
import { loadAdmission, type RequestView, type StepView } from '../admission/api.js'
import { EmailList } from '../admission/email-list.js'
import { emailOutput, isEmail } from '../admission/emails.js'
import { HandoffText } from '../admission/handoff-text.js'
import { JourneyTabs } from '../admission/journey-tabs.js'
import { messages as admissionMessages } from '../admission/messages.js'
import { leadsDecision, StepActions } from '../admission/step-actions.js'
import {
  byAction,
  handoffDraft,
  localDate,
  nameInTitle,
  phases,
  type StepTone,
  stepNote,
  stepWhen,
  toneOf,
} from '../admission/view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { loadDetails, type OffboardingDetails, runMail } from './api.js'
import {
  approvalOf,
  ConversationBody,
  type CutPlan,
  cutoffMoves,
  cutoffOf,
  cutPlanOf,
  filesOf,
  informNote,
  mailOf,
  messageToApprove,
} from './cutoff.js'
import { ExitActions } from './exit-actions.js'
import {
  currentExitPhase,
  type ExitPhase,
  exitEmailRoute,
  exitPhaseDates,
  exitPhaseOf,
  exitPhases,
  isTalkRecord,
  talkRoute,
  waitingInExit,
} from './exit-journey.js'
import { LeaverFilesLine } from './files-line.js'
import { ChooseReceiver, MailRouteLine } from './mail-route.js'
import { messages } from './messages.js'
import { ContactPanel, Registration } from './registration.js'
import { type SeveranceActions, SeverancePanel, severanceActions } from './severance-panel.js'
import { expectedDay, firstName, leavingTitle } from './view.js'

const text = messages.page

export type OffboardingData = { view: RequestView; details: OffboardingDetails | null }

export async function loadOffboardingData(requestId: string, signal: AbortSignal): Promise<OffboardingData> {
  const [view, details] = await Promise.all([
    loadAdmission(requestId, signal),
    loadDetails(requestId, signal),
  ])
  return { view, details }
}

export function Crumb({ name, inside }: { name?: string; inside?: { to: string; label: string } }) {
  return (
    <header className="e-top">
      <nav aria-label={messages.list.title} className="adm-crumb">
        <Link className="adm-crumb-link" to="/offboardings">
          {text.crumb}
        </Link>
        {name ? (
          <>
            <CaretRight aria-hidden="true" />
            {inside ? (
              <>
                <Link className="adm-crumb-link" to={inside.to}>
                  {name}
                </Link>
                <CaretRight aria-hidden="true" />
                <span aria-current="page">{inside.label}</span>
              </>
            ) : (
              <span aria-current="page">{name}</span>
            )}
          </>
        ) : null}
      </nav>
    </header>
  )
}

const toneIcons = {
  done: Check,
  skipped: Minus,
  attention: ExclamationMark,
  agent: HourglassMedium,
  next: HourglassMedium,
} as const

const techBotOutput = z.object({
  techBot: z
    .array(
      z.object({
        system: z.string(),
        state: z.enum(['has_access', 'likely', 'not_checked', 'clean', 'revoked', 'failed']),
      }),
    )
    .default([]),
})

export function TechBotFacts({ step }: { step: StepView }) {
  if (step.definition.action !== 'end_contract') return null
  const parsed = techBotOutput.safeParse(step.output)
  if (!parsed.success || parsed.data.techBot.length === 0) return null
  return (
    <dl className="of-facts of-bot" aria-label={text.techBot.label}>
      {parsed.data.techBot.map((item) => (
        <div key={item.system}>
          <dt>{item.system}</dt>
          <dd>{text.techBot.states[item.state]}</dd>
        </div>
      ))}
    </dl>
  )
}

const severanceShown = (step: StepView, details: OffboardingDetails | null): details is OffboardingDetails =>
  details !== null &&
  details.severance.length > 0 &&
  (step.status === 'awaiting_approval' ||
    step.status === 'done' ||
    (step.status === 'waiting' && details.adjust !== null))

type Leaving = {
  id: string | null
  name: string
  plan: CutPlan | null
  cutoff: ReturnType<typeof cutoffOf>
  mail: ReturnType<typeof mailOf>
  approval: ReturnType<typeof approvalOf>
  files: ReturnType<typeof filesOf>
  open: boolean
  accessStep: boolean
}

function AfterTheTalk({
  requestId,
  step,
  leaving,
  viewerId,
  peopleTeam,
  onChanged,
}: {
  requestId: string
  step: StepView
  leaving: Leaving
  viewerId: string | null
  peopleTeam: boolean
  onChanged: () => void
}) {
  const { cutoff, mail } = leaving
  const { action } = step.definition
  const home = peopleTeam && leaving.accessStep ? 'request_revoke' : 'prepare_conversation'
  if (!cutoff || !leaving.open || action !== home) return null
  if (home === 'prepare_conversation' && !step.canAct) return null
  const name = firstName(leaving.name)
  const shared = { requestId, name, leaverId: leaving.id, viewerId, peopleTeam, onChanged }
  return (
    <>
      {!mail && !peopleTeam ? (
        <ChooseReceiver {...shared} current={null} />
      ) : (
        <MailRouteLine
          {...shared}
          route={mail}
          approval={leaving.approval}
          leader={cutoff.confirmedByName}
          approved={action !== 'request_revoke' || step.status === 'done' || step.status === 'skipped'}
        />
      )}
      {leaving.files ? (
        <LeaverFilesLine
          requestId={requestId}
          name={name}
          left={leaving.files}
          leader={cutoff.confirmedByName}
          peopleTeam={peopleTeam}
          onChanged={onChanged}
        />
      ) : null}
    </>
  )
}

function TalkLink({ requestId, step, reads }: { requestId: string; step: StepView; reads: boolean }) {
  const opens = step.status === 'done' && reads
  if (!opens && !(step.status === 'waiting' && step.canAct)) return null
  return (
    <div className="adm-step-actions">
      <ButtonLink size="sm" variant="default" to={talkRoute(requestId)}>
        {opens ? messages.talk.read : messages.talk.record}
      </ButtonLink>
    </div>
  )
}

function StepRow({
  requestId,
  step,
  details,
  today,
  peopleTeam,
  actions,
  lead,
  leaving,
  viewerId,
  onChanged,
}: {
  requestId: string
  step: StepView
  leaving: Leaving
  viewerId: string | null
  details: OffboardingDetails | null
  today: string
  peopleTeam: boolean
  actions: SeveranceActions
  lead: boolean
  onChanged: () => void
}) {
  const tone: StepTone = toneOf(step)
  const handoff = handoffDraft(step) ?? messageToApprove(step)
  const Icon = toneIcons[tone]
  const severance = step.definition.action === 'prepare_severance' && severanceShown(step, details)
  const talk =
    step.definition.action === 'prepare_conversation' &&
    (cutoffOf([step]) !== null || (step.status === 'waiting' && leaving.plan !== null))
  const note =
    severance || talk
      ? null
      : (informNote(step, leaving.cutoff, leaving.name) ??
        stepNote(step, text.outsidePlan) ??
        step.definition.detail)
  const asksMail =
    step.definition.action === 'request_revoke' &&
    (leaving.approval === null || approvalIsClosed(leaving.approval)) &&
    leaving.mail?.to !== null &&
    leaving.mail?.state === 'asked'
  const look = tone === 'agent' ? 'working' : tone
  return (
    <li className={`adm-step adm-${look}`}>
      <span className="adm-step-date">{stepWhen(step)}</span>
      <span className="adm-step-icon">
        {tone === 'agent' ? (
          <AiMark state={step.status === 'running' ? 'working' : 'idle'} />
        ) : (
          <Icon aria-hidden="true" weight="bold" />
        )}
      </span>
      <div className="adm-step-body">
        <b>{step.definition.name}</b>
        <span className="e-visually-hidden">: {admissionMessages.step.states[tone]}.</span>
        {note ? <small>{note}</small> : null}
        {talk ? (
          <ConversationBody
            requestId={requestId}
            step={step}
            plan={leaving.plan}
            viewerId={viewerId}
            peopleTeam={peopleTeam}
            name={leaving.name}
            open={leaving.open}
            onChanged={onChanged}
          />
        ) : null}
        <AfterTheTalk
          requestId={requestId}
          step={step}
          leaving={leaving}
          viewerId={viewerId}
          peopleTeam={peopleTeam}
          onChanged={onChanged}
        />
        <TechBotFacts step={step} />
        {handoff ? <HandoffText draft={handoff} /> : null}
        {step.approval && tone !== 'done' && tone !== 'skipped' ? (
          <span className="adm-step-meta">
            <span className="of-step-role">{messages.approvalBy[step.approval]}</span>
          </span>
        ) : null}
        {severance && details ? (
          <SeverancePanel
            step={step}
            details={details}
            today={today}
            peopleTeam={peopleTeam}
            actions={actions}
            onChanged={onChanged}
          />
        ) : isTalkRecord(step) ? (
          <TalkLink requestId={requestId} step={step} reads={details !== null} />
        ) : talk ? null : (
          <StepActions
            requestId={requestId}
            step={step}
            onChanged={onChanged}
            lead={lead}
            approveLabel={
              step.definition.action === 'request_revoke' && leaving.cutoff
                ? asksMail
                  ? messages.mail.approveBoth
                  : messages.mail.approveAccess
                : undefined
            }
            beforeApprove={asksMail ? () => runMail(requestId, 'confirm') : undefined}
          />
        )}
      </div>
    </li>
  )
}

function emailDetails({ request, steps }: RequestView): (step: StepView) => string | null {
  const talk = byAction(steps, 'prepare_conversation')
  const waitsForTalk = !askedByLeaver(request) && talk !== undefined && talk.status !== 'done'
  return (step) => {
    if (step.status === 'pending' && waitsForTalk) return messages.emails.waitsForTalk
    if (step.status === 'waiting' && !emailOutput(step).draft) return step.note
    return step.definition.detail
  }
}

export function OffboardingView({
  data,
  today,
  peopleTeam,
  viewerId = null,
  onChanged,
  actionsFor = severanceActions,
}: {
  data: OffboardingData
  viewerId?: string | null
  today: string
  peopleTeam: boolean
  onChanged: () => void
  actionsFor?: (requestId: string, stepKey: string) => SeveranceActions
}) {
  const { view, details } = data
  const { request } = view
  const name = details?.person.name ?? nameInTitle(request.title)
  const lastDay = details?.lastDay ?? request.anchorDate
  const open = request.status === 'running' || request.status === 'planning'
  const leaving: Leaving = {
    id: request.personId,
    name,
    plan: cutPlanOf(view.steps, name, today),
    cutoff: cutoffOf(view.steps),
    mail: mailOf(view.steps),
    approval: approvalOf(view.steps),
    files: filesOf(view.steps),
    open,
    accessStep: byAction(view.steps, 'request_revoke') !== undefined,
  }
  const severance = byAction(view.steps, 'prepare_severance')
  const actions = actionsFor(request.id, severance?.key ?? 'severance')
  const severanceDecides = severance?.canDecide === true && severanceShown(severance, details)
  const [params] = useSearchParams()
  const phase =
    exitPhases.find((candidate) => candidate === params.get('phase')) ??
    currentExitPhase(view.steps, lastDay, today, peopleTeam && leaving.accessStep)
  const dates = exitPhaseDates(view.steps, lastDay, expectedDay(details?.asks ?? [])?.lastDay)
  const hrefOf = (id: ExitPhase) => `/offboardings/${encodeURIComponent(request.id)}?phase=${id}`
  const emails = details ? view.steps.filter(isEmail) : []
  const steps = view.steps.filter((step) => !isEmail(step) && exitPhaseOf(step) === phase)
  const planWaits = request.status === 'awaiting_plan_approval'
  const leadKey = severanceDecides
    ? null
    : (phases(steps)
        .flatMap((group) => group.steps)
        .find(leadsDecision)?.key ?? null)
  return (
    <>
      <Crumb name={name} />
      <div className="adm">
        <section className="adm-main">
          <div className="adm-who">
            <div className="adm-who-text">
              <p className="e-model-eyebrow">{text.eyebrow}</p>
              <h1 className="e-model-title">{leavingTitle(name, lastDay, today, details?.asks)}</h1>
              <p className="adm-who-meta">
                <span className="adm-agent">
                  <AiMark />
                  {text.agent}
                </span>
                {view.template ? (
                  <span>{interpolate(text.template, { name: view.template.name })}</span>
                ) : null}
              </p>
            </div>
            <ExitActions
              view={view}
              details={details}
              name={firstName(name)}
              canCancel={peopleTeam && (open || planWaits) && !(lastDay && today > lastDay)}
              onChanged={onChanged}
            />
          </div>
          <JourneyTabs
            label={messages.journey.label}
            current={phase}
            tabs={exitPhases.map((id) => ({
              id,
              name: messages.journey.phases[id],
              when: dates[id],
              waiting: waitingInExit(view.steps, id),
              to: hrefOf(id),
            }))}
          />
          {open || (planWaits && view.canDecidePlan) ? null : (
            <p className="adm-closed" role="status">
              {planWaits
                ? text.planWaits
                : interpolate(text.closed, { status: admissionMessages.requestStatus[request.status] })}
            </p>
          )}
          {details || peopleTeam ? null : <p className="adm-follows">{text.reasonWithPeople}</p>}
          <div className={phase === 'last_day' && details ? 'jo-columns' : undefined}>
            <div className="jo-main">
              {details && phase === 'talk' ? (
                <Registration
                  details={details}
                  peopleTeam={peopleTeam}
                  open={open || planWaits}
                  onChanged={onChanged}
                />
              ) : null}
              {phase === 'last_day' && emails.length > 0 ? (
                <EmailList
                  requestId={request.id}
                  name={firstName(name)}
                  emails={emails}
                  routeOf={exitEmailRoute}
                  detailOf={emailDetails(view)}
                />
              ) : null}
              <section className="mo-group" aria-labelledby="of-steps">
                <h2 className="mo-group-title jo-title" id="of-steps">
                  {messages.journey.steps}
                </h2>
                {steps.length === 0 ? <p className="mo-muted">{messages.journey.none}</p> : null}
                <ul className="adm-steps">
                  {phases(steps)
                    .flatMap((group) => group.steps)
                    .map((step) => (
                      <StepRow
                        key={step.key}
                        requestId={request.id}
                        step={step}
                        details={details}
                        today={today}
                        peopleTeam={peopleTeam}
                        actions={actions}
                        leaving={leaving}
                        viewerId={viewerId}
                        lead={step.key === leadKey}
                        onChanged={onChanged}
                      />
                    ))}
                </ul>
              </section>
            </div>
            {phase === 'last_day' && details ? (
              <aside className="jo-side">
                <ContactPanel details={details} canChange={peopleTeam && open} onChanged={onChanged} />
              </aside>
            ) : null}
          </div>
        </section>
      </div>
    </>
  )
}

export function OffboardingPage() {
  const { requestId = '' } = useParams()
  const session = useSession()
  const { resource, reload } = useReloadable(() => (signal) => loadOffboardingData(requestId, signal))
  const steps = resource.status === 'ready' ? resource.data.view.steps : []
  const moving = cutoffMoves(cutoffOf(steps), new Date(), approvalOf(steps))
  useEffect(() => {
    if (!moving) return
    const timer = window.setInterval(reload, 10_000)
    return () => window.clearInterval(timer)
  }, [moving, reload])
  if (resource.status === 'ready') {
    return (
      <OffboardingView
        data={resource.data}
        today={localDate(new Date())}
        peopleTeam={canRunAdmissions(session)}
        viewerId={session.person.id}
        onChanged={reload}
      />
    )
  }
  return (
    <>
      <Crumb />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="groups"
          heading
          stats={4}
          aside
          error={text.failure}
        >
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
