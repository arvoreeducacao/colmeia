import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Profile } from '../../../../src/profile/profile.js'
import type { TrackPath } from '../learning/api.js'
import { exampleOwnLinks } from '../quick-links/example.js'
import { JourneyScreen } from './journey-page.js'
import type { OwnJourney } from './journeys-api.js'
import { ownJourneyExample } from './journeys-example.js'
import { byYear, ownMilestones, pendingTracks } from './own-history.js'

const today = '2026-12-15'

type Event = Profile['events'][number]

const event = (type: Event['type'], date: string, summary: string): Event =>
  ({ id: `${type}-${date}`, type, occurredAt: `${date}T12:00:00.000Z`, summary }) as Event

const profile = (events: Event[], person: Partial<Profile['person']> = {}): Profile =>
  ({
    person: {
      id: 'p-1',
      name: 'Aurora Lins',
      startDate: '2021-03-01',
      arriving: false,
      positionTitle: 'Analista de Dados',
      teamName: 'Dados',
      ...person,
    },
    leader: { id: 'p-2', name: 'Benício Prado' },
    events,
  }) as unknown as Profile

const track = (change: Partial<TrackPath>): TrackPath =>
  ({
    id: 't-1',
    title: 'Segurança',
    required: true,
    completed: false,
    done: 2,
    total: 28,
    ...change,
  }) as TrackPath

const settled: OwnJourney = {
  name: 'Aurora',
  leader: 'Benício Prado',
  startDate: '2021-03-01',
  phase: null,
  contents: [],
  conversations: [],
  agenda: [],
}

const nothing = { messages: [], checkins: [], questions: [] }

const render = (props: Partial<Parameters<typeof JourneyScreen>[0]>) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <JourneyScreen journey={nothing} own={settled} today={today} onChanged={() => {}} {...props} />
    </MemoryRouter>,
  )

describe('own milestones', () => {
  it('goes from the newest to the first day', () => {
    const milestones = ownMilestones(
      profile([
        event('track_completed', '2024-03-15', 'Concluiu a trilha de boas-vindas'),
        event('review_signed', '2025-12-12', 'Avaliação do ciclo 2025 assinada'),
      ]),
    )
    expect(milestones.map((milestone) => milestone.date)).toEqual(['2025-12-12', '2024-03-15', '2021-03-01'])
    expect(milestones.at(-1)?.text).toBe('Você entrou na Árvore')
  })

  it('leaves out what is not a milestone', () => {
    const milestones = ownMilestones(
      profile([
        event('salary_changed', '2025-03-01', 'Reajuste anual aplicado'),
        event('leave_started', '2025-04-01', 'Afastamento iniciado'),
      ]),
    )
    expect(milestones.map((milestone) => milestone.id)).toEqual(['start'])
  })

  it('tells a position once when every import repeats it', () => {
    const milestones = ownMilestones(
      profile([
        event('position_changed', '2022-04-01', 'Cargo: Analista · Senioridade: Pleno (planilha)'),
        event('position_changed', '2023-04-01', 'Cargo: Analista · Senioridade: Pleno (planilha)'),
        event('position_changed', '2024-04-01', 'Cargo: Analista · Senioridade: Sênior (planilha)'),
      ]),
    )
    expect(milestones.map((milestone) => milestone.text)).toEqual([
      'Senioridade: Sênior',
      'Cargo: Analista · Senioridade: Pleno',
      'Você entrou na Árvore',
    ])
  })

  it('waits for the first day before saying the person joined', () => {
    expect(ownMilestones(profile([], { arriving: true }))).toEqual([])
    expect(ownMilestones(profile([], { startDate: null }))).toEqual([])
  })

  it('groups by year', () => {
    const years = byYear([
      { id: 'c', date: '2025-12-12', text: 'c' },
      { id: 'b', date: '2025-01-02', text: 'b' },
      { id: 'a', date: '2021-03-01', text: 'a' },
    ])
    expect(years.map(({ year, milestones }) => [year, milestones.length])).toEqual([
      ['2025', 2],
      ['2021', 1],
    ])
  })
})

describe('tracks that wait for the person', () => {
  it('keeps only the required ones not finished', () => {
    expect(
      pendingTracks([
        track({}),
        track({ id: 't-2', completed: true }),
        track({ id: 't-3', required: false }),
      ]),
    ).toEqual([{ id: 't-1', title: 'Segurança', detail: '2 de 28 lições feitas' }])
  })
})

describe('Minha jornada after the first 90 days', () => {
  const waiting = [{ id: 't-1', title: 'Segurança', detail: '2 de 28 lições feitas' }]

  it('shows who the person is, their history, what waits and the links', () => {
    const html = render({ profile: profile([]), pending: waiting, links: exampleOwnLinks() })
    expect(html).toContain('5 anos e 9 meses')
    expect(html).toContain('Analista de Dados')
    expect(html).toContain('Benício Prado')
    expect(html).toContain('A sua história')
    expect(html).toContain('Com você agora')
    expect(html).toContain('href="/me/tracks"')
    expect(html).toContain('Foto e assinatura de e-mail')
    expect(html).not.toContain('Nada por aqui ainda')
  })

  it('has no empty side column when nothing waits', () => {
    const html = render({ profile: profile([]) })
    expect(html).toContain('A sua história')
    expect(html).not.toContain('<aside')
  })

  it('keeps the links when the profile does not load', () => {
    const html = render({ profile: null, links: exampleOwnLinks() })
    expect(html).toContain('class="jo-only"')
    expect(html).not.toContain('A sua história')
  })

  it('stays with the plan of the first days while they last', () => {
    const html = render({ own: ownJourneyExample(), profile: profile([]), pending: waiting })
    expect(html).not.toContain('A sua história')
    expect(html).not.toContain('Com você agora')
  })
})
