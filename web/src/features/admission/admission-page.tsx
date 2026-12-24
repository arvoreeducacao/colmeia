import {
  CalendarCheck,
  CaretRight,
  Check,
  ExclamationMark,
  HourglassMedium,
  Minus,
  Warning,
} from '@phosphor-icons/react'
import { useId } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { AiMark } from '../../ui/ai.js'
import { ButtonLink } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { canRunAdmissions } from './access.js'
import {
  bookedMeetings,
  type DocumentRow,
  loadAdmission,
  loadDocuments,
  loadRecord,
  type RecordView,
  type RequestView,
  type StepView,
} from './api.js'
import { type Directory, loadDirectory, nameOf, titleOf } from './directory.js'
import { DocumentsPanel } from './documents-panel.js'
import { EmailList } from './email-list.js'
import { isEmail } from './emails.js'
import { GapFill } from './gap-fill.js'
import { HandoffText } from './handoff-text.js'
import { JourneyApproval, journeyDraft, sentLine, unfinished } from './journey-step.js'
import { FollowUps, followUps, PersonContents, PhaseTabs, ReadingSide, RemindSide } from './journey-tabs.js'
import { type JourneyPhase, loadPersonJourney, type PersonJourney } from './journeys-api.js'
import { journeysMessages } from './journeys-messages.js'
import { currentPhase, isCheckin, phaseOrder, stepPhase } from './journeys-view.js'
import { messages } from './messages.js'
import { RecordForm } from './record-form.js'
import { leadsDecision, StepActions } from './step-actions.js'
import {
  arrivalTitle,
  byAction,
  dayLabel,
  fullName,
  groupByDay,
  handoffDraft,
  localDate,
  personName,
  phases,
  progress,
  recordGap,
  type StepTone,
  startDateOf,
  stepNote,
  stepWhen,
  toneOf,
  weekItems,
} from './view.js'

const text = messages.page

export type AdmissionData = {
  view: RequestView
  record: RecordView | null
  documents: DocumentRow[] | null
  directory: Directory
  journey?: PersonJourney | null
}

export async function loadAdmissionData(requestId: string, signal: AbortSignal): Promise<AdmissionData> {
  const [view, record, documents, directory, journey] = await Promise.all([
    loadAdmission(requestId, signal),
    loadRecord(requestId, signal),
    loadDocuments(requestId, signal),
    loadDirectory(signal),
    loadPersonJourney(requestId, signal),
  ])
  return { view, record, documents, directory, journey }
}

export function Crumb({ name, to, page }: { name?: string; to?: string; page?: string }) {
  return (
    <header className="e-top">
      <nav aria-label={messages.list.title} className="adm-crumb">
        <Link className="adm-crumb-link" to="/admissions">
          {text.crumb}
        </Link>
        {name ? (
          <>
            <CaretRight aria-hidden="true" />
            {to ? (
              <Link className="adm-crumb-link" to={to}>
                {name}
              </Link>
            ) : (
              <span aria-current="page">{name}</span>
            )}
          </>
        ) : null}
        {page ? (
          <>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{page}</span>
          </>
        ) : null}
      </nav>
    </header>
  )
}

export const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? name

const toneIcons = {
  done: Check,
  skipped: Minus,
  attention: ExclamationMark,
  agent: HourglassMedium,
  next: HourglassMedium,
} as const

function StepCard({
  requestId,
  templateId,
  step,
  onChanged,
  recipients,
  directory,
  lead,
}: {
  requestId: string
  templateId: string | null
  step: StepView
  onChanged: () => void
  recipients: { person: string; leader: string | null }
  directory: Directory
  lead: boolean
}) {
  const tone: StepTone = toneOf(step)
  const draft = journeyDraft(step)
  const handoff = handoffDraft(step)
  const gap = step.canDecide ? recordGap(step) : null
  const blocked = draft ? draft.needsText || unfinished(draft.draft) : false
  const sent = sentLine(step, recipients)
  const Icon = blocked ? Warning : toneIcons[tone]
  const note = stepNote(step) ?? step.definition.prepares ?? step.definition.detail
  const look = blocked ? 'blocked' : tone === 'agent' ? 'working' : tone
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
        <span className="e-visually-hidden">
          : {blocked ? messages.step.blocked : messages.step.states[tone]}.
        </span>
        {note ? <small>{note}</small> : null}
        {sent ? <small className={sent.fresh ? 'adm-sent e-fresh' : 'adm-sent'}>{sent.text}</small> : null}
        {handoff ? <HandoffText draft={handoff} /> : null}
        {gap ? (
          <GapFill requestId={requestId} gap={gap} directory={directory} onChanged={onChanged} lead={lead} />
        ) : null}
        <span className="adm-step-meta">
          {step.approval && tone !== 'done' && tone !== 'skipped' ? (
            <span className="adm-step-approval">{messages.step.approvalBy[step.approval]}</span>
          ) : null}
        </span>
        {draft ? (
          <JourneyApproval
            requestId={requestId}
            step={step}
            draft={draft}
            templateId={templateId}
            onChanged={onChanged}
            lead={lead}
          />
        ) : (
          <StepActions requestId={requestId} step={step} onChanged={onChanged} lead={lead && !gap} />
        )}
      </div>
    </li>
  )
}

function FirstWeek({ data, startDate }: { data: AdmissionData; startDate: string | null }) {
  const id = useId()
  const step = byAction(data.view.steps, 'schedule_meetings')
  const items = weekItems(step, bookedMeetings(step?.output), startDate)
  const booked = items.some((item) => item.booked)
  const planned =
    step && !booked
      ? step.dueDate
        ? interpolate(messages.week.planned, { date: formatCalendarDate(step.dueDate) })
        : messages.week.plannedNoDate
      : null
  return (
    <aside className="adm-side" aria-labelledby={`${id}-title`}>
      <div className="adm-side-head">
        <h2 id={`${id}-title`}>{messages.week.title}</h2>
        <span className={booked ? 'e-muted adm-by-ai' : 'e-muted'}>
          {booked ? messages.week.booked : planned}
        </span>
      </div>
      {items.length === 0 ? <p className="e-muted">{messages.week.empty}</p> : null}
      {groupByDay(items).map((group) => (
        <section
          key={group.date ?? 'unknown'}
          className="adm-day"
          aria-label={group.date ? dayLabel(group.date) : undefined}
        >
          {group.date ? <h3>{dayLabel(group.date)}</h3> : null}
          <ul>
            {group.items.map((item) => {
              const host =
                nameOf(data.directory.people, item.hostId) ??
                (item.with === 'leader' ? messages.week.leader : messages.week.peopleTeam)
              return (
                <li key={item.key} className={item.movedFrom ? 'adm-meet adm-moved' : 'adm-meet'}>
                  <time className="e-num">{item.time}</time>
                  <div>
                    <b>{item.title}</b>
                    <small>
                      {item.booked ? <CalendarCheck aria-hidden="true" /> : null}
                      {interpolate(messages.week.host, { name: host })}
                    </small>
                    {item.movedFrom ? (
                      <small className="adm-meet-moved">
                        <span className="e-dot warn" aria-hidden="true" />
                        {interpolate(messages.week.moved, { time: item.movedFrom })}
                      </small>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </aside>
  )
}

export function AdmissionView({
  data,
  today,
  onChanged,
  followsOnly = false,
  readsTime = false,
}: {
  data: AdmissionData
  today: string
  onChanged: () => void
  followsOnly?: boolean
  readsTime?: boolean
}) {
  const { view, record, documents, directory } = data
  const { request } = view
  const name = personName(request, record)
  const startDate = startDateOf(request, record)
  const count = progress(view.steps)
  const recordStep = byAction(view.steps, 'draft_record')
  const documentsStep = byAction(view.steps, 'request_documents')
  const team = nameOf(directory.teams, record?.record.teamId ?? null)
  const leader = nameOf(directory.people, record?.record.leaderId ?? null)
  const position = titleOf(directory, record?.record.positionId ?? null)
  const subtitle = [
    position,
    team ? interpolate(messages.record.summary.team, { name: team }) : null,
    leader ? interpolate(messages.record.summary.leader, { name: leader }) : null,
  ].filter(Boolean)
  const open = request.status === 'running' || request.status === 'planning'
  const [params] = useSearchParams()
  const phase =
    phaseOrder.find((candidate) => candidate === params.get('phase')) ?? currentPhase(startDate, today)
  const first = firstOf(name)
  const personId = request.personId ?? record?.personId ?? null
  const timeOf = readsTime ? personId : null
  const personHref = personId ? `/people/${encodeURIComponent(personId)}` : null
  const emails = view.steps.filter(isEmail)
  const steps = view.steps.filter(
    (step) =>
      !isEmail(step) &&
      stepPhase(step) === phase &&
      !(phase === 'ninety_days' && isCheckin(step) && toneOf(step) !== 'attention'),
  )
  const leadKey =
    phases(steps)
      .flatMap((group) => group.steps)
      .find((step) => leadsDecision(step) || (step.canDecide && recordGap(step) !== null))?.key ?? null
  const probation = data.journey?.probation ?? null
  const hrefOf = (id: JourneyPhase) => `/admissions/${encodeURIComponent(request.id)}?phase=${id}`
  return (
    <>
      <Crumb name={fullName(request, record)} />
      <div className="adm">
        <section className="adm-main">
          <div className="adm-who">
            <div className="adm-who-text">
              <p className="e-model-eyebrow">{text.eyebrow}</p>
              <h1 className="e-model-title">{arrivalTitle(name, startDate, today)}</h1>
              <p className="adm-who-meta">
                <span className="adm-agent">
                  <AiMark />
                  {text.agent}
                </span>
                {subtitle.length ? <span>{subtitle.join(' · ')}</span> : null}
                {view.template ? (
                  <span>{interpolate(text.template, { name: view.template.name })}</span>
                ) : null}
              </p>
            </div>
            <p className="adm-count">
              <span className="adm-count-number">
                <b>{interpolate(text.progress, count)}</b>
                <HelpTip
                  label={text.progressHelp.label}
                  text={plural(count.skipped, text.progressHelp)}
                  align="end"
                />
              </span>
              <span className="adm-count-for">
                {startDate && startDate >= today
                  ? interpolate(text.progressFor, { date: formatCalendarDate(startDate) })
                  : text.progressNoDate}
              </span>
            </p>
            {personHref && !followsOnly ? (
              <div className="jo-record">
                <ButtonLink to={personHref}>{journeysMessages.tabs.record}</ButtonLink>
              </div>
            ) : null}
          </div>
          <PhaseTabs phase={phase} startDate={startDate} steps={view.steps} hrefOf={hrefOf} />
          {open ? null : (
            <p className="adm-closed" role="status">
              {interpolate(text.closed, { status: messages.requestStatus[request.status] })}
            </p>
          )}
          {followsOnly ? <p className="adm-follows">{text.followsOnly}</p> : null}
          <div className={phase === 'ninety_days' && !probation ? undefined : 'jo-columns'}>
            <div className="jo-main">
              {phase === 'before' ? (
                <>
                  {recordStep && record?.editable ? (
                    <RecordForm
                      key={JSON.stringify(record.record)}
                      requestId={request.id}
                      record={record}
                      directory={directory}
                      onSaved={onChanged}
                    />
                  ) : null}
                  {emails.length > 0 ? (
                    <EmailList requestId={request.id} name={first} emails={emails} />
                  ) : null}
                </>
              ) : null}
              {phase === 'first_days' && !followsOnly ? (
                <PersonContents contents={data.journey?.contents ?? null} name={first} timeOf={timeOf} />
              ) : null}
              {phase === 'ninety_days' ? (
                <FollowUps
                  rows={followUps(view.steps, probation?.conversations ?? [], {
                    name: first,
                    href: personHref,
                  })}
                  started={probation !== null || followsOnly}
                />
              ) : null}
              {steps.length > 0 ? (
                <section className="mo-group" aria-labelledby="jo-steps">
                  <h2 className="mo-group-title jo-title" id="jo-steps">
                    {phase === 'before' ? journeysMessages.tabs.stepsBefore : journeysMessages.tabs.steps}
                  </h2>
                  <ul className="adm-steps">
                    {phases(steps)
                      .flatMap((group) => group.steps)
                      .map((step) => (
                        <StepCard
                          key={step.key}
                          requestId={request.id}
                          templateId={view.template?.id ?? null}
                          step={step}
                          onChanged={onChanged}
                          recipients={{ person: first, leader: leader ? firstOf(leader) : null }}
                          directory={data.directory}
                          lead={step.key === leadKey}
                        />
                      ))}
                  </ul>
                </section>
              ) : null}
              {phase === 'before' &&
              documents &&
              documentsStep &&
              (documentsStep.status !== 'skipped' ||
                documents.some((document) => document.status !== 'requested')) ? (
                <DocumentsPanel
                  requestId={request.id}
                  documents={documents}
                  canMakeLink={request.status === 'running' && documentsStep.status === 'waiting'}
                />
              ) : null}
            </div>
            {phase === 'ninety_days' ? (
              probation && personHref ? (
                <ReadingSide probation={probation} name={first} href={personHref} />
              ) : null
            ) : (
              <div className="jo-side">
                <FirstWeek data={data} startDate={startDate} />
                {phase === 'first_days' && timeOf ? (
                  <RemindSide contents={data.journey?.contents ?? null} name={first} personId={timeOf} />
                ) : null}
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  )
}

export function AdmissionPage() {
  const { requestId = '' } = useParams()
  const session = useSession()
  const { resource, reload } = useReloadable(() => (signal) => loadAdmissionData(requestId, signal))
  if (resource.status === 'ready') {
    return (
      <AdmissionView
        data={resource.data}
        today={localDate(new Date())}
        onChanged={reload}
        followsOnly={!canRunAdmissions(session)}
        readsTime={session.roles.includes('people_team')}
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
