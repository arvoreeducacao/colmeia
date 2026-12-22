import { interpolate, plural } from '../../i18n/format.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { AttemptAgent, LiveAgent, LiveSession } from './api/schemas.js'
import { formatDollars } from './coding.js'
import { messages } from './messages.js'
import { MAIN_AGENT, type Turn } from './turns.js'

const text = messages.live.agents

export type AgentCard = {
  key: string
  name: string
  status: LiveAgent['status'] | 'closed'
  lastPrompt: string | null
  prompts: number
  costUsd: number
  merged: boolean
}

export const agentNames = (agents: readonly AttemptAgent[]): Map<string, string> =>
  new Map([[MAIN_AGENT, text.main], ...agents.map(({ key, name }): [string, string] => [key, name])])

export function agentCards(
  session: Pick<LiveSession, 'agents' | 'aiCalls'>,
  turns: readonly Turn[],
  live: readonly LiveAgent[],
): AgentCard[] {
  const main = { key: MAIN_AGENT, name: text.main, mergedAt: null, closedAt: null }
  return [main, ...session.agents].map(({ key, name, mergedAt, closedAt }) => {
    const own = turns.filter((turn) => turn.agent === key)
    return {
      key,
      name,
      status: closedAt ? 'closed' : (live.find((agent) => agent.key === key)?.status ?? 'idle'),
      lastPrompt: own.at(-1)?.prompt ?? null,
      prompts: own.length,
      costUsd: session.aiCalls
        .filter((call) => call.agent === key)
        .reduce((total, call) => total + call.costUsd, 0),
      merged: mergedAt !== null,
    }
  })
}

const dots = { working: 'agent', waiting: 'ok', idle: 'idle', closed: 'idle' } as const

export function AgentCards({
  cards,
  value,
  onChange,
}: {
  cards: readonly AgentCard[]
  value: string
  onChange: (key: string) => void
}) {
  return (
    <fieldset className="rc-live-agents">
      <legend className="e-visually-hidden">{text.label}</legend>
      {cards.map((card) => (
        <button
          key={card.key}
          type="button"
          className="rc-live-agent"
          aria-pressed={card.key === value}
          onClick={() => onChange(card.key)}
        >
          <span className="rc-live-agent-head">
            <StatusDot status={dots[card.status]} />
            <b>{card.name}</b>
            <small title={text.hint[card.status]}>{text.status[card.status]}</small>
          </span>
          <span className="rc-live-agent-prompt">{card.lastPrompt ?? text.noPrompt}</span>
          <small className="e-num">
            {[
              ...(card.prompts ? [plural(card.prompts, text.prompts)] : []),
              formatDollars(card.costUsd),
              ...(card.merged ? [text.merged] : []),
            ].join(' · ')}
          </small>
        </button>
      ))}
    </fieldset>
  )
}

export const agentLabel = (names: ReadonlyMap<string, string>, key: string) =>
  names.get(key) ?? interpolate(text.unknown, { key })
