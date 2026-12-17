import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { insightsSchema } from '../../../../src/insights/model.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { indicatorDecisions } from '../decide/decisions.js'
import { present } from '../decide/view.js'
import { readsIndicators } from './api.js'
import { exampleDecision, exampleInsights } from './example.js'
import { IndicatorsView, Kpis, Recruiting, WeeklyNote } from './indicators-page.js'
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
    expect(findingWhy(exits)).toContain('No período anterior foram 1.')
    expect(findingTitle(stuck)).toBe('4 candidaturas paradas em Conversa com líder')
  })

  it('counts the change and the conversion', () => {
    expect(changeText(152, 147, 90)).toBe('+5 em 90 dias')
    expect(changeText(10, 12, 90)).toBe('−2 em 90 dias')
    expect(changeText(10, 10, 90)).toBe('igual há 90 dias')
    const stage = { key: 'b', name: 'B', reached: 6, now: 2, medianDays: 3, stuck: 0 }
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
    expect(html).toContain('Nada sai para ninguém até você aprovar')
    expect(html).toContain('Aprovar e mandar')
    expect(html).toContain('A IA manda uma mensagem para Lívia Moraes no Slack.')
    expect(html).toContain('A IA já cuida disso sozinha.')
    expect(renderToStaticMarkup(<WeeklyNote note={null} />)).toContain('A IA escreve a primeira leitura')
  })

  it('shows the funnel of each open opening', () => {
    const html = renderToStaticMarkup(<Recruiting indicators={insights.indicators} />)
    expect(html).toContain('SDR Júnior')
    expect(html).toContain('Conversão')
    const empty = { ...insights.indicators, recruiting: { openings: [] } }
    expect(renderToStaticMarkup(<Recruiting indicators={empty} />)).toContain('Nenhuma vaga aberta agora.')
  })

  it('renders the whole page body', () => {
    expect(renderToStaticMarkup(<IndicatorsView data={insights} />)).toContain('Times')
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
})
