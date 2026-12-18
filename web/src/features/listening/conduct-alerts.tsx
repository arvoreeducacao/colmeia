import { useState } from 'react'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type ConductAlert, loadConductAlerts, markConductSeen } from '../leadership/api.js'
import { clock } from '../leadership/view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { listeningMessages } from './messages.js'

const c = listeningMessages.conduct

function ConductItem({ alert, onSeen }: { alert: ConductAlert; onSeen: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const seen = async () => {
    setState('busy')
    try {
      await markConductSeen(alert.id)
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
        </span>
        <AiTag>
          <AiMark />
          {c.marked}
        </AiTag>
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
      <Button size="sm" onClick={() => void seen()} disabled={state === 'busy'}>
        {state === 'busy' ? c.saving : c.seen}
      </Button>
    </li>
  )
}

export function ConductAlerts({ alerts, onSeen }: { alerts: readonly ConductAlert[]; onSeen: () => void }) {
  const open = alerts.filter((alert) => alert.seenAt === null)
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
