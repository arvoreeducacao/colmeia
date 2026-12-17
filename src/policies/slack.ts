import type { RequestKind, SlackRequestHandler } from '../slack/door.js'
import { doorText } from '../slack/door.js'
import type { SlackMessage } from '../slack/web-api.js'
import type { Answer } from './model.js'
import type { PoliciesService } from './service.js'

export const POLICY_PREFIX = 'policy:'

export function answerMessage(
  answer: Exclude<Answer, { status: 'no_policies' }>,
  baseUrl: string,
): SlackMessage {
  if (answer.status === 'unknown') return { text: answer.text }
  const sources = answer.citations.map(
    (citation) =>
      `<${baseUrl}/me/policies?policy=${citation.policyId}|${citation.title}> › ${citation.section}`,
  )
  return { text: [answer.text, `Fonte: ${sources.join(' · ')}`].join('\n\n') }
}

export function createPolicySlackHandler(
  service: Pick<PoliciesService, 'ask'>,
  kind: Extract<RequestKind, 'policy' | 'benefit'>,
  baseUrl: string,
): SlackRequestHandler {
  const subjectRef = `${POLICY_PREFIX}${kind}`
  const done = { status: 'answered', forget: true, messages: [] }
  return {
    kind,
    prefix: `${POLICY_PREFIX}${kind}`,
    async start(viewer, text) {
      const answer = await service.ask(viewer, text, 'slack')
      const message =
        answer.status === 'no_policies' ? { text: doorText.notYet(kind) } : answerMessage(answer, baseUrl)
      return { subjectRef, status: 'answered', forget: true, messages: [message] }
    },
    reply: async () => done,
    choose: async () => done,
    update: async () => null,
    awaitingReply: async () => false,
    failure: () => null,
  }
}
