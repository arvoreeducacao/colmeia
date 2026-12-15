import type { EmployerReviewAlert, InboundEmail } from './types.js'

const glassdoorDomains = [
  'glassdoor.com',
  'glassdoor.com.br',
  'glassdoor.com.ar',
  'glassdoor.com.mx',
  'glassdoor.com.au',
  'glassdoor.com.hk',
  'glassdoor.co.uk',
  'glassdoor.co.in',
  'glassdoor.co.nz',
  'glassdoor.ca',
  'glassdoor.de',
  'glassdoor.fr',
  'glassdoor.es',
  'glassdoor.it',
  'glassdoor.nl',
  'glassdoor.be',
  'glassdoor.ch',
  'glassdoor.at',
  'glassdoor.ie',
  'glassdoor.sg',
]
const urlPattern = /https:\/\/[^\s"'<>)\]]+/gi
const reviewIdPattern = /RVW(\d+)/g
const hasReviewId = /RVW\d+/
const numericRating =
  /(?:^|[^\d,.])([1-5](?:[.,]\d)?)\s*(?:\/\s*5|out of 5|de 5|stars?|estrelas?)(?![\p{L}\d])/iu
const starRating = /(★{1,5})(☆{0,4})/
const quotedTitle = /[“"]([^”"\n]{3,200})[”"]/
const interviewWords = /\b(interview|entrevistas?)\b/i
const reviewWords = /\b(reviews?|avalia(ç|c)(ão|ões|ao|oes))\b/i

export function senderDomain(from: string): string | null {
  const address = from.match(/<([^>]+)>/)?.[1] ?? from
  const domain = address.trim().split('@')[1]
  return domain ? domain.toLowerCase() : null
}

export function isGlassdoorHost(host: string): boolean {
  const lower = host.toLowerCase()
  return glassdoorDomains.some((domain) => lower === domain || lower.endsWith(`.${domain}`))
}

function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
}

function hrefs(html: string): string[] {
  return [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((match) =>
    (match[1] ?? '').replace(/&amp;/g, '&'),
  )
}

function glassdoorUrls(candidates: readonly string[]): URL[] {
  const urls: URL[] = []
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate)
      if (url.protocol === 'https:' && isGlassdoorHost(url.hostname)) urls.push(url)
    } catch {}
  }
  return urls
}

function parseRating(body: string): number | null {
  const stars = body.match(starRating)
  if (stars?.[1] && stars[1].length + (stars[2]?.length ?? 0) === 5) return stars[1].length
  const number = body.match(numericRating)?.[1]
  if (!number) return null
  const rating = Number(number.replace(',', '.'))
  return rating >= 1 && rating <= 5 ? rating : null
}

export function parseGlassdoorAlert(email: InboundEmail): EmployerReviewAlert | null {
  if (email.senderVerified === false) return null
  const domain = senderDomain(email.from)
  if (!domain || !isGlassdoorHost(domain)) return null

  const body = [email.text, email.html ? stripHtml(email.html) : ''].join('\n')
  const subjectAndBody = `${email.subject}\n${body}`
  if (!reviewWords.test(subjectAndBody)) return null

  const urls = glassdoorUrls([
    ...(email.text.match(urlPattern) ?? []),
    ...(email.html ? hrefs(email.html) : []),
  ])
  const reviewIds = [
    ...new Set(urls.flatMap((url) => [...url.href.matchAll(reviewIdPattern)].map((match) => match[1] ?? ''))),
  ].filter(Boolean)
  const reviewUrl =
    urls.find((url) => hasReviewId.test(url.href)) ??
    urls.find((url) => /review|avalia/i.test(url.pathname)) ??
    null

  const count = Math.max(1, reviewIds.length)
  return {
    key: reviewIds.length > 0 ? `glassdoor:${[...reviewIds].sort().join(',')}` : `email:${email.messageId}`,
    source: 'glassdoor',
    kind: interviewWords.test(email.subject) ? 'interview_review' : 'employee_review',
    count,
    rating: count === 1 ? parseRating(body) : null,
    title: count === 1 ? (body.match(quotedTitle)?.[1]?.trim() ?? null) : null,
    url: reviewUrl ? reviewUrl.href : null,
    receivedAt: email.receivedAt,
  }
}
