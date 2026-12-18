import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import type { ApplicationRecord, JobRecord } from './model.js'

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

export type GupySummary = {
  jobs: number
  applications: number
  candidates: number
  lastImport: ImportRun | null
}

export type GupyStore = {
  begin(startedBy: string | null, staleAfterMs: number): Promise<ImportRun | null>
  progress(
    runId: string,
    counts: { jobs: number; applications: number; failedJobs: number; lastJobId?: number },
  ): Promise<void>
  finish(runId: string, status: Exclude<ImportStatus, 'running'>, error?: string): Promise<void>
  upsertJobs(jobs: JobRecord[]): Promise<void>
  upsertApplications(applications: ApplicationRecord[]): Promise<void>
  summary(): Promise<GupySummary>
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

export function createPostgresGupyStore(pool: Pool): GupyStore {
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
           branch_name, publication_type, created_at, updated_at, imported_at)
         SELECT id, code, name, status, type, num_vacancies, department_name, role_name,
           branch_name, publication_type, created_at, updated_at, now()
         FROM jsonb_to_recordset($1::jsonb) AS j(
           id bigint, code text, name text, status text, type text, num_vacancies integer,
           department_name text, role_name text, branch_name text, publication_type text,
           created_at timestamptz, updated_at timestamptz)
         ON CONFLICT (id) DO UPDATE SET
           code = EXCLUDED.code, name = EXCLUDED.name, status = EXCLUDED.status, type = EXCLUDED.type,
           num_vacancies = EXCLUDED.num_vacancies, department_name = EXCLUDED.department_name,
           role_name = EXCLUDED.role_name, branch_name = EXCLUDED.branch_name,
           publication_type = EXCLUDED.publication_type, created_at = EXCLUDED.created_at,
           updated_at = EXCLUDED.updated_at, imported_at = now()`,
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
            })),
          ),
        ],
      )
    },
    async upsertApplications(applications) {
      if (!applications.length) return
      await pool.query(
        `INSERT INTO gupy_applications (id, gupy_job_id, candidate_gupy_id, candidate_name, candidate_email,
           current_step, status, score, created_at, updated_at, ended_at, imported_at)
         SELECT id, gupy_job_id, candidate_gupy_id, candidate_name, candidate_email,
           current_step, status, score, created_at, updated_at, ended_at, now()
         FROM jsonb_to_recordset($1::jsonb) AS a(
           id bigint, gupy_job_id bigint, candidate_gupy_id bigint, candidate_name text,
           candidate_email text, current_step text, status text, score numeric,
           created_at timestamptz, updated_at timestamptz, ended_at timestamptz)
         ON CONFLICT (id) DO UPDATE SET
           gupy_job_id = EXCLUDED.gupy_job_id, candidate_gupy_id = EXCLUDED.candidate_gupy_id,
           candidate_name = EXCLUDED.candidate_name, candidate_email = EXCLUDED.candidate_email,
           current_step = EXCLUDED.current_step, status = EXCLUDED.status, score = EXCLUDED.score,
           created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at,
           ended_at = EXCLUDED.ended_at, imported_at = now()`,
        [
          JSON.stringify(
            applications.map((application) => ({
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
            })),
          ),
        ],
      )
    },
    async summary() {
      const [jobs, applications, last] = await Promise.all([
        pool.query<{ count: string }>('SELECT count(*) FROM gupy_jobs'),
        pool.query<{ count: string; candidates: string }>(
          `SELECT count(*), count(DISTINCT coalesce(candidate_gupy_id::text, lower(candidate_email))) AS candidates
           FROM gupy_applications`,
        ),
        pool.query<RunRow>(`SELECT ${runColumns} FROM gupy_imports ORDER BY started_at DESC LIMIT 1`),
      ])
      return {
        jobs: Number(jobs.rows[0]?.count ?? 0),
        applications: Number(applications.rows[0]?.count ?? 0),
        candidates: Number(applications.rows[0]?.candidates ?? 0),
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
