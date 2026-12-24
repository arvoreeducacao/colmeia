import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { insightsSchema } from '../../../../src/insights/model.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { indicatorDecisions } from '../decide/decisions.js'
import { present } from '../decide/view.js'
import { decideFinding, type Finding, readsIndicators } from './api.js'
import { Bar } from './bar.js'
import { exampleDecision, exampleInsights } from './example.js'
import { HiringPaceCard } from './hiring-pace.js'
import {
  IndicatorsView,
  initialRows,
  Kpis,
  pendingCount,
  primaryId,
  Recruiting,
  sentLine,
  Teams,
  WeeklyNote,
} from './indicators-page.js'
import { changeText, conversion, findingTitle, findingWhy, pendingFindings } from './view.js'

describe('people indicators', () => {
  const insights = exampleInsights()

  it('keeps the example in the shape the server sends', () => {
    expect(insightsSchema.safeParse(insights).success).toBe(true)
  })

  it('writes each finding as a sentence', () => {
    const [exits, stuck] = insights.note?.findings ?? []
    if (!exits || !stuck) throw new Error('example findings missing')
    expect(findingTitle(exits)).toBe('Novos Negócios teve 3 saídas em 90 dias')
    expect(findingWhy(exits)).toContain('No período anterior foi 1.')
    expect(findingTitle(stuck)).toBe('4 candidaturas paradas em Conversa com líder')
    const due = {
      ...exits,
      id: 'vacation_due:x',
      kind: 'vacation_due' as const,
      params: { leader: 'Lia', count: 3, first: '2027-01-20', days: 30, estimated: 2 },
    }
    expect(findingWhy(due)).toContain('2 desses saldos são estimados: não vieram da folha e podem mudar.')
    expect(findingWhy({ ...due, params: { ...due.params, estimated: 0 } })).not.toContain('estimado')
    expect(
      findingWhy({ ...due, params: { leader: 'Lia', count: 3, first: '2027-01-20', days: 30 } }),
    ).not.toContain('estimado')
  })

  it('writes a finding about one person or one application in the singular', () => {
    const [base] = insights.note?.findings ?? []
    if (!base) throw new Error('example finding missing')
    const finding = (kind: Finding['kind'], params: Finding['params']): Finding => ({ ...base, kind, params })
    const due = { leader: 'Lia', count: 1, first: '2027-02-01', days: 60 }
    expect(findingWhy(finding('vacation_due', due))).toBe(
      '1 pessoa tem saldo vencendo nos próximos 60 dias, em 1 de fev, e ainda sem data.',
    )
    expect(findingWhy(finding('vacation_due', { ...due, estimated: 1 }))).toContain('O saldo dela é estimado')
    const stuck = finding('opening_stuck', { opening: 'SDR', stage: 'Triagem', count: 1, days: 7 })
    expect(findingTitle(stuck)).toBe('1 candidatura parada em Triagem')
    expect(findingWhy(stuck)).toContain('está há mais de 7 dias')
    const late = finding('leaders_late', { leaders: 1, people: 1, days: 30 })
    expect(findingTitle(late)).toBe('1 liderança sem conversa de desenvolvimento')
    expect(findingWhy(late)).toContain('1 pessoa está há mais de 30 dias')
    const exits = { team: 'Vendas', exits: 3, before: 0, days: 90 }
    expect(findingWhy(finding('exits_up', exits))).toContain('No período anterior não houve nenhuma.')
    expect(findingWhy(finding('exits_up', { ...exits, before: 1 }))).toContain('No período anterior foi 1.')
  })

  it('counts the change and the conversion', () => {
    expect(changeText(152, 147, 90)).toBe('+5 em 90 dias')
    expect(changeText(10, 12, 90)).toBe('−2 em 90 dias')
    expect(changeText(10, 10, 90)).toBe('igual há 90 dias')
    const stage = { key: 'b', name: 'B', owner: null, reached: 6, now: 2, medianDays: 3, stuck: 0 }
    expect(conversion(stage, { ...stage, key: 'a', reached: 8 })).toBe('75%')
    expect(conversion(stage, undefined)).toBeNull()
  })

  it('shows every number with its counting rule', () => {
    const html = renderToStaticMarkup(<Kpis indicators={insights.indicators} />)
    expect(html).toContain('152')
    expect(html).toContain('Mediana do tempo de casa')
    expect(html).toContain('Saldos de férias que vencem')
    expect(html.match(/aria-label="/g)?.length ?? 0).toBeGreaterThanOrEqual(7)
  })

  it('asks before sending anything', () => {
    const html = renderToStaticMarkup(<WeeklyNote note={insights.note} />)
    expect(html).toContain('nada sai sem o seu ok')
    expect(html).toContain('Aprovar e mandar')
    expect(html).toContain('Mensagem no Slack para')
    expect(html).toContain('<p>Lívia Moraes</p>')
    expect(html).toContain('Ver mensagem')
    expect(html).toMatch(/<h2[^>]*>2 mensagens para aprovar nesta semana<\/h2>/)
    expect(html).toContain('dias sem conversa com a liderança.')
    expect(html).not.toContain('A IA já cuida disso sozinha.')
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(renderToStaticMarkup(<WeeklyNote note={null} />)).toContain('A IA escreve a primeira leitura')
  })

  it('shows how long openings take to close, and names the groups too small to compare', () => {
    const { pace } = insights.indicators.recruiting
    if (!pace) throw new Error('example pace missing')
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <HiringPaceCard pace={pace} />
      </MemoryRouter>,
    )
    expect(html).toContain('Mediana de 87 vagas fechadas desde 2022')
    expect(html).toContain('Poucas vagas para comparar: Administrativo (3), CX (2), Marketing (1).')
    expect(html).toContain('Presencial')
    expect(html).not.toContain('on-site')
    expect(html).toContain('1 em cada 10 esperou 40 dias ou mais')
    expect(html).toContain('href="/openings/history/1"')
    expect(html.match(/ficou pausada/g)).toHaveLength(2)
    const few = renderToStaticMarkup(
      <MemoryRouter>
        <HiringPaceCard pace={{ ...pace, openings: 3, medianDays: null, reply: null, cuts: [] }} />
      </MemoryRouter>,
    )
    expect(few).toContain('Poucas vagas')
    expect(few).not.toContain('Até a resposta ao candidato')
  })

  it('draws only the empty track for zero', () => {
    expect(renderToStaticMarkup(<Bar value={0} max={8} />)).toBe(
      '<span class="in-bar" aria-hidden="true"></span>',
    )
    expect(renderToStaticMarkup(<Bar value={1} max={100} />)).toContain('width:2%')
  })

  it('shows the funnel of each open opening', () => {
    const html = renderToStaticMarkup(<Recruiting indicators={insights.indicators} />)
    expect(html).toContain('SDR Júnior')
    expect(html).toContain('Conversão')
    expect(html).toContain('Conversa com líder<span class="in-owner">com a liderança</span>')
    const empty = { ...insights.indicators, recruiting: { openings: [] } }
    expect(renderToStaticMarkup(<Recruiting indicators={empty} />)).toContain('Nenhuma vaga aberta agora.')
  })

  it('renders the whole page body', () => {
    expect(
      renderToStaticMarkup(
        <MemoryRouter>
          <IndicatorsView data={insights} />
        </MemoryRouter>,
      ),
    ).toContain('Times')
  })

  it('puts only the findings that wait on Gente in Para decidir', () => {
    const pending = pendingFindings(insights.note)
    expect(pending.every((finding) => finding.status === 'proposed' && finding.action)).toBe(true)
    const [decision] = indicatorDecisions(pending)
    if (!decision) throw new Error('no decision')
    const view = present(decision)
    expect(view.to).toBe('/indicators')
    expect(view.action).toBe('Ver e aprovar')
    expect(view.facts[0]?.tone).toBe('ai')
    expect(pendingFindings(null)).toEqual([])
  })

  it('is only for the people team and admins', () => {
    expect(readsIndicators(fixtureSession)).toBe(true)
    expect(readsIndicators({ ...fixtureSession, roles: ['admin'] })).toBe(true)
    expect(readsIndicators({ ...fixtureSession, roles: ['employee'] })).toBe(false)
  })

  it('answers a decision in dev without a server', () => {
    expect(exampleDecision('exits_up:example-sales', 'dismiss').status).toBe('dismissed')
  })

  it('answers undo and an edited approval in dev', () => {
    expect(exampleDecision('exits_up:example-sales', 'undo').status).toBe('proposed')
    expect(exampleDecision('exits_up:example-sales', 'approve', 'Texto novo').message).toBe('Texto novo')
  })

  it('counts and marks only what still waits on Gente', () => {
    const findings = insights.note?.findings ?? []
    const rows = initialRows(findings)
    expect(pendingCount(rows)).toBe(2)
    expect(primaryId(rows)).toBe('exits_up:example-sales')
    const sent = rows.map((row, index) =>
      index === 0
        ? {
            ...row,
            fresh: true,
            finding: {
              ...row.finding,
              status: 'approved' as const,
              sent: true,
              decidedAt: '2026-12-17T13:12:00.000Z',
            },
          }
        : row,
    )
    expect(pendingCount(sent)).toBe(1)
    expect(primaryId(sent)).toBe('opening_stuck:example-opening:leader')
    expect(sentLine(sent[0]?.finding as Finding)).toBe('Mandou para Lívia Moraes às 10:12')
    const dismissed = initialRows(
      findings.map((finding, index) =>
        index === 0 ? { ...finding, status: 'dismissed' as const } : finding,
      ),
    )
    expect(dismissed[0]?.phase).toBe('gone')
    expect(pendingCount(dismissed)).toBe(1)
  })

  it('sends the edited text and calls undo on its own path', async () => {
    const calls: { url: string; body: string }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) })
      return new Response(JSON.stringify(insights.note?.findings[0]), { status: 200 })
    }) as unknown as typeof fetch
    await decideFinding('exits_up:example-sales', 'approve', 'Oi', fetcher)
    await decideFinding('exits_up:example-sales', 'undo', undefined, fetcher)
    expect(calls[0]).toEqual({
      url: '/api/insights/findings/exits_up%3Aexample-sales/approve',
      body: '{"message":"Oi"}',
    })
    expect(calls[1]?.url).toBe('/api/insights/findings/exits_up%3Aexample-sales/undo')
  })

  it('keeps three columns on the phone and moves the rest under each row', () => {
    const teams = renderToStaticMarkup(<Teams indicators={insights.indicators} />)
    expect(teams).toContain('5 entraram · 1 saiu antes')
    expect(teams.match(/in-wide/g)?.length).toBe(2 + 2 * insights.indicators.movement.teams.length)
    const kpis = renderToStaticMarkup(<Kpis indicators={insights.indicators} />)
    expect(kpis).toContain('14 entraram · 9 saíram')
    expect(kpis).not.toContain('14 · 9')
  })

  it('opens a company-wide finding with a capital letter and no team name', () => {
    const finding = exampleInsights().note?.findings[0] as Finding
    const company = {
      ...finding,
      params: { team: 'a empresa', scope: 'company', exits: 19, before: 9, days: 90 },
    }
    expect(findingTitle(company)).toBe('A empresa teve 19 saídas em 90 dias')
  })

  it('tells apart areas with the same name in the teams table', () => {
    const html = renderToStaticMarkup(<Teams indicators={insights.indicators} />)
    expect(html).toContain('Institucional · Operação')
    expect(html).toContain('Institucional · Corporativo')
  })
})
