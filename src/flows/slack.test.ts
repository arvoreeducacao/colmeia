import { describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { offboardingSlack } from '../offboarding/slack.js'
import type { PhoneNotice } from '../phone/notices.js'
import { promotionSlack } from '../promotion/slack.js'
import { createFakeSlackDirect } from '../slack/testing.js'
import type { SlackThread } from '../slack/threads.js'
import type { FlowRequest, FlowStep } from './model.js'
import { FlowSlack, type FlowSlackDeps, type FlowSlackKind } from './slack.js'

const person = (id: string, name: string) =>
  ({
    id,
    name,
    preferredName: null,
    workEmail: `${name.toLowerCase()}@example.com`,
    positionId: null,
    teamId: null,
    leaderId: null,
    status: 'active',
    startDate: '2026-01-05',
    endDate: null,
  }) satisfies Person

const people = new Map(
  [person('gente', 'Gabriela'), person('lead', 'Marcos')].map((entry) => [entry.id, entry]),
)

const request = (kind: FlowRequest['kind']) =>
  ({
    id: `${kind}-request`,
    kind,
    title: 'Pedido de exemplo',
    subjectRef: `${kind}:someone`,
    personId: 'someone',
    status: 'running',
  }) as FlowRequest

const step = (key: string, extra: Partial<FlowStep>) =>
  ({
    key,
    attempts: 1,
    status: 'awaiting_approval',
    owner: 'agent',
    approval: 'people_team',
    assigneeId: null,
    note: null,
    dueDate: null,
    definition: { name: key, detail: null },
    ...extra,
  }) as FlowStep

const steps = [
  step('proposal', {}),
  step('tell', { status: 'waiting', owner: 'leader', approval: null, assigneeId: 'lead' }),
]

function setup(options: { seen?: string[] } = {}) {
  const notices: PhoneNotice[] = []
  const direct = createFakeSlackDirect()
  const threads = new Map<string, Partial<SlackThread>>((options.seen ?? []).map((ref) => [ref, {}]))
  const kinds: FlowSlackKind[] = [{ kind: 'position_change', notifiesPhone: true }, { kind: 'offboarding' }]
  const flowSlack = new FlowSlack({
    engine: {
      openRequests: async (kind: FlowRequest['kind']) => [request(kind)],
      stepsOf: async () => steps,
      hiddenFromLeaders: () => false,
    },
    core: { getPerson: async (id: string) => people.get(id), chainAbove: async () => [] },
    direct,
    threads: {
      bySubject: async (ref: string) => threads.get(ref),
      link: async (thread: SlackThread) => {
        threads.set(thread.subjectRef, thread)
      },
    },
    roles: { holders: async () => ['gente'] },
    kinds,
    phone: async (notice: PhoneNotice) => {
      notices.push(notice)
    },
  } as unknown as FlowSlackDeps)
  return { flowSlack, direct, notices }
}

describe('phone notices of flow steps', () => {
  it('goes to who got the Slack message, once per item, and never for offboarding', async () => {
    const { flowSlack, direct, notices } = setup()
    expect(await flowSlack.dispatch()).toBe(4)
    expect(direct.sent).toHaveLength(4)
    expect(notices).toEqual([
      {
        ref: 'flowstep:position_change-request:proposal:1:gente',
        email: 'gabriela@example.com',
        path: '/decide',
      },
      { ref: 'flowstep:position_change-request:tell:1:lead', email: 'marcos@example.com', path: '/' },
    ])
    expect(await flowSlack.dispatch()).toBe(0)
    expect(notices).toHaveLength(2)
  })

  it('stays quiet for items that were already told in Slack', async () => {
    const { flowSlack, notices } = setup({
      seen: [
        'flowstep:position_change-request:proposal:1:gente',
        'flowstep:position_change-request:tell:1:lead',
      ],
    })
    await flowSlack.dispatch()
    expect(notices).toEqual([])
  })

  it('does not notify when the Slack message fails', async () => {
    const { flowSlack, direct, notices } = setup()
    direct.failing.add('gabriela@example.com')
    await flowSlack.dispatch()
    expect(notices.map((notice) => notice.email)).toEqual(['marcos@example.com'])
  })

  it('is on for position changes and off for offboarding', () => {
    const deps = {} as never
    expect(promotionSlack(deps).kind.notifiesPhone).toBe(true)
    expect(offboardingSlack(deps).kind.notifiesPhone).toBeUndefined()
  })
})
