import type { Pool } from '../../db/pool.js'
import type { Campaign, CampaignAudience, EmailEvent, EmailSend, Outcome, SendingSettings } from './model.js'
import type { CampaignPlan } from './plan.js'
import type { TrackEmailRepository } from './repository.js'

type CampaignRow = {
  id: string
  track_id: string | null
  name: string
  scenario_keys: string[]
  audience: CampaignAudience
  plan: CampaignPlan
  status: Campaign['status']
  created_by: string
  created_at: Date
  started_by: string | null
  started_at: Date | null
  round: number
  next_round_at: Date | null
}

type SendRow = {
  id: string
  campaign_id: string | null
  person_id: string
  kind: EmailSend['kind']
  step_id: string | null
  round: number | null
  scenario_key: string | null
  token: string
  scheduled_for: Date
  state: EmailSend['state']
  sent_at: Date | null
  test: boolean
  review: 'pending' | 'approved' | null
}

type EventRow = {
  id: string
  at: Date
  kind: EmailEvent['kind']
  track_id: string | null
  step_id: string | null
  scenario_key: string | null
  actor_id: string | null
  count: number | null
}

type OutcomeRow = { send_id: string; kind: Outcome['kind']; at: Date }

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const toCampaign = (row: CampaignRow): Campaign => ({
  id: row.id,
  trackId: row.track_id,
  name: row.name,
  scenarioKeys: row.scenario_keys,
  audience: row.audience,
  plan: row.plan,
  status: row.status,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  startedBy: row.started_by,
  startedAt: row.started_at?.toISOString() ?? null,
  round: row.round,
  nextRoundAt: row.next_round_at?.toISOString() ?? null,
})

const toSend = (row: SendRow): EmailSend => ({
  id: row.id,
  campaignId: row.campaign_id,
  personId: row.person_id,
  kind: row.kind,
  stepId: row.step_id,
  round: row.round,
  scenarioKey: row.scenario_key,
  token: row.token,
  scheduledFor: row.scheduled_for.toISOString(),
  state: row.state,
  sentAt: row.sent_at?.toISOString() ?? null,
  test: row.test,
  review: row.review,
})

const toOutcome = (row: OutcomeRow): Outcome => ({
  sendId: row.send_id,
  kind: row.kind,
  at: row.at.toISOString(),
})

const insertSend = `INSERT INTO phishing_sends (id, campaign_id, person_id, kind, step_id, round, scenario_key, token,
    scheduled_for, state, sent_at, test, review)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`

const sendValues = (send: EmailSend) => [
  send.id,
  send.campaignId,
  send.personId,
  send.kind,
  send.stepId,
  send.round,
  send.scenarioKey,
  send.token,
  send.scheduledFor,
  send.state,
  send.sentAt,
  send.test,
  send.review ?? null,
]

export function createPostgresTrackEmailRepository(pool: Pool): TrackEmailRepository {
  return {
    async listCampaigns() {
      const { rows } = await pool.query<CampaignRow>(
        'SELECT * FROM phishing_campaigns ORDER BY created_at, id',
      )
      return rows.map(toCampaign)
    },

    async findCampaign(id) {
      if (!uuidPattern.test(id)) return undefined
      const { rows } = await pool.query<CampaignRow>('SELECT * FROM phishing_campaigns WHERE id = $1', [id])
      return rows[0] ? toCampaign(rows[0]) : undefined
    },

    async saveCampaign(campaign) {
      await pool.query(
        `INSERT INTO phishing_campaigns (id, name, scenario_keys, audience, plan, status, created_by, created_at,
           started_by, started_at, round, next_round_at, track_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (id) DO UPDATE
         SET track_id = EXCLUDED.track_id, name = EXCLUDED.name, scenario_keys = EXCLUDED.scenario_keys, audience = EXCLUDED.audience,
             plan = EXCLUDED.plan, status = EXCLUDED.status, created_by = EXCLUDED.created_by,
             created_at = EXCLUDED.created_at, started_by = EXCLUDED.started_by,
             started_at = EXCLUDED.started_at, round = EXCLUDED.round, next_round_at = EXCLUDED.next_round_at`,
        [
          campaign.id,
          campaign.name,
          campaign.scenarioKeys,
          campaign.audience,
          campaign.plan,
          campaign.status,
          campaign.createdBy,
          campaign.createdAt,
          campaign.startedBy,
          campaign.startedAt,
          campaign.round,
          campaign.nextRoundAt,
          campaign.trackId,
        ],
      )
    },

    async listSends(filter = {}) {
      const ids = [filter.campaignId, filter.personId].filter((id) => id !== undefined)
      if (ids.some((id) => !uuidPattern.test(id))) return []
      const { rows } = await pool.query<SendRow>(
        `SELECT * FROM phishing_sends
         WHERE ($1::uuid IS NULL OR campaign_id = $1) AND ($2::uuid IS NULL OR person_id = $2)
         ORDER BY scheduled_for, id`,
        [filter.campaignId ?? null, filter.personId ?? null],
      )
      return rows.map(toSend)
    },

    async findSendByToken(token) {
      const { rows } = await pool.query<SendRow>('SELECT * FROM phishing_sends WHERE token = $1', [token])
      return rows[0] ? toSend(rows[0]) : undefined
    },

    async saveSend(send) {
      await pool.query(
        `${insertSend}
         ON CONFLICT (id) DO UPDATE
         SET campaign_id = EXCLUDED.campaign_id, person_id = EXCLUDED.person_id, kind = EXCLUDED.kind,
             step_id = EXCLUDED.step_id, round = EXCLUDED.round, scenario_key = EXCLUDED.scenario_key,
             token = EXCLUDED.token, scheduled_for = EXCLUDED.scheduled_for, state = EXCLUDED.state,
             sent_at = EXCLUDED.sent_at, test = EXCLUDED.test, review = EXCLUDED.review`,
        sendValues(send),
      )
    },

    async addSend(send) {
      const result = await pool.query(`${insertSend} ON CONFLICT DO NOTHING`, sendValues(send))
      return (result.rowCount ?? 0) > 0
    },

    async listOutcomes(sendIds) {
      const ids = sendIds?.filter((id) => uuidPattern.test(id))
      if (ids?.length === 0) return []
      const { rows } = ids
        ? await pool.query<OutcomeRow>(
            'SELECT * FROM phishing_outcomes WHERE send_id = ANY($1::uuid[]) ORDER BY at',
            [ids],
          )
        : await pool.query<OutcomeRow>('SELECT * FROM phishing_outcomes ORDER BY at')
      return rows.map(toOutcome)
    },

    async addOutcome(outcome) {
      const result = await pool.query(
        'INSERT INTO phishing_outcomes (send_id, kind, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [outcome.sendId, outcome.kind, outcome.at],
      )
      return (result.rowCount ?? 0) > 0
    },

    async settings() {
      const { rows } = await pool.query<SendingSettings>('SELECT paused, review FROM phishing_settings')
      return rows[0] ?? { paused: false, review: false }
    },

    async saveSettings(settings) {
      await pool.query(
        `INSERT INTO phishing_settings (paused, review) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET paused = EXCLUDED.paused, review = EXCLUDED.review`,
        [settings.paused, settings.review],
      )
    },

    async addEvent(event) {
      await pool.query(
        `INSERT INTO phishing_events (id, at, kind, track_id, scenario_key, actor_id, count, step_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          event.id,
          event.at,
          event.kind,
          event.trackId,
          event.scenarioKey,
          event.actorId,
          event.count,
          event.stepId,
        ],
      )
    },

    async listEvents(limit, trackId) {
      const { rows } = await pool.query<EventRow>(
        `SELECT * FROM phishing_events WHERE track_id = $2 OR track_id IS NULL
         ORDER BY at DESC, id LIMIT $1`,
        [limit, trackId],
      )
      return rows.map((row) => ({
        id: row.id,
        at: row.at.toISOString(),
        kind: row.kind,
        trackId: row.track_id,
        stepId: row.step_id,
        scenarioKey: row.scenario_key,
        actorId: row.actor_id,
        count: row.count,
      }))
    },
  }
}
