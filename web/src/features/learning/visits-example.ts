import { trackPeopleExample } from './example-data.js'
import type { ContentWatch, PersonViews, TrackWatch } from './visits-api.js'

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

const watches: Omit<TrackWatch['people'][number], 'personId'>[] = [
  { seconds: 9_000, lastAt: hoursAgo(200), idleDays: null, stalled: false, quick: false, remindedOn: null },
  { seconds: 1_080, lastAt: hoursAgo(270), idleDays: null, stalled: false, quick: true, remindedOn: null },
  { seconds: null, lastAt: hoursAgo(320), idleDays: null, stalled: false, quick: false, remindedOn: null },
  { seconds: 7_500, lastAt: hoursAgo(1), idleDays: 0, stalled: false, quick: false, remindedOn: null },
  { seconds: 6_720, lastAt: hoursAgo(24), idleDays: 1, stalled: false, quick: false, remindedOn: null },
  { seconds: 2_040, lastAt: hoursAgo(50), idleDays: 2, stalled: true, quick: false, remindedOn: null },
  { seconds: 540, lastAt: hoursAgo(100), idleDays: 4, stalled: true, quick: false, remindedOn: null },
  { seconds: null, lastAt: null, idleDays: null, stalled: false, quick: false, remindedOn: null },
  { seconds: null, lastAt: null, idleDays: null, stalled: false, quick: false, remindedOn: null },
]

export const trackWatchExample: TrackWatch = {
  countedSince: '2026-12-22',
  people: trackPeopleExample.people.map((person, index) => ({
    personId: person.personId,
    seconds: null,
    lastAt: null,
    idleDays: null,
    stalled: false,
    quick: false,
    remindedOn: null,
    ...watches[index],
  })),
}

const content = (
  lessonId: string,
  title: string,
  kind: ContentWatch['kind'],
  extra: Partial<ContentWatch>,
): ContentWatch => ({
  lessonId,
  title,
  kind,
  minutes: null,
  day: 1,
  required: true,
  opensOn: null,
  state: 'done',
  opens: 1,
  seconds: 0,
  lastAt: hoursAgo(26),
  ...extra,
})

export const personViewsExample: PersonViews = {
  countedSince: '2026-12-22',
  track: { id: 'onboarding', title: 'Onboarding' },
  person: { id: 'person-livia-couto', name: 'Lívia Couto' },
  completed: false,
  seconds: 6_120,
  stoppedAt: 'Quem é quem nas lideranças',
  contents: [
    content('welcome', 'Boas-vindas da liderança', 'video', { minutes: 6, seconds: 370 }),
    content('who', 'Quem é quem nas lideranças', 'video', {
      minutes: 14,
      seconds: 540,
      opens: 2,
      state: 'now',
      lastAt: hoursAgo(1),
    }),
    content('areas', 'Conhecendo as áreas', 'video', {
      minutes: 22,
      day: 5,
      opens: 0,
      state: 'locked',
      opensOn: '2027-01-08',
      lastAt: null,
    }),
    content('security', 'Segurança', 'track', { opens: 3, seconds: 3_480, day: 2 }),
    content('guide', 'Guia da primeira semana', 'material', { opens: 4, seconds: 20 }),
    content('requests', 'Como pedir férias, equipamento e acesso', 'material', {
      opens: 0,
      state: 'open',
      lastAt: null,
    }),
  ],
  remindedOn: null,
}
