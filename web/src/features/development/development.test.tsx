import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { contentOf } from './api.js'
import { exampleMine, examplePlan, examplePlans } from './example.js'
import { PlanView } from './plan-view.js'
import { firstState, inState, PlansTable, sortPlans } from './plans-page.js'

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
