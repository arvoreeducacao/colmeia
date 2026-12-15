import { describe, expect, it } from 'vitest'
import { createFakeGateway } from '../../agents/fake-gateway.js'
import { employee, ids, memoryPeople, peopleTeam, person } from '../testing.js'
import { SecurityAgent, SecurityAgentError } from './agent.js'
import { parseTechEmails } from './config.js'
import { securityAgentFeature } from './reply.js'

const people = memoryPeople([
  person(ids.peopleLead, 'Lia Fontes', { workEmail: 'lia@empresa.com.br' }),
  person(ids.bruno, 'Bruno Tavares', { workEmail: 'bruno@empresa.com.br' }),
])

const scam = 'Confirme sua senha em https://empresa-conta.net hoje'

describe('security agent', () => {
  it('answers with the rules verdict and the model reply', async () => {
    const gateway = createFakeGateway({ [securityAgentFeature]: { reply: 'Não clique.' } })
    const agent = new SecurityAgent({
      people,
      gateway,
      orgDomain: 'empresa.com.br',
      reportEmail: 'seguranca@empresa.com.br',
      techEmails: [],
    })
    const answer = await agent.answer(employee, scam)
    expect(answer).toMatchObject({
      verdict: 'likely_scam',
      compromised: false,
      reply: 'Não clique.',
      reportEmail: 'seguranca@empresa.com.br',
      technical: null,
    })
    expect(answer.signals).toContain('credential')
  })

  it('leaves the reply empty without a gateway so the screen writes it from the rules', async () => {
    const agent = new SecurityAgent({
      people,
      orgDomain: 'empresa.com.br',
      reportEmail: null,
      techEmails: [],
    })
    expect((await agent.answer(employee, scam)).reply).toBeNull()
  })

  it('shows the technical detail only to the listed tech people', async () => {
    const agent = new SecurityAgent({
      people,
      orgDomain: 'empresa.com.br',
      reportEmail: null,
      techEmails: parseTechEmails(' LIA@empresa.com.br, nobody, lia@empresa.com.br'),
    })
    expect((await agent.answer(peopleTeam, scam)).technical).toEqual({
      domains: ['empresa-conta.net'],
      urls: 1,
    })
    expect((await agent.answer(employee, scam)).technical).toBeNull()
  })

  it('limits how many questions a person asks per window', async () => {
    let now = new Date('2026-12-15T12:00:00Z')
    const agent = new SecurityAgent({
      people,
      orgDomain: 'empresa.com.br',
      reportEmail: null,
      techEmails: [],
      limit: { max: 2, windowMs: 60_000 },
      now: () => now,
    })
    await agent.answer(employee, 'oi')
    await agent.answer(employee, 'oi')
    await expect(agent.answer(employee, 'oi')).rejects.toBeInstanceOf(SecurityAgentError)
    await agent.answer(peopleTeam, 'oi')
    now = new Date('2026-12-15T12:01:01Z')
    await expect(agent.answer(employee, 'oi')).resolves.toMatchObject({ verdict: 'safe' })
  })

  it('reads the tech list from a comma separated value', () => {
    expect(parseTechEmails(undefined)).toEqual([])
    expect(parseTechEmails('a@x.com, B@x.com ,a@x.com')).toEqual(['a@x.com', 'b@x.com'])
  })
})
