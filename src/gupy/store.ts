import { createHash, randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { ApplicationRecord, JobRecord } from './model.js'
import { type Resume, resumeWindowStart } from './resume.js'

export type ImportStatus = 'running' | 'completed' | 'partial' | 'failed'

export type ImportRun = {
  id: string
  status: ImportStatus
  jobs: number
  applications: number
  failedJobs: number
  error: string | null
  startedAt: string
  finishedAt: string | null
}

export type ResumeCounts = {
  stored: number
  blank: number
  outsideWindow: number
  pending: number
  manual: number
}

export type GupySummary = {
  jobs: number
  jobsWithText: number
  applications: number
  rejections: number
  rejectionsWithReason: number
  candidates: number
  resumes: ResumeCounts
  lastImport: ImportRun | null
}

export type ResumeTarget = { applicationId: number; candidateId: number; appliedAt: string }
export type ResumeRecord = ResumeTarget & { resume: Resume | null }

export function gupySubjectId(name: string): string {
  const hash = createHash('sha256').update(`gupy:${name}`).digest('hex')
  const variant = ((Number.parseInt(hash.slice(16, 17), 16) & 0x3) | 0x8).toString(16)
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `8${hash.slice(13, 16)}`,
    `${variant}${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-')
}

export const candidateSubject = (candidateId: number) => ({
  kind: 'candidate' as const,
  id: gupySubjectId(`candidate:${candidateId}`),
})

export const resumeRef = (candidateId: number): SealedRef => ({
  subject: candidateSubject(candidateId),
  field: 'gupy_resume',
  tier: 'personal',
})

export const rejectionNotesRef = (application: {
  id: number
  candidateId: number | null
  manual: boolean
}): SealedRef => ({
  subject:
    application.candidateId !== null && !application.manual
      ? candidateSubject(application.candidateId)
      : { kind: 'candidate', id: gupySubjectId(`application:${application.id}`) },
  field: 'gupy_rejection_notes',
  tier: 'personal',
  scope: String(application.id),
})

export type GupyStore = {
  begin(startedBy: string | null, staleAfterMs: number): Promise<ImportRun | null>
  progress(
    runId: string,
    counts: { jobs: number; applications: number; failedJobs: number; lastJobId?: number },
  ): Promise<void>
  finish(runId: string, status: Exclude<ImportStatus, 'running'>, error?: string): Promise<void>
  upsertJobs(jobs: JobRecord[]): Promise<void>
  upsertApplications(applications: ApplicationRecord[]): Promise<void>
  missingResumes(targets: ResumeTarget[]): Promise<ResumeTarget[]>
  saveResumes(records: ResumeRecord[]): Promise<void>
  purgeResumes(before: Date): Promise<number>
  summary(): Promise<GupySummary>
  interrupted(staleAfterMs: number): Promise<boolean>
  lastFinishedStartAt(): Promise<Date | null>
  resumePoint(): Promise<number | null>
}

type RunRow = {
  id: string
  status: ImportStatus
  jobs: number
  applications: number
  failed_jobs: number
  error: string | null
  started_at: Date
  finished_at: Date | null
}

const runColumns = 'id, status, jobs, applications, failed_jobs, error, started_at, finished_at'

const toRun = (row: RunRow): ImportRun => ({
  id: row.id,
  status: row.status,
  jobs: row.jobs,
  applications: row.applications,
  failedJobs: row.failed_jobs,
  error: row.error,
  startedAt: row.started_at.toISOString(),
  finishedAt: row.finished_at?.toISOString() ?? null,
})

export function createPostgresGupyStore(pool: Pool, vault: FieldVault): GupyStore {
  return {
    async begin(startedBy, staleAfterMs) {
      const { rows } = await pool.query<RunRow>(
        `INSERT INTO gupy_imports (id, status, started_by)
         SELECT $1, 'running', $2
         WHERE NOT EXISTS (
           SELECT 1 FROM gupy_imports
           WHERE status = 'running' AND heartbeat_at > now() - make_interval(secs => $3)
         )
         RETURNING ${runColumns}`,
        [randomUUID(), startedBy, staleAfterMs / 1000],
      )
      return rows[0] ? toRun(rows[0]) : null
    },
    async progress(runId, counts) {
      await pool.query(
        `UPDATE gupy_imports SET jobs = $2, applications = $3, failed_jobs = $4,
           last_job_id = COALESCE($5, last_job_id), heartbeat_at = now() WHERE id = $1`,
        [runId, counts.jobs, counts.applications, counts.failedJobs, counts.lastJobId ?? null],
      )
    },
    async finish(runId, status, error) {
      await pool.query('UPDATE gupy_imports SET status = $2, error = $3, finished_at = now() WHERE id = $1', [
        runId,
        status,
        error ?? null,
      ])
    },
    async upsertJobs(jobs) {
      if (!jobs.length) return
      await pool.query(
        `INSERT INTO gupy_jobs (id, code, name, status, type, num_vacancies, department_name, role_name,
           branch_name, publication_type, created_at, updated_at, published_at, closed_at, description,
           responsibilities, prerequisites, additional_information, workplace_type, last_frozen_at, imported_at)
         SELECT id, code, name, status, type, num_vacancies, department_name, role_name,
           branch_name, publication_type, created_at, updated_at, published_at, closed_at, description,
           responsibilities, prerequisites, additional_information, workplace_type, last_frozen_at, now()
         FROM jsonb_to_recordset($1::jsonb) AS j(
           id bigint, code text, name text, status text, type text, num_vacancies integer,
           department_name text, role_name text, branch_name text, publication_type text,
           created_at timestamptz, updated_at timestamptz, published_at timestamptz, closed_at timestamptz,
           description text, responsibilities text, prerequisites text, additional_information text,
           workplace_type text, last_frozen_at timestamptz)
         ON CONFLICT (id) DO UPDATE SET
           code = EXCLUDED.code, name = EXCLUDED.name, status = EXCLUDED.status, type = EXCLUDED.type,
           num_vacancies = EXCLUDED.num_vacancies, department_name = EXCLUDED.department_name,
           role_name = EXCLUDED.role_name, branch_name = EXCLUDED.branch_name,
           publication_type = EXCLUDED.publication_type, created_at = EXCLUDED.created_at,
           updated_at = EXCLUDED.updated_at, published_at = EXCLUDED.published_at,
           closed_at = EXCLUDED.closed_at, description = EXCLUDED.description,
           responsibilities = EXCLUDED.responsibilities, prerequisites = EXCLUDED.prerequisites,
           additional_information = EXCLUDED.additional_information,
           workplace_type = EXCLUDED.workplace_type, last_frozen_at = EXCLUDED.last_frozen_at,
           imported_at = now()`,
        [
          JSON.stringify(
            jobs.map((job) => ({
              id: job.id,
              code: job.code,
              name: job.name,
              status: job.status,
              type: job.type,
              num_vacancies: job.numVacancies,
              department_name: job.departmentName,
              role_name: job.roleName,
              branch_name: job.branchName,
              publication_type: job.publicationType,
              created_at: job.createdAt,
              updated_at: job.updatedAt,
              published_at: job.publishedAt,
              closed_at: job.closedAt,
              description: job.description,
              responsibilities: job.responsibilities,
              prerequisites: job.prerequisites,
              additional_information: job.additionalInformation,
              workplace_type: job.workplaceType,
              last_frozen_at: job.lastFrozenAt,
            })),
          ),
        ],
      )
    },
    async upsertApplications(applications) {
      if (!applications.length) return
      const notes = await Promise.all(
        applications.map(async (item) =>
          item.rejectionNotes === null
            ? null
            : (await vault.sealBytes(rejectionNotesRef(item), item.rejectionNotes)).toString('base64'),
        ),
      )
      await pool.query(
        `INSERT INTO gupy_applications (id, gupy_job_id, candidate_gupy_id, candidate_name, candidate_email,
           current_step, status, score, created_at, updated_at, ended_at, manual_candidate,
           rejection_reason, rejection_notes, search_text, imported_at)
         SELECT id, gupy_job_id, candidate_gupy_id, candidate_name, candidate_email,
           current_step, status, score, created_at, updated_at, ended_at, manual_candidate,
           rejection_reason, decode(rejection_notes, 'base64'), search_text, now()
         FROM jsonb_to_recordset($1::jsonb) AS a(
           id bigint, gupy_job_id bigint, candidate_gupy_id bigint, candidate_name text,
           candidate_email text, current_step text, status text, score numeric,
           created_at timestamptz, updated_at timestamptz, ended_at timestamptz, manual_candidate boolean,
           rejection_reason text, rejection_notes text, search_text text)
         ON CONFLICT (id) DO UPDATE SET
           gupy_job_id = EXCLUDED.gupy_job_id, candidate_gupy_id = EXCLUDED.candidate_gupy_id,
           candidate_name = EXCLUDED.candidate_name, candidate_email = EXCLUDED.candidate_email,
           current_step = EXCLUDED.current_step, status = EXCLUDED.status, score = EXCLUDED.score,
           created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at,
           ended_at = EXCLUDED.ended_at, manual_candidate = EXCLUDED.manual_candidate,
           rejection_reason = EXCLUDED.rejection_reason, rejection_notes = EXCLUDED.rejection_notes,
           search_text = EXCLUDED.search_text, imported_at = now()`,
        [
          JSON.stringify(
            applications.map((application, index) => ({
              id: application.id,
              gupy_job_id: application.jobId,
              candidate_gupy_id: application.candidateId,
              candidate_name: application.candidateName,
              candidate_email: application.candidateEmail,
              current_step: application.currentStep,
              status: application.status,
              score: application.score,
              created_at: application.createdAt,
              updated_at: application.updatedAt,
              ended_at: application.endedAt,
              manual_candidate: application.manual,
              rejection_reason: application.rejectionReason,
              rejection_notes: notes[index],
              search_text: application.searchText,
            })),
          ),
        ],
      )
    },
    async missingResumes(targets) {
      if (!targets.length) return []
      const { rows } = await pool.query<{ application_id: string }>(
        `SELECT t.application_id
         FROM jsonb_to_recordset($1::jsonb) AS t(
           application_id bigint, candidate_gupy_id bigint, applied_at timestamptz)
         LEFT JOIN gupy_resumes r ON r.candidate_gupy_id = t.candidate_gupy_id
         WHERE r.candidate_gupy_id IS NULL OR r.applied_at < t.applied_at`,
        [
          JSON.stringify(
            targets.map((target) => ({
              application_id: target.applicationId,
              candidate_gupy_id: target.candidateId,
              applied_at: target.appliedAt,
            })),
          ),
        ],
      )
      const missing = new Set(rows.map((row) => Number(row.application_id)))
      return targets.filter((target) => missing.has(target.applicationId))
    },
    async saveResumes(records) {
      const newest = new Map<number, ResumeRecord>()
      for (const record of records) {
        const known = newest.get(record.candidateId)
        if (!known || Date.parse(known.appliedAt) < Date.parse(record.appliedAt))
          newest.set(record.candidateId, record)
      }
      if (!newest.size) return
      const rows = await Promise.all(
        [...newest.values()].map(async (record) => ({
          candidate_gupy_id: record.candidateId,
          application_id: record.applicationId,
          applied_at: record.appliedAt,
          content:
            record.resume === null
              ? null
              : (
                  await vault.sealBytes(resumeRef(record.candidateId), JSON.stringify(record.resume))
                ).toString('base64'),
        })),
      )
      await pool.query(
        `INSERT INTO gupy_resumes (candidate_gupy_id, application_id, applied_at, content, imported_at)
         SELECT candidate_gupy_id, application_id, applied_at, decode(content, 'base64'), now()
         FROM jsonb_to_recordset($1::jsonb) AS r(
           candidate_gupy_id bigint, application_id bigint, applied_at timestamptz, content text)
         ON CONFLICT (candidate_gupy_id) DO UPDATE SET
           application_id = EXCLUDED.application_id, applied_at = EXCLUDED.applied_at,
           content = EXCLUDED.content, imported_at = now()
         WHERE gupy_resumes.applied_at <= EXCLUDED.applied_at`,
        [JSON.stringify(rows)],
      )
    },
    async purgeResumes(before) {
      const { rowCount } = await pool.query('DELETE FROM gupy_resumes WHERE applied_at < $1', [before])
      return rowCount ?? 0
    },
    async interrupted(staleAfterMs) {
      const { rows } = await pool.query<{ interrupted: boolean }>(
        `SELECT status = 'running' AND heartbeat_at <= now() - make_interval(secs => $1) AS interrupted
         FROM gupy_imports ORDER BY started_at DESC LIMIT 1`,
        [staleAfterMs / 1000],
      )
      return rows[0]?.interrupted ?? false
    },
    async summary() {
      const [jobs, applications, resumes, last] = await Promise.all([
        pool.query<{ jobs: number; with_text: number }>(
          `SELECT count(*)::int AS jobs,
             count(coalesce(description, responsibilities, prerequisites))::int AS with_text
           FROM gupy_jobs`,
        ),
        pool.query<{
          applications: number
          rejections: number
          with_reason: number
          manual: number
          candidates: number
        }>(
          `SELECT count(*)::int AS applications,
             count(*) FILTER (WHERE status = 'reproved')::int AS rejections,
             count(*) FILTER (WHERE status = 'reproved' AND rejection_reason IS NOT NULL)::int AS with_reason,
             count(*) FILTER (WHERE manual_candidate)::int AS manual,
             count(DISTINCT coalesce(candidate_gupy_id::text, lower(candidate_email)))::int AS candidates
           FROM gupy_applications`,
        ),
        pool.query<{ stored: number; blank: number; outside_window: number; pending: number }>(
          `SELECT count(r.content)::int AS stored,
             count(*) FILTER (WHERE r.candidate_gupy_id IS NOT NULL AND r.content IS NULL)::int AS blank,
             count(*) FILTER (WHERE r.candidate_gupy_id IS NULL AND p.applied_at < $1)::int AS outside_window,
             count(*) FILTER (WHERE r.candidate_gupy_id IS NULL AND p.applied_at >= $1)::int AS pending
           FROM (
             SELECT candidate_gupy_id, max(created_at) AS applied_at FROM gupy_applications
             WHERE candidate_gupy_id IS NOT NULL AND NOT manual_candidate GROUP BY candidate_gupy_id
           ) p
           LEFT JOIN gupy_resumes r USING (candidate_gupy_id)`,
          [resumeWindowStart(new Date())],
        ),
        pool.query<RunRow>(`SELECT ${runColumns} FROM gupy_imports ORDER BY started_at DESC LIMIT 1`),
      ])
      const counted = applications.rows[0]
      const people = resumes.rows[0]
      return {
        jobs: jobs.rows[0]?.jobs ?? 0,
        jobsWithText: jobs.rows[0]?.with_text ?? 0,
        applications: counted?.applications ?? 0,
        rejections: counted?.rejections ?? 0,
        rejectionsWithReason: counted?.with_reason ?? 0,
        candidates: counted?.candidates ?? 0,
        resumes: {
          stored: people?.stored ?? 0,
          blank: people?.blank ?? 0,
          outsideWindow: people?.outside_window ?? 0,
          pending: people?.pending ?? 0,
          manual: counted?.manual ?? 0,
        },
        lastImport: last.rows[0] ? toRun(last.rows[0]) : null,
      }
    },
    async resumePoint() {
      const { rows } = await pool.query<{ status: string; last_job_id: string | null }>(
        'SELECT status, last_job_id FROM gupy_imports ORDER BY started_at DESC LIMIT 1',
      )
      const last = rows[0]
      if (!last || last.status === 'completed' || last.status === 'partial' || last.last_job_id === null)
        return null
      return Number(last.last_job_id)
    },
    async lastFinishedStartAt() {
      const { rows } = await pool.query<{ started_at: Date | null }>(
        "SELECT max(started_at) AS started_at FROM gupy_imports WHERE status IN ('completed', 'partial')",
      )
      return rows[0]?.started_at ?? null
    },
  }
}
