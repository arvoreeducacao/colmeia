import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person, TimelineEvent, Viewer } from '../core/types.js'
import { type Answer, defaultEmailPlan, defaultTrackTypeId, type Question, type Track } from './content.js'
import type { LearningPeopleSource, NewTimelineEvent, TimelineWriter } from './ports.js'

export const ids = {
  peopleLead: '00000000-0000-4000-8000-000000000001',
  ana: '00000000-0000-4000-8000-000000000002',
  bruno: '00000000-0000-4000-8000-000000000003',
  caio: '00000000-0000-4000-8000-000000000004',
  sdr: '00000000-0000-4000-8000-0000000000a1',
  sales: '00000000-0000-4000-8000-0000000000b1',
  support: '00000000-0000-4000-8000-0000000000b2',
}

export const person = (id: string, name: string, overrides: Partial<Person> = {}): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'active',
  startDate: '2025-02-03',
  endDate: null,
  ...overrides,
})

export function memoryPeople(people: Person[]): LearningPeopleSource & { people: Person[] } {
  return { people, listPeople: async () => people }
}

export function memoryTimeline(): TimelineWriter & { events: TimelineEvent[] } {
  const events: TimelineEvent[] = []
  return {
    events,
    appendEvent: async (input: NewTimelineEvent) => {
      const event = { ...input, id: input.id ?? crypto.randomUUID() }
      const existing = events.find((item) => item.id === event.id)
      if (existing) return existing
      events.push(event)
      return event
    },
  }
}

const judged = (id: string): Question => ({
  id,
  kind: 'judge',
  prompt: 'Golpe ou não?',
  card: {
    channel: 'email',
    fromName: 'Financeiro',
    fromAddress: { text: 'financeiro@empresa-pagamentos.com', clue: 1 },
    time: '09:12',
    subject: 'Boleto vencido',
    body: ['Pague hoje.'],
  },
  answer: 'risky',
  clues: [{ n: 1, text: 'Prazo curto.', tone: 'danger' }],
  hint: { ask: 'Como eu sei?', reply: ['Olhe o endereço.'] },
})

export const answer = (overrides: Partial<Answer> = {}): Answer => ({
  verdict: null,
  option: null,
  zones: [],
  items: [],
  ...overrides,
})

export const risky = answer({ verdict: 'risky' })
export const notRisky = answer({ verdict: 'safe' })

export function sampleTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'basics',
    title: 'Básico',
    required: false,
    audience: { kind: 'everyone' },
    type: defaultTrackTypeId,
    emailPlan: defaultEmailPlan,
    units: [
      {
        id: 'first',
        title: 'Primeira',
        icon: null,
        framing: 'scam',
        steps: [
          { id: 'one', title: 'Um', kind: 'judge', tip: null, questions: [judged('a'), judged('b')] },
          { id: 'two', title: 'Dois', kind: 'choice', tip: null, questions: [judged('a')] },
        ],
      },
      {
        id: 'second',
        title: 'Segunda',
        icon: 'student',
        framing: 'privacy',
        steps: [{ id: 'three', title: 'Três', kind: 'challenge', tip: null, questions: [judged('a')] }],
      },
    ],
    ...overrides,
  }
}

export const peopleTeam: Viewer = { personId: ids.peopleLead, roles: ['employee', 'people_team'] }
export const employee: Viewer = { personId: ids.bruno, roles: ['employee'] }

export function asViewer(routes: Hono<AuthEnv>, viewer: Viewer): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', viewer)
    await next()
  })
  app.route('/', routes)
  return app
}
