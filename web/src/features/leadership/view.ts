import { interpolate, plural } from '../../i18n/format.js'
import type { Status } from '../../ui/status-dot.js'
import type { Contact, ConversationKind, LeaderAlert, PeriodKey, PersonBrief } from './api.js'
import { periodKeySchema } from './api.js'
import { messages } from './messages.js'

export const timeZone = 'America/Sao_Paulo'

export const periodFrom = (value: string | null): PeriodKey => {
  const parsed = periodKeySchema.safeParse(value)
  return parsed.success ? parsed.data : '15d'
}

export const firstName = (person: PersonBrief) =>
  person.preferredName ?? person.name.split(/\s+/)[0] ?? person.name

export const scoreText = (score: number | null) =>
  score === null
    ? null
    : score.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export const percent = (part: number, total: number) =>
  total > 0 ? `${Math.round((part / total) * 100).toLocaleString('pt-BR')}%` : null

export const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(whole / 60)
  return `${String(minutes).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

const dayKey = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(date)

export function relativeDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  const days = Math.round(
    (new Date(`${dayKey(now)}T12:00:00Z`).getTime() - new Date(`${dayKey(date)}T12:00:00Z`).getTime()) /
      (24 * 60 * 60 * 1000),
  )
  if (days === 0) return 'hoje'
  if (days === 1) return 'ontem'
  if (days > 1 && days < 7) {
    return new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone }).format(date).replace('.', '')
  }
  return new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'numeric', timeZone }).format(date)
}

export const longDay = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone })
    .format(new Date(iso))
    .replaceAll('.', '')

export const hourOf = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso))

export function contactLine(contact: Contact): { text: string; late: boolean } {
  if (contact.lastAt === null) return { text: messages.leader.noContact, late: contact.late }
  if (contact.late || !contact.inPeriod) {
    if (contact.daysWithout === null) return { text: messages.leader.noContact, late: contact.late }
    return { text: plural(contact.daysWithout, messages.leader.daysWithout), late: contact.late }
  }
  const channel =
    contact.channel === 'meeting' && contact.kind && contact.kind !== 'other'
      ? messages.kinds[contact.kind]
      : contact.channel
        ? messages.channels[contact.channel]
        : messages.leader.noContact
  return {
    text: interpolate(messages.leader.lastContact, {
      channel,
      when: contact.lastAt ? relativeDay(contact.lastAt) : '',
    }),
    late: false,
  }
}

export type ContactMark = 'talked' | 'quiet' | 'late'

export const contactMark = (contact: Contact): ContactMark =>
  contact.late ? 'late' : contact.inPeriod ? 'talked' : 'quiet'

export function alertText(alert: LeaderAlert): string {
  if (alert.kind === 'no_conversation') {
    return plural(alert.people, messages.alerts.noConversation).replace('{days}', String(alert.days))
  }
  return interpolate(messages.alerts.weakCriterion, { name: alert.name.toLocaleLowerCase('pt-BR') })
}

export const alertTone = (alert: LeaderAlert): Status => (alert.kind === 'no_conversation' ? 'risk' : 'warn')

export const alertsByWeight = (alerts: readonly LeaderAlert[]): LeaderAlert[] =>
  [...alerts].sort((a, b) => Number(b.kind === 'no_conversation') - Number(a.kind === 'no_conversation'))

export function conversationTitle(kind: ConversationKind, people: readonly PersonBrief[]): string {
  const label = messages.kinds[kind]
  const [only] = people
  if (people.length === 1 && only) return interpolate(messages.mine.withOne, { kind: label, name: only.name })
  if (kind === 'results_meeting') return label
  return interpolate(messages.mine.withMany, { kind: label, count: people.length })
}

export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return interpolate(messages.conversation.participants.joined, {
    list: names.slice(0, -1).join(', '),
    last: names[names.length - 1] as string,
  })
}
