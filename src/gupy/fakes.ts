import type { ApplicationRecord, JobRecord } from './model.js'
import type { GupyStore, GupySummary, ImportRun, ImportStatus, ResumeRecord, ResumeTarget } from './store.js'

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
      gender: 'female',
      disabilities: true,
      linkedinProfileUrl: 'https://www.linkedin.com/in/ana-example?trk=x',
      workExperience: [
        {
          role: 'Reading teacher',
          companyName: 'Example School',
          activitiesPerformed: 'Reading club. CPF 123.456.789-09, phone (11) 98765-4321.',
          startMonth: 2,
          startYear: 2023,
          endMonth: null,
          endYear: null,
        },
      ],
      academicQualification: [
        {
          formation: 'graduation',
          institution: 'Example University',
          course: 'Languages',
          status: 'complete',
          startYear: 2014,
          endYear: 2018,
        },
      ],
      languages: [{ language: 'english', level: 'intermediate' }],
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
  fields: string[]
  rateLimit: Map<string, number>
}

function select(source: unknown, paths: string[][]): unknown {
  if (Array.isArray(source)) return source.map((item) => select(item, paths))
  if (source === null || typeof source !== 'object') return source
  const picked: Record<string, unknown> = {}
  for (const key of new Set(paths.map((path) => path[0] as string))) {
    if (!(key in source)) continue
    const deeper = paths.filter((path) => path[0] === key && path.length > 1).map((path) => path.slice(1))
    const value = (source as Record<string, unknown>)[key]
    picked[key] = deeper.length ? select(value, deeper) : value
  }
  return picked
}

export function createFakeGupy(data: FakeGupyData, perPageServed = 2): FakeGupy {
  const calls: string[] = []
  const fields: string[] = []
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
    const asked = url.searchParams.get('fields') ?? ''
    fields.push(asked)
    const paths = asked.split(',').map((path) => path.split('.'))
    const start = (page - 1) * perPageServed
    return Response.json({
      totalResults: all.length,
      page,
      totalPages: Math.max(1, Math.ceil(all.length / perPageServed)),
      results: all.slice(start, start + perPageServed).map((item) => select(item, paths)),
    })
  }) as typeof fetch
  return { fetch: fakeFetch, calls, fields, rateLimit }
}

export class MemoryGupyStore implements GupyStore {
  jobs = new Map<number, JobRecord>()
  applications = new Map<number, ApplicationRecord>()
  resumes = new Map<number, ResumeRecord>()
  runs: ImportRun[] = []
  private seq = 0

  async begin(_startedBy: string | null): Promise<ImportRun | null> {
    if (!this.stale && this.runs.some((run) => run.status === 'running')) return null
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

  async missingResumes(targets: ResumeTarget[]) {
    return targets.filter((target) => {
      const known = this.resumes.get(target.candidateId)
      return !known || known.appliedAt < target.appliedAt
    })
  }

  async saveResumes(records: ResumeRecord[]) {
    for (const record of records) this.resumes.set(record.candidateId, record)
  }

  async purgeResumes(before: Date) {
    const old = [...this.resumes.values()].filter((record) => Date.parse(record.appliedAt) < before.getTime())
    for (const record of old) this.resumes.delete(record.candidateId)
    return old.length
  }

  stale = false

  async interrupted() {
    return this.stale && this.runs.at(-1)?.status === 'running'
  }

  async summary(): Promise<GupySummary> {
    const applications = [...this.applications.values()]
    const rejections = applications.filter((item) => item.status === 'reproved')
    const candidates = new Set(
      [...this.applications.values()].map((item) => item.candidateId ?? item.candidateEmail),
    )
    return {
      jobs: this.jobs.size,
      jobsWithText: [...this.jobs.values()].filter((job) => job.description).length,
      applications: this.applications.size,
      rejections: rejections.length,
      rejectionsWithReason: rejections.filter((item) => item.rejectionReason).length,
      candidates: candidates.size,
      resumes: {
        stored: [...this.resumes.values()].filter((record) => record.resume).length,
        blank: [...this.resumes.values()].filter((record) => !record.resume).length,
        outsideWindow: 0,
        pending: 0,
        manual: applications.filter((item) => item.manual).length,
      },
      lastImport: this.runs.at(-1) ?? null,
    }
  }

  async lastFinishedStartAt() {
    const last = this.runs.filter((run) => run.status === 'completed' || run.status === 'partial').at(-1)
    return last ? new Date(last.startedAt) : null
  }
}
