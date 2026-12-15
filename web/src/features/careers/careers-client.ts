import { z } from 'zod'
import { exampleContent, exampleOpenings } from '../../../../src/careers/fixtures.js'
import { jobPostingJsonLd, sortForPage, toCard } from '../../../../src/careers/openings.js'
import { type CareersPage, careersPageSchema, publishedOpeningSchema } from '../../../../src/careers/types.js'
import { ApiError, fetchJson } from '../../api/fetch-json.js'

export const publicOpeningSchema = z.object({
  opening: publishedOpeningSchema,
  companyName: z.string().min(1),
  structuredData: z.record(z.string(), z.unknown()),
})
export type PublicOpening = z.infer<typeof publicOpeningSchema>

export const openingAssessmentSchema = z.object({
  title: z.string().min(1),
  case: z.string().min(1),
  maxChars: z.number().int().positive(),
  timeLimitMinutes: z.number().int().positive(),
})
export type OpeningAssessment = z.infer<typeof openingAssessmentSchema>

export type ApplicationInput = {
  name: string
  email: string
  phone: string | null
  city: string | null
  resumeText: string
  assessmentAnswer: string
}

export type CareersClient = {
  getPage(): Promise<CareersPage>
  getOpening(slug: string): Promise<PublicOpening>
  getAssessment(slug: string): Promise<OpeningAssessment>
  apply(slug: string, input: ApplicationInput): Promise<void>
}

export const careersApiPath = '/public/careers'
export const applicationsApiPath = '/public/recruiting'
export const applicationSource = 'careers_page'

export function createHttpCareersClient(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  basePath = careersApiPath,
  applyPath = applicationsApiPath,
): CareersClient {
  const opening = (slug: string) => `/openings/${encodeURIComponent(slug)}`
  return {
    getPage: () => fetchJson(basePath, careersPageSchema, {}, fetcher),
    getOpening: (slug) => fetchJson(`${basePath}${opening(slug)}`, publicOpeningSchema, {}, fetcher),
    getAssessment: (slug) =>
      fetchJson(`${applyPath}${opening(slug)}/assessment`, openingAssessmentSchema, {}, fetcher),
    async apply(slug, input) {
      const path = `${applyPath}${opening(slug)}/applications`
      const response = await fetcher(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ ...input, source: applicationSource }),
      })
      if (!response.ok) throw new ApiError(response.status, path)
    },
  }
}

export function examplePage(): CareersPage {
  return structuredClone({ content: exampleContent, openings: sortForPage(exampleOpenings).map(toCard) })
}

export function exampleOpening(slug: string, origin = 'https://careers.example.com'): PublicOpening | null {
  const opening = exampleOpenings.find((candidate) => candidate.slug === slug)
  if (!opening) return null
  return structuredClone({
    opening,
    companyName: exampleContent.companyName,
    structuredData: jobPostingJsonLd(opening, exampleContent.companyName, `${origin}/careers/${slug}`),
  })
}

const exampleCases = {
  sales:
    'Uma escola pediu uma proposta há 10 dias e parou de responder. A diretora disse que o orçamento do ano que vem ainda está fechado.\n\nSua tarefa: escreva a mensagem de WhatsApp que você mandaria hoje para ela.',
  other:
    'Conte um trabalho seu de que você se orgulha.\n\nSua tarefa: diga qual era o problema, o que você fez e o que mudou depois.',
}

export function exampleAssessment(slug: string): OpeningAssessment | null {
  const opening = exampleOpenings.find((candidate) => candidate.slug === slug)
  if (!opening) return null
  const sales = /sdr|closer/i.test(opening.title)
  return {
    title: opening.title,
    case: sales ? exampleCases.sales : exampleCases.other,
    maxChars: 600,
    timeLimitMinutes: 20,
  }
}

export type ExampleCareersClient = CareersClient & {
  applications: { slug: string; input: ApplicationInput }[]
}

export function createExampleCareersClient(origin = 'https://careers.example.com'): ExampleCareersClient {
  const applications: ExampleCareersClient['applications'] = []
  return {
    applications,
    async getAssessment(slug) {
      const found = exampleAssessment(slug)
      if (!found) throw new ApiError(404, `${applicationsApiPath}/openings/${slug}/assessment`)
      return found
    },
    async apply(slug, input) {
      if (!exampleAssessment(slug)) {
        throw new ApiError(404, `${applicationsApiPath}/openings/${slug}/applications`)
      }
      applications.push({ slug, input: structuredClone(input) })
    },
    async getPage() {
      return examplePage()
    },
    async getOpening(slug) {
      const found = exampleOpening(slug, origin)
      if (!found) throw new ApiError(404, `${careersApiPath}/openings/${slug}`)
      return found
    },
  }
}

export type CareersSource = { client: CareersClient; example: boolean }

export function careersSource(mode: string | undefined, dev: boolean): CareersSource {
  const resolved = mode ?? (dev ? 'example' : 'live')
  return resolved === 'example'
    ? { client: createExampleCareersClient(), example: true }
    : { client: createHttpCareersClient(), example: false }
}
