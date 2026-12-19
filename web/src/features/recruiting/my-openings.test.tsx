import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildNav, navItems } from '../../shell/nav.js'
import { createMockRecruitingClient } from './api/mock.js'
import type { LeaderOpening, LeaderOpenings, TimelineItem } from './api/schemas.js'
import { feature } from './feature.js'
import { StageDecisionCard, Timeline, timelineDetail, timelineTitle } from './journey.js'
import { activityLine, MyOpeningsView, MyOpeningView, rowFacts } from './my-openings-page.js'

const now = new Date('2026-12-18T15:00:00Z')
const ids = {
  opening: '00000000-0000-4000-8000-000000000101',
  draft: '00000000-0000-4000-8000-000000000102',
  application: '00000000-0000-4000-8000-000000000201',
  person: '00000000-0000-4000-8000-000000000301',
}

const reading = {
  openingId: ids.opening,
  openingTitle: 'Analista de Sucesso do Cliente',
  applicationId: ids.application,
  name: 'Rita Exemplo',
  stage: 'Dinâmica',
  next: 'Conversa com líder',
  nextIsYou: true,
  decider: 'people_team' as const,
  suggestion: 'advance' as const,
  reason: 'Mostrou os requisitos.',
  at: '2026-12-18T13:52:00.000Z',
  startsAt: '2026-12-18T13:00:00.000Z',
  durationSeconds: 2520,
  summary: 'Contou como recuperou duas escolas com um plano semanal.',
  met: 4,
  total: 5,
}

const stages = [
  { key: 'screening', name: 'Triagem', owner: 'agent' as const, active: 3 },
  { key: 'people_interview', name: 'Dinâmica', owner: 'people_team' as const, active: 6 },
  { key: 'leader_interview', name: 'Conversa com líder', owner: 'leader' as const, active: 2 },
]

const mine: LeaderOpenings = {
  openings: [
    {
      id: ids.opening,
      title: 'Analista de Sucesso do Cliente',
      team: 'Sucesso do Cliente',
      group: 'open',
      status: 'open',
      createdAt: '2026-12-01T12:00:00.000Z',
      openedAt: '2026-12-06T12:00:00.000Z',
      closedAt: null,
      applications: 48,
      hired: 0,
      stages,
      newReadings: 1,
    },
    {
      id: ids.draft,
      title: 'Analista de Integração',
      team: null,
      group: 'with_people_team',
      status: 'awaiting_approval',
      createdAt: '2026-12-17T12:00:00.000Z',
      openedAt: null,
      closedAt: null,
      applications: 0,
      hired: 0,
      stages: [],
      newReadings: 0,
    },
  ],
  newReadings: 1,
  latest: reading,
  activity: [
    {
      id: 'a',
      kind: 'interview_verdict',
      at: reading.at,
      openingTitle: reading.openingTitle,
      name: 'Rita Exemplo',
      stage: 'Dinâmica',
      count: null,
    },
  ],
}

const opening: LeaderOpening = {
  id: ids.opening,
  title: 'Analista de Sucesso do Cliente',
  team: 'Sucesso do Cliente',
  group: 'open',
  status: 'open',
  openedAt: '2026-12-06T12:00:00.000Z',
  createdAt: '2026-12-01T12:00:00.000Z',
  headcount: 1,
  requestedBy: { id: ids.person, name: 'Pedro Exemplo' },
  peoplePartner: { id: '00000000-0000-4000-8000-000000000302', name: 'Joana Exemplo' },
  workplace: { mode: 'hybrid', city: 'São Paulo' },
  stages: stages.map(({ active, ...stage }) => ({ ...stage, count: active })),
  newReadings: [reading],
  withYou: [
    {
      applicationId: '00000000-0000-4000-8000-000000000202',
      name: 'Bruno Exemplo',
      interviewAt: '2026-12-19T17:00:00.000Z',
      enteredAt: '2026-12-18T12:30:00.000Z',
      previous: { stage: 'Dinâmica', met: 5, total: 5 },
    },
  ],
  withPeopleTeam: { stage: 'Dinâmica', people: [] },
  activity: [],
}

const html = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('Minhas vagas', () => {
  it('puts the newest interview on top and groups the openings', () => {
    const markup = html(<MyOpeningsView data={mine} now={now} />)
    expect(markup).toContain('1 entrevista nova')
    expect(markup).toContain('Rita Exemplo fez a dinâmica')
    expect(markup).toContain('Seguir para a conversa com você')
    expect(markup).toContain(`href="/me/openings/${ids.opening}/applications/${ids.application}"`)
    expect(markup).toContain('Abertas')
    expect(markup).toContain('Com Gente')
    expect(markup).toContain('Rascunho esperando aprovação')
    expect(markup).toContain('href="/me/openings/new"')
  })

  it('says where the people of an open opening are', () => {
    expect(rowFacts(mine.openings[0] as LeaderOpenings['openings'][number]).map((fact) => fact.text)).toEqual(
      ['48 candidaturas', '6 na dinâmica', '2 na conversa com você', '1 entrevista nova'],
    )
    expect(activityLine(mine.activity[0] as LeaderOpenings['activity'][number])).toBe(
      'A IA leu a dinâmica de Rita Exemplo.',
    )
  })

  it('shows one opening to the leader with the funnel and who waits for them', () => {
    const markup = html(<MyOpeningView opening={opening} now={now} viewerId={ids.person} />)
    expect(markup).toContain('Entrevistas novas')
    expect(markup).toContain('Conversa com você')
    expect(markup).toContain('Dinâmica: 5 de 5 requisitos')
    expect(markup).toContain('Gente decide')
    expect(markup).toContain('Você')
    expect(markup).toContain('Híbrida em São Paulo')
  })

  it('keeps every opening of the leader in Eu, drafts included, with the day it was asked for', () => {
    const markup = html(<MyOpeningsView data={mine} now={now} />)
    expect(markup).toContain(`href="/me/openings/${ids.draft}"`)
    expect(markup).not.toContain(`href="/openings/${ids.draft}"`)
    expect(markup).toContain('Pedida em 17/dez')
    const quiet = html(<MyOpeningsView data={{ ...mine, newReadings: 0, latest: null }} now={now} />)
    expect(quiet).toContain('1 vaga aberta.')
    const none = html(
      <MyOpeningsView data={{ ...mine, openings: [], newReadings: 0, latest: null }} now={now} />,
    )
    expect(none).toContain('Nenhuma vaga aberta.')
  })

  it('tells the leader a draft waits and lets them answer the questions left', () => {
    const draft = { ...opening, status: 'intake' as const, newReadings: [], withYou: [] }
    const asking = html(<MyOpeningView opening={draft} now={now} viewerId={ids.person} />)
    expect(asking).toContain('A IA espera as suas respostas.')
    expect(asking).toContain(`href="/me/openings/new?opening=${ids.opening}"`)
    const waiting = html(
      <MyOpeningView opening={{ ...draft, status: 'awaiting_approval' }} now={now} viewerId={ids.person} />,
    )
    expect(waiting).toContain('Rascunho esperando aprovação.')
    expect(waiting).not.toContain('Responder as perguntas')
  })

  it('starts the summary with a capital letter when there is no new interview', () => {
    const quiet = { ...opening, newReadings: [], withYou: [] }
    const markup = html(<MyOpeningView opening={quiet} now={now} viewerId={ids.person} />)
    expect(markup).toContain('Ninguém esperando a conversa com você.')
  })

  it('opens from Meu time only for people who lead someone', () => {
    const leader = { ...fixtureSession, leads: true }
    const items = navItems(buildNav([feature], leader), 'me').map((item) => item.to)
    expect(items).toContain('/me/openings')
    const notLeader = { ...fixtureSession, leads: false }
    expect(navItems(buildNav([feature], notLeader), 'me').map((item) => item.to)).not.toContain(
      '/me/openings',
    )
  })

  it('reads the example data the same way as the API', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const list = await client.listMine()
    expect(list.latest?.summary).toBeTruthy()
    const first = list.openings[0]
    expect(first).toBeDefined()
    expect((await client.getMine(first?.id ?? '')).stages.length).toBeGreaterThan(0)
  })
})

const item = (extra: Partial<TimelineItem>): TimelineItem => ({
  id: 'x',
  kind: 'applied',
  at: '2026-12-18T13:00:00.000Z',
  stage: null,
  passed: null,
  score: null,
  met: null,
  total: null,
  count: null,
  channel: null,
  durationSeconds: null,
  people: [],
  target: null,
  ...extra,
})

describe('the journey of a candidate', () => {
  it('names every record and what it showed', () => {
    const interview = item({
      kind: 'interview',
      stage: 'Dinâmica',
      people: ['Joana'],
      durationSeconds: 2520,
      met: 4,
      total: 5,
    })
    expect(timelineTitle(interview)).toBe('Dinâmica com Joana')
    expect(timelineDetail(interview)).toBe('Gravada, 42 min · 4 de 5 requisitos')
    const messages = item({ kind: 'messages', channel: 'whatsapp', count: 4 })
    expect(timelineTitle(messages)).toBe('Conversa no WhatsApp')
    expect(timelineDetail(messages)).toBe('4 mensagens')
    expect(timelineDetail(item({ kind: 'assessment', score: 8.4, met: 3, total: 3 }))).toBe(
      'Nota 8,4 · 3 de 3 critérios',
    )
  })

  it('makes each record with a target a button that opens it', () => {
    const markup = html(
      <Timeline
        items={[item({ id: 'a', target: { tab: 'form', id: null } }), item({ id: 'b', kind: 'hired' })]}
        now={now}
        onOpen={() => undefined}
      />,
    )
    expect(markup.match(/<button/g)).toHaveLength(1)
    expect(markup).toContain('Linha do tempo')
    expect(markup).toContain('hoje')
  })

  it('asks the people team to pass the candidate on with one main action', () => {
    const markup = html(
      <StageDecisionCard
        stage={{
          id: '00000000-0000-4000-8000-000000000901',
          stage: 'Dinâmica',
          next: 'Conversa com líder',
          nextLeader: 'Pedro Exemplo',
          suggestion: 'advance',
          reason: 'mostrou 4 dos 5 requisitos.',
          at: '2026-12-18T13:52:00.000Z',
        }}
        busy={false}
        failed={false}
        onDecide={() => undefined}
      />,
    )
    expect(markup).toContain('Passar para a conversa com Pedro Exemplo?')
    expect(markup).toContain('A IA leu a dinâmica e sugere seguir: mostrou 4 dos 5 requisitos.')
    expect(markup.match(/e-btn-primary/g)).toHaveLength(1)
  })
})
