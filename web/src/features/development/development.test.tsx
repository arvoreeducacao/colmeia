import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { exampleCycle, exampleCycles } from '../reviews/performance-example.js'
import { contentOf, DevelopmentRequestError } from './api.js'
import { exampleCandidates, exampleMine, examplePlan, examplePlans } from './example.js'
import { candidateLabel, createError, NewPlanForm } from './new-plan.js'
import { PlanView } from './plan-view.js'
import { firstState, inState, OpenCycleLine, openCycleOf, PlansTable, sortPlans } from './plans-page.js'

const render = (node: ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('development plans list', () => {
  it('opens on the stalled plans and puts them first', () => {
    const plans = examplePlans()
    expect(firstState(plans)).toBe('stalled')
    expect(plans.filter((plan) => inState(plan, 'stalled')).map((plan) => plan.id)).toEqual([
      'plan-caio',
      'plan-helena',
    ])
    expect(sortPlans(plans)[0]?.stalled).not.toBe(null)
    const html = render(<PlansTable plans={plans} />)
    expect(html).toContain('Ação atrasada')
    expect(html).toContain('Liderança sem aprovar')
  })

  it('counts drafts in waiting for approval', () => {
    const drafting = examplePlans().find((plan) => plan.status === 'drafting')
    expect(drafting && inState(drafting, 'to_approve')).toBe(true)
  })
})

describe('development plan view', () => {
  it('shows the draft, the mentor suggestion and the approve button to the leader', () => {
    const plan = examplePlan('plan-bruna')
    const html = render(<PlanView plan={plan} onChanged={() => {}} />)
    expect(html).toContain('Aprovar o PDI')
    expect(html).toContain('Mentoria sugerida')
    expect(html).toContain('Paula Rocha')
    expect(html).toContain('Reunião de resultado · 14/10')
    expect(html.match(/Escrita pela IA/g)).toHaveLength(plan.content?.goals.length ?? 0)
    expect(html.match(/dv-ai-field e-ai-draft"/g)).toHaveLength(plan.aiWritten.length)
    expect(html).toContain('Escolher outra pessoa')
    expect(html).not.toMatch(/type="date"/)
  })

  it('lets the person mark actions without editing', () => {
    const [plan] = exampleMine()
    if (!plan) throw new Error('no example')
    const html = render(<PlanView plan={plan} onChanged={() => {}} />)
    expect(html).not.toContain('Aprovar o PDI')
    expect(html).toContain('role="checkbox"')
    expect(html).not.toContain('Mentoria sugerida')
    expect(html).not.toContain('Escrita pela IA')
  })

  it('speaks to the person on their own plan', () => {
    const [plan] = exampleMine()
    if (!plan) throw new Error('no example')
    const html = render(<PlanView plan={plan} self onChanged={() => {}} />)
    expect(html).toContain('A IA fala com você no Slack em')
  })

  it('sends back only the fields the API takes', () => {
    const content = contentOf(examplePlan('plan-bruna'))
    expect(Object.keys(content.goals[0]?.actions[0] ?? {})).not.toContain('trackTitle')
  })
})

describe('new development plan', () => {
  it('lists the people with their team and says when nobody is left', () => {
    const html = render(
      <NewPlanForm candidates={exampleCandidates()} onCreated={() => {}} onCancel={() => {}} />,
    )
    expect(html).toContain('Escolha a pessoa')
    expect(html).toContain('Criar PDI')
    expect(candidateLabel(exampleCandidates()[0] as never)).toBe('Lara Mendes · Vendas')
    const none = render(<NewPlanForm candidates={[]} onCreated={() => {}} onCancel={() => {}} />)
    expect(none).toContain('já têm um PDI aberto')
  })

  it('shows the agent drafting the new plan, flashes its row and opens it in the tab that has it', () => {
    const plans = examplePlans()
    const drafting = plans.find((plan) => plan.status === 'drafting')
    if (!drafting) throw new Error('no drafting example')
    const html = render(<PlansTable plans={plans} fresh={drafting.id} />)
    expect(html).toContain('A IA está rascunhando')
    expect(html).toContain('e-ai-mark is-working')
    expect(html).toContain('e-enter e-fresh')
  })

  it('puts the action in the empty list', () => {
    const html = render(<PlansTable plans={[]} onCreate={() => {}} />)
    expect(html).toContain('Nenhum PDI ainda.')
    expect(html).toContain('Novo PDI')
    expect(html).toContain('<th')
    expect(html).not.toContain('Para começar antes')
  })

  it('shows the open review cycle under an empty list', () => {
    const cycle = exampleCycle(openCycleOf(exampleCycles())?.id ?? '', fixtureSession)
    expect(openCycleOf(exampleCycles())?.status).toBe('open')
    const html = render(<OpenCycleLine cycle={cycle} scope="team" />)
    expect(html).toContain(`${cycle.counts.signed} de ${cycle.counts.inCycle} avaliações assinadas`)
    expect(html).toContain(`href="/me/team/reviews/${cycle.id}"`)
  })

  it('tells apart a person who already has a plan', () => {
    expect(createError(new DevelopmentRequestError(409, 'invalid_state'))).toBe(
      'Essa pessoa já tem um PDI aberto.',
    )
    expect(createError(new Error('x'))).toBe('Não deu para criar o PDI. Tente de novo.')
  })
})
