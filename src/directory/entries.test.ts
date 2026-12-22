import { describe, expect, it } from 'vitest'
import { areaOf, directoryEntries } from './entries.js'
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

  it('skips a grouping team, whatever its case, and is that team for a person directly in it', () => {
    const corporate = team('Corporate', company)
    const people = team('People', corporate)
    const hiring = team('People - Hiring', people)
    const otherCorporate = team(' corporate ', company)
    const support = team('Support', otherCorporate)
    const tree = [...teams, corporate, people, hiring, otherCorporate, support]
    expect(areaOf(people.id, tree, ['Corporate'])).toBe('People')
    expect(areaOf(hiring.id, tree, ['Corporate'])).toBe('People')
    expect(areaOf(support.id, tree, ['Corporate'])).toBe('Support')
    expect(areaOf(corporate.id, tree, ['Corporate'])).toBe('Corporate')
    expect(areaOf(closers.id, tree, ['Corporate'])).toBe('Sales')
    expect(areaOf(hiring.id, tree)).toBe('Corporate')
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
