import { z } from 'zod'
import { foldText, htmlToText, withoutPersonalNumbers } from './text.js'

const optionalText = z.string().nullish()
const optionalDate = z.string().nullish()

export const gupyJobSchema = z.object({
  id: z.number().int(),
  code: optionalText,
  name: z.string(),
  status: optionalText,
  type: optionalText,
  numVacancies: z.number().int().nullish(),
  departmentName: optionalText,
  roleName: optionalText,
  branchName: optionalText,
  workplaceType: optionalText,
  publicationType: optionalText,
  createdAt: optionalDate,
  updatedAt: optionalDate,
  publishedAt: optionalDate,
  closedAt: optionalDate,
  cancelAt: optionalDate,
  lastFreezeDate: optionalDate,
  description: optionalText,
  responsibilities: optionalText,
  prerequisites: optionalText,
  additionalInformation: optionalText,
})

const personSchema = z.object({
  id: z.number().int().nullish(),
  name: optionalText,
  lastName: optionalText,
  email: optionalText,
})

export const gupyApplicationSchema = z.object({
  id: z.number().int(),
  candidate: personSchema.nullish(),
  manualCandidate: personSchema.nullish(),
  currentStep: z.object({ name: optionalText }).nullish(),
  status: optionalText,
  score: z.number().nullish(),
  disapprovalReason: optionalText,
  disapprovalReasonNotes: optionalText,
  createdAt: optionalDate,
  updatedAt: optionalDate,
  endedAt: optionalDate,
})

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    totalResults: z.number().int().nullish(),
    page: z.number().int(),
    totalPages: z.number().int(),
    results: z.array(item),
  })

export type GupyJob = z.infer<typeof gupyJobSchema>
export type GupyApplication = z.infer<typeof gupyApplicationSchema>
export type GupyPage<T> = { page: number; totalPages: number; results: T[] }

export type JobRecord = {
  id: number
  code: string | null
  name: string
  status: string | null
  type: string | null
  numVacancies: number | null
  departmentName: string | null
  roleName: string | null
  branchName: string | null
  workplaceType: string | null
  publicationType: string | null
  createdAt: string | null
  updatedAt: string | null
  publishedAt: string | null
  closedAt: string | null
  lastFrozenAt: string | null
  description: string | null
  responsibilities: string | null
  prerequisites: string | null
  additionalInformation: string | null
}

export type ApplicationRecord = {
  id: number
  jobId: number
  candidateId: number | null
  manual: boolean
  candidateName: string | null
  candidateEmail: string | null
  currentStep: string | null
  status: string | null
  score: number | null
  rejectionReason: string | null
  rejectionNotes: string | null
  searchText: string | null
  createdAt: string | null
  updatedAt: string | null
  endedAt: string | null
}

const clean = (value: string | null | undefined) => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

const validDate = (value: string | null | undefined) => {
  const text = clean(value)
  return text && !Number.isNaN(Date.parse(text)) ? text : null
}

export function toJobRecord(job: GupyJob): JobRecord {
  return {
    id: job.id,
    code: clean(job.code),
    name: job.name,
    status: clean(job.status),
    type: clean(job.type),
    numVacancies: job.numVacancies ?? null,
    departmentName: clean(job.departmentName),
    roleName: clean(job.roleName),
    branchName: clean(job.branchName),
    workplaceType: clean(job.workplaceType),
    publicationType: clean(job.publicationType),
    createdAt: validDate(job.createdAt),
    updatedAt: validDate(job.updatedAt),
    publishedAt: validDate(job.publishedAt),
    closedAt: validDate(job.closedAt) ?? validDate(job.cancelAt),
    lastFrozenAt: validDate(job.lastFreezeDate),
    description: htmlToText(job.description),
    responsibilities: htmlToText(job.responsibilities),
    prerequisites: htmlToText(job.prerequisites),
    additionalInformation: htmlToText(job.additionalInformation),
  }
}

export function toApplicationRecord(jobId: number, application: GupyApplication): ApplicationRecord {
  const person = application.candidate ?? application.manualCandidate ?? null
  const name = [clean(person?.name), clean(person?.lastName)].filter(Boolean).join(' ')
  const email = clean(person?.email)?.toLowerCase() ?? null
  const notes = clean(application.disapprovalReasonNotes)
  return {
    id: application.id,
    jobId,
    candidateId: person?.id ?? null,
    manual: !application.candidate,
    candidateName: name || null,
    candidateEmail: email,
    currentStep: clean(application.currentStep?.name),
    status: clean(application.status),
    score: application.score ?? null,
    rejectionReason: clean(application.disapprovalReason),
    rejectionNotes: notes ? withoutPersonalNumbers(notes) : null,
    searchText: foldText([name, email].filter(Boolean).join(' ')) || null,
    createdAt: validDate(application.createdAt),
    updatedAt: validDate(application.updatedAt),
    endedAt: validDate(application.endedAt),
  }
}
