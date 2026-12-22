import { randomUUID } from 'node:crypto'
import type { ContractType } from '../careers/types.js'
import type { Pool, PoolClient } from '../db/pool.js'
import type { Stage, TrialKind } from '../flows/types.js'
import type { Reader } from '../security/audit.js'
import { RecentReads } from '../security/recent-reads.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { TrialPlan } from './trials/store.js'
import type {
  Application,
  ApplicationContent,
  ApplicationEvent,
  ApplicationQuestion,
  ApplicationStatus,
  Candidate,
  CandidateContact,
  CandidateContactField,
  CandidateMessage,
  ContactOffer,
  FeedbackChannel,
  GivenContact,
  HeardFrom,
  Intake,
  Interview,
  MessageApprovalChoice,
  NewCandidate,
  Opening,
  OpeningDraft,
  OpeningStatus,
  PastDescription,
  ReplyDecision,
  ReplyDraft,
  ScreeningResult,
  Trial,
  TrialResult,
  TrialStatus,
} from './types.js'

type CandidateField =
  | CandidateContactField
  | 'resume'
  | 'resume_file'
  | 'linkedin'
  | 'application_answers'
  | 'referrer'
  | 'assessment_answer'
  | 'message'

const candidateField = (candidateId: string, field: CandidateField, scope?: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field,
  tier: 'personal',
  scope,
})

const contentFields = {
  resumeText: 'resume',
  assessmentAnswer: 'assessment_answer',
  resumeFile: 'resume_file',
  linkedinUrl: 'linkedin',
  answers: 'application_answers',
  referredBy: 'referrer',
} as const satisfies Record<keyof ApplicationContent, CandidateField>

const contentColumns = {
  resumeText: 'resume_text',
  assessmentAnswer: 'assessment_answer',
  resumeFile: 'resume_file',
  linkedinUrl: 'linkedin_url',
  answers: 'answers',
  referredBy: 'referred_by',
} as const satisfies Record<keyof ApplicationContent, string>

const normalEmail = (email: string) => email.trim().toLowerCase()

const phoneTail = (phone: string) => phone.replace(/\D/g, '').slice(-8)

type CandidateRow = { id: string; name: string; city: string | null; has_phone: boolean }

const candidateFromRow = (row: CandidateRow): Candidate => ({
  id: row.id,
  name: row.name,
  city: row.city,
  hasPhone: row.has_phone,
})

const applicantName = 'coalesce(a.contact_name, c.name)'
const applicantPhone = 'coalesce(a.contact_phone, c.phone)'

type StoredContact = { name: string | null; phone: string | null; phoneIndex: string | null }

const noContact: StoredContact = { name: null, phone: null, phoneIndex: null }

const sameName = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase()

type MessageRow = {
  id: string
  application_id: string
  candidate_id: string
  channel: CandidateMessage['channel']
  direction: CandidateMessage['direction']
  body: string
  external_id: string | null
  sent_by: string | null
  sent_at: Date
}

export type ConversationRow = {
  applicationId: string
  openingId: string
  candidateName: string
  openingTitle: string
  stage: string
  status: Application['status']
  takenOverBy: string | null
  takenOverAt: string | null
  last: {
    body: string
    direction: CandidateMessage['direction']
    channel: CandidateMessage['channel']
    sentBy: string | null
    at: string
  }
  unanswered: number
  replyWaiting: boolean
  waitingSince: string | null
}

export type EmailThread = { applicationId: string; externalId: string; hired: boolean }

export type Mailbox = {
  personId: string
  email: string
  refreshTokenCipher: string
  scopes: string
  connectedAt: string
  lastError: string | null
}

type MailboxRow = {
  person_id: string
  email: string
  refresh_token_cipher: string
  scopes: string
  connected_at: Date
  last_error: string | null
}

const mailboxFromRow = (row: MailboxRow): Mailbox => ({
  personId: row.person_id,
  email: row.email,
  refreshTokenCipher: row.refresh_token_cipher,
  scopes: row.scopes,
  connectedAt: row.connected_at.toISOString(),
  lastError: row.last_error,
})

type EventRow = {
  id: string
  application_id: string
  type: string
  actor_id: string | null
  summary: string
  data: Record<string, unknown>
  occurred_at: Date
}

const eventFromRow = (row: EventRow): ApplicationEvent => ({
  id: row.id,
  applicationId: row.application_id,
  type: row.type,
  actorId: row.actor_id,
  summary: row.summary,
  data: row.data,
  occurredAt: row.occurred_at.toISOString(),
})

type OpeningRow = {
  id: string
  slug: string | null
  status: OpeningStatus
  title: string
  team_id: string | null
  team_name: string | null
  hiring_manager_id: string
  requested_by: string
  people_partner_id: string | null
  previous_opening_id: string | null
  request_text: string
  intake: Intake
  draft: OpeningDraft | null
  stages: Stage[]
  flow_template: string
  flow_version: number
  headcount: number
  feedback_channel: FeedbackChannel
  listed: boolean
  message_approval: MessageApprovalChoice
  application_questions: ApplicationQuestion[]
  writing_assessment_id: string | null
  published_at: Date | null
  closed_at: Date | null
  created_at: Date
  updated_at: Date
}

type ApplicationRow = {
  id: string
  opening_id: string
  candidate_id: string
  source: string
  stage: string
  status: ApplicationStatus
  screened_at: Date | null
  score: string | null
  screening: ScreeningResult | null
  rejected_at: Date | null
  rejected_stage: string | null
  rejection_reason: string | null
  rejected_by: string | null
  feedback: string | null
  feedback_status: 'pending' | 'sent' | null
  feedback_due_at: Date | null
  feedback_approved_by: string | null
  feedback_claimed_at: Date | null
  taken_over_by: string | null
  taken_over_at: Date | null
  contact_consent_at: Date | null
  created_at: Date
  updated_at: Date
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const openingFromRow = (row: OpeningRow): Opening => ({
  id: row.id,
  slug: row.slug,
  status: row.status,
  title: row.title,
  teamId: row.team_id,
  teamName: row.team_name,
  hiringManagerId: row.hiring_manager_id,
  requestedBy: row.requested_by,
  peoplePartnerId: row.people_partner_id,
  previousOpeningId: row.previous_opening_id,
  requestText: row.request_text,
  intake: row.intake,
  draft: row.draft,
  stages: row.stages,
  flowTemplate: row.flow_template,
  flowVersion: row.flow_version,
  headcount: row.headcount,
  feedbackChannel: row.feedback_channel,
  listed: row.listed,
  messageApproval: row.message_approval ?? {},
  applicationQuestions: row.application_questions ?? [],
  writingAssessmentId: row.writing_assessment_id ?? null,
  publishedAt: iso(row.published_at),
  closedAt: iso(row.closed_at),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
})

const applicationFromRow = (row: ApplicationRow): Application => ({
  id: row.id,
  openingId: row.opening_id,
  candidateId: row.candidate_id,
  source: row.source,
  stage: row.stage,
  status: row.status,
  screenedAt: iso(row.screened_at),
  score: row.score === null ? null : Number(row.score),
  screening: row.screening,
  rejectedAt: iso(row.rejected_at),
  rejectedStage: row.rejected_stage,
  rejectionReason: row.rejection_reason,
  rejectedBy: row.rejected_by,
  feedback: row.feedback,
  feedbackStatus: row.feedback_status,
  feedbackDueAt: iso(row.feedback_due_at),
  feedbackApprovedBy: row.feedback_approved_by,
  feedbackClaimedAt: iso(row.feedback_claimed_at),
  takenOverBy: row.taken_over_by,
  takenOverAt: iso(row.taken_over_at),
  contactConsentAt: iso(row.contact_consent_at),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
})

type TrialRow = {
  id: string
  application_id: string
  stage: string
  kind: TrialKind
  external_id: string
  status: TrialStatus
  score: string | null
  result: TrialResult | null
  invited_at: Date
  link_sent_at: Date | null
  expires_at: Date
  completed_at: Date | null
  plan: { locale?: string; scheduledAt?: string | null; format?: string }
}

const trialFromRow = (row: TrialRow): Trial => ({
  id: row.id,
  applicationId: row.application_id,
  stage: row.stage,
  kind: row.kind,
  externalId: row.external_id,
  status: row.status,
  score: row.score === null ? null : Number(row.score),
  result: row.result,
  invitedAt: row.invited_at.toISOString(),
  linkSentAt: iso(row.link_sent_at),
  expiresAt: row.expires_at.toISOString(),
  locale: row.plan.locale === 'en' ? 'en' : 'pt',
  format: row.plan.format === 'live' ? 'live' : 'home',
  scheduledAt: row.plan.scheduledAt ?? null,
  completedAt: iso(row.completed_at),
})

export type NewOpening = {
  title: string
  teamId: string | null
  teamName: string | null
  hiringManagerId: string
  requestedBy: string
  previousOpeningId: string | null
  requestText: string
  stages: Stage[]
  flowTemplate: string
  flowVersion: number
}

export const DIRECT_HIRE_TEMPLATE = 'direct_hire'

export type DirectHireInput = {
  name: string
  email: string
  phone: string | null
  title: string
  contract: ContractType
  positionId: string | null
  seniorityId?: string | null
  startDate: string | null
  teamId: string | null
  teamName: string | null
  hiringManagerId: string
  requestedBy: string
}

export type DirectHireFacts = {
  contract: ContractType | null
  positionId: string | null
  seniorityId?: string | null
  startDate: string | null
}

export type OpeningChanges = Partial<{
  status: OpeningStatus
  slug: string
  title: string
  teamName: string | null
  peoplePartnerId: string
  hiringManagerId: string
  intake: Intake
  draft: OpeningDraft
  headcount: number
  publishedAt: string
  closedAt: string
  stages: Stage[]
}>

const openingColumns: Record<keyof OpeningChanges, string> = {
  status: 'status',
  slug: 'slug',
  title: 'title',
  teamName: 'team_name',
  peoplePartnerId: 'people_partner_id',
  hiringManagerId: 'hiring_manager_id',
  intake: 'intake',
  draft: 'draft',
  headcount: 'headcount',
  publishedAt: 'published_at',
  closedAt: 'closed_at',
  stages: 'stages',
}

export type ApplicationChanges = Partial<{
  stage: string
  status: ApplicationStatus
  screenedAt: string
  score: number
  screening: ScreeningResult
  rejectedAt: string | null
  rejectedStage: string | null
  rejectionReason: string | null
  rejectedBy: string | null
  feedback: string | null
  feedbackStatus: 'pending' | 'sent' | null
  feedbackDueAt: string | null
  feedbackApprovedBy: string | null
  feedbackClaimedAt: string | null
  takenOverBy: string | null
  takenOverAt: string | null
}>

const applicationColumns: Record<keyof ApplicationChanges, string> = {
  stage: 'stage',
  status: 'status',
  screenedAt: 'screened_at',
  score: 'score',
  screening: 'screening',
  rejectedAt: 'rejected_at',
  rejectedStage: 'rejected_stage',
  rejectionReason: 'rejection_reason',
  rejectedBy: 'rejected_by',
  feedback: 'feedback',
  feedbackStatus: 'feedback_status',
  feedbackDueAt: 'feedback_due_at',
  feedbackApprovedBy: 'feedback_approved_by',
  feedbackClaimedAt: 'feedback_claimed_at',
  takenOverBy: 'taken_over_by',
  takenOverAt: 'taken_over_at',
}

const jsonColumns = new Set(['intake', 'draft', 'screening', 'stages'])

function setClause(changes: Record<string, unknown>, columns: Record<string, string>, offset: number) {
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined)
  const sql = entries.map(([key], index) => `${columns[key]} = $${index + offset}`).join(', ')
  const values = entries.map(([key, value]) =>
    jsonColumns.has(columns[key] as string) && value !== null ? JSON.stringify(value) : value,
  )
  return { sql, values }
}

export type StageCount = { stage: string; status: ApplicationStatus; count: number }

const replyStillWaits = `a.status = 'active' AND a.taken_over_by IS NULL AND a.stage = d.stage`

const applicationColumnsWithoutContent = `id, opening_id, candidate_id, source, stage, status, screened_at, score,
  screening, rejected_at, rejected_stage, rejection_reason, rejected_by, feedback, feedback_status,
  feedback_due_at, feedback_approved_by, feedback_claimed_at, taken_over_by, taken_over_at, contact_consent_at, created_at, updated_at`

const prefixed = (alias: string) =>
  applicationColumnsWithoutContent
    .split(',')
    .map((column) => `${alias}.${column.trim()}`)
    .join(', ')

export type GuidanceEntry = { body: string; updatedBy: string; updatedAt: string }

export class RecruitingStore {
  private readonly inboxReads = new RecentReads()

  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  async createOpening(input: NewOpening): Promise<Opening> {
    const { rows } = await this.pool.query<OpeningRow>(
      `INSERT INTO recruiting_openings
        (id, status, title, team_id, team_name, hiring_manager_id, requested_by, previous_opening_id,
         request_text, stages, flow_template, flow_version, intake)
       VALUES ($1, 'intake', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [
        randomUUID(),
        input.title,
        input.teamId,
        input.teamName,
        input.hiringManagerId,
        input.requestedBy,
        input.previousOpeningId,
        input.requestText,
        JSON.stringify(input.stages),
        input.flowTemplate,
        input.flowVersion,
        JSON.stringify({ questions: [], answers: [] }),
      ],
    )
    return openingFromRow(rows[0] as OpeningRow)
  }

  async updateOpening(id: string, changes: OpeningChanges): Promise<Opening> {
    const { sql, values } = setClause(changes, openingColumns, 2)
    const { rows } = await this.pool.query<OpeningRow>(
      `UPDATE recruiting_openings SET ${sql ? `${sql}, ` : ''}updated_at = now() WHERE id = $1 RETURNING *`,
      [id, ...values],
    )
    if (!rows[0]) throw new Error(`opening ${id} not found`)
    return openingFromRow(rows[0])
  }

  async getOpening(id: string): Promise<Opening | undefined> {
    const { rows } = await this.pool.query<OpeningRow>('SELECT * FROM recruiting_openings WHERE id = $1', [
      id,
    ])
    return rows[0] ? openingFromRow(rows[0]) : undefined
  }

  async getOpeningBySlug(slug: string): Promise<Opening | undefined> {
    const { rows } = await this.pool.query<OpeningRow>('SELECT * FROM recruiting_openings WHERE slug = $1', [
      slug,
    ])
    return rows[0] ? openingFromRow(rows[0]) : undefined
  }

  async listOpenings(filter: { status?: OpeningStatus } = {}): Promise<Opening[]> {
    const { rows } = await this.pool.query<OpeningRow>(
      `SELECT * FROM recruiting_openings WHERE ($1::text IS NULL OR status = $1) AND flow_template <> '${DIRECT_HIRE_TEMPLATE}'
       ORDER BY coalesce(published_at, created_at) DESC, id`,
      [filter.status ?? null],
    )
    return rows.map(openingFromRow)
  }

  async createDirectHire(input: DirectHireInput): Promise<{ applicationId: string }> {
    const contact = { name: input.name, phone: input.phone, city: null }
    const candidateId = await this.ensureCandidate({ ...contact, email: input.email })
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO recruiting_openings
        (id, status, title, team_id, team_name, hiring_manager_id, requested_by, previous_opening_id,
         request_text, stages, flow_template, flow_version, intake, hire_contract, hire_position_id,
         hire_start_date, hire_seniority_id, listed, closed_at)
       VALUES ($1, 'closed', $2, $3, $4, $5, $6, NULL, '', '[]', $7, 0, $8, $9, $10, $11, $12, false, now()) RETURNING id`,
      [
        randomUUID(),
        input.title,
        input.teamId,
        input.teamName,
        input.hiringManagerId,
        input.requestedBy,
        DIRECT_HIRE_TEMPLATE,
        JSON.stringify({ questions: [], answers: [] }),
        input.contract,
        input.positionId,
        input.startDate,
        input.seniorityId ?? null,
      ],
    )
    const openingId = (rows[0] as { id: string }).id
    const stored = await this.createApplication({
      openingId,
      candidateId,
      source: 'direct',
      resumeText: '',
      assessmentAnswer: '',
      stage: 'hired',
      contact: { ...contact, byPeople: true },
    })
    if (!stored) throw new Error('the direct hire could not be stored')
    await this.updateApplication(stored.application.id, { status: 'hired' })
    return { applicationId: stored.application.id }
  }

  async directHireFacts(openingId: string): Promise<DirectHireFacts> {
    const { rows } = await this.pool.query<{
      hire_contract: ContractType | null
      hire_position_id: string | null
      hire_seniority_id: string | null
      hire_start_date: string | null
    }>(
      `SELECT hire_contract, hire_position_id, hire_seniority_id,
         to_char(hire_start_date, 'YYYY-MM-DD') AS hire_start_date
       FROM recruiting_openings WHERE id = $1`,
      [openingId],
    )
    const row = rows[0]
    return {
      contract: row?.hire_contract ?? null,
      positionId: row?.hire_position_id ?? null,
      seniorityId: row?.hire_seniority_id ?? null,
      startDate: row?.hire_start_date ?? null,
    }
  }

  async slugTaken(slug: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('SELECT 1 FROM recruiting_openings WHERE slug = $1', [slug])
    return (rowCount ?? 0) > 0
  }

  async addPastDescriptions(items: Omit<PastDescription, 'id'>[]): Promise<number> {
    for (const item of items) {
      await this.pool.query(
        `INSERT INTO recruiting_past_descriptions (id, title, team_name, description, source)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), item.title, item.teamName, item.description, item.source],
      )
    }
    return items.length
  }

  async listPastDescriptions(): Promise<PastDescription[]> {
    const { rows } = await this.pool.query<{
      id: string
      title: string
      team_name: string | null
      description: string
      source: string
    }>('SELECT * FROM recruiting_past_descriptions ORDER BY created_at DESC, id')
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      teamName: row.team_name,
      description: row.description,
      source: row.source,
    }))
  }

  async ensureCandidate(input: NewCandidate): Promise<string> {
    const email = normalEmail(input.email)
    const emailIndex = this.vault.index('email', email)
    const id = randomUUID()
    const known = async () =>
      (
        await this.pool.query<{ id: string }>('SELECT id FROM recruiting_candidates WHERE email_index = $1', [
          emailIndex,
        ])
      ).rows[0]?.id
    const existing = await known()
    if (existing) return existing
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO recruiting_candidates (id, name, email, email_index, phone, phone_index, city)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (email_index) DO NOTHING RETURNING id`,
      [
        id,
        input.name,
        await this.vault.seal(candidateField(id, 'email'), email),
        emailIndex,
        input.phone ? await this.vault.seal(candidateField(id, 'phone'), input.phone) : null,
        input.phone ? this.phoneIndex(input.phone) : null,
        input.city,
      ],
    )
    const stored = rows[0]?.id ?? (await known())
    if (!stored) throw new Error('the candidate could not be stored')
    return stored
  }

  private phoneIndex(phone: string): string {
    return this.vault.index('phone_tail', phoneTail(phone))
  }

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await work(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  private async settleContact(
    client: PoolClient,
    candidateId: string,
    given: GivenContact & { sealedPhone: string | null },
  ): Promise<{ own: StoredContact; offered: StoredContact }> {
    const { rows } = await client.query<{ name: string; phone_index: string | null }>(
      'SELECT name, phone_index FROM recruiting_candidates WHERE id = $1 FOR UPDATE',
      [candidateId],
    )
    const base = rows[0]
    if (!base) throw new Error(`candidate ${candidateId} not found`)
    const phoneIndex = given.phone ? this.phoneIndex(given.phone) : null
    const newPhone = phoneIndex !== null && phoneIndex !== base.phone_index
    const changed: StoredContact = {
      name: sameName(given.name, base.name) ? null : given.name,
      phone: newPhone ? given.sealedPhone : null,
      phoneIndex: newPhone ? phoneIndex : null,
    }
    const earlier = (
      await client.query<{ in_process: boolean }>(
        `SELECT status IN ('active', 'hired') AS in_process FROM recruiting_applications
         WHERE candidate_id = $1 ORDER BY in_process DESC LIMIT 1`,
        [candidateId],
      )
    ).rows[0]
    if (!earlier) {
      await client.query(
        `UPDATE recruiting_candidates SET name = $2, phone = coalesce($3, phone),
           phone_index = coalesce($4, phone_index), city = coalesce($5, city), updated_at = now()
         WHERE id = $1`,
        [candidateId, given.name, given.sealedPhone, phoneIndex, given.city],
      )
      return { own: noContact, offered: noContact }
    }
    if (!earlier.in_process || given.byPeople) return { own: changed, offered: noContact }
    return { own: noContact, offered: changed }
  }

  async contactOffer(reader: Reader, applicationId: string): Promise<ContactOffer | null> {
    const { rows } = await this.pool.query<{
      candidate_id: string
      name: string
      phone: string | null
      offered_name: string | null
      offered_phone: string | null
      offered_at: Date
    }>(
      `SELECT a.candidate_id, ${applicantName} AS name, ${applicantPhone} AS phone,
         a.offered_name, a.offered_phone, a.offered_at
       FROM recruiting_applications a JOIN recruiting_candidates c ON c.id = a.candidate_id
       WHERE a.id = $1 AND a.offered_at IS NOT NULL AND a.status IN ('active', 'hired')`,
      [applicationId],
    )
    const row = rows[0]
    if (!row) return null
    const ref = candidateField(row.candidate_id, 'phone')
    const [phone, offeredPhone] = row.offered_phone
      ? await this.vault.read(reader, [
          { ...ref, sealed: row.phone },
          { ...ref, sealed: row.offered_phone },
        ])
      : [null, null]
    return {
      at: row.offered_at.toISOString(),
      name: row.offered_name ? { current: row.name, offered: row.offered_name } : null,
      phone: offeredPhone ? { current: phone ?? null, offered: offeredPhone } : null,
    }
  }

  async settleOffer(
    applicationId: string,
    seen: { name: string | null; phone: string | null },
    accept: boolean,
  ): Promise<boolean> {
    return this.transaction(async (client) => {
      const locked = await client.query<{ id: string }>(
        `SELECT c.id FROM recruiting_candidates c
         WHERE c.id = (SELECT candidate_id FROM recruiting_applications WHERE id = $1) FOR UPDATE`,
        [applicationId],
      )
      const candidateId = locked.rows[0]?.id
      const { rows } = await client.query<{
        offered_name: string | null
        offered_phone: string | null
        offered_phone_index: string | null
      }>(
        `SELECT offered_name, offered_phone, offered_phone_index FROM recruiting_applications
         WHERE id = $1 AND offered_at IS NOT NULL AND status IN ('active', 'hired') FOR UPDATE`,
        [applicationId],
      )
      const offer = rows[0]
      const seenIndex = seen.phone ? this.phoneIndex(seen.phone) : null
      if (!candidateId || !offer) return false
      if (offer.offered_name !== seen.name || offer.offered_phone_index !== seenIndex) return false
      if (accept) {
        await client.query(
          `UPDATE recruiting_candidates c SET
             name = coalesce($2, a.contact_name, c.name),
             phone = coalesce($3, a.contact_phone, c.phone),
             phone_index = coalesce($4, a.contact_phone_index, c.phone_index),
             updated_at = now()
           FROM recruiting_applications a WHERE c.id = $1 AND a.id = $5`,
          [candidateId, offer.offered_name, offer.offered_phone, offer.offered_phone_index, applicationId],
        )
        await client.query(
          `UPDATE recruiting_applications SET contact_name = NULL, contact_phone = NULL, contact_phone_index = NULL
           WHERE candidate_id = $1 AND status IN ('active', 'hired')`,
          [candidateId],
        )
      }
      await client.query(
        `UPDATE recruiting_applications
         SET offered_name = NULL, offered_phone = NULL, offered_phone_index = NULL, offered_at = NULL
         WHERE candidate_id = $1 AND offered_name IS NOT DISTINCT FROM $2
           AND offered_phone_index IS NOT DISTINCT FROM $3`,
        [candidateId, offer.offered_name, offer.offered_phone_index],
      )
      return true
    })
  }

  async activeApplicationIdsByContact(
    reader: Reader,
    contact: { email?: string; phone?: string },
    status: 'active' | 'hired' = 'active',
  ): Promise<{ id: string; phone: string | null }[]> {
    const { rows } = await this.pool.query<{ id: string; candidate_id: string; phone: string | null }>(
      `SELECT a.id, a.candidate_id, ${applicantPhone} AS phone FROM recruiting_applications a
       JOIN recruiting_candidates c ON c.id = a.candidate_id
       WHERE a.status = $3
         AND (($1::text IS NOT NULL AND c.email_index = $1) 
           OR ($2::text IS NOT NULL AND coalesce(a.contact_phone_index, c.phone_index) = $2))
       ORDER BY a.updated_at DESC, a.id`,
      [
        contact.email ? this.vault.index('email', normalEmail(contact.email)) : null,
        contact.phone ? this.vault.index('phone_tail', phoneTail(contact.phone)) : null,
        status,
      ],
    )
    const phones = contact.phone
      ? await this.vault.read(
          reader,
          rows.map((row) => ({ ...candidateField(row.candidate_id, 'phone'), sealed: row.phone })),
        )
      : rows.map(() => null)
    return rows.map((row, index) => ({ id: row.id, phone: phones[index] ?? null }))
  }

  async upsertMailbox(input: {
    personId: string
    email: string
    refreshTokenCipher: string
    scopes: string
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiting_mailboxes (person_id, email, refresh_token_cipher, scopes)
       VALUES ($1, lower($2), $3, $4)
       ON CONFLICT (person_id) DO UPDATE SET email = lower($2), refresh_token_cipher = $3, scopes = $4,
         connected_at = now(), last_error = NULL, updated_at = now()`,
      [input.personId, input.email, input.refreshTokenCipher, input.scopes],
    )
  }

  async getMailbox(personId: string): Promise<Mailbox | undefined> {
    const { rows } = await this.pool.query<MailboxRow>(
      'SELECT * FROM recruiting_mailboxes WHERE person_id = $1',
      [personId],
    )
    return rows[0] ? mailboxFromRow(rows[0]) : undefined
  }

  async listMailboxes(): Promise<Mailbox[]> {
    const { rows } = await this.pool.query<MailboxRow>(
      'SELECT * FROM recruiting_mailboxes ORDER BY connected_at, person_id',
    )
    return rows.map(mailboxFromRow)
  }

  async deleteMailbox(personId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('DELETE FROM recruiting_mailboxes WHERE person_id = $1', [
      personId,
    ])
    return (rowCount ?? 0) > 0
  }

  async setMailboxError(personId: string, error: string | null): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_mailboxes SET last_error = $2, updated_at = now() WHERE person_id = $1',
      [personId, error],
    )
  }

  async openEmailThreads(since: Date): Promise<EmailThread[]> {
    const { rows } = await this.pool.query<{ application_id: string; external_id: string; status: string }>(
      `SELECT DISTINCT ON (m.application_id) m.application_id, m.external_id, a.status
       FROM recruiting_messages m JOIN recruiting_applications a ON a.id = m.application_id
       WHERE m.channel = 'email' AND m.direction = 'outbound' AND m.external_id LIKE 'gmail:%'
         AND m.sent_at >= $1 AND a.status IN ('active', 'hired')
       ORDER BY m.application_id, m.sent_at DESC`,
      [since],
    )
    return rows.map((row) => ({
      applicationId: row.application_id,
      externalId: row.external_id,
      hired: row.status === 'hired',
    }))
  }

  async hasMessage(externalId: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      'SELECT 1 FROM recruiting_messages WHERE external_id = $1 LIMIT 1',
      [externalId],
    )
    return rows.length > 0
  }

  async getApplicant(applicationId: string): Promise<Candidate | undefined> {
    const { rows } = await this.pool.query<CandidateRow>(
      `SELECT c.id, ${applicantName} AS name, c.city, ${applicantPhone} IS NOT NULL AS has_phone
       FROM recruiting_applications a JOIN recruiting_candidates c ON c.id = a.candidate_id WHERE a.id = $1`,
      [applicationId],
    )
    return rows[0] ? candidateFromRow(rows[0]) : undefined
  }

  async readApplicantContact(
    reader: Reader,
    applicationId: string,
    field: CandidateContactField,
  ): Promise<string | null> {
    const { rows } = await this.pool.query<{ candidate_id: string; value: string | null }>(
      `SELECT a.candidate_id, ${field === 'email' ? 'c.email' : applicantPhone} AS value
       FROM recruiting_applications a JOIN recruiting_candidates c ON c.id = a.candidate_id WHERE a.id = $1`,
      [applicationId],
    )
    const row = rows[0]
    if (!row) return null
    return this.vault.readOne(reader, { ...candidateField(row.candidate_id, field), sealed: row.value })
  }

  async readCandidateEmail(reader: Reader, candidateId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ value: string | null }>(
      'SELECT email AS value FROM recruiting_candidates WHERE id = $1',
      [candidateId],
    )
    if (!rows[0]) return null
    return this.vault.readOne(reader, { ...candidateField(candidateId, 'email'), sealed: rows[0].value })
  }

  async applicationFormFacts(
    applicationId: string,
  ): Promise<{ hasResumeFile: boolean; heardFrom: HeardFrom | null }> {
    const { rows } = await this.pool.query<{ has_file: boolean; heard_from: HeardFrom | null }>(
      'SELECT resume_file IS NOT NULL AS has_file, heard_from FROM recruiting_applications WHERE id = $1',
      [applicationId],
    )
    return { hasResumeFile: rows[0]?.has_file ?? false, heardFrom: rows[0]?.heard_from ?? null }
  }

  async readApplicationContent<Field extends keyof ApplicationContent>(
    reader: Reader,
    applicationId: string,
    fields: readonly Field[],
  ): Promise<Pick<ApplicationContent, Field> | undefined> {
    const columns = fields.map((field) => `${contentColumns[field]} AS "${field}"`).join(', ')
    const { rows } = await this.pool.query<{ candidate_id: string } & Record<Field, string | Buffer | null>>(
      `SELECT candidate_id, ${columns} FROM recruiting_applications WHERE id = $1`,
      [applicationId],
    )
    const row = rows[0]
    if (!row) return undefined
    const values = await this.vault.read(
      reader,
      fields.map((field) => ({
        ...candidateField(row.candidate_id, contentFields[field], applicationId),
        sealed: row[field],
      })),
    )
    return Object.fromEntries(fields.map((field, index) => [field, values[index]])) as Pick<
      ApplicationContent,
      Field
    >
  }

  async createApplication(input: {
    openingId: string
    candidateId: string
    source: string
    resumeText: string
    assessmentAnswer: string
    resumeFile?: string | null
    linkedinUrl?: string | null
    answers?: string | null
    heardFrom?: HeardFrom | null
    referredBy?: string | null
    stage: string
    contact: GivenContact
  }): Promise<{ application: Application; offered: CandidateContact[] } | undefined> {
    const id = randomUUID()
    const ref = (field: keyof ApplicationContent) =>
      candidateField(input.candidateId, contentFields[field], id)
    const seal = (field: 'resumeText' | 'assessmentAnswer') => this.vault.seal(ref(field), input[field])
    const optional = (field: 'linkedinUrl' | 'answers' | 'referredBy') =>
      this.vault.sealNullable(ref(field), input[field] ?? null)
    const file = input.resumeFile ? await this.vault.sealBytes(ref('resumeFile'), input.resumeFile) : null
    const content = [
      await seal('resumeText'),
      await seal('assessmentAnswer'),
      input.stage,
      file,
      await optional('linkedinUrl'),
      await optional('answers'),
      input.heardFrom ?? null,
      await optional('referredBy'),
    ]
    const { contact } = input
    const sealedPhone = contact.phone
      ? await this.vault.seal(candidateField(input.candidateId, 'phone'), contact.phone)
      : null
    return this.transaction(async (client) => {
      const { own, offered } = await this.settleContact(client, input.candidateId, {
        ...contact,
        sealedPhone,
      })
      const kept: CandidateContact[] = []
      if (offered.name) kept.push('name')
      if (offered.phone) kept.push('phone')
      const { rows } = await client.query<ApplicationRow>(
        `INSERT INTO recruiting_applications
          (id, opening_id, candidate_id, source, resume_text, assessment_answer, stage, status,
           resume_file, linkedin_url, answers, heard_from, referred_by,
           contact_name, contact_phone, contact_phone_index,
           offered_name, offered_phone, offered_phone_index, offered_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11, $12,
           $13, $14, $15, $16, $17, $18, CASE WHEN $19 THEN now() END)
         ON CONFLICT (opening_id, candidate_id) DO NOTHING RETURNING ${applicationColumnsWithoutContent}`,
        [
          id,
          input.openingId,
          input.candidateId,
          input.source,
          ...content,
          own.name,
          own.phone,
          own.phoneIndex,
          offered.name,
          offered.phone,
          offered.phoneIndex,
          kept.length > 0,
        ],
      )
      return rows[0] ? { application: applicationFromRow(rows[0]), offered: kept } : undefined
    })
  }

  async updateUnlessFeedbackLeft(
    { id, feedbackStatus }: Pick<Application, 'id' | 'feedbackStatus'>,
    changes: ApplicationChanges,
  ): Promise<Application | undefined> {
    const { sql, values } = setClause(changes, applicationColumns, 3)
    const { rows } = await this.pool.query<ApplicationRow>(
      `UPDATE recruiting_applications SET ${sql}, updated_at = now()
       WHERE id = $1 AND feedback_status IS NOT DISTINCT FROM $2 AND feedback_claimed_at IS NULL
       RETURNING ${applicationColumnsWithoutContent}`,
      [id, feedbackStatus, ...values],
    )
    return rows[0] ? applicationFromRow(rows[0]) : undefined
  }

  async updateApplication(id: string, changes: ApplicationChanges): Promise<Application> {
    const { sql, values } = setClause(changes, applicationColumns, 2)
    const { rows } = await this.pool.query<ApplicationRow>(
      `UPDATE recruiting_applications SET ${sql ? `${sql}, ` : ''}updated_at = now() WHERE id = $1
       RETURNING ${applicationColumnsWithoutContent}`,
      [id, ...values],
    )
    if (!rows[0]) throw new Error(`application ${id} not found`)
    return applicationFromRow(rows[0])
  }

  async getApplication(id: string): Promise<Application | undefined> {
    const { rows } = await this.pool.query<ApplicationRow>(
      `SELECT ${applicationColumnsWithoutContent} FROM recruiting_applications WHERE id = $1`,
      [id],
    )
    return rows[0] ? applicationFromRow(rows[0]) : undefined
  }

  async listApplications(filter: {
    openingId: string
    stage?: string
    status?: ApplicationStatus
    feedbackStatus?: 'pending' | 'sent'
  }): Promise<(Application & { candidate: Candidate })[]> {
    const { rows } = await this.pool.query<
      ApplicationRow & {
        candidate_name: string
        candidate_has_phone: boolean
        candidate_city: string | null
      }
    >(
      `SELECT ${prefixed('a')}, ${applicantName} AS candidate_name, ${applicantPhone} IS NOT NULL AS candidate_has_phone,
         c.city AS candidate_city
       FROM recruiting_applications a JOIN recruiting_candidates c ON c.id = a.candidate_id
       WHERE a.opening_id = $1 AND ($2::text IS NULL OR a.stage = $2) AND ($3::text IS NULL OR a.status = $3)
         AND ($4::text IS NULL OR a.feedback_status = $4)
       ORDER BY a.score DESC NULLS LAST, a.created_at, a.id`,
      [filter.openingId, filter.stage ?? null, filter.status ?? null, filter.feedbackStatus ?? null],
    )
    return rows.map((row) => ({
      ...applicationFromRow(row),
      candidate: {
        id: row.candidate_id,
        name: row.candidate_name,
        city: row.candidate_city,
        hasPhone: row.candidate_has_phone,
      },
    }))
  }

  async listUnscreened(limit = 20, except: readonly string[] = []): Promise<Application[]> {
    const { rows } = await this.pool.query<ApplicationRow>(
      `SELECT ${applicationColumnsWithoutContent} FROM recruiting_applications
       WHERE screened_at IS NULL AND status = 'active' AND id <> ALL($2::uuid[])
       ORDER BY created_at, id LIMIT $1`,
      [limit, except],
    )
    return rows.map(applicationFromRow)
  }

  async stageCounts(openingIds: string[]): Promise<Map<string, StageCount[]>> {
    const { rows } = await this.pool.query<{
      opening_id: string
      stage: string
      status: ApplicationStatus
      count: string
    }>(
      `SELECT opening_id, stage, status, count(*) FROM recruiting_applications
       WHERE opening_id = ANY($1::uuid[]) GROUP BY opening_id, stage, status`,
      [openingIds],
    )
    const counts = new Map<string, StageCount[]>()
    for (const row of rows) {
      const list = counts.get(row.opening_id) ?? []
      list.push({ stage: row.stage, status: row.status, count: Number(row.count) })
      counts.set(row.opening_id, list)
    }
    return counts
  }

  async funnelFacts(openingIds: string[]): Promise<
    {
      openingId: string
      stage: string
      status: ApplicationStatus
      createdAt: string
      moves: { from: string; to: string; at: string }[]
      hiredAt: string | null
    }[]
  > {
    if (openingIds.length === 0) return []
    const { rows } = await this.pool.query<{
      id: string
      opening_id: string
      stage: string
      status: ApplicationStatus
      created_at: Date
      events: { type: string; from: string | null; to: string | null; at: string }[] | null
    }>(
      `SELECT a.id, a.opening_id, a.stage, a.status, a.created_at,
         (SELECT json_agg(json_build_object('type', e.type, 'from', e.data->>'from', 'to', e.data->>'to',
            'at', to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
            ORDER BY e.occurred_at, e.id)
          FROM recruiting_application_events e
          WHERE e.application_id = a.id AND e.type IN ('moved', 'hired')) AS events
       FROM recruiting_applications a
       WHERE a.opening_id = ANY($1::uuid[])`,
      [openingIds],
    )
    return rows.map((row) => {
      const events = row.events ?? []
      return {
        openingId: row.opening_id,
        stage: row.stage,
        status: row.status,
        createdAt: row.created_at.toISOString(),
        moves: events.flatMap((event) =>
          event.type === 'moved' && event.from && event.to
            ? [{ from: event.from, to: event.to, at: event.at }]
            : [],
        ),
        hiredAt: events.find((event) => event.type === 'hired')?.at ?? null,
      }
    })
  }

  async openTeamQuestionCounts(
    openingIds: string[],
  ): Promise<Map<string, { count: number; applicationId: string }>> {
    const { rows } = await this.pool.query<{ opening_id: string; count: string; application_id: string }>(
      `SELECT a.opening_id, count(*), (array_agg(q.application_id ORDER BY q.occurred_at))[1] AS application_id
       FROM recruiting_application_events q
       JOIN recruiting_applications a ON a.id = q.application_id
       WHERE a.opening_id = ANY($1::uuid[]) AND a.status = 'active' AND q.type = 'team_question'
         AND NOT EXISTS (
           SELECT 1 FROM recruiting_application_events r
           WHERE r.application_id = q.application_id AND r.type = 'team_answer' AND r.data->>'questionId' = q.id::text
         )
       GROUP BY a.opening_id`,
      [openingIds],
    )
    return new Map(
      rows.map((row) => [row.opening_id, { count: Number(row.count), applicationId: row.application_id }]),
    )
  }

  async pendingFeedbackCounts(openingIds: string[]): Promise<Map<string, number>> {
    const { rows } = await this.pool.query<{ opening_id: string; count: string }>(
      `SELECT opening_id, count(*) FROM recruiting_applications
       WHERE opening_id = ANY($1::uuid[]) AND feedback_status = 'pending' AND feedback_due_at IS NULL
         AND feedback_claimed_at IS NULL
       GROUP BY opening_id`,
      [openingIds],
    )
    return new Map(rows.map((row) => [row.opening_id, Number(row.count)]))
  }

  async rejectionReasons(
    openingIds: string[],
    limit = 30,
  ): Promise<{ stage: string; reason: string; byPerson: boolean }[]> {
    const { rows } = await this.pool.query<{
      rejected_stage: string
      rejection_reason: string
      rejected_by: string | null
    }>(
      `SELECT rejected_stage, rejection_reason, rejected_by FROM recruiting_applications
       WHERE opening_id = ANY($1::uuid[]) AND status = 'rejected' AND rejection_reason IS NOT NULL
       ORDER BY (rejected_by IS NOT NULL) DESC, rejected_at DESC, id LIMIT $2`,
      [openingIds, limit],
    )
    return rows.map((row) => ({
      stage: row.rejected_stage,
      reason: row.rejection_reason,
      byPerson: row.rejected_by !== null,
    }))
  }

  async addEvent(input: Omit<ApplicationEvent, 'id' | 'occurredAt'>): Promise<ApplicationEvent> {
    const { rows } = await this.pool.query<EventRow>(
      `INSERT INTO recruiting_application_events (id, application_id, type, actor_id, summary, data)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        randomUUID(),
        input.applicationId,
        input.type,
        input.actorId,
        input.summary,
        JSON.stringify(input.data),
      ],
    )
    return eventFromRow(rows[0] as EventRow)
  }

  async listEvents(applicationId: string): Promise<ApplicationEvent[]> {
    const { rows } = await this.pool.query<EventRow>(
      'SELECT * FROM recruiting_application_events WHERE application_id = $1 ORDER BY occurred_at, id',
      [applicationId],
    )
    return rows.map(eventFromRow)
  }

  async getEvent(id: string): Promise<ApplicationEvent | undefined> {
    const { rows } = await this.pool.query<EventRow>(
      'SELECT * FROM recruiting_application_events WHERE id = $1',
      [id],
    )
    return rows[0] ? eventFromRow(rows[0]) : undefined
  }

  async listOpeningEvents(
    openingId: string,
    filter: { byAgent?: boolean; limit?: number; types?: string[] } = {},
  ): Promise<ApplicationEvent[]> {
    const { rows } = await this.pool.query<EventRow>(
      `SELECT e.* FROM recruiting_application_events e
       JOIN recruiting_applications a ON a.id = e.application_id
       WHERE a.opening_id = $1 AND ($2::boolean IS NULL OR (e.actor_id IS NULL) = $2)
         AND ($4::text[] IS NULL OR e.type = ANY($4::text[]))
       ORDER BY e.occurred_at DESC, e.id DESC LIMIT $3`,
      [openingId, filter.byAgent ?? null, filter.limit ?? 30, filter.types ?? null],
    )
    return rows.map(eventFromRow)
  }

  async countApplicationsSince(openingIds: string[], since: Date): Promise<number> {
    const { rows } = await this.pool.query<{ count: string }>(
      `SELECT count(*) FROM recruiting_applications
       WHERE opening_id = ANY($1::uuid[]) AND created_at >= $2`,
      [openingIds, since],
    )
    return Number(rows[0]?.count ?? 0)
  }

  async countApplicationsBySource(openingId: string): Promise<Map<string, number>> {
    const { rows } = await this.pool.query<{ source: string; count: string }>(
      `SELECT source, count(*) FROM recruiting_applications WHERE opening_id = $1 GROUP BY source`,
      [openingId],
    )
    return new Map(rows.map((row) => [row.source, Number(row.count)]))
  }

  async sentFeedbackCounts(openingIds: string[]): Promise<Map<string, number>> {
    const { rows } = await this.pool.query<{ opening_id: string; count: string }>(
      `SELECT opening_id, count(*) FROM recruiting_applications
       WHERE opening_id = ANY($1::uuid[]) AND feedback_status = 'sent' GROUP BY opening_id`,
      [openingIds],
    )
    return new Map(rows.map((row) => [row.opening_id, Number(row.count)]))
  }

  async addMessage(
    input: Omit<CandidateMessage, 'id' | 'sentAt' | 'sentBy'> & { sentBy?: string | null },
  ): Promise<CandidateMessage> {
    const id = randomUUID()
    const owner = (
      await this.pool.query<{ candidate_id: string }>(
        'SELECT candidate_id FROM recruiting_applications WHERE id = $1',
        [input.applicationId],
      )
    ).rows[0]
    if (!owner) throw new Error(`application ${input.applicationId} not found`)
    const body = await this.vault.seal(candidateField(owner.candidate_id, 'message', id), input.body)
    const { rows } = await this.pool.query<{ sent_at: Date }>(
      `INSERT INTO recruiting_messages (id, application_id, channel, direction, body, external_id, sent_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING sent_at`,
      [id, input.applicationId, input.channel, input.direction, body, input.externalId, input.sentBy ?? null],
    )
    return {
      ...input,
      sentBy: input.sentBy ?? null,
      id,
      sentAt: (rows[0] as { sent_at: Date }).sent_at.toISOString(),
    }
  }

  async listMessages(reader: Reader, applicationId: string): Promise<CandidateMessage[]> {
    const { rows } = await this.pool.query<MessageRow>(
      `SELECT m.*, a.candidate_id FROM recruiting_messages m
       JOIN recruiting_applications a ON a.id = m.application_id
       WHERE m.application_id = $1 ORDER BY m.sent_at, m.id`,
      [applicationId],
    )
    const bodies = await this.vault.read(
      reader,
      rows.map((row) => ({ ...candidateField(row.candidate_id, 'message', row.id), sealed: row.body })),
    )
    return rows.map((row, index) => ({
      id: row.id,
      applicationId: row.application_id,
      channel: row.channel,
      direction: row.direction,
      body: bodies[index] as string,
      externalId: row.external_id,
      sentBy: row.sent_by,
      sentAt: row.sent_at.toISOString(),
    }))
  }

  async saveReplyDraft(input: Omit<ReplyDraft, 'id' | 'createdAt'>): Promise<void> {
    const application = await this.getApplication(input.applicationId)
    if (!application) throw new Error(`application ${input.applicationId} not found`)
    const id = randomUUID()
    const body = await this.vault.seal(candidateField(application.candidateId, 'message', id), input.body)
    await this.pool.query(
      `INSERT INTO recruiting_reply_drafts (id, application_id, stage, body, decision, reason)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (application_id) DO UPDATE SET id = EXCLUDED.id, stage = EXCLUDED.stage, body = EXCLUDED.body,
         decision = EXCLUDED.decision, reason = EXCLUDED.reason, claimed_at = NULL, created_at = now()`,
      [id, input.applicationId, input.stage, body, input.decision, input.reason],
    )
  }

  async readReplyDraft(reader: Reader, applicationId: string): Promise<ReplyDraft | null> {
    const { rows } = await this.pool.query<{
      id: string
      candidate_id: string
      stage: string
      body: string
      decision: ReplyDecision
      reason: string
      created_at: Date
    }>(
      `SELECT d.*, a.candidate_id FROM recruiting_reply_drafts d
       JOIN recruiting_applications a ON a.id = d.application_id
       WHERE d.application_id = $1 AND ${replyStillWaits}`,
      [applicationId],
    )
    const row = rows[0]
    if (!row) return null
    return {
      id: row.id,
      applicationId,
      stage: row.stage,
      body: await this.vault.readOne(reader, {
        ...candidateField(row.candidate_id, 'message', row.id),
        sealed: row.body,
      }),
      decision: row.decision,
      reason: row.reason,
      createdAt: row.created_at.toISOString(),
    }
  }

  async claimReplyDraft(applicationId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_reply_drafts SET claimed_at = now()
       WHERE application_id = $1 AND id = $2 AND (claimed_at IS NULL OR claimed_at < now() - interval '2 minutes')`,
      [applicationId, id],
    )
    return rowCount === 1
  }

  async releaseReplyDraft(id: string): Promise<void> {
    await this.pool.query('UPDATE recruiting_reply_drafts SET claimed_at = NULL WHERE id = $1', [id])
  }

  async dropReplyDraft(applicationId: string, id?: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'DELETE FROM recruiting_reply_drafts WHERE application_id = $1 AND ($2::uuid IS NULL OR id = $2)',
      [applicationId, id ?? null],
    )
    return rowCount === 1
  }

  async dueFeedback(now: Date): Promise<Application[]> {
    const { rows } = await this.pool.query<ApplicationRow>(
      `SELECT ${applicationColumnsWithoutContent} FROM recruiting_applications
       WHERE feedback_due_at <= $1 AND feedback_status = 'pending' ORDER BY feedback_due_at LIMIT 50`,
      [now.toISOString()],
    )
    return rows.map(applicationFromRow)
  }

  async claimFeedback(id: string, dueAt: string, now: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_applications SET feedback_due_at = NULL, feedback_claimed_at = $3
       WHERE id = $1 AND feedback_status = 'pending' AND feedback_due_at = $2 AND feedback_claimed_at IS NULL`,
      [id, dueAt, now.toISOString()],
    )
    return rowCount === 1
  }

  async stopFeedbackOnItsOwn(id: string, dueAt: string): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_applications SET feedback_due_at = NULL
       WHERE id = $1 AND feedback_due_at = $2 AND feedback_approved_by IS NULL`,
      [id, dueAt],
    )
  }

  async releaseStuckFeedback(claimedBefore: Date): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      `UPDATE recruiting_applications SET feedback_claimed_at = NULL, feedback_approved_by = NULL
       WHERE feedback_status = 'pending' AND feedback_claimed_at < $1 RETURNING id`,
      [claimedBefore.toISOString()],
    )
    return rows.map((row) => row.id)
  }

  async conversationRows(
    reader: Reader,
    { bodies = true, limit = 200 }: { bodies?: boolean; limit?: number } = {},
  ): Promise<ConversationRow[]> {
    const { rows } = await this.pool.query<{
      application_id: string
      opening_id: string
      candidate_id: string
      candidate_name: string
      opening_title: string
      stage: string
      status: Application['status']
      taken_over_by: string | null
      taken_over_at: Date | null
      last_id: string | null
      last_body: string | null
      last_direction: CandidateMessage['direction']
      last_channel: CandidateMessage['channel']
      last_sent_by: string | null
      last_at: Date
      unanswered: number
      reply_waiting: boolean
      waiting_since: Date | null
    }>(
      `SELECT a.id AS application_id, a.opening_id, a.candidate_id, ${applicantName} AS candidate_name, o.title AS opening_title,
         a.stage, a.status, a.taken_over_by, a.taken_over_at,
         l.id AS last_id, l.body AS last_body, COALESCE(l.direction, 'outbound') AS last_direction,
         COALESCE(l.channel, CASE WHEN ${applicantPhone} IS NULL THEN 'email' ELSE 'whatsapp' END) AS last_channel,
         l.sent_by AS last_sent_by, COALESCE(l.sent_at, d.created_at) AS last_at,
         u.unanswered, d.id IS NOT NULL AS reply_waiting, COALESCE(u.since, d.created_at) AS waiting_since
       FROM recruiting_applications a
       JOIN recruiting_candidates c ON c.id = a.candidate_id
       JOIN recruiting_openings o ON o.id = a.opening_id
       LEFT JOIN recruiting_reply_drafts d ON d.application_id = a.id AND ${replyStillWaits}
       LEFT JOIN LATERAL (
         SELECT m.id, m.body, m.direction, m.channel, m.sent_by, m.sent_at FROM recruiting_messages m
         WHERE m.application_id = a.id ORDER BY m.sent_at DESC, m.id DESC LIMIT 1
       ) l ON true
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS unanswered, min(i.sent_at) AS since FROM recruiting_messages i
         WHERE i.application_id = a.id AND i.direction = 'inbound'
           AND i.sent_at > COALESCE((SELECT max(o2.sent_at) FROM recruiting_messages o2
             WHERE o2.application_id = a.id AND o2.direction = 'outbound'), '-infinity'::timestamptz)
       ) u
       WHERE a.status IN ('active', 'hired') AND (l.id IS NOT NULL OR d.id IS NOT NULL)
       ORDER BY d.id IS NOT NULL DESC, last_at DESC, a.id
       LIMIT $1`,
      [limit],
    )
    rows.sort((a, b) => b.last_at.getTime() - a.last_at.getTime())
    const written = bodies
      ? rows.flatMap(({ application_id, candidate_id, last_id, last_body }) =>
          last_id && last_body
            ? [
                {
                  application_id,
                  field: { ...candidateField(candidate_id, 'message', last_id), sealed: last_body },
                },
              ]
            : [],
        )
      : []
    const texts = await this.vault.read(
      reader,
      written.map(({ field }) => field),
      this.inboxReads,
    )
    const bodyOf = new Map(written.map(({ application_id }, index) => [application_id, texts[index]]))
    return rows.map((row) => ({
      applicationId: row.application_id,
      openingId: row.opening_id,
      candidateName: row.candidate_name,
      openingTitle: row.opening_title,
      stage: row.stage,
      status: row.status,
      takenOverBy: row.taken_over_by,
      takenOverAt: row.taken_over_at?.toISOString() ?? null,
      last: {
        body: bodyOf.get(row.application_id) ?? '',
        direction: row.last_direction,
        channel: row.last_channel,
        sentBy: row.last_sent_by,
        at: row.last_at.toISOString(),
      },
      unanswered: row.unanswered,
      replyWaiting: row.reply_waiting,
      waitingSince: row.waiting_since?.toISOString() ?? null,
    }))
  }

  async addInterview(input: Omit<Interview, 'id' | 'status'>): Promise<Interview> {
    const id = randomUUID()
    await this.pool.query(
      `INSERT INTO recruiting_interviews (id, application_id, stage, starts_at, ends_at, interviewer_ids, calendar_event_id, meeting_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'scheduled')`,
      [
        id,
        input.applicationId,
        input.stage,
        input.startsAt,
        input.endsAt,
        input.interviewerIds,
        input.calendarEventId,
        input.meetingUrl,
      ],
    )
    return { ...input, id, status: 'scheduled' }
  }

  async upcomingInterviews(now: Date): Promise<(Interview & { organizerId: string })[]> {
    const { rows } = await this.pool.query<{ id: string; application_id: string; requested_by: string }>(
      `SELECT i.id, i.application_id, o.requested_by
       FROM recruiting_interviews i
       JOIN recruiting_applications a ON a.id = i.application_id
       JOIN recruiting_openings o ON o.id = a.opening_id
       WHERE i.status = 'scheduled' AND a.status = 'active' AND i.ends_at > $1
       ORDER BY i.starts_at
       LIMIT 100`,
      [now],
    )
    const found: (Interview & { organizerId: string })[] = []
    for (const row of rows) {
      const interview = (await this.listInterviews(row.application_id)).find((i) => i.id === row.id)
      if (interview) found.push({ ...interview, organizerId: row.requested_by })
    }
    return found
  }

  async setInterviewTime(id: string, startsAt: string, endsAt: string): Promise<void> {
    await this.pool.query('UPDATE recruiting_interviews SET starts_at = $2, ends_at = $3 WHERE id = $1', [
      id,
      startsAt,
      endsAt,
    ])
  }

  async cancelInterview(id: string): Promise<void> {
    await this.pool.query(`UPDATE recruiting_interviews SET status = 'cancelled' WHERE id = $1`, [id])
  }

  async listInterviews(applicationId: string): Promise<Interview[]> {
    const { rows } = await this.pool.query<{
      id: string
      application_id: string
      stage: string
      starts_at: Date
      ends_at: Date
      interviewer_ids: string[]
      calendar_event_id: string
      meeting_url: string | null
      status: Interview['status']
    }>('SELECT * FROM recruiting_interviews WHERE application_id = $1 ORDER BY starts_at, id', [
      applicationId,
    ])
    return rows.map((row) => ({
      id: row.id,
      applicationId: row.application_id,
      stage: row.stage,
      startsAt: row.starts_at.toISOString(),
      endsAt: row.ends_at.toISOString(),
      interviewerIds: row.interviewer_ids,
      calendarEventId: row.calendar_event_id,
      meetingUrl: row.meeting_url,
      status: row.status,
    }))
  }

  async addTrial(input: {
    applicationId: string
    stage: string
    kind: TrialKind
    externalId: string
    expiresAt: string
    at: Date
    plan?: TrialPlan
  }): Promise<Trial> {
    const { rows } = await this.pool.query<TrialRow>(
      `INSERT INTO recruiting_trials (id, application_id, stage, kind, external_id, status, expires_at, plan, invited_at)
       VALUES ($1, $2, $3, $4, $5, 'invited', GREATEST($6::timestamptz, ($8::jsonb->>'scheduledAt')::timestamptz + interval '1 day'),
         COALESCE($8::jsonb, '{}'), $7)
       ON CONFLICT (application_id, stage) DO UPDATE SET external_id = EXCLUDED.external_id,
         expires_at = CASE WHEN $8::jsonb IS NOT NULL THEN EXCLUDED.expires_at
           WHEN (recruiting_trials.plan->>'scheduledAt')::timestamptz > $7
           THEN GREATEST(EXCLUDED.expires_at, (recruiting_trials.plan->>'scheduledAt')::timestamptz + interval '1 day')
           ELSE EXCLUDED.expires_at END,
         plan = CASE WHEN $8::jsonb IS NOT NULL THEN EXCLUDED.plan
           WHEN (recruiting_trials.plan->>'scheduledAt')::timestamptz > $7
           THEN recruiting_trials.plan ELSE recruiting_trials.plan - 'scheduledAt' END,
         status = 'invited', score = NULL, result = NULL,
         completed_at = NULL, link_sent_at = NULL, invited_at = EXCLUDED.invited_at, updated_at = now()
       RETURNING *`,
      [
        randomUUID(),
        input.applicationId,
        input.stage,
        input.kind,
        input.externalId,
        input.expiresAt,
        input.at,
        input.plan ? JSON.stringify(input.plan) : null,
      ],
    )
    return trialFromRow(rows[0] as TrialRow)
  }

  async getTrial(applicationId: string, stage: string): Promise<Trial | undefined> {
    const { rows } = await this.pool.query<TrialRow>(
      'SELECT * FROM recruiting_trials WHERE application_id = $1 AND stage = $2',
      [applicationId, stage],
    )
    return rows[0] ? trialFromRow(rows[0]) : undefined
  }

  async listTrials(applicationId: string): Promise<Trial[]> {
    const { rows } = await this.pool.query<TrialRow>(
      'SELECT * FROM recruiting_trials WHERE application_id = $1 ORDER BY invited_at, id',
      [applicationId],
    )
    return rows.map(trialFromRow)
  }

  async listWaitingTrials(limit = 50): Promise<Trial[]> {
    const { rows } = await this.pool.query<TrialRow>(
      `SELECT * FROM recruiting_trials WHERE status = 'invited' ORDER BY invited_at LIMIT $1`,
      [limit],
    )
    return rows.map(trialFromRow)
  }

  async inTrialCall(trialId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `SELECT 1 FROM recruiting_trial_calls WHERE trial_id = $1 AND status IN ('running', 'grading') LIMIT 1`,
      [trialId],
    )
    return (rowCount ?? 0) > 0
  }

  async markTrialLinkSent(id: string): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_trials SET link_sent_at = now(), updated_at = now() WHERE id = $1',
      [id],
    )
  }

  async finishTrial(
    id: string,
    input: { status: Exclude<TrialStatus, 'invited'>; score?: number | null; result?: TrialResult | null },
  ): Promise<Trial | undefined> {
    const { rows } = await this.pool.query<TrialRow>(
      `UPDATE recruiting_trials SET status = $2, score = $3, result = $4, completed_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'invited' RETURNING *`,
      [id, input.status, input.score ?? null, input.result ? JSON.stringify(input.result) : null],
    )
    return rows[0] ? trialFromRow(rows[0]) : undefined
  }

  async getSetupDraft(openingId: string): Promise<unknown> {
    const { rows } = await this.pool.query<{ setup_draft: unknown }>(
      'SELECT setup_draft FROM recruiting_openings WHERE id = $1',
      [openingId],
    )
    return rows[0]?.setup_draft ?? null
  }

  async setSetupDraft(openingId: string, draft: unknown): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_openings SET setup_draft = $2, updated_at = now() WHERE id = $1',
      [openingId, draft === null ? null : JSON.stringify(draft)],
    )
  }

  async setFeedbackChannel(openingId: string, channel: FeedbackChannel): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_openings SET feedback_channel = $2, updated_at = now() WHERE id = $1',
      [openingId, channel],
    )
  }

  async setApplicationQuestions(openingId: string, questions: ApplicationQuestion[]): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_openings SET application_questions = $2, updated_at = now() WHERE id = $1',
      [openingId, JSON.stringify(questions)],
    )
  }

  async setMessageApproval(openingId: string, choice: MessageApprovalChoice): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_openings SET message_approval = $2, updated_at = now() WHERE id = $1',
      [openingId, JSON.stringify(choice)],
    )
  }

  async setListed(openingId: string, listed: boolean): Promise<void> {
    await this.pool.query('UPDATE recruiting_openings SET listed = $2, updated_at = now() WHERE id = $1', [
      openingId,
      listed,
    ])
  }

  async publishSetup(openingId: string, stages: Stage[]): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_openings SET stages = $2, setup_draft = NULL, updated_at = now() WHERE id = $1',
      [openingId, JSON.stringify(stages)],
    )
  }

  async assessmentChecks(openingIds: string[]): Promise<Map<string, unknown>> {
    const { rows } = await this.pool.query<{ id: string; assessment_check: unknown }>(
      'SELECT id, assessment_check FROM recruiting_openings WHERE id = ANY($1) AND assessment_check IS NOT NULL',
      [openingIds],
    )
    return new Map(rows.map((row) => [row.id, row.assessment_check]))
  }

  async setAssessmentCheck(openingId: string, check: unknown): Promise<void> {
    await this.pool.query('UPDATE recruiting_openings SET assessment_check = $2 WHERE id = $1', [
      openingId,
      JSON.stringify(check),
    ])
  }

  async assessmentStats(
    openingIds: string[],
    since: Date,
  ): Promise<Map<string, { taken: number; averageScore: number | null }>> {
    const { rows } = await this.pool.query<{ opening_id: string; taken: string; average: string | null }>(
      `SELECT opening_id, count(*) FILTER (WHERE created_at >= $2) AS taken, avg(score) AS average
       FROM recruiting_applications WHERE opening_id = ANY($1) GROUP BY opening_id`,
      [openingIds, since],
    )
    return new Map(
      rows.map((row) => [
        row.opening_id,
        {
          taken: Number(row.taken),
          averageScore: row.average === null ? null : Math.round(Number(row.average) * 10) / 10,
        },
      ]),
    )
  }

  async guidance(scopes: string[]): Promise<Map<string, GuidanceEntry>> {
    const { rows } = await this.pool.query<{
      scope: string
      body: string
      updated_by: string
      updated_at: Date
    }>('SELECT scope, body, updated_by, updated_at FROM recruiting_guidance WHERE scope = ANY($1)', [scopes])
    return new Map(
      rows.map((row) => [
        row.scope,
        { body: row.body, updatedBy: row.updated_by, updatedAt: row.updated_at.toISOString() },
      ]),
    )
  }

  async putGuidance(scope: string, body: string, by: string): Promise<void> {
    if (!body) {
      await this.pool.query('DELETE FROM recruiting_guidance WHERE scope = $1', [scope])
      return
    }
    await this.pool.query(
      `INSERT INTO recruiting_guidance (scope, body, updated_by) VALUES ($1, $2, $3)
       ON CONFLICT (scope) DO UPDATE SET body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [scope, body, by],
    )
  }
}
