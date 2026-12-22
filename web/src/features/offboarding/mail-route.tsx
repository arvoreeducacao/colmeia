import { ArrowBendUpRight } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import {
  approvalIsClosed,
  type ExitApproval,
  type MailRoute,
  mailIsRouted,
} from '../../../../src/offboarding/model.js'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Select } from '../../ui/select.js'
import { type Directory, loadDirectory } from '../admission/directory.js'
import { clock, localDate } from '../admission/view.js'
import { chooseMail, runMail } from './api.js'
import { messages } from './messages.js'

const text = messages.mail
const usersPanel = 'https://admin.google.com/ac/users'

export type MailPeople = Directory['people']

const loadPeople = async (signal: AbortSignal): Promise<MailPeople> => (await loadDirectory(signal)).people

export function receiverOptions(people: MailPeople, leaverId: string | null, viewerId: string | null) {
  const mine = people.find((person) => person.id === viewerId)
  const others = people
    .filter((person) => person.id !== leaverId && person.id !== viewerId)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return [
    ...(mine ? [{ value: mine.id, label: interpolate(text.you, { name: mine.name }) }] : []),
    ...others.map((person) => ({ value: person.id, label: person.name })),
  ]
}

export function useAction(onChanged: () => void) {
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const run = async (key: string, action: () => Promise<void>): Promise<boolean> => {
    setBusy(key)
    setProblem(null)
    try {
      await action()
      onChanged()
      return true
    } catch (error) {
      const changed = error instanceof ApiError && error.status === 409
      setProblem(changed ? text.changed : text.failed)
      if (changed) onChanged()
      return false
    } finally {
      setBusy(null)
    }
  }
  return { busy, problem, run }
}

export function Problem({ children }: { children: string | null }) {
  return children ? (
    <p className="adm-error" role="alert">
      {children}
    </p>
  ) : null
}

export function ChooseReceiver({
  requestId,
  name,
  leaverId,
  viewerId,
  peopleTeam,
  current,
  people: given,
  onChanged,
  onClose,
}: {
  requestId: string
  name: string
  leaverId: string | null
  viewerId: string | null
  peopleTeam: boolean
  current: string | null
  people?: MailPeople
  onChanged: () => void
  onClose?: () => void
}) {
  const [people, setPeople] = useState<MailPeople | null>(given ?? null)
  const [failed, setFailed] = useState(false)
  const [to, setTo] = useState<string | null>(current)
  const [missing, setMissing] = useState(false)
  const { busy, problem, run } = useAction(onChanged)
  useEffect(() => {
    if (given) return
    const controller = new AbortController()
    loadPeople(controller.signal)
      .then(setPeople)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [given])
  const save = async (receiver: string | null) => {
    if (await run(receiver ? 'person' : 'nobody', () => chooseMail(requestId, receiver))) onClose?.()
  }
  return (
    <fieldset className="of-ask" disabled={busy !== null}>
      <legend>{interpolate(text.question, { name })}</legend>
      <p className="of-ask-text">{peopleTeam ? text.untilThen : text.confirmsFirst}</p>
      <Select
        label={text.receiver}
        placeholder={people || failed ? text.placeholder : text.loading}
        options={receiverOptions(people ?? [], leaverId, viewerId)}
        value={to}
        disabled={!people}
        error={failed ? text.peopleFailed : missing ? text.missing : undefined}
        onChange={(value) => {
          setTo(value)
          setMissing(false)
        }}
      />
      <div className="of-actions">
        <Button
          size="sm"
          variant="primary"
          disabled={!people}
          onClick={() => (to ? void save(to) : setMissing(true))}
        >
          {busy === 'person' ? messages.severance.working : peopleTeam ? text.choose : text.ask}
        </Button>
        <Button size="sm" variant="quiet" onClick={() => void save(null)}>
          {busy === 'nobody' ? messages.severance.working : text.nobody}
        </Button>
        {onClose ? (
          <Button size="sm" variant="quiet" onClick={onClose}>
            {text.cancel}
          </Button>
        ) : null}
      </div>
      <Problem>{problem}</Problem>
    </fieldset>
  )
}

export function routeTitle(
  route: MailRoute | null,
  name: string,
  viewerId: string | null,
  leader: string,
): string {
  if (!route) return interpolate(text.unanswered, { leader, name })
  if (route.to === null) return interpolate(text.goesToNobody, { name })
  if (route.to === viewerId) return interpolate(text.goesToYou, { name })
  return interpolate(text.goesTo, { to: route.toName ?? '', name })
}

export function routeNote(
  route: MailRoute | null,
  peopleTeam: boolean,
  approved: boolean,
  approval: ExitApproval | null = null,
): string | null {
  if (!route) return approved ? null : text.approveAnyway
  const asked = {
    name: route.askedByName,
    time: clock(route.askedAt),
    date: formatCalendarDate(localDate(route.askedAt)),
  }
  if (route.to === null) return interpolate(text.askedBy, asked)
  if (route.state === 'done')
    return interpolate(text.since, {
      time: clock(route.doneAt ?? route.askedAt),
      date: formatCalendarDate(localDate(route.doneAt ?? route.askedAt)),
    })
  if (route.state === 'manual') return peopleTeam ? route.reason : text.beingDone
  if (approval?.status === 'approved') return text.moving
  return peopleTeam ? interpolate(text.askedBy, asked) : text.waitsForPeople
}

export function MailRouteLine({
  requestId,
  route,
  name,
  leader,
  leaverId,
  viewerId,
  peopleTeam,
  approved,
  approval = null,
  people,
  onChanged,
}: {
  requestId: string
  route: MailRoute | null
  name: string
  leader: string
  leaverId: string | null
  viewerId: string | null
  peopleTeam: boolean
  approved: boolean
  approval?: ExitApproval | null
  people?: MailPeople
  onChanged: () => void
}) {
  const [editing, setEditing] = useState(false)
  const { busy, problem, run } = useAction(onChanged)
  const byHand = peopleTeam && route?.state === 'manual'
  const editable = !route || route.to === null || route.state === 'asked' || byHand
  if (editing)
    return (
      <ChooseReceiver
        requestId={requestId}
        name={name}
        leaverId={leaverId}
        viewerId={viewerId}
        peopleTeam={peopleTeam}
        current={route?.to ?? null}
        people={people}
        onChanged={onChanged}
        onClose={() => setEditing(false)}
      />
    )
  const note = routeNote(route, peopleTeam, approved, approval)
  const title = byHand
    ? interpolate(text.byHand, { name, to: route?.toName ?? '' })
    : routeTitle(route, name, viewerId, leader)
  const inApp = approval === null || approvalIsClosed(approval)
  const confirms = peopleTeam && approved && inApp && route?.to && route.state === 'asked'
  return (
    <div className="of-cuts">
      <div className="of-cut is-open of-mail">
        <ArrowBendUpRight aria-hidden="true" />
        <div>
          <b>{title}</b>
          {note ? <p>{note}</p> : null}
          {byHand ? (
            <ol className="of-mail-how">
              {text.steps.map((line) => (
                <li key={line}>{interpolate(line, { name, to: route?.toName ?? '' })}</li>
              ))}
            </ol>
          ) : null}
          {byHand || confirms ? (
            <div className="of-actions">
              {confirms ? (
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void run('confirm', () => runMail(requestId, 'confirm'))}
                >
                  {busy === 'confirm' ? messages.severance.working : text.confirm}
                </Button>
              ) : (
                <>
                  <a
                    className="e-btn e-btn-default e-btn-sm"
                    href={usersPanel}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {messages.cutoff.openPanel.google}
                  </a>
                  <Button
                    size="sm"
                    variant="quiet"
                    disabled={busy !== null}
                    onClick={() => void run('done', () => runMail(requestId, 'done'))}
                  >
                    {busy === 'done' ? messages.severance.working : text.done}
                  </Button>
                </>
              )}
            </div>
          ) : null}
          <Problem>{problem}</Problem>
        </div>
        {editable && !(route && mailIsRouted(route) && route.to) ? (
          <Button size="sm" variant="quiet" disabled={busy !== null} onClick={() => setEditing(true)}>
            {route ? text.change : text.pick}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
