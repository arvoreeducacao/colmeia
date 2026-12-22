import { plural } from '../../i18n/format.js'
import type { LessonKind } from './api.js'
import { onboardingType } from './build-api.js'
import { buildMessages } from './build-messages.js'
import { messages } from './messages.js'

export type Stage = keyof typeof buildMessages.stages

type Dated = { day: number | null }

const stageOf = (day: number): Stage =>
  day <= 1 ? 'first_day' : day <= 7 ? 'first_week' : day <= 30 ? 'first_month' : 'later'

export function byStage<T extends Dated>(type: string, items: readonly T[]): { stage: Stage; items: T[] }[] {
  if (type !== onboardingType) return items.length > 0 ? [{ stage: 'any', items: [...items] }] : []
  const sorted = [...items].sort((left, right) => (left.day ?? 1) - (right.day ?? 1))
  const groups: { stage: Stage; items: T[] }[] = []
  for (const item of sorted) {
    const stage = stageOf(item.day ?? 1)
    const last = groups.at(-1)
    if (last?.stage === stage) last.items.push(item)
    else groups.push({ stage, items: [item] })
  }
  return groups
}

export function kindName(kind: LessonKind): string {
  return kind === 'video' || kind === 'material' || kind === 'track' || kind === 'survey'
    ? buildMessages.kinds[kind]
    : buildMessages.kinds.lesson
}

export function itemFacts(item: { kind: LessonKind; minutes: number | null; required: boolean }): string {
  return [
    kindName(item.kind),
    item.minutes === null ? null : plural(item.minutes, messages.minutes),
    item.required
      ? item.kind === 'track' || item.kind === 'survey'
        ? buildMessages.requiredTrack
        : buildMessages.required
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
}
