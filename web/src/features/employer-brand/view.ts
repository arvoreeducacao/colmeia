import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { Brand, Mention, Review, Theme } from './api.js'
import { brandMessages as t } from './messages.js'

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })

export const dayOf = (instant: string): string => dayFormat.format(new Date(instant))

export function shortDate(day: string, now: Date): string {
  const text = formatCalendarDate(day)
  return day.slice(0, 4) === dayOf(now.toISOString()).slice(0, 4) ? text : `${text} de ${day.slice(0, 4)}`
}

export const ratingText = (rating: number): string => rating.toLocaleString('pt-BR')

export function reviewTitle(review: Review): string {
  return review.title
    ? `“${review.title}”`
    : plural(review.count, { zero: '', one: t.hero.untitled.one, other: t.hero.untitled.other })
}

export type RecentTab = 'all' | 'glassdoor' | 'linkedin' | 'web'

export type RecentItem = {
  id: string
  tab: Exclude<RecentTab, 'all'>
  day: string | null
  order: string
  source: string
  title: string
  excerpt: string | null
  url: string | null
  unread: boolean
}

export function reviewItem(review: Review): RecentItem {
  const source = review.kind === 'interview_review' ? t.recent.interview : t.recent.review
  return {
    id: review.id,
    tab: 'glassdoor',
    day: dayOf(review.receivedAt),
    order: review.receivedAt,
    source:
      review.rating === null
        ? source
        : interpolate(t.recent.rating, { source, rating: ratingText(review.rating) }),
    title: reviewTitle(review),
    excerpt: null,
    url: review.url,
    unread: review.readAt === null,
  }
}

export function mentionItem(mention: Mention): RecentItem {
  return {
    id: mention.id,
    tab: mention.source,
    day: mention.publishedOn,
    order: mention.publishedOn ?? '',
    source: mention.source === 'linkedin' ? t.recent.linkedin : mention.site,
    title: mention.title,
    excerpt: mention.excerpt,
    url: mention.url,
    unread: false,
  }
}

export function recentItems(brand: Brand): RecentItem[] {
  return [
    ...brand.reviews.map(reviewItem),
    ...brand.mentions.filter((mention) => !mention.dismissed).map(mentionItem),
  ].sort((a, b) => b.order.localeCompare(a.order))
}

export function evidenceOf(brand: Brand, theme: Theme): RecentItem[] {
  const ids = new Set([...theme.reviewIds, ...theme.mentionIds])
  return recentItems(brand).filter((item) => ids.has(item.id))
}

export const unreadReviews = (brand: Brand): Review[] =>
  brand.reviews.filter((review) => review.readAt === null)

export function searchLine(brand: Brand, now: Date): string {
  const { state, lastDoneAt } = brand.sources.search
  const text = t.side.searchState
  if (state !== 'off' && state !== 'running' && brand.terms.search.length === 0) return text.noTerms
  const date = lastDoneAt ? shortDate(dayOf(lastDoneAt), now) : null
  if (state === 'done') return interpolate(text.done, { date: date ?? '' })
  if (state === 'failed' && date) return interpolate(text.failedAfter, { date })
  return text[state]
}

export function glassdoorLine(brand: Brand, now: Date): string {
  const { state, lastReceivedAt } = brand.sources.glassdoor
  return interpolate(t.side.glassdoorState[state], {
    date: lastReceivedAt ? shortDate(dayOf(lastReceivedAt), now) : '',
  })
}

export function parseTerms(text: string): { terms: string[]; error: string | null } {
  const terms = [...new Set(text.split('\n').map((line) => line.trim()))].filter(Boolean)
  const short = terms.find((term) => term.length < 3)
  const long = terms.find((term) => term.length > 80)
  if (short) return { terms, error: interpolate(t.terms.tooShort, { term: short }) }
  if (long) return { terms, error: interpolate(t.terms.tooLong, { term: `${long.slice(0, 30)}…` }) }
  return { terms, error: terms.length > 12 ? t.terms.tooMany : null }
}
