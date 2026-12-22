import { MIN_GROUP_SIZE } from '../../core/groups.js'
import type { Audience } from '../content.js'
import type { CampaignPlan } from './plan.js'

export type CampaignStatus = 'draft' | 'running' | 'paused' | 'finished'

export type CampaignAudience = Audience

export type Campaign = {
  id: string
  trackId: string | null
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

export type SendKind = 'bait' | 'plain'

export type EmailSend = {
  id: string
  campaignId: string | null
  personId: string
  kind: SendKind
  stepId: string | null
  round: number | null
  scenarioKey: string | null
  token: string
  scheduledFor: string
  state: SendState
  sentAt: string | null
  test: boolean
  review?: 'pending' | 'approved' | null
}

export type SendingSettings = { paused: boolean; review: boolean }

export type EmailEventKind =
  | 'started'
  | 'paused'
  | 'resumed'
  | 'finished'
  | 'all_paused'
  | 'all_resumed'
  | 'review_on'
  | 'review_off'
  | 'scheduled'
  | 'held'
  | 'skipped'
  | 'sent'
  | 'failed'
  | 'approved'
  | 'rejected'

export type EmailEvent = {
  id: string
  at: string
  kind: EmailEventKind
  trackId: string | null
  stepId: string | null
  scenarioKey: string | null
  actorId: string | null
  count: number | null
}

export type OutcomeKind = 'clicked' | 'submitted' | 'reported'

export type Outcome = { sendId: string; kind: OutcomeKind; at: string }

export type Funnel = {
  planned: number
  sent: number
  clicked: number | null
  submitted: number | null
  reported: number | null
}

export const tooFewPeople = (sends: readonly EmailSend[]) => {
  const people = new Set(sends.map((send) => send.personId)).size
  return people > 0 && people < MIN_GROUP_SIZE
}

export function funnelOf(sends: readonly EmailSend[], outcomes: readonly Outcome[]): Funnel {
  const baits = sends.filter((send) => send.kind === 'bait')
  const ids = new Set(baits.map((send) => send.id))
  const hidden = tooFewPeople(baits.filter((send) => send.state === 'sent'))
  const count = (kind: OutcomeKind) =>
    hidden
      ? null
      : new Set(
          outcomes.filter((item) => item.kind === kind && ids.has(item.sendId)).map((item) => item.sendId),
        ).size
  return {
    planned: sends.filter((send) => send.state !== 'canceled').length,
    sent: sends.filter((send) => send.state === 'sent').length,
    clicked: count('clicked'),
    submitted: count('submitted'),
    reported: count('reported'),
  }
}
