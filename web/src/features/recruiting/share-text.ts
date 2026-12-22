import { interpolate } from '../../i18n/format.js'
import { type ShareChannel, sharePagePath } from '../careers/application-source.js'
import type { OpeningTextDetail } from './api/schemas.js'
import { formatPay } from './format.js'
import { messages } from './messages.js'
import { workplaceOf } from './opening-request.js'

type Draft = NonNullable<OpeningTextDetail['draft']>

export type ShareText = {
  title: string
  summary: string
  lists: { heading: string; items: string[] }[]
  facts: string
  apply: string
  link: string
  plain: string
}

const text = messages.share
const headings = messages.openingText.lists

export function shareText(channel: ShareChannel, draft: Draft, slug: string, origin: string): ShareText {
  const link = `${origin}${sharePagePath(slug, channel)}`
  const short = channel === 'whatsapp' || channel === 'instagram'
  const lists = short
    ? []
    : (['responsibilities', 'requirements'] as const)
        .map((list) => ({ heading: headings[list].heading, items: draft[list] }))
        .filter((list) => list.items.length > 0)
  const facts = [
    workplaceOf(draft.workplace),
    draft.contract ? messages.openingRequest.contract[draft.contract] : null,
    draft.pay ? formatPay(draft.pay) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const apply = channel === 'instagram' ? text.applyInBio : interpolate(text.apply, { link })
  const plain = [
    channel === 'whatsapp' ? `*${draft.title}*` : draft.title,
    draft.summary,
    ...lists.map((list) => [list.heading, ...list.items.map((item) => `• ${item}`)].join('\n')),
    facts,
    apply,
  ]
    .filter(Boolean)
    .join('\n\n')
  return { title: draft.title, summary: draft.summary, lists, facts, apply, link, plain }
}

export function channelUrl(channel: ShareChannel, plain: string): string | null {
  if (channel === 'linkedin') return 'https://www.linkedin.com/talent/post-a-job'
  if (channel === 'indeed') return 'https://employers.indeed.com/'
  if (channel === 'instagram') return 'https://www.instagram.com/'
  if (channel === 'whatsapp') return `https://wa.me/?text=${encodeURIComponent(plain)}`
  return null
}
