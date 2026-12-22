import type { Pool } from '../db/pool.js'
import type { OpeningHistory } from '../recruiting/history.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault } from '../security/vault.js'
import { type Resume, resumeSchema, resumeWindowStart } from './resume.js'
import { rejectionNotesRef, resumeRef } from './store.js'
import { foldText } from './text.js'

export const PEOPLE_PAGE_SIZE = 50

export const historyResults = ['hired', 'reproved', 'give_up', 'in_process'] as const
export type HistoryResult = (typeof historyResults)[number]

export type HistoryJob = {
  id: number
  name: string
  area: string | null
  type: string | null
  status: string | null
  startedAt: string | null
  closedAt: string | null
  applications: number
  hired: number
  topReason: string | null
}

export type HistoryJobDetail = HistoryJob & {
  text: {
    description: string | null
    responsibilities: string | null
    prerequisites: string | null
    additionalInformation: string | null
  }
  reasons: { reason: string | null; count: number }[]
  steps: { step: string; count: number }[]
}

export type HistoryPerson = {
  applicationId: number
  name: string | null
  email: string | null
  jobId: number
  jobName: string
  step: string | null
  status: string | null
  reason: string | null
  appliedAt: string | null
  hasResume: boolean
}

export type HistoryPeople = { total: number; page: number; pageSize: number; people: HistoryPerson[] }

export type MissingResume = 'outside_window' | 'blank' | 'manual' | 'pending'

export type HistoryFile = {
  name: string | null
  email: string | null
  resume: Resume | null
  missing: MissingResume | null
  applications: (Pick<
    HistoryPerson,
    'applicationId' | 'jobId' | 'jobName' | 'step' | 'status' | 'reason' | 'appliedAt'
  > & { notes: string | null })[]
}

type JobRow = {
  id: string
  name: string
  department_name: string | null
  type: string | null
  status: string | null
  started_at: Date | null
  closed_at: Date | null
  applications: number
  hired: number
  top_reason: string | null
}

type PersonRow = {
  id: string
  candidate_name: string | null
  candidate_email: string | null
  gupy_job_id: string
  job_name: string
  current_step: string | null
  status: string | null
  rejection_reason: string | null
  created_at: Date | null
  has_resume: boolean
}

const jobQuery = `
  SELECT j.id, j.name, j.department_name, j.type, j.status,
    coalesce(j.published_at, j.created_at) AS started_at, j.closed_at,
    coalesce(c.applications, 0) AS applications, coalesce(c.hired, 0) AS hired, r.rejection_reason AS top_reason
  FROM gupy_jobs j
  LEFT JOIN (
    SELECT gupy_job_id, count(*)::int AS applications,
      count(*) FILTER (WHERE status = 'hired')::int AS hired
    FROM gupy_applications WHERE $1::bigint IS NULL OR gupy_job_id = $1 GROUP BY gupy_job_id
  ) c ON c.gupy_job_id = j.id
  LEFT JOIN (
    SELECT DISTINCT ON (gupy_job_id) gupy_job_id, rejection_reason
    FROM (
      SELECT gupy_job_id, rejection_reason, count(*) AS uses FROM gupy_applications
      WHERE status = 'reproved' AND rejection_reason IS NOT NULL AND ($1::bigint IS NULL OR gupy_job_id = $1)
      GROUP BY gupy_job_id, rejection_reason
    ) counted
    ORDER BY gupy_job_id, uses DESC, rejection_reason
  ) r ON r.gupy_job_id = j.id
  WHERE $1::bigint IS NULL OR j.id = $1
  ORDER BY started_at DESC NULLS LAST, j.id DESC`

const toJob = (row: JobRow): HistoryJob => ({
  id: Number(row.id),
  name: row.name,
  area: row.department_name,
  type: row.type,
  status: row.status,
  startedAt: row.started_at?.toISOString() ?? null,
  closedAt: row.closed_at?.toISOString() ?? null,
  applications: row.applications,
  hired: row.hired,
  topReason: row.top_reason,
})

const toPerson = (row: PersonRow): HistoryPerson => ({
  applicationId: Number(row.id),
  name: row.candidate_name,
  email: row.candidate_email,
  jobId: Number(row.gupy_job_id),
  jobName: row.job_name,
  step: row.current_step,
  status: row.status,
  reason: row.rejection_reason,
  appliedAt: row.created_at?.toISOString() ?? null,
  hasResume: row.has_resume,
})

const personColumns = `a.id, a.candidate_name, a.candidate_email, a.gupy_job_id, j.name AS job_name,
  a.current_step, a.status, a.rejection_reason, a.created_at,
  (r.content IS NOT NULL AND NOT a.manual_candidate) AS has_resume`

const personJoins = `JOIN gupy_jobs j ON j.id = a.gupy_job_id
  LEFT JOIN gupy_resumes r ON r.candidate_gupy_id = a.candidate_gupy_id`

const searchPatterns = (query: string) =>
  foldText(query)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`)

export const criteriaReasons = [
  'incompatible_curriculum',
  'mandatory_requirements_not_met',
  'insufficient_knowledge',
  'insufficient_seniority',
  'lack_of_professional_experience',
  'candidate_outside_required_location',
  'elevated_wage_expectation',
  'test_result_below_cutoff',
] as const

const SMALLEST_GROUP = 5

export type GupyHistory = ReturnType<typeof createGupyHistory>

export function createGupyHistory(pool: Pool, vault: FieldVault, now: () => Date = () => new Date()) {
  return {
    async jobs(): Promise<HistoryJob[]> {
      const { rows } = await pool.query<JobRow>(jobQuery, [null])
      return rows.map(toJob)
    },

    async job(id: number): Promise<HistoryJobDetail | null> {
      const [jobs, texts, reasons, steps] = await Promise.all([
        pool.query<JobRow>(jobQuery, [id]),
        pool.query<{
          description: string | null
          responsibilities: string | null
          prerequisites: string | null
          additional_information: string | null
        }>(
          'SELECT description, responsibilities, prerequisites, additional_information FROM gupy_jobs WHERE id = $1',
          [id],
        ),
        pool.query<{ reason: string | null; count: number }>(
          `SELECT rejection_reason AS reason, count(*)::int AS count FROM gupy_applications
           WHERE gupy_job_id = $1 AND status = 'reproved'
           GROUP BY rejection_reason ORDER BY count DESC, rejection_reason`,
          [id],
        ),
        pool.query<{ step: string; count: number }>(
          `SELECT current_step AS step, count(*)::int AS count FROM gupy_applications
           WHERE gupy_job_id = $1 AND current_step IS NOT NULL
           GROUP BY current_step ORDER BY count DESC, current_step`,
          [id],
        ),
      ])
      const job = jobs.rows[0]
      const text = texts.rows[0]
      if (!job || !text) return null
      return {
        ...toJob(job),
        text: {
          description: text.description,
          responsibilities: text.responsibilities,
          prerequisites: text.prerequisites,
          additionalInformation: text.additional_information,
        },
        reasons: reasons.rows,
        steps: steps.rows,
      }
    },

    async jobPeople(
      jobId: number,
      options: { query?: string; result?: HistoryResult | null; page: number },
    ): Promise<HistoryPeople> {
      const { rows } = await pool.query<PersonRow & { total: number }>(
        `SELECT ${personColumns}, count(*) OVER ()::int AS total
         FROM gupy_applications a ${personJoins}
         LEFT JOIN (
           SELECT current_step, count(*) AS people FROM gupy_applications
           WHERE gupy_job_id = $1 GROUP BY current_step
         ) s ON s.current_step = a.current_step
         WHERE a.gupy_job_id = $1 AND a.search_text LIKE ALL ($2::text[])
           AND ($3::text IS NULL OR a.status = $3)
         ORDER BY (a.status = 'hired') DESC NULLS LAST, s.people NULLS LAST, a.created_at DESC, a.id
         LIMIT $4 OFFSET $5`,
        [
          jobId,
          searchPatterns(options.query ?? ''),
          options.result ?? null,
          PEOPLE_PAGE_SIZE,
          (options.page - 1) * PEOPLE_PAGE_SIZE,
        ],
      )
      return {
        total: rows[0]?.total ?? 0,
        page: options.page,
        pageSize: PEOPLE_PAGE_SIZE,
        people: rows.map(toPerson),
      }
    },

    async people(query: string, page: number): Promise<HistoryPeople> {
      const patterns = searchPatterns(query)
      if (!patterns.length) return { total: 0, page, pageSize: PEOPLE_PAGE_SIZE, people: [] }
      const { rows } = await pool.query<PersonRow & { total: number }>(
        `SELECT ${personColumns}, count(*) OVER ()::int AS total
         FROM (
           SELECT DISTINCT ON (person) id FROM (
             SELECT id, created_at,
               CASE WHEN candidate_gupy_id IS NOT NULL AND NOT manual_candidate
                 THEN 'candidate:' || candidate_gupy_id ELSE 'application:' || id END AS person
             FROM gupy_applications WHERE search_text LIKE ALL ($1::text[])
           ) matched
           ORDER BY person, created_at DESC, id DESC
         ) latest
         JOIN gupy_applications a ON a.id = latest.id
         ${personJoins}
         ORDER BY a.candidate_name, a.id
         LIMIT $2 OFFSET $3`,
        [patterns, PEOPLE_PAGE_SIZE, (page - 1) * PEOPLE_PAGE_SIZE],
      )
      return {
        total: rows[0]?.total ?? 0,
        page,
        pageSize: PEOPLE_PAGE_SIZE,
        people: rows.map(toPerson),
      }
    },

    async file(reader: Reader, applicationId: number): Promise<HistoryFile | null> {
      type FileRow = PersonRow & {
        candidate_gupy_id: string | null
        manual_candidate: boolean
        rejection_notes: Buffer | null
        content: Buffer | null
        resume_known: boolean
      }
      const { rows } = await pool.query<FileRow>(
        `SELECT ${personColumns}, a.candidate_gupy_id, a.manual_candidate, a.rejection_notes, r.content,
           (r.candidate_gupy_id IS NOT NULL) AS resume_known
         FROM gupy_applications opened
         JOIN gupy_applications a ON a.id = opened.id OR (
           NOT opened.manual_candidate AND NOT a.manual_candidate
           AND a.candidate_gupy_id = opened.candidate_gupy_id
         )
         ${personJoins}
         WHERE opened.id = $1
         ORDER BY a.created_at DESC, a.id DESC`,
        [applicationId],
      )
      const opened = rows.find((row) => Number(row.id) === applicationId)
      if (!opened) return null
      const candidateId =
        opened.manual_candidate || opened.candidate_gupy_id === null ? null : Number(opened.candidate_gupy_id)
      const sealedResume = candidateId === null ? null : opened.content
      const [content, ...notes] = await vault.read(reader, [
        { ...resumeRef(candidateId ?? 0), sealed: sealedResume },
        ...rows.map((row) => ({
          ...rejectionNotesRef({ id: Number(row.id), candidateId, manual: row.manual_candidate }),
          sealed: row.rejection_notes,
        })),
      ])
      const lastAppliedAt = rows[0]?.created_at ?? null
      const missing = (): MissingResume => {
        if (candidateId === null) return 'manual'
        if (opened.resume_known) return 'blank'
        return lastAppliedAt && lastAppliedAt < resumeWindowStart(now()) ? 'outside_window' : 'pending'
      }
      return {
        name: opened.candidate_name,
        email: opened.candidate_email,
        resume: content ? resumeSchema.parse(JSON.parse(content)) : null,
        missing: content ? null : missing(),
        applications: rows.map((row, index) => {
          const { applicationId: id, jobId, jobName, step, status, reason, appliedAt } = toPerson(row)
          return {
            applicationId: id,
            jobId,
            jobName,
            step,
            status,
            reason,
            appliedAt,
            notes: notes[index] ?? null,
          }
        }),
      }
    },
  }
}

const historyId = (id: number | string) => `gupy:${id}`
const numericIds = (ids: readonly string[]) =>
  ids.flatMap((id) => (id.startsWith('gupy:') ? [Number(id.slice('gupy:'.length))] : []))

export function createGupyOpeningHistory(pool: Pool): OpeningHistory {
  return {
    async openings() {
      const { rows } = await pool.query<{ id: string; name: string }>(
        `SELECT id, name FROM gupy_jobs
         WHERE type IS DISTINCT FROM 'vacancy_type_talent_pool'
           AND coalesce(description, responsibilities, prerequisites) IS NOT NULL
         ORDER BY coalesce(published_at, created_at) DESC NULLS LAST, id DESC`,
      )
      return rows.map((row) => ({ id: historyId(row.id), title: row.name }))
    },
    async descriptions(ids) {
      const { rows } = await pool.query<{
        id: string
        name: string
        department_name: string | null
        description: string | null
        responsibilities: string | null
        prerequisites: string | null
      }>(
        `SELECT id, name, department_name, description, responsibilities, prerequisites
         FROM gupy_jobs WHERE id = ANY ($1::bigint[])`,
        [numericIds(ids)],
      )
      return rows.map((row) => ({
        id: historyId(row.id),
        title: row.name,
        teamName: row.department_name,
        description: [row.description, row.responsibilities, row.prerequisites].filter(Boolean).join('\n\n'),
        source: 'gupy',
      }))
    },
    async rejectionReasons(ids) {
      const { rows } = await pool.query<{ reason: string; count: number }>(
        `SELECT rejection_reason AS reason, count(*)::int AS count FROM gupy_applications
         WHERE gupy_job_id = ANY ($1::bigint[]) AND status = 'reproved' AND rejection_reason = ANY ($2::text[])
         GROUP BY rejection_reason HAVING count(*) >= $3 ORDER BY count DESC, rejection_reason`,
        [numericIds(ids), criteriaReasons, SMALLEST_GROUP],
      )
      return rows
    },
  }
}

export type HiringPace = {
  openings: {
    id: string
    title: string
    area: string | null
    seniority: string | null
    workplace: string | null
    openedAt: string
    closedAt: string
    paused: boolean
  }[]
  replies: { applications: number; medianDays: number | null; slowDays: number | null }
}

export function createGupyHiringPace(pool: Pool) {
  return async (): Promise<HiringPace> => {
    const [openings, replies] = await Promise.all([
      pool.query<{
        id: string
        name: string
        department_name: string | null
        role_name: string | null
        workplace_type: string | null
        published_at: Date
        closed_at: Date
        paused: boolean
      }>(
        `SELECT j.id, j.name, j.department_name, j.role_name, j.workplace_type, j.published_at, j.closed_at,
           coalesce(j.last_frozen_at BETWEEN j.published_at AND j.closed_at, false) AS paused
         FROM gupy_jobs j
         WHERE j.status = 'closed' AND j.type IS DISTINCT FROM 'vacancy_type_talent_pool'
           AND j.closed_at >= j.published_at
           AND EXISTS (
             SELECT 1 FROM gupy_applications a
             WHERE a.gupy_job_id = j.id
               AND (a.status = 'hired' OR (a.status = 'reproved' AND a.rejection_reason = 'fulfilled_vacancy'))
           )
         ORDER BY j.closed_at DESC, j.id DESC`,
      ),
      pool.query<{ applications: number; median_days: number | null; slow_days: number | null }>(
        `SELECT count(*)::int AS applications,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY days) AS median_days,
           percentile_cont(0.9) WITHIN GROUP (ORDER BY days) AS slow_days
         FROM (
           SELECT (extract(epoch FROM a.ended_at - a.created_at) / 86400)::float8 AS days
           FROM gupy_applications a JOIN gupy_jobs j ON j.id = a.gupy_job_id
           WHERE a.status = 'reproved' AND a.ended_at >= a.created_at
             AND j.type IS DISTINCT FROM 'vacancy_type_talent_pool'
         ) replied`,
      ),
    ])
    const reply = replies.rows[0]
    return {
      openings: openings.rows.map((row) => ({
        id: row.id,
        title: row.name,
        area: row.department_name,
        seniority: row.role_name,
        workplace: row.workplace_type,
        openedAt: row.published_at.toISOString(),
        closedAt: row.closed_at.toISOString(),
        paused: row.paused,
      })),
      replies: {
        applications: reply?.applications ?? 0,
        medianDays: reply?.median_days ?? null,
        slowDays: reply?.slow_days ?? null,
      },
    }
  }
}
