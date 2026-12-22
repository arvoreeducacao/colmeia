import { z } from 'zod'
import { withoutPersonalNumbers } from './text.js'

const optionalText = z.string().nullish()
const optionalNumber = z.union([z.number(), z.string()]).nullish()

export const gupyResumeSchema = z.object({
  id: z.number().int(),
  candidate: z
    .object({
      id: z.number().int().nullish(),
      linkedinProfileUrl: optionalText,
      workExperience: z
        .array(
          z.object({
            role: optionalText,
            companyName: optionalText,
            activitiesPerformed: optionalText,
            startMonth: optionalNumber,
            startYear: optionalNumber,
            endMonth: optionalNumber,
            endYear: optionalNumber,
          }),
        )
        .nullish(),
      academicQualification: z
        .array(
          z.object({
            formation: optionalText,
            institution: optionalText,
            course: optionalText,
            status: optionalText,
            startYear: optionalNumber,
            endYear: optionalNumber,
          }),
        )
        .nullish(),
      languages: z.array(z.object({ language: optionalText, level: optionalText })).nullish(),
    })
    .nullish(),
})

export type GupyResume = z.infer<typeof gupyResumeSchema>

const nullableText = z.string().nullable()

export const resumeSchema = z.object({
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
      startYear: z.number().int().nullable(),
      endYear: z.number().int().nullable(),
    }),
  ),
  languages: z.array(z.object({ language: z.string(), level: nullableText })),
})

export type Resume = z.infer<typeof resumeSchema>

const ACTIVITIES_LIMIT = 6000

const clean = (value: string | null | undefined) => {
  const trimmed = value?.trim()
  return trimmed ? withoutPersonalNumbers(trimmed) : null
}

const yearOf = (value: number | string | null | undefined) => {
  const year = Number(value)
  return Number.isInteger(year) && year >= 1940 && year <= 2100 ? year : null
}

function monthOf(year: number | string | null | undefined, month: number | string | null | undefined) {
  const fullYear = yearOf(year)
  if (fullYear === null) return null
  const number = Number(month)
  return Number.isInteger(number) && number >= 1 && number <= 12
    ? `${fullYear}-${String(number).padStart(2, '0')}`
    : String(fullYear)
}

export function linkedinUrlOf(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text) return null
  const address = /^https?:\/\//i.test(text) ? text : `https://${text}`
  if (!URL.canParse(address)) return null
  const parsed = new URL(address)
  if (!/(^|\.)linkedin\.com$/i.test(parsed.hostname)) return null
  return `https://${parsed.hostname.toLowerCase()}${parsed.pathname}`
}

const newestFirst = (a: Resume['experience'][number], b: Resume['experience'][number]) =>
  (b.end ?? '9999').localeCompare(a.end ?? '9999') || (b.start ?? '').localeCompare(a.start ?? '')

export function toResume(candidate: GupyResume['candidate']): Resume | null {
  if (!candidate) return null
  const experience = (candidate.workExperience ?? [])
    .map((job) => ({
      role: clean(job.role),
      company: clean(job.companyName),
      activities: clean(job.activitiesPerformed)?.slice(0, ACTIVITIES_LIMIT) ?? null,
      start: monthOf(job.startYear, job.startMonth),
      end: monthOf(job.endYear, job.endMonth),
    }))
    .filter((job) => job.role || job.company || job.activities)
    .sort(newestFirst)
  const education = (candidate.academicQualification ?? [])
    .map((entry) => ({
      course: clean(entry.course),
      institution: clean(entry.institution),
      level: clean(entry.formation),
      status: clean(entry.status),
      startYear: yearOf(entry.startYear),
      endYear: yearOf(entry.endYear),
    }))
    .filter((entry) => entry.course || entry.institution || entry.level)
    .sort((a, b) => (b.endYear ?? 9999) - (a.endYear ?? 9999))
  const languages = (candidate.languages ?? []).flatMap((entry) => {
    const language = clean(entry.language)
    return language ? [{ language, level: clean(entry.level) }] : []
  })
  const linkedinUrl = linkedinUrlOf(candidate.linkedinProfileUrl)
  if (!experience.length && !education.length && !languages.length && !linkedinUrl) return null
  return { linkedinUrl, experience, education, languages }
}

const WINDOW_YEARS = 2

export function resumeWindowStart(now: Date): Date {
  const start = new Date(now)
  start.setUTCFullYear(start.getUTCFullYear() - WINDOW_YEARS)
  return start
}
