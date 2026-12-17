import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { goalDecisions } from '../decide/decisions.js'
import { present } from '../decide/view.js'
import { managesGoals, overviewSchema } from './api.js'
import { exampleOverview } from './example.js'
import { GoalsView, ProposalCard } from './goals-page.js'
import { MineView } from './mine-page.js'
import { dotOf, mineSections, situation, teamGroups } from './view.js'

const render = (node: ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('goals', () => {
  const overview = exampleOverview()

  it('keeps the example in the shape the server sends', () => {
    expect(overviewSchema.safeParse(overview).success).toBe(true)
  })

  it('puts the teams with a goal at risk first and names the risk', () => {
    const groups = teamGroups(overview.goals)
    expect(groups.map((group) => group.name)).toEqual(['Atendimento', 'Produto', 'Vendas', 'Gente'])
    const [renew] = overview.goals
    if (!renew) throw new Error('example goal missing')
    expect(situation(renew)).toBe('Marcada em risco')
    expect(dotOf(renew)).toBe('risk')
  })

  it('asks Gente before any message leaves, with one primary action', () => {
    const html = render(<GoalsView initial={overview} />)
    expect(html).toContain('Metas que pedem atenção')
    expect(html).toContain('3 avisos para aprovar')
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html).toContain('Aprovar e mandar')
    expect(html).toContain('Ver mensagem')
  })

  it('says what the AI does alone and what waits for approval before the cycle opens', () => {
    const proposal = overview.proposal ?? {
      name: 'Metas do 1º trimestre de 2027',
      startsOn: '2027-01-01',
      endsOn: '2027-03-31',
      updateEveryDays: 14,
      teams: 9,
      previousCycle: null,
    }
    const html = render(<ProposalCard proposal={proposal} onOpened={() => undefined} />)
    expect(html).toContain('A IA propõe abrir Metas do 1º trimestre de 2027')
    expect(html).toContain('Pede a atualização por mensagem a cada 14 dias')
    expect(html).toContain('Cada aviso a uma liderança, para Gente')
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
  })

  it('splits my goals into update and team sections', () => {
    const sections = mineSections(
      overview.goals,
      fixtureSession.person.id,
      overview.reports.map((person) => person.id),
    )
    expect(sections.toUpdate.map((goal) => goal.title)).toEqual(['Fechar o ciclo de avaliação até 15/12'])
    expect(sections.team.map((goal) => goal.person?.name)).toEqual(['Otávio Reis'])
    const html = render(<MineView initial={overview} personId={fixtureSession.person.id} />)
    expect(html).toContain('Salvar atualização')
    expect(html).toContain('Combinar uma meta')
  })

  it('shows the cycle proposal and the alerts in Para decidir', () => {
    expect(managesGoals(fixtureSession)).toBe(true)
    const proposal = {
      name: 'Metas do 1º trimestre de 2027',
      startsOn: '2027-01-01',
      endsOn: '2027-03-31',
      updateEveryDays: 14,
      teams: 9,
      previousCycle: null,
    }
    const decisions = goalDecisions(proposal, overview.alerts)
    expect(decisions).toHaveLength(4)
    const [first, second] = decisions
    if (!first || !second) throw new Error('decisions missing')
    expect(present(first).title).toBe('Abrir Metas do 1º trimestre de 2027')
    expect(present(second).title).toBe('A meta "Renovar 90% das redes" pede atenção')
    expect(present(second).facts[0]?.text).toBe('A IA sugere avisar Lúcia Andrade')
  })
})
