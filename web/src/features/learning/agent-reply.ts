import { interpolate } from '../../i18n/format.js'
import type { AgentAnswer, AgentSignal } from './agent-api.js'
import { agentMessages } from './agent-messages.js'

const text = agentMessages.fallback

const adviceOrder: AgentSignal[] = ['credential', 'payment', 'attachment', 'lookalike', 'urgency', 'link']

export function fallbackReply(answer: AgentAnswer): string {
  const parts: string[] = [text.opening[answer.verdict]]
  if (answer.compromised) parts.push(text.compromised)
  for (const signal of adviceOrder) if (answer.signals.includes(signal)) parts.push(text.signals[signal])
  if (answer.verdict !== 'safe') {
    parts.push(
      answer.reportEmail ? interpolate(text.reportTo, { email: answer.reportEmail }) : text.reportOfficial,
    )
  }
  parts.push(text.closing)
  return parts.join(' ')
}

export function replyText(answer: AgentAnswer): string {
  return answer.reply?.trim() || fallbackReply(answer)
}
