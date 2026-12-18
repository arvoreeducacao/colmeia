import { CaretRight } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { StageDecision, TimelineItem } from './api/schemas.js'
import { formatDay, formatScore, localDate, stageInSentence } from './format.js'
import { messages } from './messages.js'

const text = messages.journey
const decision = messages.stageDecision
const lower = stageInSentence

export function nextOf(stage: Pick<StageDecision, 'next' | 'nextLeader'>): string {
  return stage.nextLeader ? interpolate(decision.withLeader, { name: stage.nextLeader }) : lower(stage.next)
}

export function StageDecisionCard({
  stage,
  busy,
  failed,
  onDecide,
}: {
  stage: StageDecision
  busy: boolean
  failed: boolean
  onDecide: (optionId: 'advance' | 'reject') => void
}) {
  const titleId = useId()
  const next = nextOf(stage)
  const advance = stage.suggestion !== 'reject'
  return (
    <section className="rc-stage-decision" aria-labelledby={titleId}>
      <p className="rc-stage-decision-eyebrow">
        <StatusDot status="info" />
        {decision.eyebrow}
      </p>
      <h2 id={titleId} className="rc-stage-decision-title">
        {interpolate(decision.title, { next })}
      </h2>
      <p className="rc-stage-decision-lead">
        {interpolate((stage.insider ? decision.insiderLead : decision.lead)[stage.suggestion], {
          stage: lower(stage.stage),
          reason: stage.reason,
        })}
      </p>
      <div className="rc-stage-decision-actions">
        <Button variant={advance ? 'primary' : 'default'} disabled={busy} onClick={() => onDecide('advance')}>
          {interpolate(decision.advance, { next })}
        </Button>
        <Button variant={advance ? 'default' : 'primary'} disabled={busy} onClick={() => onDecide('reject')}>
          {stage.insider ? decision.notMoving : decision.reject}
        </Button>
      </div>
      {failed ? (
        <p className="rc-error" role="alert">
          {decision.failed}
        </p>
      ) : null}
    </section>
  )
}

export function timelineTitle(item: TimelineItem): string {
  const stage = item.stage ?? ''
  switch (item.kind) {
    case 'applied':
      return text.kinds.applied
    case 'screening':
      return text.kinds.screening
    case 'assessment':
      return item.stage ?? text.kinds.assessment
    case 'trial':
      return item.stage ?? text.kinds.trial
    case 'messages':
      return text.kinds.messages[item.channel ?? 'whatsapp']
    case 'interview':
      return item.people.length > 0
        ? interpolate(text.kinds.interview, { stage, people: item.people.join(', ') })
        : interpolate(text.kinds.interviewAlone, { stage })
    case 'moved':
      return interpolate(text.kinds.moved, { stage: lower(stage) })
    case 'rejected':
      return item.stage ? interpolate(text.kinds.rejected, { stage }) : text.kinds.rejectedPlain
    case 'hired':
      return text.kinds.hired
  }
}

export function timelineDetail(item: TimelineItem): string | null {
  const parts: (string | null)[] = []
  if (item.kind === 'applied') parts.push(text.details.applied)
  if (item.kind === 'screening') {
    parts.push(
      item.passed === true
        ? text.details.screeningPassed
        : item.passed === false
          ? text.details.screeningFailed
          : text.details.screeningOpen,
    )
  }
  if (item.kind === 'assessment' || item.kind === 'trial') {
    if (item.kind === 'trial' && item.passed === false) parts.push(text.details.trialFailed)
    if (item.score !== null) parts.push(interpolate(text.details.score, { score: formatScore(item.score) }))
    if (item.met !== null && item.total !== null) {
      parts.push(interpolate(text.details.criteria, { met: item.met, total: item.total }))
    }
  }
  if (item.kind === 'messages' && item.count !== null) parts.push(plural(item.count, text.details.messages))
  if (item.kind === 'interview') {
    if (item.durationSeconds !== null) {
      parts.push(
        interpolate(text.details.recorded, { minutes: Math.max(1, Math.round(item.durationSeconds / 60)) }),
      )
    }
    if (item.met !== null && item.total !== null) {
      parts.push(interpolate(text.details.requirements, { met: item.met, total: item.total }))
    }
  }
  if ((item.kind === 'moved' || item.kind === 'rejected' || item.kind === 'hired') && item.people[0]) {
    parts.push(interpolate(text.details.by, { name: item.people[0] }))
  }
  const line = parts.filter(Boolean).join(' · ')
  return line === '' ? null : line
}

function dayOf(at: string, now: Date): string {
  return localDate(new Date(at)) === localDate(now) ? text.today : formatDay(at)
}

export function Timeline({
  items,
  now,
  onOpen,
}: {
  items: readonly TimelineItem[]
  now: Date
  onOpen: (target: NonNullable<TimelineItem['target']>) => void
}) {
  const titleId = useId()
  const [opened, setOpened] = useState<string | null>(null)
  return (
    <section className="rc-journey" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-journey-title">
        {text.title}
      </h2>
      {items.length === 0 ? (
        <p className="e-muted">{text.empty}</p>
      ) : (
        <ol className="rc-journey-list">
          {items.map((item) => {
            const title = timelineTitle(item)
            const detail = timelineDetail(item)
            const body = (
              <>
                <time className="rc-journey-day" dateTime={item.at}>
                  {dayOf(item.at, now)}
                </time>
                <span className="rc-journey-text">
                  <span className={item.target ? 'rc-journey-name is-link' : 'rc-journey-name'}>{title}</span>
                  {detail ? <span className="rc-journey-detail">{detail}</span> : null}
                </span>
              </>
            )
            const target = item.target
            return (
              <li
                key={item.id}
                className={opened === item.id ? 'rc-journey-item is-open' : 'rc-journey-item'}
              >
                {target ? (
                  <button
                    type="button"
                    className="rc-journey-row"
                    aria-label={interpolate(text.open, { what: `${title}${detail ? `, ${detail}` : ''}` })}
                    onClick={() => {
                      setOpened(item.id)
                      onOpen(target)
                    }}
                  >
                    {body}
                    <CaretRight className="rc-journey-caret" aria-hidden="true" />
                  </button>
                ) : (
                  <div className="rc-journey-row">{body}</div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
