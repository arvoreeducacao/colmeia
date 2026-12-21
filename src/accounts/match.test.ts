import { describe, expect, it } from 'vitest'
import { matchAccounts } from './match.js'
import type { ExternalAccount } from './types.js'

const people = [
  { id: 'p1', name: 'Bruno Tavares', preferredName: null, workEmail: 'bruno.tavares@example.com' },
  { id: 'p2', name: 'Ana Prado da Silva', preferredName: 'Ana Prado', workEmail: 'ana@example.com' },
  { id: 'p3', name: 'Lia Fontes', preferredName: null, workEmail: 'lia@example.com' },
  { id: 'p4', name: 'Lia Fontes', preferredName: null, workEmail: 'lia.f@example.com' },
]

const account = (overrides: Partial<ExternalAccount>): ExternalAccount => ({
  id: crypto.randomUUID(),
  emails: [],
  name: null,
  login: null,
  active: true,
  ...overrides,
})

describe('matchAccounts', () => {
  it('matches by work e-mail first, any case and any alias', () => {
    const result = matchAccounts(people, [
      account({ emails: ['outro@example.com', 'BRUNO.TAVARES@example.com'] }),
    ])
    expect([...result.holders.keys()]).toEqual(['p1'])
    expect(result.strays).toEqual([])
  })

  it('falls back to the full name without accents, and to the login against the e-mail', () => {
    const result = matchAccounts(people, [
      account({ login: 'anaprado-gh', name: 'Âna  Prado' }),
      account({ login: 'bruno-tavares', name: null }),
    ])
    expect([...result.holders.keys()].sort()).toEqual(['p1', 'p2'])
  })

  it('leaves an account without a person when the name is shared or unknown', () => {
    const result = matchAccounts(people, [
      account({ name: 'Lia Fontes', login: 'lfontes' }),
      account({ emails: ['contato@example.com'], name: 'Contato' }),
    ])
    expect(result.holders.size).toBe(0)
    expect(result.strays).toHaveLength(2)
  })

  it('skips accounts that are suspended or deleted', () => {
    const result = matchAccounts(people, [account({ emails: ['lia@example.com'], active: false })])
    expect(result.holders.size).toBe(0)
    expect(result.strays).toEqual([])
  })

  it('gives an account matched to a former record to the current person with the same name', () => {
    const records = [
      {
        id: 'old',
        name: 'Pedro Adas',
        preferredName: null,
        workEmail: 'pedroadas@example.com',
        status: 'offboarded' as const,
      },
      {
        id: 'now',
        name: 'Pedro Adas',
        preferredName: null,
        workEmail: 'pedro.garcia@example.com',
        status: 'active' as const,
      },
    ]
    const result = matchAccounts(records, [account({ login: 'pedroadas' })])
    expect([...result.holders.keys()]).toEqual(['now'])
  })

  it('keeps an account on a former record when nobody current has that name', () => {
    const records = [
      {
        id: 'old',
        name: 'Rita Lobo',
        preferredName: null,
        workEmail: 'rita@example.com',
        status: 'offboarded' as const,
      },
    ]
    const result = matchAccounts(records, [account({ emails: ['rita@example.com'] })])
    expect([...result.holders.keys()]).toEqual(['old'])
  })

  it('matches a company e-mail alias by the words of the name, and says how', () => {
    const records = [
      { id: 'lu', name: 'Luiza Barros Tavares', preferredName: null, workEmail: 'luiza.tavares@example.com' },
      ...people,
    ]
    const alias = account({ emails: ['luiza.barros@example.com'], name: 'luiza.barros' })
    const result = matchAccounts(records, [alias])
    expect([...result.holders.keys()]).toEqual(['lu'])
    expect(result.how.get(alias)).toBe('alias')
  })

  it('does not give a company e-mail of somebody else to a person only because the name is the same', () => {
    const records = [
      {
        id: 'gone',
        name: 'Rosa Lima',
        preferredName: null,
        workEmail: 'rosa.lima@example.com',
        status: 'offboarded' as const,
      },
      {
        id: 'here',
        name: 'Rosa Prado Lima',
        preferredName: null,
        workEmail: 'rosa.prado@example.com',
        status: 'active' as const,
      },
    ]
    const result = matchAccounts(records, [account({ emails: ['rosa.lima@example.org'], name: 'Rosa Lima' })])
    expect([...result.holders.keys()]).toEqual(['gone'])
    const sameDomain = account({ emails: ['rosa.lima2@example.com'], name: 'Rosa Lima' })
    const unsure = matchAccounts(records, [sameDomain])
    expect(unsure.holders.size).toBe(0)
    expect(unsure.strays).toEqual([sameDomain])
  })

  it('still matches by name an account whose e-mail is outside the company', () => {
    const personal = account({ emails: ['bt1990@mail.test'], name: 'Bruno Tavares' })
    const result = matchAccounts(people, [personal])
    expect([...result.holders.keys()]).toEqual(['p1'])
    expect(result.how.get(personal)).toBe('name')
  })
})
