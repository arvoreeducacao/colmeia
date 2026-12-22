import { WarningCircle } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { announceChange, useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { localToday, monthsBetween, tenure } from '../people/format.js'
import {
  type AnswerValue,
  answerStandout,
  loadStandout,
  type Standout,
  type StandoutEvidence,
  type StandoutSignal,
} from './api.js'
import { standoutMessages } from './messages.js'
import './standout.css'

const text = standoutMessages.signal
const MONTHS_SAME_POSITION = 12
const MONTHS_NEW_LEADER = 6

const day = (value: string) => formatCalendarDate(value.slice(0, 10), 'long')

export function evidenceLabel({ source, name, at }: StandoutEvidence): string {
  const { evidence } = text
  if (source === 'past_feedback')
    return at ? interpolate(evidence.past_feedback, { date: day(at) }) : evidence.feedbackNoDate
  if (source === 'position')
    return at ? interpolate(evidence.position, { date: day(at) }) : evidence.positionNoDate
  if (source === 'probation')
    return name ? interpolate(evidence.probation, { days: name }) : evidence.probationNoDay
  return name ?? evidence[source]
}

export function unnoticedFacts(unnoticed: StandoutSignal['unnoticed'], today: string): string[] {
  const { daysWithoutConversation: days, samePositionSince, leaderSince } = unnoticed
  return [
    ...(days ? [plural(days, text.withoutConversation)] : []),
    ...(samePositionSince && monthsBetween(samePositionSince.slice(0, 10), today) >= MONTHS_SAME_POSITION
      ? [interpolate(text.samePosition, { time: tenure(samePositionSince.slice(0, 10), today) })]
      : []),
    ...(leaderSince && monthsBetween(leaderSince.slice(0, 10), today) < MONTHS_NEW_LEADER
      ? [interpolate(text.newLeader, { date: day(leaderSince) })]
      : []),
  ]
}

function EvidenceLink({ item }: { item: StandoutEvidence }) {
  const label = evidenceLabel(item)
  if (!item.to) return <span className="e-muted">{label}</span>
  return item.to.startsWith('/') ? (
    <Link className="so-link" to={item.to}>
      {label}
    </Link>
  ) : (
    <a className="so-link" href={item.to} target="_blank" rel="noreferrer">
      {label}
    </a>
  )
}

export function StandoutCard({
  standout,
  today,
  busy = false,
  failed = false,
  onAnswer,
}: {
  standout: Standout
  today: string
  busy?: boolean
  failed?: boolean
  onAnswer: (answer: AnswerValue | null) => void
}) {
  const { signal, answer } = standout
  if (!signal) return standout.tooFewRecords ? <p className="pp-note">{text.tooFewRecords}</p> : null
  const date = day(signal.readAt)
  const problem = failed ? (
    <p className="so-problem" role="alert">
      <WarningCircle aria-hidden="true" />
      {text.failed}
    </p>
  ) : null
  const undo = (
    <Button size="sm" variant="quiet" disabled={busy} onClick={() => onAnswer(null)}>
      {text.undo}
    </Button>
  )
  if (answer?.value === 'does_not_hold') {
    return (
      <section className="so-refused" aria-label={text.title}>
        <p>
          {answer.by
            ? interpolate(text.refused, { date, name: answer.by })
            : interpolate(text.refusedNoName, { date })}
        </p>
        {undo}
        {problem}
      </section>
    )
  }
  const facts = unnoticedFacts(signal.unnoticed, today)
  return (
    <section className="so-card" aria-labelledby="so-title">
      <p className="so-eyebrow">
        <AiMark />
        <span>
          {text.title} · {date}
        </span>
        <HelpTip label={text.helpLabel} text={text.help} side="below" />
      </p>
      <h2 className="so-title" id="so-title">
        {signal.summary ?? interpolate(text.fallback, { met: signal.criteria.length, total: signal.total })}
      </h2>
      <dl className="so-rows">
        {signal.criteria.map((criterion) => (
          <div key={criterion.key} className="so-row">
            <dt>{criterion.name}</dt>
            <dd>
              <p>{criterion.reason}</p>
              <ul className="so-evidence">
                {criterion.evidence.map((item) => (
                  <li key={`${item.source}:${item.name}:${item.at}:${item.to}`}>
                    <EvidenceLink item={item} />
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
        {facts.length > 0 ? (
          <div className="so-row">
            <dt>{text.unnoticed}</dt>
            <dd>
              {facts.map((fact) => (
                <p key={fact}>{fact}</p>
              ))}
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="so-actions">
        {answer ? (
          <>
            <span className="e-muted">
              {answer.by ? interpolate(text.agreed, { name: answer.by }) : text.agreedNoName}
            </span>
            {undo}
          </>
        ) : (
          <>
            <Button variant="primary" disabled={busy} onClick={() => onAnswer('makes_sense')}>
              {text.yes}
            </Button>
            <Button disabled={busy} onClick={() => onAnswer('does_not_hold')}>
              {text.no}
            </Button>
          </>
        )}
        <Link className="so-link so-criteria" to="/settings/standout">
          {text.criteria}
        </Link>
      </div>
      {problem}
    </section>
  )
}

export function StandoutSection({ personId, session }: { personId: string; session: Session }) {
  const load = useCallback(
    (signal: AbortSignal) => loadStandout(personId, session)(signal),
    [personId, session],
  )
  const resource = useResource(load)
  const [saved, setSaved] = useState<{ personId: string; standout: Standout } | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  if (resource.status === 'error') return <p className="pp-note">{text.loadError}</p>
  if (resource.status === 'loading') return null
  const standout = saved?.personId === personId ? saved.standout : resource.data
  const answer = async (value: AnswerValue | null) => {
    setState('busy')
    try {
      setSaved({ personId, standout: await answerStandout(personId, value) })
      setState('idle')
      announceChange()
    } catch {
      setState('failed')
    }
  }
  return (
    <StandoutCard
      standout={standout}
      today={localToday()}
      busy={state === 'busy'}
      failed={state === 'failed'}
      onAnswer={(value) => void answer(value)}
    />
  )
}
