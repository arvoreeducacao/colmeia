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

export type CareersClient = {
  getPage(): Promise<CareersPage>
  getOpening(slug: string): Promise<PublicOpening>
}

export const careersApiPath = '/public/careers'

export function createHttpCareersClient(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  basePath = careersApiPath,
): CareersClient {
  return {
    getPage: () => fetchJson(basePath, careersPageSchema, {}, fetcher),
    getOpening: (slug) =>
      fetchJson(`${basePath}/openings/${encodeURIComponent(slug)}`, publicOpeningSchema, {}, fetcher),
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

export function createExampleCareersClient(origin = 'https://careers.example.com'): CareersClient {
  return {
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
