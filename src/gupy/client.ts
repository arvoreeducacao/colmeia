import type { z } from 'zod'
import {
  type GupyApplication,
  type GupyJob,
  type GupyPage,
  gupyApplicationSchema,
  gupyJobSchema,
  pageSchema,
} from './model.js'
import { type GupyResume, gupyResumeSchema } from './resume.js'

export const GUPY_API_URL = 'https://api.gupy.io/api/v1'
export const GUPY_PAGE_SIZE = 100
const REQUEST_TIMEOUT_MS = 60_000

const jobFields = [
  'id',
  'code',
  'name',
  'status',
  'type',
  'numVacancies',
  'departmentName',
  'roleName',
  'branchName',
  'workplaceType',
  'publicationType',
  'createdAt',
  'updatedAt',
  'publishedAt',
  'closedAt',
  'cancelAt',
  'lastFreezeDate',
  'description',
  'responsibilities',
  'prerequisites',
  'additionalInformation',
]

const personFields = ['id', 'name', 'lastName', 'email']

const applicationFields = [
  'id',
  'status',
  'createdAt',
  'updatedAt',
  'endedAt',
  'score',
  'currentStep.name',
  'disapprovalReason',
  'disapprovalReasonNotes',
  ...personFields.map((field) => `candidate.${field}`),
  ...personFields.map((field) => `manualCandidate.${field}`),
]

const resumeFields = [
  'id',
  'candidate.id',
  'candidate.linkedinProfileUrl',
  ...['role', 'companyName', 'activitiesPerformed', 'startMonth', 'startYear', 'endMonth', 'endYear'].map(
    (field) => `candidate.workExperience.${field}`,
  ),
  ...['formation', 'institution', 'course', 'status', 'startYear', 'endYear'].map(
    (field) => `candidate.academicQualification.${field}`,
  ),
  ...['language', 'level'].map((field) => `candidate.languages.${field}`),
]

export type GupyConfig = { token: string; baseUrl: string }

export function loadGupyConfig(env: NodeJS.ProcessEnv = process.env): GupyConfig | null {
  const token = env.GUPY_API_TOKEN?.trim()
  if (!token) return null
  return { token, baseUrl: GUPY_API_URL }
}

export class GupyError extends Error {
  constructor(
    readonly code: 'http' | 'rate_limited' | 'invalid_response' | 'unreachable',
    readonly status?: number,
  ) {
    super(status ? `gupy ${code} ${status}` : `gupy ${code}`)
  }
}

export type GupyClientOptions = {
  token: string
  baseUrl?: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  requestDelayMs?: number
  maxRetries?: number
  backoffMs?: number
}

export type GupyClient = {
  listJobs(page: number): Promise<GupyPage<GupyJob>>
  listApplications(jobId: number, page: number): Promise<GupyPage<GupyApplication>>
  listResumes(jobId: number, page: number): Promise<GupyPage<GupyResume>>
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function retryAfterMs(response: Response): number | null {
  const seconds = Number(response.headers.get('retry-after'))
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null
}

export function createGupyClient(options: GupyClientOptions): GupyClient {
  const baseUrl = options.baseUrl ?? GUPY_API_URL
  const doFetch = options.fetch ?? fetch
  const sleep = options.sleep ?? defaultSleep
  const requestDelayMs = options.requestDelayMs ?? 250
  const maxRetries = options.maxRetries ?? 6
  const backoffMs = options.backoffMs ?? 2000
  let lastRequestAt = 0

  async function get<T extends z.ZodType>(
    path: string,
    schema: T,
    page: number,
    fields: readonly string[],
  ): Promise<z.infer<T>> {
    const url = `${baseUrl}${path}?page=${page}&perPage=${GUPY_PAGE_SIZE}&fields=${fields.join(',')}`
    for (let attempt = 0; ; attempt++) {
      const wait = lastRequestAt + requestDelayMs - Date.now()
      if (wait > 0) await sleep(wait)
      lastRequestAt = Date.now()
      const response = await doFetch(url, {
        headers: { authorization: `Bearer ${options.token}`, accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch(() => null)
      if (!response) {
        if (attempt >= maxRetries) throw new GupyError('unreachable')
        await sleep(backoffMs * 2 ** attempt)
        continue
      }
      if (response.status === 429 || response.status >= 500) {
        if (attempt >= maxRetries)
          throw new GupyError(response.status === 429 ? 'rate_limited' : 'http', response.status)
        await sleep(retryAfterMs(response) ?? backoffMs * 2 ** attempt)
        continue
      }
      if (!response.ok) throw new GupyError('http', response.status)
      const parsed = schema.safeParse(await response.json().catch(() => undefined))
      if (!parsed.success) throw new GupyError('invalid_response')
      return parsed.data
    }
  }

  const applicationsPath = (jobId: number) => `/jobs/${encodeURIComponent(String(jobId))}/applications`

  return {
    listJobs: (page) => get('/jobs', pageSchema(gupyJobSchema), page, jobFields),
    listApplications: (jobId, page) =>
      get(applicationsPath(jobId), pageSchema(gupyApplicationSchema), page, applicationFields),
    listResumes: (jobId, page) =>
      get(applicationsPath(jobId), pageSchema(gupyResumeSchema), page, resumeFields),
  }
}
