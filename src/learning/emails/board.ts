import { createHash } from 'node:crypto'
import { MIN_GROUP_SIZE } from '../../core/groups.js'
import type { EmailStep } from '../content.js'
import type { EmailSend, Outcome, OutcomeKind, SendKind } from './model.js'

export type EmailNumbers = {
  few: boolean
  received: number | null
  opened: number | null
  submitted: number | null
  reported: number | null
}

export type EmailTotals = {
  plain: { received: number; opened: number | null } | null
  bait: { received: number; fell: number; reported: number } | null
  baitFew: boolean
}

export type SendGroup = {
  id: string
  type: SendKind
  stepId: string | null
  scenarioKey: string | null
  review: 'pending' | 'approved' | null
  sends: EmailSend[]
}

const peopleIn = (sends: readonly EmailSend[]) => new Set(sends.map((send) => send.personId)).size

function grouped(
  sends: readonly EmailSend[],
  keyOf: (send: EmailSend) => (string | null)[],
): Map<string, EmailSend[]> {
  const groups = new Map<string, EmailSend[]>()
  for (const send of sends) {
    const key = JSON.stringify(keyOf(send))
    groups.set(key, [...(groups.get(key) ?? []), send])
  }
  return groups
}

export class EmailResults {
  private readonly sent: EmailSend[]
  private readonly shown: EmailSend[]
  private readonly kindsOf = new Map<string, Set<OutcomeKind>>()

  constructor(
    sends: readonly EmailSend[],
    outcomes: readonly Outcome[],
    private readonly linked: boolean,
  ) {
    this.sent = sends.filter((send) => send.state === 'sent')
    const cells = grouped(
      this.sent.filter((send) => send.kind === 'bait'),
      (send) => [send.stepId, send.scenarioKey],
    )
    this.shown = [...cells.values()].filter((cell) => peopleIn(cell) >= MIN_GROUP_SIZE).flat()
    for (const { sendId, kind } of outcomes)
      this.kindsOf.set(sendId, (this.kindsOf.get(sendId) ?? new Set()).add(kind))
  }

  private count(sends: readonly EmailSend[], ...kinds: OutcomeKind[]): number {
    return peopleIn(sends.filter((send) => kinds.some((kind) => this.kindsOf.get(send.id)?.has(kind))))
  }

  private bait(matches: (send: EmailSend) => boolean): EmailNumbers {
    const shown = this.shown.filter(matches)
    const any = this.sent.some((send) => send.kind === 'bait' && matches(send))
    if (any && shown.length === 0)
      return { few: true, received: null, opened: null, submitted: null, reported: null }
    return {
      few: false,
      received: peopleIn(shown),
      opened: this.count(shown, 'clicked', 'submitted'),
      submitted: this.count(shown, 'submitted'),
      reported: this.count(shown, 'reported'),
    }
  }

  ofStep(step: EmailStep): EmailNumbers {
    if (step.email.type === 'bait') return this.bait((send) => send.stepId === step.id)
    const own = this.sent.filter((send) => send.kind === 'plain' && send.stepId === step.id)
    return {
      few: false,
      received: peopleIn(own),
      opened: this.linked ? this.count(own, 'clicked') : null,
      submitted: null,
      reported: null,
    }
  }

  ofScenario(key: string): EmailNumbers {
    return this.bait((send) => send.scenarioKey === key)
  }

  scenarioKeys(): string[] {
    return [
      ...new Set(this.sent.flatMap((send) => (send.kind === 'bait' ? [send.scenarioKey ?? ''] : []))),
    ].filter(Boolean)
  }

  totals(steps: readonly EmailStep[]): EmailTotals {
    const uses = (type: SendKind) =>
      steps.some((step) => step.email.type === type) || this.sent.some((send) => send.kind === type)
    const plain = this.sent.filter((send) => send.kind === 'plain')
    const baited = this.sent.some((send) => send.kind === 'bait')
    const baitFew = baited && this.shown.length === 0
    return {
      plain: uses('plain')
        ? { received: peopleIn(plain), opened: this.linked ? this.count(plain, 'clicked') : null }
        : null,
      bait:
        uses('bait') && !baitFew
          ? {
              received: peopleIn(this.shown),
              fell: this.count(this.shown, 'clicked', 'submitted'),
              reported: this.count(this.shown, 'reported'),
            }
          : null,
      baitFew,
    }
  }
}

export function upcomingGroups(sends: readonly EmailSend[]): SendGroup[] {
  const waiting = sends
    .filter((send) => send.state === 'scheduled')
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
  const groups = grouped(waiting, (send) => [send.kind, send.stepId, send.scenarioKey, send.review ?? null])
  return [...groups.values()]
    .flatMap((list): SendGroup[] => {
      const [first] = list
      if (!first) return []
      const ids = list.map((send) => send.id).sort()
      return [
        {
          id: createHash('sha256').update(ids.join('\n')).digest('hex').slice(0, 32),
          type: first.kind,
          stepId: first.stepId,
          scenarioKey: first.scenarioKey,
          review: first.review ?? null,
          sends: list,
        },
      ]
    })
    .sort((a, b) => Number(b.review === 'pending') - Number(a.review === 'pending'))
}

export const previewText = (text: string) => text.replace(/:\s*https?:\/\/\S+/g, '')
