import { describe, expect, it } from 'vitest'
import type { Person, Viewer } from '../core/types.js'
import type { JourneyContent } from './contract.js'
import { dayNumber, firstDaysEnd, ninetyDaysEnd, phaseOfDay, phaseOfRequest, phaseOn } from './model.js'
import { JourneyBoard, type JourneyBoardDeps } from './service.js'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const marina = id(1)
const caio = id(2)
const debora = id(3)
const gente: Viewer = { personId: id(9), roles: ['people_team'] }

const person = (personId: string, name: string, extra: Partial<Person> = {}) =>
  ({
    id: personId,
    name,
    preferredName: null,
    positionId: null,
    leaderId: debora,
    startDate: null,
    ...extra,
  }) as Person

const request = (n: number, personId: string | null, anchorDate: string | null, extra = {}) => ({
  id: id(n),
  kind: 'admission',
  title: 'Admissão · Pessoa',
  personId,
  status: 'running',
  anchorDate,
  error: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  closedAt: null,
  waitingOn: [],
  waitingSteps: [],
  ...extra,
})

const step = (key: string, action: string, status: string, canDecide: boolean) => ({
  key,
  status,
  canDecide,
  dueDate: '2027-01-08',
  output: null,
  definition: { name: key, action, until: false },
})

const content = (lessonId: string, state: JourneyContent['state']): JourneyContent => ({
  trackId: 'onboarding',
  trackTitle: 'Onboarding',
  lessonId,
  title: lessonId,
  kind: 'video',
  minutes: 6,
  day: 1,
  required: true,
  opensOn: null,
  state,
  completedOn: state === 'done' ? '2027-01-04' : null,
})

const meeting = (key: string, title: string, startsAt: string) => ({
  key,
  title,
  startsAt,
  endsAt: startsAt,
  hostId: debora,
  eventId: key,
  movedFrom: null,
})

function setup(today: string, held = false) {
  const asked: string[][] = []
  const requests = [
    request(4, marina, '2027-01-11'),
    request(5, caio, '2027-01-04'),
    request(6, null, null, { status: 'cancelled', closedAt: '2026-12-03T12:00:00.000Z' }),
  ]
  const steps = [
    step('first_day_email', 'draft_email', 'awaiting_approval', true),
    step('exam_email', 'draft_email', 'awaiting_approval', false),
    step('record', 'draft_record', 'awaiting_approval', true),
  ]
  const people = [
    person(marina, 'Marina Duarte', { startDate: '2027-01-11' }),
    person(caio, 'Caio Prado', { startDate: '2027-01-04', positionId: id(7) }),
    person(debora, 'Débora Falcão'),
  ]
  const deps: JourneyBoardDeps = {
    engine: {
      list: async () => requests,
      openWithSteps: async () => [{ ...requests[0], steps }],
      view: async () => ({ request: requests[1] }),
      ofPerson: async () => [requests[1]],
    } as never,
    core: {
      getPerson: async (personId: string) => people.find((candidate) => candidate.id === personId),
      listPeople: async () => people,
      listPositions: async () => [{ id: id(7), title: 'Consultoria Pedagógica', level: null }],
    } as never,
    contentsOf: async (personIds) => {
      asked.push([...personIds])
      return new Map(personIds.map((personId) => [personId, [content('a', 'done'), content('b', 'now')]]))
    },
    probationOf: async (personIds) =>
      new Map(
        personIds.map((personId) => [
          personId,
          {
            id: id(8),
            conversations: [
              {
                day: 45,
                dueOn: '2027-02-17',
                status: 'scheduled',
                held,
                personAnswered: false,
                leaderAnswered: true,
              },
              {
                day: 90,
                dueOn: '2027-04-03',
                status: 'closed',
                held: false,
                personAnswered: false,
                leaderAnswered: false,
              },
            ],
          },
        ]),
      ),
    meetingsOf: async () => [
      meeting('past', 'Boas-vindas', '2027-01-04T12:00:00.000Z'),
      meeting('coffee', 'Café com a liderança', '2027-01-07T17:00:00.000Z'),
    ],
    now: () => new Date(`${today}T15:00:00Z`),
  }
  return { board: new JourneyBoard(deps), asked }
}

describe('journey phases', () => {
  it('ends the first days on the last working day of the first seven', () => {
    expect(firstDaysEnd('2027-01-04')).toBe('2027-01-08')
    expect(firstDaysEnd('2027-01-06')).toBe('2027-01-12')
  })

  it('moves from before joining to the first days and to the 90 days', () => {
    expect(phaseOn(null, '2027-01-04')).toBe('before')
    expect(phaseOn('2027-01-04', '2027-01-03')).toBe('before')
    expect(phaseOn('2027-01-04', '2027-01-04')).toBe('first_days')
    expect(phaseOn('2027-01-04', '2027-01-09')).toBe('ninety_days')
    expect(ninetyDaysEnd('2027-01-04')).toBe('2027-04-03')
    expect(phaseOn('2027-01-04', '2027-04-03')).toBe('ninety_days')
    expect(phaseOn('2027-01-04', '2027-04-04')).toBeNull()
    expect(dayNumber('2027-01-04', '2027-01-07')).toBe(4)
  })

  it('keeps an open admission on the journey and a closed one until day 90', () => {
    const open = { status: 'running', anchorDate: '2026-01-05', closedAt: null }
    const closed = { status: 'done', anchorDate: '2027-01-04', closedAt: '2027-02-10T12:00:00Z' }
    expect(phaseOfRequest(open, '2027-01-04')).toBe('ninety_days')
    expect(phaseOfRequest(closed, '2027-02-20')).toBe('ninety_days')
    expect(phaseOfRequest(closed, '2027-05-01')).toBeNull()
    expect(phaseOfRequest({ ...closed, status: 'cancelled' }, '2027-02-20')).toBeNull()
    expect([-3, 0, 6, 7].map(phaseOfDay)).toEqual(['before', 'first_days', 'first_days', 'ninety_days'])
  })
})

describe('journey board', () => {
  it('puts each admission in its phase with what waits for the reader', async () => {
    const { board, asked } = setup('2027-01-07')
    const [first, second, cancelled] = await board.board(gente)
    expect(first).toMatchObject({ phase: 'before', decisions: 1, contents: null, conversations: [] })
    expect(first?.emails.map((email) => email.key)).toEqual(['first_day_email'])
    expect(second).toMatchObject({
      phase: 'first_days',
      position: 'Consultoria Pedagógica',
      contents: { seen: 1, total: 2 },
    })
    expect(second?.conversations).toHaveLength(2)
    expect(cancelled?.phase).toBeNull()
    expect(asked).toEqual([[caio]])
  })

  it('gives payroll the list without the contents or the conversations of anyone', async () => {
    const { board, asked } = setup('2027-01-07')
    const rows = await board.board({ personId: id(9), roles: ['payroll'] })
    expect(rows.every((row) => row.contents === null && row.conversations.length === 0)).toBe(true)
    expect(asked).toEqual([[]])
  })

  it('opens the contents of one person only to the people team', async () => {
    const { board } = setup('2027-01-07')
    expect((await board.ofRequest(gente, id(5))).contents).toHaveLength(2)
    expect(await board.ofRequest({ personId: debora, roles: [] }, id(5))).toEqual({
      phase: 'first_days',
      contents: null,
      probation: null,
    })
  })

  it('shows each person their own journey, without readings or decisions', async () => {
    const { board } = setup('2027-01-07')
    const mine = await board.mine({ personId: caio, roles: [] })
    expect(mine).toMatchObject({ name: 'Caio Prado', leader: 'Débora Falcão', phase: 'first_days' })
    expect(mine.agenda).toEqual([
      {
        key: 'coffee',
        title: 'Café com a liderança',
        startsAt: '2027-01-07T17:00:00.000Z',
        host: 'Débora Falcão',
      },
    ])
    expect(mine.conversations).toEqual([{ day: 45, dueOn: '2027-02-17', answered: false }])
    expect((await setup('2027-01-07', true).board.mine({ personId: caio, roles: [] })).conversations).toEqual(
      [],
    )
  })

  it('stops asking for the conversations and the agenda after day 90', async () => {
    const { board } = setup('2027-06-01')
    const mine = await board.mine({ personId: caio, roles: [] })
    expect(mine).toMatchObject({ phase: null, conversations: [], agenda: [] })
    expect(mine.contents).toHaveLength(2)
    expect(await board.onJourney(caio)).toBe(false)
  })
})
