import { describe, expect, it } from 'vitest'
import { areaOf, directoryEntries, lookupEntry } from './entries.js'
import { person, team } from './fixtures.js'

const company = team('Board')
const sales = team(' Sales ', company)
const closers = team('Sales - Closers', sales)
const closersSouth = team('Sales - Closers', closers)
const finance = team('Finance')
const teams = [company, sales, closers, closersSouth, finance]

describe('areaOf', () => {
  it('is the root itself for a person in a root team', () => {
    expect(areaOf(company.id, teams)).toBe('Board')
    expect(areaOf(finance.id, teams)).toBe('Finance')
  })

  it('is the team just below the root, trimmed', () => {
    expect(areaOf(sales.id, teams)).toBe('Sales')
  })

  it('walks up deeper teams, even with repeated names', () => {
    expect(areaOf(closers.id, teams)).toBe('Sales')
    expect(areaOf(closersSouth.id, teams)).toBe('Sales')
  })

  it('is null without a team or with an unknown team', () => {
    expect(areaOf(null, teams)).toBeNull()
    expect(areaOf('00000000-0000-4000-8000-999999999999', teams)).toBeNull()
  })

  it('stops on a loop in the tree', () => {
    const first = team('First')
    const second = team('Second', first)
    first.parentId = second.id
    expect(areaOf(second.id, [first, second])).toBe('Second')
  })
})

describe('directoryEntries', () => {
  it('lists people who did not leave, with the area and a manager who did not leave', () => {
    const lead = person('Lead@Example.com', { team: sales })
    const gone = person('gone@example.com', { team: sales, status: 'offboarded' })
    const ana = person('ana@example.com', { team: closersSouth, leader: lead })
    const bia = person('bia@example.com', { team: null, leader: gone, status: 'on_leave' })
    expect(directoryEntries([lead, gone, ana, bia], teams)).toEqual([
      { email: 'lead@example.com', area: 'Sales', managerEmail: null },
      { email: 'ana@example.com', area: 'Sales', managerEmail: 'lead@example.com' },
      { email: 'bia@example.com', area: null, managerEmail: null },
    ])
  })
})

describe('lookupEntry', () => {
  const lead = person('lead@example.com', { team: sales })
  const ana = person('ana@example.com', { team: closers, leader: lead })
  const caio = person('caio@example.com', { team: closers, leader: lead, status: 'offboarded' })
  const bia = person('bia@example.com', { team: closers, leader: lead })
  const people = [lead, ana, caio, bia]

  it('answers the person with the people who report to them', () => {
    expect(lookupEntry(' LEAD@example.com ', people, teams)).toEqual({
      person: { email: 'lead@example.com', area: 'Sales', managerEmail: null },
      reports: ['ana@example.com', 'bia@example.com'],
    })
  })

  it('answers nothing for an unknown or offboarded person', () => {
    expect(lookupEntry('nobody@example.com', people, teams)).toEqual({ person: null, reports: [] })
    expect(lookupEntry('caio@example.com', people, teams)).toEqual({ person: null, reports: [] })
  })
})
