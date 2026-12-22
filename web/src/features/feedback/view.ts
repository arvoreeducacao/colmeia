import { interpolate, normalize } from '../../i18n/format.js'
import type { FeedbackItem, Mine } from './api.js'
import { feedbackMessages as t } from './messages.js'

const timeZone = 'America/Sao_Paulo'
const DAY = 24 * 60 * 60 * 1000

export const dayKey = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at)

export function dayText(iso: string, now: Date = new Date()): string {
  const at = new Date(iso)
  if (dayKey(at) === dayKey(now)) return 'hoje'
  if (dayKey(at) === dayKey(new Date(now.getTime() - DAY))) return 'ontem'
  const sameYear = dayKey(at).slice(0, 4) === dayKey(now).slice(0, 4)
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
    .format(at)
    .replace('.', '')
}

export const whenText = (item: Pick<FeedbackItem, 'at' | 'where'>, now?: Date) =>
  `${dayText(item.at, now)}, ${t.where[item.where]}`

export const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export const firstName = (name: string) => name.split(' ')[0] ?? name

export const excerpt = (item: Pick<FeedbackItem, 'text' | 'sbi'>) => item.text ?? item.sbi?.behavior ?? ''

export function readersOf(item: Pick<FeedbackItem, 'receiver' | 'leader'>): string {
  return item.leader
    ? interpolate(t.item.readersPair, { receiver: item.receiver.name, leader: item.leader.name })
    : interpolate(t.item.readersOne, { receiver: item.receiver.name })
}

export function readByText(item: Pick<FeedbackItem, 'receiver' | 'leader'>, role: Tab): string {
  const key = role === 'team' || item.leader ? role : role === 'received' ? 'receivedAlone' : 'givenAlone'
  return interpolate(t.item.readBy[key], { receiver: item.receiver.name })
}

export type Tab = 'received' | 'given' | 'team'
export const tabIds = ['received', 'given', 'team'] as const

export function shownItems(
  items: readonly FeedbackItem[],
  filter: { query: string; personId: string },
): FeedbackItem[] {
  const wanted = normalize(filter.query)
  return items.filter((item) => {
    if (filter.personId && item.receiver.id !== filter.personId) return false
    const words = [
      item.giver.name,
      item.receiver.name,
      item.topic ?? '',
      item.text ?? '',
      ...(item.sbi ? Object.values(item.sbi) : []),
    ]
    return normalize(words.join(' ')).includes(wanted)
  })
}

export type Found = { item: FeedbackItem; role: Tab | 'waiting' }

export function findItem(mine: Mine, id: string, wanted?: Tab): Found | null {
  for (const role of [...(wanted ? [wanted] : []), 'waiting', 'received', 'given', 'team'] as const) {
    const item = mine[role].find((candidate) => candidate.id === id)
    if (item) return { item, role }
  }
  return null
}
