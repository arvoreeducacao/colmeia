import { z } from 'zod'
import type { Person } from '../core/types.js'

export const audiences = ['everyone', 'leaders'] as const
export const audienceSchema = z.enum(audiences)
export type Audience = z.infer<typeof audienceSchema>

export const QUESTION_WINDOW_DAYS = 60
export const REPEATED_ASKS = 3
export const MAX_SUGGESTIONS = 5
export const MIN_PEOPLE = 3

export const GAP = /\[[^\]]*a definir[^\]]*\]/gi

export function gapsOf(text: string): string[] {
  return text.match(new RegExp(GAP.source, 'gi')) ?? []
}

const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

export const policyInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  audience: audienceSchema,
  body: z.string().trim().min(1).max(40000),
})
export type PolicyInput = z.infer<typeof policyInputSchema>

export const draftInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  audience: audienceSchema.optional(),
  body: z.string().trim().min(1).max(40000),
})
export type DraftInput = z.infer<typeof draftInputSchema>

export const versionSchema = z.object({
  version: z.number().int().positive(),
  title: z.string(),
  audience: audienceSchema,
  body: z.string(),
  aiSections: z.array(z.string()),
  savedAt: z.string(),
  publishedAt: z.string().nullable(),
})
export type PolicyVersion = z.infer<typeof versionSchema>

export const policySchema = z.object({
  id: z.string(),
  slug: slugSchema,
  createdAt: z.string(),
  versions: z.array(versionSchema),
})
export type Policy = z.infer<typeof policySchema>

export const citationSchema = z.object({ policyId: z.string(), title: z.string(), section: z.string() })
export type Citation = z.infer<typeof citationSchema>

export const answerSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('no_policies') }),
  z.object({
    status: z.literal('answered'),
    text: z.string(),
    citations: z.array(citationSchema),
  }),
  z.object({ status: z.literal('unknown'), text: z.string() }),
])
export type Answer = z.infer<typeof answerSchema>

export const suggestionSchema = z.object({
  topic: z.string(),
  kind: z.enum(['unanswered', 'repeated']),
  asks: z.number().int(),
  people: z.number().int(),
  examples: z.array(z.string()),
  lastAskedAt: z.string(),
})
export type Suggestion = z.infer<typeof suggestionSchema>

export const noticeStatuses = ['proposed', 'sent', 'dismissed'] as const
export const noticeSchema = z.object({
  id: z.string(),
  policyId: z.string(),
  title: z.string(),
  version: z.number().int(),
  audience: audienceSchema,
  message: z.string(),
  edited: z.boolean(),
  recipients: z.number().int(),
  status: z.enum(noticeStatuses),
  sent: z.number().int(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
})
export type Notice = z.infer<typeof noticeSchema>

export const policySummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  audience: audienceSchema,
  published: z.number().int().nullable(),
  draft: z.number().int().nullable(),
  publishedAt: z.string().nullable(),
  aiDraft: z.boolean(),
})
export type PolicySummary = z.infer<typeof policySummarySchema>

export const boardSchema = z.object({
  policies: z.array(policySummarySchema),
  suggestions: z.array(suggestionSchema),
  notices: z.array(noticeSchema),
})
export type Board = z.infer<typeof boardSchema>

export const readablePolicySchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  audience: audienceSchema,
  version: z.number().int(),
  publishedAt: z.string(),
  body: z.string(),
})
export type ReadablePolicy = z.infer<typeof readablePolicySchema>

export type Section = { heading: string; text: string }

const INTRO = 'Introdução'

export function sectionsOf(body: string): Section[] {
  const sections: Section[] = []
  let heading = INTRO
  let lines: string[] = []
  const flush = () => {
    const text = lines.join('\n').trim()
    if (text) sections.push({ heading, text })
  }
  for (const line of body.split('\n')) {
    const match = /^#{1,3}\s+(.+?)\s*#*$/.exec(line)
    if (match?.[1]) {
      flush()
      heading = match[1].trim()
      lines = []
    } else lines.push(line)
  }
  flush()
  return sections
}

export function headingsOf(body: string): string[] {
  return sectionsOf(body).map((section) => section.heading)
}

export function slugify(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
  return slug || 'politica'
}

export function normalizeTopic(topic: string): string {
  return topic
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export const publishedVersion = (policy: Policy): PolicyVersion | undefined =>
  [...policy.versions]
    .filter((version) => version.publishedAt !== null)
    .sort((a, b) => b.version - a.version)[0]

export const draftVersion = (policy: Policy): PolicyVersion | undefined => {
  const latest = [...policy.versions].sort((a, b) => b.version - a.version)[0]
  return latest && latest.publishedAt === null ? latest : undefined
}

export function summarize(policy: Policy): PolicySummary {
  const published = publishedVersion(policy)
  const draft = draftVersion(policy)
  const shown = draft ?? published
  return {
    id: policy.id,
    slug: policy.slug,
    title: shown?.title ?? policy.slug,
    audience: shown?.audience ?? 'everyone',
    published: published?.version ?? null,
    draft: draft?.version ?? null,
    publishedAt: published?.publishedAt ?? null,
    aiDraft: (draft?.aiSections.length ?? 0) > 0,
  }
}

export function canRead(audience: Audience, reader: { leads: boolean; manages: boolean }): boolean {
  return audience === 'everyone' || reader.leads || reader.manages
}

export function readable(policies: readonly Policy[], reader: { leads: boolean; manages: boolean }) {
  return policies.flatMap((policy): ReadablePolicy[] => {
    const version = publishedVersion(policy)
    if (!version?.publishedAt || !canRead(version.audience, reader)) return []
    return [
      {
        id: policy.id,
        slug: policy.slug,
        title: version.title,
        audience: version.audience,
        version: version.version,
        publishedAt: version.publishedAt,
        body: version.body,
      },
    ]
  })
}

export function employed(person: Person, today: string): boolean {
  if (person.status === 'candidate_hired' || person.status === 'offboarded') return false
  if (!person.startDate || person.startDate > today) return false
  return !(person.endDate && person.endDate < today)
}

export function audienceOf(audience: Audience, people: readonly Person[], today: string): Person[] {
  const active = people.filter((person) => employed(person, today))
  if (audience === 'everyone') return active
  const leaders = new Set(active.flatMap((person) => (person.leaderId ? [person.leaderId] : [])))
  return active.filter((person) => leaders.has(person.id))
}

export type AskedQuestion = {
  personId: string
  topic: string
  answered: boolean
  question: string
  askedAt: string
}

export function suggestionsFrom(
  questions: readonly AskedQuestion[],
  closedTopics: ReadonlySet<string>,
  since: string,
): Suggestion[] {
  const groups = new Map<string, AskedQuestion[]>()
  for (const question of questions) {
    if (question.askedAt < since) continue
    const key = normalizeTopic(question.topic)
    if (!key || closedTopics.has(key)) continue
    groups.set(key, [...(groups.get(key) ?? []), question])
  }
  const suggestions: Suggestion[] = []
  for (const group of groups.values()) {
    const unanswered = group.filter((question) => !question.answered)
    const askers = (items: readonly AskedQuestion[]) =>
      new Set(items.map((question) => question.personId)).size
    const kind =
      askers(unanswered) >= MIN_PEOPLE
        ? 'unanswered'
        : group.length >= REPEATED_ASKS && askers(group) >= MIN_PEOPLE
          ? 'repeated'
          : null
    if (!kind) continue
    const shown = kind === 'unanswered' ? unanswered : group
    const latest = [...shown].sort((a, b) => b.askedAt.localeCompare(a.askedAt))
    suggestions.push({
      topic: latest[0]?.topic ?? '',
      kind,
      asks: shown.length,
      people: new Set(shown.map((question) => question.personId)).size,
      examples: [...new Set(latest.map((question) => question.question))].slice(0, 3),
      lastAskedAt: latest[0]?.askedAt ?? '',
    })
  }
  return suggestions
    .sort((a, b) => b.people - a.people || b.asks - a.asks || b.lastAskedAt.localeCompare(a.lastAskedAt))
    .slice(0, MAX_SUGGESTIONS)
}

export function appendSection(body: string, heading: string, text: string): string {
  return `${body.trim()}\n\n## ${heading.trim()}\n\n${text.trim()}\n`
}

export function editedAiSections(previous: PolicyVersion | undefined, nextBody: string): string[] {
  if (!previous || previous.aiSections.length === 0) return []
  const before = new Map(sectionsOf(previous.body).map((section) => [section.heading, section.text]))
  const after = new Map(sectionsOf(nextBody).map((section) => [section.heading, section.text]))
  return previous.aiSections.filter(
    (heading) => after.has(heading) && after.get(heading) === before.get(heading),
  )
}

export const questionSchema = z.object({ question: z.string().trim().min(3).max(1000) })

export const modelAnswerSchema = z.object({
  answered: z.boolean(),
  answer: z.string(),
  citations: z.array(z.object({ policy: z.string(), section: z.string() })),
  topic: z.string(),
  neutral: z.string(),
})
export type ModelAnswer = z.infer<typeof modelAnswerSchema>

export const modelCandidateDraftSchema = z.object({
  coverage: z.enum(['full', 'partial', 'none']),
  answer: z.string(),
  gap: z.string(),
  citations: z.array(z.object({ policy: z.string(), section: z.string() })),
})

export const modelSectionSchema = z.object({
  policy: z.string(),
  newPolicyTitle: z.string(),
  heading: z.string(),
  text: z.string(),
})

export const modelNoticeSchema = z.object({ message: z.string() })

export function policyContext(policies: readonly ReadablePolicy[]): string {
  return policies
    .map((policy) => {
      const sections = sectionsOf(policy.body)
        .map((section) => `<section heading="${section.heading}">\n${section.text}\n</section>`)
        .join('\n')
      return `<policy slug="${policy.slug}" title="${policy.title}">\n${sections}\n</policy>`
    })
    .join('\n\n')
}

export function resolveCitations(
  answer: Pick<ModelAnswer, 'citations'>,
  policies: readonly ReadablePolicy[],
): Citation[] {
  const seen = new Set<string>()
  return answer.citations.flatMap((citation): Citation[] => {
    const policy = policies.find((item) => item.slug === citation.policy)
    if (!policy) return []
    const section = sectionsOf(policy.body).find((item) => item.heading === citation.section)
    if (!section) return []
    const key = `${policy.id}:${section.heading}`
    if (seen.has(key)) return []
    seen.add(key)
    return [{ policyId: policy.id, title: policy.title, section: section.heading }]
  })
}
