import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { exampleIds, exampleLeaders, examplePeople } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { DraftLeader, leaderOption } from './draft-leader.js'
import { canChangeLeader } from './opening-page.js'

const handlers = {
  current: examplePeople.salesLead,
  load: async () => exampleLeaders,
  change: async () => {},
}

describe('the leader of a draft opening', () => {
  it('shows who leads the opening with a way to change it', () => {
    const html = renderToStaticMarkup(<DraftLeader handlers={handlers} />)
    expect(html).toContain('Quem lidera')
    expect(html).toContain('<b aria-describedby=')
    expect(html).toContain('Pedro Almeida</b>')
    expect(html).toContain('>Trocar</button>')
    expect(html).not.toContain('role="alert"')
  })

  it('names each leader with the teams they lead', () => {
    expect(leaderOption({ ...examplePeople.salesLead, teams: ['Novos Negócios'] })).toBe(
      'Pedro Almeida · Novos Negócios',
    )
    expect(leaderOption({ ...examplePeople.salesLead, teams: ['Vendas', 'Parcerias'] })).toBe(
      'Pedro Almeida · Vendas, Parcerias',
    )
    expect(leaderOption({ ...examplePeople.salesLead, teams: [] })).toBe('Pedro Almeida')
  })

  it('lets only the people team change it', () => {
    expect(canChangeLeader(['people_team'])).toBe(true)
    expect(canChangeLeader(['admin'])).toBe(true)
    expect(canChangeLeader(['manager'])).toBe(false)
    expect(canChangeLeader(['payroll'])).toBe(false)
  })

  it('swaps the leader in the example client and refuses someone who leads no one', async () => {
    const client = createMockRecruitingClient()
    const leaders = await client.listLeaders()
    expect(leaders.map((leader) => leader.name)).toContain('Renato Costa')
    const after = await client.changeManager(exampleIds.sdrOpening, examplePeople.engineeringLead.id)
    expect(after.manager).toEqual(examplePeople.engineeringLead)
    await expect(client.changeManager(exampleIds.sdrOpening, examplePeople.recruiter.id)).rejects.toThrow()
  })
})
