import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import type { AskedQuestion, Audience, Notice, Policy, PolicyVersion } from './model.js'

export type NewVersion = {
  title: string
  audience: Audience
  body: string
  aiSections: string[]
  savedBy: string | null
}

export type NewNotice = Omit<Notice, 'id' | 'status' | 'sent' | 'decidedAt' | 'createdAt' | 'edited'>

export type NoticeChange = Partial<Pick<Notice, 'message' | 'edited' | 'status' | 'sent' | 'decidedAt'>>

export type PolicyStore = {
  list(): Promise<Policy[]>
  get(id: string): Promise<Policy | null>
  create(slug: string, createdBy: string | null): Promise<Policy>
  saveDraft(policyId: string, draft: NewVersion): Promise<PolicyVersion>
  publish(policyId: string, version: number, publishedBy: string): Promise<PolicyVersion | null>
  recordQuestion(question: AskedQuestion & { channel: 'slack' | 'web' }): Promise<void>
  questionsSince(since: string): Promise<AskedQuestion[]>
  closedTopics(): Promise<Set<string>>
  closeTopic(topic: string, status: 'drafted' | 'dismissed', by: string): Promise<void>
  reopenTopic(topic: string): Promise<void>
  notices(): Promise<Notice[]>
  notice(id: string): Promise<Notice | null>
  addNotice(notice: NewNotice): Promise<Notice | null>
  updateNotice(id: string, change: NoticeChange, expected?: Notice['status']): Promise<Notice | null>
}

type VersionRow = {
  policy_id: string
  version: number
  title: string
  audience: Audience
  body: string
  ai_sections: string[]
  saved_at: Date
  published_at: Date | null
}

type NoticeRow = {
  id: string
  policy_id: string
  version: number
  title: string
  audience: Audience
  message: string
  edited: boolean
  recipients: number
  status: Notice['status']
  sent: number
  decided_at: Date | null
  created_at: Date
}

const toVersion = (row: VersionRow): PolicyVersion => ({
  version: row.version,
  title: row.title,
  audience: row.audience,
  body: row.body,
  aiSections: row.ai_sections,
  savedAt: row.saved_at.toISOString(),
  publishedAt: row.published_at ? row.published_at.toISOString() : null,
})

const toNotice = (row: NoticeRow): Notice => ({
  id: row.id,
  policyId: row.policy_id,
  title: row.title,
  version: row.version,
  audience: row.audience,
  message: row.message,
  edited: row.edited,
  recipients: row.recipients,
  status: row.status,
  sent: row.sent,
  decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
  createdAt: row.created_at.toISOString(),
})

const VERSION_COLUMNS = 'policy_id, version, title, audience, body, ai_sections, saved_at, published_at'
const NOTICE_COLUMNS =
  'id, policy_id, version, title, audience, message, edited, recipients, status, sent, decided_at, created_at'

const noticeColumns: Record<keyof NoticeChange, string> = {
  message: 'message',
  edited: 'edited',
  status: 'status',
  sent: 'sent',
  decidedAt: 'decided_at',
}

export function createPostgresPolicyStore(pool: Pool): PolicyStore {
  const load = async (where: string, params: unknown[]): Promise<Policy[]> => {
    const { rows } = await pool.query<{ id: string; slug: string; created_at: Date }>(
      `SELECT id, slug, created_at FROM policies ${where} ORDER BY created_at`,
      params,
    )
    if (rows.length === 0) return []
    const versions = await pool.query<VersionRow>(
      `SELECT ${VERSION_COLUMNS} FROM policy_versions WHERE policy_id = ANY($1::uuid[]) ORDER BY version`,
      [rows.map((row) => row.id)],
    )
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      createdAt: row.created_at.toISOString(),
      versions: versions.rows.filter((version) => version.policy_id === row.id).map(toVersion),
    }))
  }
  return {
    list: () => load('', []),
    async get(id) {
      return (await load('WHERE id = $1', [id]))[0] ?? null
    },
    async create(slug, createdBy) {
      const id = randomUUID()
      const { rows } = await pool.query<{ slug: string; created_at: Date }>(
        `INSERT INTO policies (id, slug, created_by)
         VALUES ($1, (SELECT CASE WHEN EXISTS (SELECT 1 FROM policies WHERE slug = $2)
                       THEN $2 || '-' || substr($1::text, 1, 6) ELSE $2 END), $3)
         RETURNING slug, created_at`,
        [id, slug, createdBy],
      )
      const row = rows[0] as { slug: string; created_at: Date }
      return { id, slug: row.slug, createdAt: row.created_at.toISOString(), versions: [] }
    },
    async saveDraft(policyId, draft) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query('SELECT 1 FROM policies WHERE id = $1 FOR UPDATE', [policyId])
        const { rows } = await client.query<{ version: number; published_at: Date | null }>(
          'SELECT version, published_at FROM policy_versions WHERE policy_id = $1 ORDER BY version DESC LIMIT 1',
          [policyId],
        )
        const latest = rows[0]
        const params = [policyId, draft.title, draft.audience, draft.body, draft.aiSections, draft.savedBy]
        const saved =
          latest && latest.published_at === null
            ? await client.query<VersionRow>(
                `UPDATE policy_versions SET title = $2, audience = $3, body = $4, ai_sections = $5,
                   saved_by = $6, saved_at = now()
                 WHERE policy_id = $1 AND version = $7 RETURNING ${VERSION_COLUMNS}`,
                [...params, latest.version],
              )
            : await client.query<VersionRow>(
                `INSERT INTO policy_versions (policy_id, version, title, audience, body, ai_sections, saved_by)
                 VALUES ($1, $7, $2, $3, $4, $5, $6) RETURNING ${VERSION_COLUMNS}`,
                [...params, (latest?.version ?? 0) + 1],
              )
        await client.query('COMMIT')
        return toVersion(saved.rows[0] as VersionRow)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },
    async publish(policyId, version, publishedBy) {
      const { rows } = await pool.query<VersionRow>(
        `UPDATE policy_versions SET published_at = now(), published_by = $3
         WHERE policy_id = $1 AND version = $2 AND published_at IS NULL
         RETURNING ${VERSION_COLUMNS}`,
        [policyId, version, publishedBy],
      )
      return rows[0] ? toVersion(rows[0]) : null
    },
    async recordQuestion(question) {
      await pool.query(
        `INSERT INTO policy_questions (id, person_id, channel, question, topic, answered, asked_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          randomUUID(),
          question.personId,
          question.channel,
          question.question,
          question.topic,
          question.answered,
          question.askedAt,
        ],
      )
    },
    async questionsSince(since) {
      const { rows } = await pool.query<{
        person_id: string
        topic: string
        answered: boolean
        question: string
        asked_at: Date
      }>(
        `SELECT person_id, topic, answered, question, asked_at FROM policy_questions
         WHERE asked_at >= $1 ORDER BY asked_at`,
        [since],
      )
      return rows.map((row) => ({
        personId: row.person_id,
        topic: row.topic,
        answered: row.answered,
        question: row.question,
        askedAt: row.asked_at.toISOString(),
      }))
    },
    async closedTopics() {
      const { rows } = await pool.query<{ topic: string }>('SELECT topic FROM policy_topics')
      return new Set(rows.map((row) => row.topic))
    },
    async closeTopic(topic, status, by) {
      await pool.query(
        `INSERT INTO policy_topics (topic, status, decided_by) VALUES ($1, $2, $3)
         ON CONFLICT (topic) DO UPDATE SET status = $2, decided_by = $3, decided_at = now()`,
        [topic, status, by],
      )
    },
    async reopenTopic(topic) {
      await pool.query('DELETE FROM policy_topics WHERE topic = $1', [topic])
    },
    async notices() {
      const { rows } = await pool.query<NoticeRow>(
        `SELECT ${NOTICE_COLUMNS} FROM policy_notices ORDER BY created_at DESC LIMIT 50`,
      )
      return rows.map(toNotice)
    },
    async notice(id) {
      const { rows } = await pool.query<NoticeRow>(
        `SELECT ${NOTICE_COLUMNS} FROM policy_notices WHERE id = $1`,
        [id],
      )
      return rows[0] ? toNotice(rows[0]) : null
    },
    async addNotice(notice) {
      const { rows } = await pool.query<NoticeRow>(
        `INSERT INTO policy_notices (id, policy_id, version, title, audience, message, recipients, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'proposed')
         ON CONFLICT (policy_id, version) DO NOTHING
         RETURNING ${NOTICE_COLUMNS}`,
        [
          randomUUID(),
          notice.policyId,
          notice.version,
          notice.title,
          notice.audience,
          notice.message,
          notice.recipients,
        ],
      )
      return rows[0] ? toNotice(rows[0]) : null
    },
    async updateNotice(id, change, expected) {
      const entries = Object.entries(change) as [keyof NoticeChange, unknown][]
      const sets = entries.map(([key], index) => `${noticeColumns[key]} = $${index + 2}`)
      const params: unknown[] = [id, ...entries.map(([, value]) => value)]
      const guard = expected ? ` AND status = $${params.length + 1}` : ''
      if (expected) params.push(expected)
      const { rows } = await pool.query<NoticeRow>(
        `UPDATE policy_notices SET ${sets.join(', ')} WHERE id = $1${guard} RETURNING ${NOTICE_COLUMNS}`,
        params,
      )
      return rows[0] ? toNotice(rows[0]) : null
    },
  }
}

export function createMemoryPolicyStore(now: () => Date = () => new Date()): PolicyStore {
  const policies: Policy[] = []
  const questions: (AskedQuestion & { channel: string })[] = []
  const topics = new Map<string, string>()
  const notices: Notice[] = []
  const stamp = () => now().toISOString()
  const clone = <T>(value: T): T => structuredClone(value)
  return {
    async list() {
      return clone(policies)
    },
    async get(id) {
      const policy = policies.find((item) => item.id === id)
      return policy ? clone(policy) : null
    },
    async create(slug, _createdBy) {
      const id = randomUUID()
      const taken = policies.some((item) => item.slug === slug)
      const policy: Policy = {
        id,
        slug: taken ? `${slug}-${id.slice(0, 6)}` : slug,
        createdAt: stamp(),
        versions: [],
      }
      policies.push(policy)
      return clone(policy)
    },
    async saveDraft(policyId, draft) {
      const policy = policies.find((item) => item.id === policyId)
      if (!policy) throw new Error('policy not found')
      const latest = [...policy.versions].sort((a, b) => b.version - a.version)[0]
      const fields = {
        title: draft.title,
        audience: draft.audience,
        body: draft.body,
        aiSections: draft.aiSections,
      }
      if (latest && latest.publishedAt === null) {
        Object.assign(latest, fields, { savedAt: stamp() })
        return clone(latest)
      }
      const version: PolicyVersion = {
        version: (latest?.version ?? 0) + 1,
        ...fields,
        savedAt: stamp(),
        publishedAt: null,
      }
      policy.versions.push(version)
      return clone(version)
    },
    async publish(policyId, version) {
      const found = policies
        .find((item) => item.id === policyId)
        ?.versions.find((item) => item.version === version)
      if (!found || found.publishedAt !== null) return null
      found.publishedAt = stamp()
      return clone(found)
    },
    async recordQuestion(question) {
      questions.push({ ...question })
    },
    async questionsSince(since) {
      return questions
        .filter((question) => question.askedAt >= since)
        .map(({ channel: _channel, ...rest }) => ({ ...rest }))
    },
    async closedTopics() {
      return new Set(topics.keys())
    },
    async closeTopic(topic, status) {
      topics.set(topic, status)
    },
    async reopenTopic(topic) {
      topics.delete(topic)
    },
    async notices() {
      return clone([...notices].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    },
    async notice(id) {
      const notice = notices.find((item) => item.id === id)
      return notice ? clone(notice) : null
    },
    async addNotice(notice) {
      if (notices.some((item) => item.policyId === notice.policyId && item.version === notice.version))
        return null
      const created: Notice = {
        ...notice,
        id: randomUUID(),
        edited: false,
        status: 'proposed',
        sent: 0,
        decidedAt: null,
        createdAt: stamp(),
      }
      notices.push(created)
      return clone(created)
    },
    async updateNotice(id, change, expected) {
      const notice = notices.find((item) => item.id === id)
      if (!notice || (expected && notice.status !== expected)) return null
      Object.assign(notice, change)
      return clone(notice)
    },
  }
}
