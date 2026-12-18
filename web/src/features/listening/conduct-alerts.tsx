import { useEffect, useState } from 'react'
import { openFor } from '../../../../src/e2e/index.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type ConductAlert,
  type ConductRow,
  groupConductAlerts,
  loadConductAlerts,
  markConductSeen,
} from '../leadership/api.js'
import { clock } from '../leadership/view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { listeningMessages } from './messages.js'
import { useVaultSession } from './vault-session.js'

const c = listeningMessages.conduct

type Reason = { category: string; reason: string }

export type ReasonState =
  | { kind: 'shown'; reason: Reason }
  | { kind: 'locked' }
  | { kind: 'no_key' }
  | { kind: 'not_shared' }
  | { kind: 'unreadable' }
  | { kind: 'missing' }

export const reasonOf = (text: string, atSecond: number | null): Reason | null => {
  try {
    const parsed = JSON.parse(text) as { findings?: { at: number; category: string; reason: string }[] }
    const found = parsed.findings?.find((item) => item.at === atSecond) ?? parsed.findings?.[0]
    return found ? { category: found.category, reason: found.reason } : null
  } catch {
    return null
  }
}

export function reasonState(
  alert: ConductAlert,
  unlocked: boolean,
  opened: Reason | 'failed' | null,
): ReasonState {
  const sealed = alert.sealed
  if (!sealed) {
    return alert.reason && alert.category
      ? { kind: 'shown', reason: { category: alert.category, reason: alert.reason } }
      : { kind: 'missing' }
  }
  if (sealed.keyId === null) return { kind: 'no_key' }
  if (!unlocked) return { kind: 'locked' }
  if (!sealed.envelope) return { kind: 'not_shared' }
  if (opened === 'failed') return { kind: 'unreadable' }
  return opened ? { kind: 'shown', reason: opened } : { kind: 'missing' }
}

function useReason(alert: ConductAlert): ReasonState {
  const session = useVaultSession()
  const [opened, setOpened] = useState<Reason | 'failed' | null>(null)
  const sealed = alert.sealed
  useEffect(() => {
    setOpened(null)
    if (!sealed?.envelope || !session) return
    let current = true
    openFor(
      sealed.ciphertext,
      sealed.envelope,
      sealed.subject,
      { kind: 'recipient', id: session.keyId },
      session.privateKey,
    )
      .then((text) => {
        if (current) setOpened(reasonOf(text, alert.atSecond) ?? 'failed')
      })
      .catch(() => {
        if (current) setOpened('failed')
      })
    return () => {
      current = false
    }
  }, [sealed, session, alert.atSecond])
  return reasonState(alert, session !== null, opened)
}

const reasonText: Record<Exclude<ReasonState['kind'], 'shown'>, string> = {
  locked: c.reasonLocked,
  no_key: c.reasonNoKey,
  not_shared: c.reasonNotShared,
  unreadable: c.reasonUnreadable,
  missing: c.reasonMissing,
}

function ConductItem({ alert, onSeen }: { alert: ConductRow; onSeen: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const reason = useReason(alert)
  const seen = async () => {
    if (state === 'busy') return
    setState('busy')
    try {
      await Promise.all((alert.ids ?? [alert.id]).map((id) => markConductSeen(id)))
      onSeen()
    } catch {
      setState('failed')
    }
  }
  return (
    <li className="ls-conduct-item">
      <StatusDot status="risk" />
      <div className="ls-conduct-body">
        <b>{alert.participants.map((person) => person.name).join(' e ')}</b>
        <span className="e-muted">
          {interpolate(c.heldAt, { date: formatCalendarDate(alert.heldAt.slice(0, 10)) })}
          {alert.atSecond === null ? '' : ` · ${interpolate(c.at, { time: clock(alert.atSecond) })}`}
          {alert.moments.length > 1 ? ` · ${interpolate(c.moments, { count: alert.moments.length })}` : ''}
        </span>
        <AiTag>
          <AiMark />
          {c.marked}
        </AiTag>
        {reason.kind === 'shown' ? (
          <p className="ls-conduct-reason">
            <b>{c.categories[reason.reason.category] ?? reason.reason.category}</b> {reason.reason.reason}
          </p>
        ) : (
          <p className="ls-conduct-reason e-muted">{reasonText[reason.kind]}</p>
        )}
        {state === 'failed' ? (
          <span className="ls-conduct-problem" role="alert">
            {c.failed}
          </span>
        ) : null}
      </div>
      {alert.link ? (
        <a
          className="e-btn e-btn-default e-btn-sm"
          href={alert.link}
          target="_blank"
          rel="noreferrer noopener"
        >
          {c.open}
        </a>
      ) : null}
      <Button size="sm" onClick={() => void seen()}>
        {state === 'busy' ? c.saving : c.seen}
      </Button>
    </li>
  )
}

export function ConductAlerts({ alerts, onSeen }: { alerts: readonly ConductRow[]; onSeen: () => void }) {
  const open = groupConductAlerts(alerts).filter((alert) => alert.seenAt === null)
  if (open.length === 0) return null
  return (
    <section className="e-card ls-conduct" aria-labelledby="ls-conduct-title">
      <h2 id="ls-conduct-title" className="e-h2">
        {c.title}
        <HelpTip label={c.title} text={c.help} />
      </h2>
      <ul>
        {open.map((alert) => (
          <ConductItem key={alert.id} alert={alert} onSeen={onSeen} />
        ))}
      </ul>
    </section>
  )
}

export function RecipientConduct() {
  const { resource, reload } = useReloadable(() => loadConductAlerts)
  if (resource.status !== 'ready') return null
  return <ConductAlerts alerts={resource.data} onSeen={reload} />
}
