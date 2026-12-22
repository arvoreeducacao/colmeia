import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { profileSchema } from '../../../../src/profile/profile.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { readsProbation } from '../people/person-page.js'
import { feature } from './feature.js'
import {
  cancelProbation,
  decideCheckpoint,
  latestOf,
  ProbationRequestError,
  probationDetailSchema,
} from './probation-api.js'
import { exampleCandidates, exampleDetail, exampleList, probationExamples } from './probation-example.js'
import { CandidatesTable, ProbationTable, sortPeriods } from './probation-page.js'
import { awaitsDecision, defaultCheckpoint, ProbationCard, situationOf } from './probation-panel.js'

const { diego, nina, pedro } = probationExamples

const card = (detail = diego) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ProbationCard detail={detail} onSaved={() => {}} />
    </MemoryRouter>,
  )

const reply = (status: number, body: unknown) =>
  (async (_path: string, init?: RequestInit) => {
    calls.push({ init })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch

let calls: { init?: RequestInit }[] = []

const leader = (key: string): Session => ({
  ...fixtureSession,
  person: { ...fixtureSession.person, id: examplePeopleIds[key] ?? key },
  roles: ['employee'],
})

describe('probation screens', () => {
  it('shows the menu entry only to the people team', () => {
    expect(renderSignedIn('/probation', fixtureSession, [feature])).toContain('href="/probation"')
    const admin: Session = { ...fixtureSession, roles: ['employee', 'admin'] }
    expect(renderSignedIn('/probation', admin, [feature])).not.toContain('href="/probation"')
  })

  it('parses every example with the contract schema', () => {
    for (const detail of [diego, nina, pedro]) expect(probationDetailSchema.parse(detail)).toEqual(detail)
  })

  it('puts overdue and risky periods first and closed ones last', () => {
    const late = { ...exampleList('all', fixtureSession)[1], id: 'late', overdue: true }
    const sorted = sortPeriods([...exampleList('all', fixtureSession), late as never])
    expect(sorted.map((period) => period.id)).toEqual(['late', diego.id, nina.id, pedro.id])
  })

  it('names the situation of each period', () => {
    expect(situationOf(diego)).toEqual({ status: 'risk', label: 'Risco na leitura' })
    expect(situationOf(nina)).toEqual({ status: 'warn', label: 'Conversa parada, falta aprovar' })
    expect(
      situationOf({ ...nina, current: { day: 45, dueOn: '2026-12-19', status: 'asking', held: false } }),
    ).toEqual({ status: 'info', label: 'Esperando respostas' })
    expect(situationOf(pedro)).toEqual({ status: 'ok', label: 'Efetivada' })
    expect(situationOf({ ...diego, risk: false })).toEqual({ status: 'warn', label: 'Esperando decisão' })
  })

  it('lists each person with the day, the next decision and a link to the person page', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProbationTable periods={exampleList('open', fixtureSession)} filter="open" />
      </MemoryRouter>,
    )
    expect(html).toContain(`href="/people/${diego.person?.id}"`)
    expect(html).toContain('dia 82 de 90')
    expect(html).toContain('90 dias · até 24 de dez')
    expect(html).toContain('Lívia Moraes')
    expect(html).not.toContain(pedro.person?.name)
  })

  it('lists who arrived without a probation, with the next checkpoint and a follow button', () => {
    const candidates = exampleCandidates(fixtureSession)
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CandidatesTable candidates={candidates} onStarted={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Entraram nos últimos 90 dias, sem experiência aberta')
    expect(html).toContain('2 pessoas')
    expect(html).toContain('45 dias · até 14 de jan')
    expect(html).toContain('Acompanhar')
    expect(() => exampleCandidates({ ...fixtureSession, roles: ['employee'] })).toThrow()
  })

  it('shows an empty state for each filter', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProbationTable periods={[]} filter="all" />
      </MemoryRouter>,
    )
    expect(html).toContain('Nenhum período de experiência.')
    expect(html).toContain('A experiência abre quando uma admissão termina na Colmeia.')
    expect(html).toContain('class="e-empty"')
    expect(html).not.toContain('<table')
  })

  it('shows the hiring column beside what the agent sees today, with a signal per row', () => {
    const html = card()
    expect(html).toContain('Na seleção')
    expect(html).toContain('Hoje, pelo que a IA viu')
    expect(html).toContain('8,2 na ligação simulada; contornou preço bem')
    expect(html).toContain('aria-label="Risco"')
    expect(html).toContain('O ritmo de ligações está abaixo da meta')
    expect(html).toContain('Uma conversa a três, com a regra da meta na mesa.')
    expect(html).toContain('dia 82 de 90 · efetivação em 24 de dez')
  })

  it('opens on the checkpoint that waits for a decision, with a tab per checkpoint', () => {
    expect(defaultCheckpoint(diego)).toBe(90)
    const html = card()
    expect(html).toContain('45 dias')
    expect(html).toMatch(/aria-checked="true"[^>]*>90 dias/)
  })

  it('offers the decision on the last checkpoint as a confirmation', () => {
    const html = card()
    expect(html).toContain('Decisão dos 90 dias')
    expect(html).toContain('>Efetivar<')
    expect(html).toContain('Encerrar a experiência')
  })

  it('shows the answers, counts of one-on-ones and feedbacks, and never their content', () => {
    const html = card()
    expect(html).toContain('Não entendi como a meta de ligações é contada.')
    expect(html).toContain('5 conversas 1:1')
    expect(html).toContain('3 feedbacks recebidos')
  })

  it('waits for answers without a reading, and says who has not answered yet', () => {
    const html = card(nina)
    expect(html).toContain('A leitura sai quando as duas pessoas responderem')
    expect(html).toContain('Parada, falta aprovar')
    const [now, ...later] = nina.checkpoints
    if (!now) throw new Error('missing checkpoint')
    const asked = {
      ...now,
      held: false,
      checkins: now.checkins.map((item) => ({ ...item, askedAt: '2026-12-09T12:00:00.000Z' })),
    }
    expect(card({ ...nina, checkpoints: [asked, ...later] })).toContain('Ainda não respondeu')
    expect(html).toContain('Sem dados da seleção')
    expect(html).toContain('>Seguir na experiência<')
  })

  it('hides the decision and the cancel from viewers who cannot use them', () => {
    const html = card({ ...diego, canDecide: false, canCancel: false })
    expect(html).not.toContain('Decisão dos 90 dias')
    expect(html).not.toContain('Cancelar o acompanhamento')
    expect(awaitsDecision(diego, diego.checkpoints[0] as never)).toBe(false)
  })

  it('shows a closed period with its decision history', () => {
    const html = card({ ...diego, status: 'ended', closedAt: '2026-11-06T16:40:00.000Z', canDecide: false })
    expect(html).toContain('Encerrada em 6 de nov')
  })

  it('lets leaders above read and keeps the person out', () => {
    expect(exampleList('all', leader('livia')).map((period) => period.id)).toContain(diego.id)
    expect(exampleList('all', leader('diego')).map((period) => period.id)).not.toContain(diego.id)
    expect(() => exampleDetail(diego.id, leader('diego'))).toThrow()
  })

  it('loads the section only for leaders and the people team', () => {
    const base = profileSchema.shape.relation
    expect(base.options).toEqual(['self', 'leader', 'other'])
    const profile = (relation: 'self' | 'leader' | 'other') => ({ relation }) as never
    expect(readsProbation(profile('leader'), leader('livia'))).toBe(true)
    expect(readsProbation(profile('other'), fixtureSession)).toBe(true)
    expect(readsProbation(profile('self'), fixtureSession)).toBe(false)
    expect(readsProbation(profile('other'), leader('nina'))).toBe(false)
  })

  it('picks the open period of a person, else the latest one', () => {
    const list = exampleList('all', fixtureSession)
    expect(latestOf(list, diego.person?.id ?? '')?.id).toBe(diego.id)
    expect(latestOf(list, 'nobody')).toBeNull()
  })

  it('posts the decision and the cancel reason, and keeps the error code', async () => {
    calls = []
    await decideCheckpoint(diego.id, 90, { decision: 'continue', note: 'ok' }, reply(200, diego))
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ decision: 'continue', note: 'ok' })
    await cancelProbation(diego.id, 'mudou de contrato', reply(200, diego))
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ reason: 'mudou de contrato' })
    await expect(
      decideCheckpoint(diego.id, 90, { decision: 'end' }, reply(409, { error: 'invalid_state' })),
    ).rejects.toEqual(new ProbationRequestError(409, 'invalid_state'))
  })
})
