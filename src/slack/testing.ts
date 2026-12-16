import type { SlackDirect, SlackMessage } from './web-api.js'

export type FakeSlackDirect = SlackDirect & {
  sent: { userId: string; email: string; text: string }[]
  unknown: Set<string>
  failing: Set<string>
}

export function createFakeSlackDirect(): FakeSlackDirect {
  const sent: FakeSlackDirect['sent'] = []
  const unknown = new Set<string>()
  const failing = new Set<string>()
  return {
    sent,
    unknown,
    failing,
    async userByEmail(email) {
      return unknown.has(email) ? null : `U-${email}`
    },
    async direct(userId, message: SlackMessage) {
      const email = userId.slice(2)
      if (failing.has(email)) throw new Error('slack is down')
      sent.push({ userId, email, text: message.text })
      return { channel: `D-${userId}`, ts: String(sent.length) }
    },
  }
}
