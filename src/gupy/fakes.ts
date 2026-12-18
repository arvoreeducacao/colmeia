import type { ApplicationRecord, JobRecord } from './model.js'
import type { GupyStore, GupySummary, ImportRun, ImportStatus } from './store.js'

export type FakeGupyData = {
  jobs: Array<Record<string, unknown>>
  applications: Record<number, Array<Record<string, unknown>>>
}

export function makeJob(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    code: `J${id}`,
    name: `Job ${id}`,
    status: 'published',
    type: 'vacancy_type_effective',
    numVacancies: 1,
    departmentName: 'Teaching',
    roleName: 'Teacher',
    branchName: 'Main',
    publicationType: 'external',
    createdAt: '2026-01-02T10:00:00.000Z',
    updatedAt: '2026-01-03T10:00:00.000Z',
    ...extra,
  }
}

export function makeApplication(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    candidate: {
      id: id * 10,
      name: 'Ana',
      lastName: 'Example',
      email: `Ana${id}@Example.com`,
      identificationDocument: '000.000.000-00',
      mobileNumber: '+550000000000',
      birthdate: '1990-01-01',
      addressCity: 'Somewhere',
    },
    currentStep: { id: 1, name: 'Interview' },
    status: 'in_process',
    score: 7.5,
    tags: ['free text'],
    createdAt: '2026-02-01T10:00:00.000Z',
    updatedAt: '2026-02-02T10:00:00.000Z',
    endedAt: null,
    ...extra,
  }
}

export type FakeGupy = {
  fetch: typeof fetch
  calls: string[]
  rateLimit: Map<string, number>
}

export function createFakeGupy(data: FakeGupyData, perPageServed = 2): FakeGupy {
  const calls: string[] = []
  const rateLimit = new Map<string, number>()
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const key = `${url.pathname}?page=${url.searchParams.get('page')}`
    calls.push(key)
    const headers = new Headers(init?.headers)
    if (headers.get('authorization') !== 'Bearer test-token') return new Response('{}', { status: 401 })
    const left = rateLimit.get(key) ?? 0
    if (left > 0) {
      rateLimit.set(key, left - 1)
      return new Response('{}', { status: 429, headers: { 'retry-after': '1' } })
    }
    const page = Number(url.searchParams.get('page'))
    const match = url.pathname.match(/\/jobs\/(\d+)\/applications$/)
    const all = match
      ? (data.applications[Number(match[1])] ?? [])
      : url.pathname.endsWith('/jobs')
        ? data.jobs
        : null
    if (!all) return new Response('{}', { status: 404 })
    const start = (page - 1) * perPageServed
    return Response.json({
      totalResults: all.length,
      page,
      totalPages: Math.max(1, Math.ceil(all.length / perPageServed)),
      results: all.slice(start, start + perPageServed),
    })
  }) as typeof fetch
  return { fetch: fakeFetch, calls, rateLimit }
}

export class MemoryGupyStore implements GupyStore {
  jobs = new Map<number, JobRecord>()
  applications = new Map<number, ApplicationRecord>()
  runs: ImportRun[] = []
  private seq = 0

  async begin(_startedBy: string | null): Promise<ImportRun | null> {
    if (this.runs.some((run) => run.status === 'running')) return null
    const run: ImportRun = {
      id: `run-${++this.seq}`,
      status: 'running',
      jobs: 0,
      applications: 0,
      failedJobs: 0,
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    }
    this.runs.push(run)
    return { ...run }
  }

  cursors = new Map<string, number>()

  async progress(
    runId: string,
    counts: { jobs: number; applications: number; failedJobs: number; lastJobId?: number },
  ) {
    const run = this.runs.find((item) => item.id === runId)
    const { lastJobId, ...rest } = counts
    if (run) Object.assign(run, rest)
    if (lastJobId !== undefined) this.cursors.set(runId, lastJobId)
  }

  async resumePoint() {
    const last = this.runs.at(-1)
    if (!last || last.status === 'completed' || last.status === 'partial') return null
    return this.cursors.get(last.id) ?? null
  }

  async finish(runId: string, status: Exclude<ImportStatus, 'running'>, error?: string) {
    const run = this.runs.find((item) => item.id === runId)
    if (run) Object.assign(run, { status, error: error ?? null, finishedAt: new Date().toISOString() })
  }

  async upsertJobs(jobs: JobRecord[]) {
    for (const job of jobs) this.jobs.set(job.id, job)
  }

  async upsertApplications(applications: ApplicationRecord[]) {
    for (const application of applications) this.applications.set(application.id, application)
  }

  async summary(): Promise<GupySummary> {
    const candidates = new Set(
      [...this.applications.values()].map((item) => item.candidateId ?? item.candidateEmail),
    )
    return {
      jobs: this.jobs.size,
      applications: this.applications.size,
      candidates: candidates.size,
      lastImport: this.runs.at(-1) ?? null,
    }
  }

  async lastFinishedStartAt() {
    const last = this.runs.filter((run) => run.status === 'completed' || run.status === 'partial').at(-1)
    return last ? new Date(last.startedAt) : null
  }
}
