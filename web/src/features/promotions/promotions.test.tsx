import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { PromotionData, PromotionDetails } from './api.js'
import { draftOf, patchOf } from './correct-proposal.js'
import {
  examplePromotionIds,
  openPromotionsExample,
  payExample,
  promotionExample,
  promotionListExample,
} from './example-data.js'
import { PayFields } from './pay-panel.js'
import { PromotionView, type Viewer } from './promotion-page.js'
import { openRequestOf, ProposeForm } from './propose-dialog.js'
import { TeamPromotionsList, teamPromotions, teamState } from './team-promotions.js'
import {
  approversOf,
  bandPlace,
  changeTitle,
  decisionOf,
  followingSteps,
  movesOf,
  requestState,
  requestTextOf,
  roleLabel,
  stageOf,
} from './view.js'

const today = '2026-12-18'
const marta: Viewer = {
  id: '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e60',
  name: 'Marta Quintela',
  peopleTeam: true,
  payroll: false,
  follows: true,
}
const payroll: Viewer = { ...marta, id: 'dp', name: 'Joana Prates', peopleTeam: false, payroll: true }

const change = (id: string, patch: Partial<PromotionDetails> = {}): PromotionData => {
  const data = promotionExample(id)
  return { ...data, details: { ...data.details, effectiveDate: '2027-01-01', ...patch } }
}

const page = (data: PromotionData, viewer: Viewer = marta) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PromotionView data={data} viewer={viewer} today={today} onChanged={() => {}} />
    </MemoryRouter>,
  )

describe('a position change', () => {
  it('says who becomes what and when, without repeating the level', () => {
    expect(roleLabel({ position: 'SDR', seniority: 'Pleno' })).toBe('SDR Pleno')
    expect(roleLabel({ position: 'SDR Pleno', seniority: 'pleno' })).toBe('SDR Pleno')
    expect(roleLabel({ position: null, seniority: null })).toBeNull()
    const proposal = change(examplePromotionIds.proposal)
    expect(changeTitle(proposal.details)).toBe('Diego Farias vira SDR Pleno em 1 de jan')
    expect(changeTitle({ ...proposal.details, status: 'applied' })).toBe(
      'Diego Farias virou SDR Pleno em 1 de jan',
    )
    expect(changeTitle({ ...proposal.details, to: null, toNames: null, payChange: false })).toBe(
      'Mudança de Diego Farias',
    )
    expect(movesOf(change(examplePromotionIds.told).details).map(({ field }) => field)).toEqual([
      'team',
      'leader',
    ])
  })

  it('shows the request, the change and both decisions to the people team, never the pay', () => {
    const data = change(examplePromotionIds.proposal)
    const html = page(data)
    expect(stageOf(data)).toBe('proposal')
    expect(html).toContain('Bateu a meta em 10 dos 12 meses')
    expect(html).toContain('esperando Gente')
    expect(html).toContain('Pedir ajuste')
    expect(html).toContain('Aprovar')
    expect(html).toContain('Corrigir')
    expect(html).toContain('Só o DP vê o valor')
    expect(html).not.toContain('R$')
  })

  it('keeps the page quiet for who only follows', () => {
    const data = change(examplePromotionIds.leadership, { leadershipDecision: 'none' })
    const viewer = { ...marta, id: 'other', peopleTeam: false, follows: false }
    const html = page(data, viewer)
    expect(decisionOf(data)).toBeNull()
    expect(html).not.toContain('Pedir ajuste')
    expect(html).not.toContain('Cancelar pedido')
    expect(html).toContain('href="/me/team"')
  })

  it('names the leader when the people team approves in their place', () => {
    const html = page(change(examplePromotionIds.leadership))
    expect(html).toContain('Aprovar no lugar de Henrique Bastos')
    expect(html).toContain('Falta Henrique Bastos aprovar')
  })

  it('asks the people team to let the AI write before there is a proposal', () => {
    const data = change(examplePromotionIds.asked, { effectiveDate: null })
    expect(decisionOf(data)).toEqual({ kind: 'draft' })
    expect(page(data)).toContain('Montar a proposta')
    const blocked = { ...data, view: { ...data.view, canDecidePlan: false } }
    expect(decisionOf(blocked)).toBeNull()
  })

  it('lists who approves in order, with the payroll team only when the pay changes', () => {
    const proposal = approversOf(change(examplePromotionIds.proposal), marta)
    expect(proposal.map(({ key, state }) => [key, state])).toEqual([
      ['people', 'current'],
      ['leadership', 'next'],
      ['payroll', 'next'],
    ])
    expect(proposal[0]).toMatchObject({ you: true, name: 'Marta Quintela' })
    const told = approversOf(change(examplePromotionIds.told), marta)
    expect(told.map(({ key, state }) => [key, state])).toEqual([
      ['people', 'done'],
      ['leadership', 'done'],
    ])
  })

  it('leaves the pay step out when the pay stays the same', () => {
    const { steps } = change(examplePromotionIds.told).view
    expect(followingSteps(steps).map(({ step }) => step.key)).toContain('pay')
    expect(followingSteps(steps, false).map(({ step }) => step.key)).not.toContain('pay')
    expect(followingSteps(steps).find(({ step }) => step.key === 'tell')?.state).toBe('current')
    expect(page(change(examplePromotionIds.told))).toContain('Já contei para Nina Castro')
  })
})

describe('the pay', () => {
  const step = (status: 'awaiting_approval' | 'pending' | 'done') => ({
    status,
    canDecide: status === 'awaiting_approval',
  })
  const fields = (status: Parameters<typeof step>[0]) =>
    renderToStaticMarkup(
      <PayFields
        pay={payExample()}
        step={step(status)}
        effectiveDate="2027-01-01"
        save={async () => undefined}
      />,
    )

  it('takes the new salary only when the payroll step waits', () => {
    expect(fields('awaiting_approval')).toContain('Lançar salário')
    expect(fields('awaiting_approval')).toContain('faixa de hoje no cargo novo, 4 pessoas')
    expect(fields('pending')).not.toContain('Lançar salário')
    expect(fields('pending')).toContain('Você lança o valor novo em 1 de jan')
    expect(fields('done')).toContain('Salário novo lançado')
  })

  it('opens the panel for the payroll team only', () => {
    const data = change(examplePromotionIds.pay)
    expect(page(data, payroll)).toContain('pr-pay-bone')
    expect(page(data, marta)).not.toContain('pr-pay-bone')
  })

  it('places a salary in the band', () => {
    expect(bandPlace(3000, 2000, 4000)).toEqual({ left: 50, place: 'in' })
    expect(bandPlace(1000, 2000, 4000)).toEqual({ left: 0, place: 'under' })
    expect(bandPlace(5000, 2000, 4000)).toEqual({ left: 100, place: 'over' })
    expect(bandPlace(2000, 2000, 2000)).toEqual({ left: 50, place: 'in' })
  })
})

describe('asking for a change', () => {
  const { requests } = promotionListExample()
  const diego = requests.find(({ id }) => id === examplePromotionIds.proposal)

  it('points to the open change instead of opening a second one', () => {
    if (!diego?.personId) throw new Error('the example lost a person')
    expect(openRequestOf(requests, diego.personId)).toBe(diego.id)
    expect(openRequestOf([{ ...diego, closedAt: '2026-12-01T00:00:00Z' }], diego.personId)).toBeNull()
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProposeForm
          people={[]}
          requests={requests}
          person={{ id: diego.personId, name: 'Diego Farias' }}
          onOpened={() => {}}
          onClose={() => {}}
        />
      </MemoryRouter>,
    )
    expect(html).toContain(`href="/promotions/${diego.id}"`)
    expect(html).not.toContain('<textarea')
  })

  it('writes the chosen date in the request', () => {
    expect(requestTextOf(' Vira SDR Pleno. ', null)).toBe('Vira SDR Pleno.')
    expect(requestTextOf('Vira SDR Pleno.', '2027-02-01')).toBe(
      'Vira SDR Pleno.\nComeça em 1 de fevereiro de 2027.',
    )
  })

  it('sends only the corrected fields', () => {
    const { details } = change(examplePromotionIds.proposal)
    const before = draftOf(details)
    expect(patchOf(before, before)).toEqual({})
    expect(patchOf(before, { ...before, teamId: 't2', payChange: false })).toEqual({
      teamId: 't2',
      payChange: false,
    })
    expect(patchOf(before, { ...before, effectiveDate: null })).toEqual({})
  })

  it('says in the list who has the next move', () => {
    const states = Object.fromEntries(
      requests.map((request) => [request.id, requestState(request, today).text]),
    )
    expect(states[examplePromotionIds.proposal]).toBe('esperando Gente')
    expect(states[examplePromotionIds.leadership]).toBe('esperando a liderança')
    expect(states[examplePromotionIds.pay]).toBe('esperando o DP')
    expect(states[examplePromotionIds.asked]).toBe('esperando Gente')
  })
})

describe('changes in my team', () => {
  const { requests } = openPromotionsExample()
  const of = (id: string) => {
    const found = requests.find((request) => request.id === id)
    if (!found) throw new Error('the example lost a request')
    return found
  }

  it('keeps the people of the team and what the viewer asked for', () => {
    const lara = of(examplePromotionIds.leadership)
    expect(teamPromotions(requests, 'nobody', {})).toEqual([])
    expect(teamPromotions(requests, 'nobody', { [lara.personId ?? '']: 'Lara' })).toEqual([lara])
    expect(teamPromotions(requests, marta.id, {})).toEqual([of(examplePromotionIds.team)])
    expect(teamPromotions([{ ...lara, kind: 'offboarding' }], lara.requestedBy ?? '', {})).toEqual([])
  })

  it('asks the leader to approve or to tell the person, and never to approve an own request', () => {
    const lara = of(examplePromotionIds.leadership)
    expect(teamState(lara, 'henrique', today)).toMatchObject({
      text: 'espera a sua aprovação',
      mine: true,
    })
    expect(teamState(lara, lara.requestedBy ?? '', today)).toMatchObject({
      text: 'esperando a liderança',
      mine: false,
    })
    const team = { ...of(examplePromotionIds.team), anchorDate: '2027-01-01' }
    expect(teamState(team, marta.id, today).text).toBe('conte para a pessoa antes de 1 de jan')
  })

  it('shows nothing when no change is open', () => {
    const render = (list: typeof requests) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <TeamPromotionsList requests={list} viewerId={marta.id} names={{}} today={today} />
        </MemoryRouter>,
      )
    expect(render([])).toBe('')
    expect(render(requests)).toContain(`href="/promotions/${examplePromotionIds.team}"`)
  })
})
