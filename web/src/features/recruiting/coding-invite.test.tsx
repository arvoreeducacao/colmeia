import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { createMockRecruitingClient } from './api/mock.js'
import {
  type CodingInvitable,
  type CodingPlan,
  codingInviteOutcomes,
  maxInvites,
  type RecentPlan,
} from './api/schemas.js'
import { InviteForm, InviteResults, PeoplePicker } from './coding-invite-page.js'
import { QuickInviteForm } from './coding-quick-invite.js'
import { messages } from './messages.js'

const client = createMockRecruitingClient()
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const person = (n: number, change: Partial<CodingInvitable> = {}): CodingInvitable => ({
  applicationId: uuid(n),
  candidateName: `Pessoa ${n}`,
  openingTitle: 'Dev Pleno',
  stageName: 'Conversa',
  waiting: false,
  whatsappClosed: false,
  hasEmail: true,
  ...change,
})
const people = [person(1), person(2, { waiting: true })]
const render = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const challenges = await client.listChallenges('active')
const plan: CodingPlan = {
  challengeIds: [challenges[0]?.id ?? ''],
  minutes: 45,
  locale: 'pt',
  scheduledAt: null,
  format: 'live',
  model: null,
  budgetUsd: 4,
}

describe('inviting to the coding interview', () => {
  it('lists who can be invited and says who already has an invitation', () => {
    const html = render(
      <PeoplePicker
        people={people}
        chosen={new Set([uuid(1)])}
        disabled={false}
        onChange={() => undefined}
      />,
    )
    expect(html).toContain('Dev Pleno · Conversa')
    expect(html).toContain(`Dev Pleno · ${messages.codingInvite.waiting}`)
    expect(html).toContain('1 pessoa escolhida')
  })

  it('stops at the limit of people but lets the chosen ones go', () => {
    const many = Array.from({ length: maxInvites + 1 }, (_, n) => person(n + 1))
    const chosen = new Set(many.slice(0, maxInvites).map((item) => item.applicationId))
    const html = render(
      <PeoplePicker people={many} chosen={chosen} disabled={false} onChange={() => undefined} />,
    )
    expect(html).toContain(`limite de ${maxInvites} pessoas`)
    expect(html.match(/ disabled=""/g)).toHaveLength(1)
  })

  it('opens with a repeated setup and adds up the most the AI can cost', () => {
    const form = (setup: CodingPlan | null, first: string | null, cap = 50) =>
      render(
        <InviteForm
          client={client}
          people={people}
          challenges={challenges}
          plans={[]}
          setup={setup}
          first={first}
          cap={cap}
          onSent={() => undefined}
        />,
      )
    const ready = form(plan, uuid(1))
    expect(ready).toContain('Enviar 1 convite')
    expect(ready).toContain('Gasto máximo de IA')
    expect(ready).toMatch(/US\$\s4,00/)
    expect(ready).toContain('Sonnet 5.5, o padrão do desafio')
    expect(ready).toContain('value="4"')
    expect(form(plan, uuid(1), 3)).toContain('com até duas casas')
    const byDefault = { ...plan, budgetUsd: null }
    const sum = challenges[0]?.budgetUsd ?? 0
    expect(form(byDefault, uuid(1))).toContain(`value="${String(sum).replace('.', ',')}"`)
    expect(form(byDefault, uuid(1), sum - 0.5)).toContain('passa do teto por pessoa')
    expect(form(plan, uuid(99))).toContain(messages.codingInvite.noPeople)
    expect(form(null, uuid(1))).toContain(messages.codingInvite.noPlan)
  })

  it('says before sending when WhatsApp cannot deliver and offers the e-mail', () => {
    const form = (who: CodingInvitable[]) =>
      render(
        <InviteForm
          client={client}
          people={who}
          challenges={challenges}
          plans={[]}
          setup={plan}
          first={uuid(1)}
          cap={50}
          onSent={() => undefined}
        />,
      )
    expect(form([person(1)])).not.toContain('há mais de 24 horas')
    const closed = form([person(1, { whatsappClosed: true })])
    expect(closed).toContain('Pessoa não escreve no WhatsApp há mais de 24 horas.')
    expect(closed).toContain(messages.codingInvite.way)
    expect(closed).toContain(messages.codingInvite.wayHints.emailOnly)
    const alone = form([person(1, { whatsappClosed: true, hasEmail: false })])
    expect(alone).toContain('Pessoa: sem e-mail.')
    expect(alone).not.toContain(messages.codingInvite.way)
  })

  it('tells what happened to each person', () => {
    const results = codingInviteOutcomes.map((outcome, n) => ({ applicationId: uuid(n + 1), outcome }))
    const html = render(<InviteResults results={results} people={people} onAgain={() => undefined} />)
    expect(html).toContain('1 convite enviado')
    for (const outcome of codingInviteOutcomes)
      expect(html).toContain(messages.codingInvite.outcomes[outcome])
  })

  it('repeats a setup in the quick invitation', () => {
    const { scheduledAt: _at, ...terms } = plan
    const setup: RecentPlan = { ...terms, trialId: uuid(50), openingTitle: 'Dev Pleno' }
    const html = render(
      <QuickInviteForm
        client={client}
        people={people}
        challenges={challenges}
        setups={[setup]}
        onSent={() => undefined}
      />,
    )
    expect(html).toContain(challenges[0]?.title)
    expect(html).toContain('45 min · Português')
  })
})
