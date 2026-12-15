export type CampaignStatus = 'draft' | 'running' | 'paused' | 'finished'

export type CampaignAudience = { kind: 'everyone' } | { kind: 'people'; personIds: string[] }

export type Campaign = {
  id: string
  name: string
  scenarioKeys: string[]
  audience: CampaignAudience
  windowDays: number
  status: CampaignStatus
  createdBy: string
  createdAt: string
  startedBy: string | null
  startedAt: string | null
}

export type SendState = 'scheduled' | 'sent' | 'failed' | 'canceled'

export type PhishingSend = {
  id: string
  campaignId: string | null
  personId: string
  scenarioKey: string
  token: string
  scheduledFor: string
  state: SendState
  sentAt: string | null
  test: boolean
}

export type OutcomeKind = 'clicked' | 'submitted' | 'reported'

export type Outcome = { sendId: string; kind: OutcomeKind; at: string }

export type Funnel = {
  planned: number
  sent: number
  clicked: number
  submitted: number
  reported: number
}

export function funnelOf(sends: readonly PhishingSend[], outcomes: readonly Outcome[]): Funnel {
  const ids = new Set(sends.map((send) => send.id))
  const count = (kind: OutcomeKind) =>
    new Set(outcomes.filter((item) => item.kind === kind && ids.has(item.sendId)).map((item) => item.sendId))
      .size
  return {
    planned: sends.filter((send) => send.state !== 'canceled').length,
    sent: sends.filter((send) => send.state === 'sent').length,
    clicked: count('clicked'),
    submitted: count('submitted'),
    reported: count('reported'),
  }
}
