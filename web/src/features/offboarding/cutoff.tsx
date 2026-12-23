import { CheckCircle, EnvelopeSimple, SlackLogo } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import {
  approvalIsClosed,
  type CutLine,
  type Cutoff,
  type CutSystem,
  conversationOutputSchema,
  type ExitApproval,
  exitOutputSchema,
  type LeaverFiles,
  lineIsRefused,
  type MailRoute,
  worksUntilLastDay,
} from '../../../../src/offboarding/model.js'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { runStep, type StepView } from '../admission/api.js'
import { byAction, clock, localDate } from '../admission/view.js'
import { askApprovalAgain, type CutCommand, runCut } from './api.js'
import { messages } from './messages.js'
import { firstName } from './view.js'

const text = messages.cutoff
const HOUR = 60 * 60 * 1000

const icons = { google: EnvelopeSimple, slack: SlackLogo } as const

const panels: Record<CutSystem, string> = {
  google: 'https://admin.google.com/ac/users',
  slack: 'https://slack.com/admin',
}

export function mailOf(steps: readonly StepView[]): MailRoute | null {
  const step = byAction(steps, 'prepare_conversation')
  return conversationOutputSchema.safeParse(step?.output).data?.mail ?? null
}

export function approvalOf(steps: readonly StepView[]): ExitApproval | null {
  const step = byAction(steps, 'prepare_conversation')
  return conversationOutputSchema.safeParse(step?.output).data?.approval ?? null
}

export type LeftFiles = { files: LeaverFiles; lastDay: string }

export function filesOf(steps: readonly StepView[]): LeftFiles | null {
  const output = conversationOutputSchema.safeParse(byAction(steps, 'prepare_conversation')?.output).data
  return output?.files ? { files: output.files, lastDay: output.lastDay } : null
}

export type CutPlan = { name: string; lastDay: string; onLastDay: boolean }

export function cutoffOf(steps: readonly StepView[]): Cutoff | null {
  const step = byAction(steps, 'prepare_conversation')
  return conversationOutputSchema.safeParse(step?.output).data?.cutoff ?? null
}

export function cutPlanOf(steps: readonly StepView[], name: string, today: string): CutPlan | null {
  const exit = byAction(steps, 'draft_exit')
  const parsed = exitOutputSchema.safeParse(exit?.output)
  if (exit?.status !== 'done' || !parsed.success) return null
  return {
    name: firstName(name),
    lastDay: parsed.data.lastDay,
    onLastDay: worksUntilLastDay(parsed.data) && parsed.data.lastDay >= today,
  }
}

export const cutoffMoves = (cutoff: Cutoff | null, now: Date, approval: ExitApproval | null = null) =>
  cutoff !== null &&
  (approval?.status === 'waiting_ok' ||
    cutoff.lines.some(
      (line) =>
        line.state === 'failed' || (line.state === 'pending' && Date.parse(line.at) - now.getTime() <= HOUR),
    ))

function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 20_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

const waitsForOk = (line: CutLine, approval: ExitApproval | null) =>
  approval !== null &&
  (line.system === 'slack' || line.wait !== null) &&
  (approval.status === 'waiting_ok' || (approval.status === 'expired' && !approval.stoppedAt))

export function lineText(line: CutLine, now: Date, approval: ExitApproval | null = null): string {
  const lines = text.lines
  const at = new Date(line.at)
  const values = { time: clock(line.at), date: formatCalendarDate(localDate(line.at)) }
  if (line.state === 'done') {
    const doneAt = line.doneAt ?? line.at
    const done = interpolate(line.system === 'google' ? lines.googleDone : lines.slackDone, {
      time: clock(doneAt),
    })
    const day = localDate(doneAt)
    return day === localDate(now) ? done : interpolate(lines.doneOn, { done, date: formatCalendarDate(day) })
  }
  const left = at.getTime() - now.getTime()
  if (left <= 0 && waitsForOk(line, approval)) return lines.waits
  if (left <= 0) return line.system === 'google' ? lines.googlePending : lines.slackPending
  if (left > HOUR) return interpolate(line.system === 'google' ? lines.googleLater : lines.slackLater, values)
  if (line.system === 'google') return interpolate(lines.googleLater, values)
  return interpolate(plural(Math.floor(left / 60_000), lines.slackSoon), { time: values.time })
}

function CutRow({
  requestId,
  line,
  approval,
  name,
  peopleTeam,
  now,
  onChanged,
}: {
  requestId: string
  line: CutLine
  approval: ExitApproval | null
  name: string
  peopleTeam: boolean
  now: Date
  onChanged: () => void
}) {
  const [busy, setBusy] = useState<CutCommand | null>(null)
  const [failed, setFailed] = useState(false)
  const { system } = line
  const Icon = icons[system]
  if (line.state === 'pending' || line.state === 'done')
    return (
      <li className="of-cut">
        <Icon aria-hidden="true" />
        <b>{text.systems[system]}</b>
        <span>{lineText(line, now, approval)}</span>
      </li>
    )
  const run = async (command: CutCommand) => {
    setBusy(command)
    setFailed(false)
    try {
      await runCut(requestId, system, command)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }
  const manual = line.state === 'manual'
  const refused = lineIsRefused(line)
  const title = !manual
    ? text.openStill[system]
    : peopleTeam
      ? interpolate(text.manual[system], { name })
      : text.withPeople[system]
  const why = manual
    ? peopleTeam
      ? [line.reason ?? (system === 'google' ? text.manual.googleText : text.manual.slackText)]
      : []
    : [
        line.reason,
        line.nextAt ? interpolate(text.retryAt, { time: clock(line.nextAt) }) : null,
        peopleTeam ? (refused ? text.refusedHint : text.byHandHint[system]) : text.peopleTold,
      ]
  return (
    <li className="of-cut is-open">
      <Icon aria-hidden="true" />
      <div>
        <b className={manual ? undefined : 'of-cut-risk'}>{title}</b>
        {why.length > 0 ? <p>{why.filter(Boolean).join(' ')}</p> : null}
        {peopleTeam ? (
          <div className="of-actions">
            {manual || refused ? (
              <a
                className="e-btn e-btn-default e-btn-sm"
                href={panels[system]}
                target="_blank"
                rel="noreferrer"
              >
                {text.openPanel[system]}
              </a>
            ) : (
              <Button size="sm" disabled={busy !== null} onClick={() => void run('retry')}>
                {busy === 'retry' ? messages.severance.working : text.retry}
              </Button>
            )}
            <Button size="sm" variant="quiet" disabled={busy !== null} onClick={() => void run('done')}>
              {busy === 'done' ? messages.severance.working : text.done[system]}
            </Button>
          </div>
        ) : null}
        {failed ? (
          <p className="adm-error" role="alert">
            {text.actionFailed}
          </p>
        ) : null}
      </div>
    </li>
  )
}

function approvalText(approval: ExitApproval, peopleTeam: boolean, mail: boolean): string {
  const words = messages.approval
  if (approval.status === 'waiting_ok' && !peopleTeam) return words.waitingText.leader
  const { waitingText, closedText, stoppedText, expiredText } = mail ? { ...words, ...words.withMail } : words
  if (approval.status === 'waiting_ok') return waitingText.people
  if (approval.status === 'refused') return closedText
  return approval.stoppedAt ? stoppedText : expiredText
}

function ApprovalRow({
  requestId,
  approval,
  peopleTeam,
  mail,
  onChanged,
}: {
  requestId: string
  approval: ExitApproval
  peopleTeam: boolean
  mail: boolean
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const words = messages.approval
  if (approval.status === 'approved') return null
  const closed = approvalIsClosed(approval)
  const again = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await askApprovalAgain(requestId)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="of-cut is-open">
      <CheckCircle aria-hidden="true" />
      <div>
        <b>{words[approval.status === 'waiting_ok' ? 'waiting' : approval.status]}</b>
        <p>{approvalText(approval, peopleTeam, mail)}</p>
        {approval.status === 'waiting_ok' && peopleTeam && approval.link ? (
          <div className="of-actions">
            <a className="e-btn e-btn-default e-btn-sm" href={approval.link} target="_blank" rel="noreferrer">
              {words.open}
            </a>
          </div>
        ) : null}
        {closed && peopleTeam ? (
          <div className="of-actions">
            <Button size="sm" disabled={busy} onClick={() => void again()}>
              {busy ? messages.severance.working : words.again}
            </Button>
          </div>
        ) : null}
        {failed ? (
          <p className="adm-error" role="alert">
            {words.failed}
          </p>
        ) : null}
      </div>
    </li>
  )
}

export function CutoffLines({
  requestId,
  approval = null,
  cutoff,
  name,
  viewerId,
  peopleTeam,
  now,
  onChanged,
}: {
  requestId: string
  approval?: ExitApproval | null
  cutoff: Cutoff
  name: string
  viewerId: string | null
  peopleTeam: boolean
  now: Date
  onChanged: () => void
}) {
  const day = localDate(cutoff.confirmedAt)
  const words = day === localDate(now) ? text.confirmed : text.confirmedOn
  return (
    <>
      <small>
        {interpolate(cutoff.confirmedBy === viewerId ? words.you : words.other, {
          name: cutoff.confirmedByName,
          time: clock(cutoff.confirmedAt),
          date: formatCalendarDate(day),
        })}
      </small>
      <ul className="of-cuts" aria-label={text.label}>
        {cutoff.lines.map((line) => (
          <CutRow
            key={line.system}
            requestId={requestId}
            line={line}
            approval={approval}
            name={name}
            peopleTeam={peopleTeam}
            now={now}
            onChanged={onChanged}
          />
        ))}
        {approval ? (
          <ApprovalRow
            requestId={requestId}
            approval={approval}
            peopleTeam={peopleTeam}
            mail={cutoff.lines.some((line) => line.wait !== null && line.state !== 'done')}
            onChanged={onChanged}
          />
        ) : null}
      </ul>
    </>
  )
}

export function ConfirmConversation({
  requestId,
  step,
  plan,
  assignee,
  now,
  initialAsking = false,
  onChanged,
}: {
  requestId: string
  step: StepView
  plan: CutPlan
  assignee: boolean
  now: Date
  initialAsking?: boolean
  onChanged: () => void
}) {
  const [asking, setAsking] = useState(initialAsking)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { name, onLastDay } = plan
  const date = formatCalendarDate(plan.lastDay)
  const confirm = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await runStep(requestId, step.key, 'complete', fetch, { confirmed: true })
      onChanged()
    } catch (error) {
      const changed = error instanceof ApiError && error.status === 409
      setProblem(changed ? text.changed : text.failed)
      if (changed) onChanged()
    } finally {
      setBusy(false)
    }
  }
  const script = assignee ? text.script : text.scriptWithLeader
  if (!asking || !step.canAct)
    return (
      <>
        <small className="of-talk">
          {script} {interpolate(onLastDay ? text.before.lastDay : text.before.now, { name, date })}
        </small>
        {step.canAct ? (
          <div className="adm-step-actions">
            <Button size="sm" variant={assignee ? 'primary' : 'default'} onClick={() => setAsking(true)}>
              {text.open}
            </Button>
          </div>
        ) : null}
      </>
    )
  const until = clock(new Date(now.getTime() + HOUR).toISOString())
  const rows: [CutSystem, string][] = [
    ['google', onLastDay ? interpolate(text.plan.googleLastDay, { date }) : text.plan.google],
    ['slack', onLastDay ? text.plan.slackLastDay : interpolate(text.plan.slack, { time: until })],
  ]
  return (
    <>
      <small>{script}</small>
      <fieldset className="of-ask" disabled={busy}>
        <legend>{interpolate(text.question, { name })}</legend>
        <ul className="of-cuts">
          {rows.map(([system, when]) => {
            const Icon = icons[system]
            return (
              <li className="of-cut" key={system}>
                <Icon aria-hidden="true" />
                <b>{text.systems[system]}</b>
                <span>{when}</span>
              </li>
            )
          })}
        </ul>
        <div className="of-actions">
          <Button size="sm" variant="primary" onClick={() => void confirm()}>
            {busy ? text.working : onLastDay ? text.yesLastDay : text.yesNow}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => setAsking(false)}>
            {text.notYet}
          </Button>
        </div>
        {problem ? (
          <p className="adm-error" role="alert">
            {problem}
          </p>
        ) : null}
      </fieldset>
    </>
  )
}

export function ConversationBody(props: {
  requestId: string
  step: StepView
  plan: CutPlan | null
  viewerId: string | null
  peopleTeam: boolean
  name: string
  open: boolean
  onChanged: () => void
}) {
  const now = useMinute()
  const cutoff = cutoffOf([props.step])
  if (cutoff)
    return (
      <CutoffLines
        {...props}
        approval={props.open ? approvalOf([props.step]) : null}
        cutoff={cutoff}
        name={firstName(props.name)}
        now={now}
      />
    )
  if (props.step.status !== 'waiting' || !props.plan) return null
  return (
    <ConfirmConversation
      {...props}
      plan={props.plan}
      assignee={!props.peopleTeam || (props.viewerId !== null && props.step.assigneeId === props.viewerId)}
      now={now}
    />
  )
}

const draftSchema = z.object({ draft: z.object({ title: z.string(), body: z.string() }) })

export const messageToApprove = (step: StepView) =>
  step.definition.action === 'inform_person' && step.status === 'awaiting_approval' && step.canDecide
    ? (draftSchema.safeParse(step.output).data?.draft ?? null)
    : null

export function informNote(step: StepView, cutoff: Cutoff | null, name: string): string | null {
  if (step.definition.action !== 'inform_person' || step.status !== 'awaiting_approval') return null
  const slack = cutoff?.lines.find((line) => line.system === 'slack')
  if (!slack) return null
  return slack.state === 'done'
    ? interpolate(text.informClosed, { name: firstName(name) })
    : interpolate(text.informBy, { name: firstName(name), time: clock(slack.at) })
}
