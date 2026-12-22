import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

const nullableText = z.string().nullable()

const jobSchema = z.object({
  id: z.number(),
  name: z.string(),
  area: nullableText,
  type: nullableText,
  status: nullableText,
  startedAt: nullableText,
  closedAt: nullableText,
  applications: z.number(),
  hired: z.number(),
  topReason: nullableText,
})
export type HistoryJob = z.infer<typeof jobSchema>

const jobsSchema = z.object({ jobs: z.array(jobSchema) })

const jobDetailSchema = jobSchema.extend({
  text: z.object({
    description: nullableText,
    responsibilities: nullableText,
    prerequisites: nullableText,
    additionalInformation: nullableText,
  }),
  reasons: z.array(z.object({ reason: nullableText, count: z.number() })),
  steps: z.array(z.object({ step: z.string(), count: z.number() })),
})
export type HistoryJobDetail = z.infer<typeof jobDetailSchema>

const personSchema = z.object({
  applicationId: z.number(),
  name: nullableText,
  email: nullableText,
  jobId: z.number(),
  jobName: z.string(),
  step: nullableText,
  status: nullableText,
  reason: nullableText,
  appliedAt: nullableText,
  hasResume: z.boolean(),
})
export type HistoryPerson = z.infer<typeof personSchema>

const peopleSchema = z.object({
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  people: z.array(personSchema),
})
export type HistoryPeople = z.infer<typeof peopleSchema>

const resumeSchema = z.object({
  linkedinUrl: nullableText,
  experience: z.array(
    z.object({
      role: nullableText,
      company: nullableText,
      activities: nullableText,
      start: nullableText,
      end: nullableText,
    }),
  ),
  education: z.array(
    z.object({
      course: nullableText,
      institution: nullableText,
      level: nullableText,
      status: nullableText,
      startYear: z.number().nullable(),
      endYear: z.number().nullable(),
    }),
  ),
  languages: z.array(z.object({ language: z.string(), level: nullableText })),
})
export type Resume = z.infer<typeof resumeSchema>

const fileSchema = z.object({
  name: nullableText,
  email: nullableText,
  resume: resumeSchema.nullable(),
  missing: z.enum(['outside_window', 'blank', 'manual', 'pending']).nullable(),
  applications: z.array(
    z.object({
      applicationId: z.number(),
      jobId: z.number(),
      jobName: z.string(),
      step: nullableText,
      status: nullableText,
      reason: nullableText,
      appliedAt: nullableText,
      notes: nullableText,
    }),
  ),
})
export type HistoryFile = z.infer<typeof fileSchema>

export const resultFilters = ['hired', 'reproved', 'give_up', 'in_process'] as const
export type ResultFilter = (typeof resultFilters)[number]

const dev = import.meta.env.DEV
const example = <T>(pick: (module: typeof import('./example.js')) => T) =>
  dev ? async () => pick(await import('./example.js')) : undefined

const searchOf = (values: Record<string, string | number | null>) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, String(value))
  return params.toString()
}

export const loadJobs = (signal: AbortSignal): Promise<HistoryJob[]> =>
  fetchJsonOr('/api/gupy/jobs', jobsSchema, {
    signal,
    fallback: example((module) => ({ jobs: module.exampleJobs })),
  }).then((body) => body.jobs)

export const loadJob =
  (jobId: string) =>
  (signal: AbortSignal): Promise<HistoryJobDetail> =>
    fetchJsonOr(`/api/gupy/jobs/${encodeURIComponent(jobId)}`, z.object({ job: jobDetailSchema }), {
      signal,
      fallback: example((module) => ({ job: module.exampleJob })),
    }).then((body) => body.job)

export const loadJobPeople =
  (jobId: string, query: string, result: ResultFilter | null, page: number) =>
  (signal: AbortSignal): Promise<HistoryPeople> =>
    fetchJsonOr(
      `/api/gupy/jobs/${encodeURIComponent(jobId)}/people?${searchOf({ q: query, result, page })}`,
      peopleSchema,
      { signal, fallback: example((module) => module.examplePeople(query, result)) },
    )

export const loadPeople =
  (query: string, page: number) =>
  (signal: AbortSignal): Promise<HistoryPeople> =>
    fetchJsonOr(`/api/gupy/people?${searchOf({ q: query, page })}`, peopleSchema, {
      signal,
      fallback: example((module) => module.examplePeople(query, null)),
    })

export const loadFile =
  (applicationId: string) =>
  (signal: AbortSignal): Promise<HistoryFile> =>
    fetchJsonOr(
      `/api/gupy/applications/${encodeURIComponent(applicationId)}/file`,
      z.object({ file: fileSchema }),
      {
        signal,
        fallback: example((module) => ({ file: module.exampleFile(Number(applicationId)) })),
      },
    ).then((body) => body.file)
