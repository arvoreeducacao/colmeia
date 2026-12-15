import type { CampaignPlan } from './plan.js'

export type CampaignStatus = 'draft' | 'running' | 'paused' | 'finished'

export type CampaignAudience =
  | { kind: 'everyone' }
  | { kind: 'teams'; teamIds: string[] }
  | { kind: 'positions'; positionIds: string[] }
  | { kind: 'people'; personIds: string[] }
  | { kind: 'security_trained' }

export type Campaign = {
  id: string
  name: string
  scenarioKeys: string[]
  audience: CampaignAudience
  plan: CampaignPlan
  status: CampaignStatus
  createdBy: string
  createdAt: string
  startedBy: string | null
  startedAt: string | null
  round: number
  nextRoundAt: string | null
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
