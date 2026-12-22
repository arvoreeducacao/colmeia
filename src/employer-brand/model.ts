import { z } from 'zod'

export const MIN_THEME_EVIDENCE = 3
export const MAX_TERMS = 12

export const termSchema = z.string().trim().min(3).max(80)
const termsList = z
  .array(termSchema)
  .max(MAX_TERMS)
  .transform((terms) => {
    const seen = new Set<string>()
    return terms.filter((term) => {
      const key = term.toLocaleLowerCase('pt-BR')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  })

export const termsSchema = z.object({ search: termsList, ignore: termsList })
export type Terms = z.infer<typeof termsSchema>

export const reviewSchema = z.object({
  id: z.string(),
  source: z.enum(['glassdoor']),
  kind: z.enum(['employee_review', 'interview_review']),
  count: z.number().int(),
  rating: z.number().nullable(),
  title: z.string().nullable(),
  url: z.string().nullable(),
  receivedAt: z.string(),
  readAt: z.string().nullable(),
})
export type Review = z.infer<typeof reviewSchema>

export const mentionSchema = z.object({
  id: z.string(),
  source: z.enum(['linkedin', 'web']),
  site: z.string(),
  url: z.string(),
  title: z.string(),
  excerpt: z.string(),
  publishedOn: z.string().nullable(),
  foundAt: z.string(),
  dismissed: z.boolean(),
})
export type Mention = z.infer<typeof mentionSchema>

export const toneSchema = z.enum(['praise', 'complaint'])
export type Tone = z.infer<typeof toneSchema>

export const themeSchema = z.object({
  id: z.string(),
  tone: toneSchema,
  title: z.string(),
  reviewIds: z.array(z.string()),
  mentionIds: z.array(z.string()),
  dismissed: z.boolean(),
})
export type Theme = z.infer<typeof themeSchema>

export const searchStatusSchema = z.object({
  state: z.enum(['off', 'never', 'running', 'done', 'failed']),
  lastDoneAt: z.string().nullable(),
})

export const brandSchema = z.object({
  reviews: z.array(reviewSchema),
  mentions: z.array(mentionSchema),
  themes: z.array(themeSchema),
  terms: termsSchema,
  sources: z.object({
    glassdoor: z.object({
      state: z.enum(['off', 'waiting', 'on']),
      lastReceivedAt: z.string().nullable(),
    }),
    search: searchStatusSchema,
  }),
  slack: z.boolean(),
})
export type Brand = z.infer<typeof brandSchema>

export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function ignored(text: string, ignore: readonly string[]): boolean {
  const folded = fold(text)
  return ignore.some((term) => folded.includes(fold(term)))
}

export const NEWS_DAYS = 30

export function isNews(
  mention: Pick<Mention, 'publishedOn' | 'foundAt'>,
  firstSearchAt: string | null,
  now: Date,
): boolean {
  if (mention.publishedOn)
    return Date.parse(mention.publishedOn) >= now.getTime() - NEWS_DAYS * 24 * 60 * 60 * 1000
  return firstSearchAt !== null && Date.parse(mention.foundAt) > Date.parse(firstSearchAt)
}

const trackingParameter = /^(utm_\w+|trk|trackingid|refid|lipi|rcm|fbclid|gclid)$/i

export function canonicalUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    url.protocol = 'https:'
    url.hash = ''
    for (const name of [...url.searchParams.keys()])
      if (trackingParameter.test(name)) url.searchParams.delete(name)
    if (isLinkedin(url.hostname)) url.hostname = 'www.linkedin.com'
    url.pathname = url.pathname.replace(/\/+$/, '') || '/'
    return url.href
  } catch {
    return null
  }
}

function isLinkedin(host: string): boolean {
  return host === 'linkedin.com' || host.endsWith('.linkedin.com')
}

export function siteOf(url: string): { source: Mention['source']; site: string } {
  const host = new URL(url).hostname.replace(/^www\./, '')
  return isLinkedin(host) ? { source: 'linkedin', site: 'linkedin.com' } : { source: 'web', site: host }
}

const activityId = /(?:activity|ugcPost|share)[-:](\d{19})(?!\d)/i
const LINKEDIN_START = Date.UTC(2010, 0, 1)

const dayOf = (time: number, now: Date): string | null =>
  Number.isFinite(time) && time >= LINKEDIN_START && time <= now.getTime() + 86_400_000
    ? new Date(time).toISOString().slice(0, 10)
    : null

export function publishedOn(url: string, age: string | null, now: Date): string | null {
  const id = decodeURIComponent(url).match(activityId)?.[1]
  if (id && siteOf(url).source === 'linkedin') return dayOf(Number(BigInt(id) >> 22n), now)
  return age && /\d{4}/.test(age) ? dayOf(Date.parse(`${age} UTC`) || Date.parse(age), now) : null
}
