import { WarningCircle } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { BriefText } from '../../../../candidate/src/brief.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import type { CodingAiCall } from './api/schemas.js'
import { elapsedClock, formatDollars } from './coding.js'
import { messages } from './messages.js'
import { type Turn, toolNames } from './turns.js'

const text = messages.live.requests
const LONG = 420
const TALL = 9
const isLong = (value: string) => value.length > LONG || value.split('\n').length > TALL

export type AgentTag = (key: string) => string | null

export function TurnItem({
  turn,
  startedAt,
  tag,
  working = false,
}: {
  turn: Turn
  startedAt: string
  tag: string | null
  working?: boolean
}) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  const tools = toolNames(turn.tools)
  const long = isLong(turn.prompt) || isLong(turn.response ?? '')
  const clamp = long && !open ? ' is-clamped' : ''
  return (
    <li className="rc-ai-request">
      <span className="rc-ai-request-time e-num">
        <span className="e-visually-hidden">{messages.coding.requestAt} </span>
        {elapsedClock(startedAt, turn.at)}
      </span>
      <div className="rc-ai-request-body" id={bodyId}>
        {tag || working ? (
          <p className="rc-turn-agent">{[tag, working ? text.working : null].filter(Boolean).join(' · ')}</p>
        ) : null}
        <p className={`rc-ai-request-prompt${clamp}`}>{turn.prompt}</p>
        {turn.response ? (
          <div className={`rc-turn-answer${clamp}`}>
            <span className="e-visually-hidden">{messages.coding.answer}: </span>
            <BriefText text={turn.response} />
          </div>
        ) : working ? null : (
          <p className="rc-turn-answer">{turn.failed ? messages.coding.requestFailed : text.noAnswer}</p>
        )}
        <p className="rc-ai-request-meta">
          {turn.failed > 0 ? (
            <span className="rc-ai-request-failed">
              <WarningCircle aria-hidden="true" />
              {plural(turn.failed, text.failed)}
            </span>
          ) : null}
          <span className="e-num">
            {[
              ...(turn.steps > 1 ? [plural(turn.steps, text.steps)] : []),
              ...(tools.length ? [tools.join(', ')] : []),
              formatDollars(turn.costUsd),
            ].join(' · ')}
          </span>
          {long ? (
            <Button
              size="sm"
              variant="quiet"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => setOpen(!open)}
            >
              {open ? text.less : text.more}
            </Button>
          ) : null}
        </p>
      </div>
    </li>
  )
}

export function InternalCalls({ calls, startedAt }: { calls: readonly CodingAiCall[]; startedAt: string }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  if (calls.length === 0) return null
  const cost = formatDollars(calls.reduce((total, call) => total + call.costUsd, 0))
  return (
    <div className="rc-turn-internal">
      <Button
        size="sm"
        variant="quiet"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        {open ? text.hideInternal : interpolate(plural(calls.length, text.showInternal), { cost })}
      </Button>
      {open ? (
        <ol id={listId}>
          {calls.map((call) => (
            <li key={call.id}>
              <span className="e-num">{elapsedClock(startedAt, call.createdAt)}</span>
              <span className="rc-turn-internal-text" title={call.prompt ?? undefined}>
                {call.prompt?.replace(/\s+/g, ' ').slice(0, 160) || messages.coding.noPrompt}
              </span>
              <span className="e-num">{formatDollars(call.costUsd)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

export function TurnList({
  turns,
  internal,
  startedAt,
  tag,
  workingId = [],
}: {
  turns: readonly Turn[]
  internal: readonly CodingAiCall[]
  startedAt: string
  tag: AgentTag
  workingId?: readonly string[]
}) {
  return (
    <>
      {turns.length ? (
        <ol className="rc-ai-requests">
          {turns.map((turn) => (
            <TurnItem
              key={turn.id}
              turn={turn}
              startedAt={startedAt}
              tag={tag(turn.agent)}
              working={workingId.includes(turn.id)}
            />
          ))}
        </ol>
      ) : null}
      <InternalCalls calls={internal} startedAt={startedAt} />
    </>
  )
}
