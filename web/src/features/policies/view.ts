import { type Audience, sectionsOf } from '../../../../src/policies/model.js'
import { interpolate, plural } from '../../i18n/format.js'
import type { Notice, PolicySummary, Suggestion } from './api.js'
import { policiesMessages as t } from './messages.js'

const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

export const clock = (iso: string | null) => (iso ? timeFormat.format(new Date(iso)) : '')

export const audienceLabel = (audience: Audience) => t.audience[audience]

export function stateLabel(policy: PolicySummary): string {
  if (policy.published === null) return t.board.draftOnly
  if (policy.draft !== null) return interpolate(t.board.publishedWithDraft, { version: policy.published })
  return interpolate(t.board.published, { version: policy.published })
}

export function suggestionTitle(suggestion: Suggestion): string {
  const forms = suggestion.kind === 'unanswered' ? t.note.unanswered : t.note.repeated
  return interpolate(plural(suggestion.people, forms), { topic: suggestion.topic })
}

const audienceOf = (notice: Notice) =>
  interpolate(notice.audience === 'leaders' ? t.notice.leaders : t.notice.everyone, {
    recipients: plural(notice.recipients, t.notice.recipients),
  })

export function noticeAudience(notice: Notice): string {
  const audience = audienceOf(notice)
  return `${audience.charAt(0).toUpperCase()}${audience.slice(1)}`
}

export function noticeWhy(notice: Notice): string {
  return interpolate(t.notice.why, { version: notice.version, audience: audienceOf(notice) })
}

export function noticeDoneLine(notice: Notice): string {
  const values = {
    policy: notice.title,
    recipients: plural(notice.sent, t.notice.recipients),
    time: clock(notice.decidedAt),
  }
  return interpolate(notice.sent > 0 ? t.notice.sent : t.notice.notSent, values)
}

export type EditorSection = { key: string; heading: string; text: string; ai: boolean }

const INTRO = 'Introdução'

export function splitBody(
  body: string,
  aiSections: readonly string[],
): { intro: string; sections: EditorSection[] } {
  const parsed = sectionsOf(body)
  const startsWithHeading = /^\s*#{1,3}\s/.test(body)
  const first = parsed[0]
  const hasIntro = !startsWithHeading && first?.heading === INTRO
  const rest = hasIntro ? parsed.slice(1) : parsed
  return {
    intro: hasIntro ? (first?.text ?? '') : '',
    sections: rest.map((section, index) => ({
      key: `s${index}`,
      heading: section.heading,
      text: section.text,
      ai: aiSections.includes(section.heading),
    })),
  }
}

export function joinBody(intro: string, sections: readonly EditorSection[]): string {
  const parts = [intro.trim()]
  for (const section of sections) {
    if (!section.heading.trim() && !section.text.trim()) continue
    parts.push(`## ${section.heading.trim() || 'Sem título'}\n\n${section.text.trim()}`)
  }
  return `${parts.filter(Boolean).join('\n\n')}\n`
}

export function anchorOf(policyId: string, heading: string): string {
  const slug = heading
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `policy-${policyId}-${slug}`
}

export const sectionPath = (policyId: string, heading: string) =>
  `/me/policies?policy=${encodeURIComponent(policyId)}&section=${encodeURIComponent(heading)}`
