import { type OpeningCard, type PublishedOpening, publishedOpeningSchema } from './types.js'

export type PublishedOpeningsSource = {
  listPublished(): Promise<PublishedOpening[]>
  getPublished(slug: string): Promise<PublishedOpening | undefined>
}

export function createInMemoryOpenings(openings: readonly PublishedOpening[]): PublishedOpeningsSource {
  const parsed = openings.map((opening) => publishedOpeningSchema.parse(opening))
  const slugs = new Set(parsed.map((opening) => opening.slug))
  if (slugs.size !== parsed.length) throw new Error('duplicate opening slug')
  return {
    async listPublished() {
      return [...parsed]
    },
    async getPublished(slug) {
      return parsed.find((opening) => opening.slug === slug)
    },
  }
}

export function toCard(opening: PublishedOpening): OpeningCard {
  const { slug, title, team, teamSize, workplace, pay } = opening
  return { slug, title, team, teamSize, workplace, pay }
}

export function sortForPage(openings: readonly PublishedOpening[]): PublishedOpening[] {
  return [...openings].sort(
    (a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.title.localeCompare(b.title, 'pt-BR'),
  )
}

export function jobPostingJsonLd(
  opening: PublishedOpening,
  companyName: string,
  pageUrl: string,
): Record<string, unknown> {
  const employmentType: Record<NonNullable<PublishedOpening['contract']>, string> = {
    clt: 'FULL_TIME',
    pj: 'CONTRACTOR',
    internship: 'INTERN',
    temporary: 'TEMPORARY',
  }
  const posting: Record<string, unknown> = {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    title: opening.title,
    description: [opening.summary, ...opening.responsibilities, ...opening.requirements].join('\n'),
    datePosted: opening.publishedAt.slice(0, 10),
    hiringOrganization: { '@type': 'Organization', name: companyName },
    url: pageUrl,
  }
  if (opening.contract) posting.employmentType = employmentType[opening.contract]
  if (opening.workplace.mode === 'remote') posting.jobLocationType = 'TELECOMMUTE'
  if (opening.workplace.city) {
    posting.jobLocation = {
      '@type': 'Place',
      address: { '@type': 'PostalAddress', addressLocality: opening.workplace.city, addressCountry: 'BR' },
    }
  }
  if (opening.workplace.mode === 'remote' && !opening.workplace.city) {
    posting.applicantLocationRequirements = { '@type': 'Country', name: 'BR' }
  }
  if (opening.pay) {
    posting.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: opening.pay.currency,
      value: {
        '@type': 'QuantitativeValue',
        unitText: 'MONTH',
        ...(opening.pay.max === null
          ? { value: opening.pay.min }
          : { minValue: opening.pay.min, maxValue: opening.pay.max }),
      },
    }
  }
  return posting
}
