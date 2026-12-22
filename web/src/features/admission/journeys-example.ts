import { firstDaysEnd } from '../../../../src/journey/model.js'
import { addDays } from '../../ui/date.js'
import { admissionListExample, exampleRequestIds, startedOn } from './example-data.js'
import type {
  BoardRow,
  JourneyContent,
  JourneyConversation,
  OwnJourney,
  PersonJourney,
} from './journeys-api.js'
import { currentPhase } from './journeys-view.js'

const today = () => new Date().toISOString().slice(0, 10)

const content = (
  start: string,
  lessonId: string,
  title: string,
  kind: JourneyContent['kind'],
  day: number,
  extra: Partial<JourneyContent> = {},
): JourneyContent => {
  const opensOn = addDays(start, day - 1)
  return {
    trackId: 'onboarding',
    trackTitle: 'Onboarding',
    lessonId,
    title,
    kind,
    minutes: null,
    day,
    required: true,
    opensOn: opensOn > today() ? opensOn : null,
    state: opensOn > today() ? 'locked' : 'open',
    completedOn: null,
    ...extra,
  }
}

const contentsFrom = (start: string): JourneyContent[] => [
  content(start, 'welcome', 'Boas-vindas da liderança', 'video', 1, {
    minutes: 6,
    state: 'done',
    completedOn: start,
  }),
  content(start, 'guide', 'Guia da primeira semana', 'material', 1, { state: 'done', completedOn: start }),
  content(start, 'who', 'Quem é quem nas lideranças', 'video', 1, { minutes: 14, state: 'now' }),
  content(start, 'requests', 'Como pedir férias, equipamento e acesso', 'material', 1),
  content(start, 'areas', 'Conhecendo as áreas', 'video', 5, { minutes: 22 }),
  content(start, 'security', 'Segurança da informação', 'track', 10),
]

const conversationsFrom = (start: string): JourneyConversation[] =>
  [45, 90].map((day) => ({
    day,
    dueOn: addDays(start, day - 1),
    status: 'scheduled',
    held: false,
    personAnswered: false,
    leaderAnswered: false,
  }))

const row = (id: string, name: string, position: string, start: string | null, extra: Partial<BoardRow>) =>
  ({
    id,
    kind: 'admission',
    title: `Admissão · ${name}`,
    personId: null,
    status: 'running',
    anchorDate: start,
    error: null,
    createdAt: `${addDays(today(), -30)}T12:00:00.000Z`,
    closedAt: null,
    waitingOn: [],
    waitingSteps: [],
    position,
    phase: currentPhase(start, today()),
    emails: [],
    decisions: 0,
    contents: null,
    conversations: [],
    ...extra,
  }) satisfies BoardRow

export function boardExample(): { journeys: BoardRow[] } {
  const [arriving, proposed] = admissionListExample().requests
  const caio = startedOn(exampleRequestIds.firstDays)
  const teo = startedOn(exampleRequestIds.arrived)
  const old = addDays(today(), -140)
  const seen = contentsFrom(caio)
  return {
    journeys: [
      ...(arriving
        ? [
            row(arriving.id, 'Aurora Lins', 'Analista de Dados', arriving.anchorDate, {
              waitingOn: arriving.waitingOn,
              waitingSteps: arriving.waitingSteps,
              emails: [
                {
                  key: 'first_day_email',
                  name: 'Como será o primeiro dia',
                  dueDate: addDays(arriving.anchorDate ?? today(), -3),
                  scheduled: true,
                },
              ],
              decisions: 1,
            }),
          ]
        : []),
      ...(proposed
        ? [row(proposed.id, 'Benício Prado', 'Pessoa Desenvolvedora', null, { decisions: 1 })]
        : []),
      row(exampleRequestIds.firstDays, 'Caio Prado', 'Consultoria Pedagógica', caio, {
        contents: { seen: seen.filter((item) => item.state === 'done').length, total: seen.length },
      }),
      row(exampleRequestIds.arrived, 'Téo Lins', 'Analista de Dados', teo, {
        conversations: conversationsFrom(teo),
      }),
      row('00000000-0000-4000-8000-dddd00000005', 'Ana Reis', 'Produto', old, {
        phase: null,
        status: 'done',
        closedAt: `${addDays(old, 40)}T12:00:00.000Z`,
      }),
    ],
  }
}

export function personJourneyExample(requestId: string): PersonJourney {
  if (requestId === exampleRequestIds.arrived || requestId === exampleRequestIds.firstDays) {
    const start = startedOn(requestId)
    return {
      phase: currentPhase(start, today()),
      contents: contentsFrom(start),
      probation: { id: '0e5c2f7a-1b3d-4c8e-9a6f-2d4b6c8e0a11', conversations: conversationsFrom(start) },
    }
  }
  return { phase: 'before', contents: requestId === exampleRequestIds.proposed ? null : [], probation: null }
}

export function ownJourneyExample(): OwnJourney {
  const start = startedOn(exampleRequestIds.firstDays)
  return {
    name: 'Aurora Lins',
    leader: 'Ícaro Nogueira',
    startDate: start,
    phase: currentPhase(start, today()),
    contents: contentsFrom(start),
    conversations: conversationsFrom(start).map(({ day, dueOn }) => ({ day, dueOn, answered: false })),
    agenda: [
      {
        key: 'culture',
        title: 'Letramento racial',
        startsAt: `${today()}T17:00:00.000Z`,
        host: 'Marta Reis',
      },
      {
        key: 'week_one',
        title: 'Como foi a primeira semana',
        startsAt: `${firstDaysEnd(start)}T19:00:00.000Z`,
        host: 'Ícaro Nogueira',
      },
    ],
  }
}
