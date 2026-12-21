import { describe, expect, it } from 'vitest'
import { lines, people } from './fixtures.js'
import {
  canAgentRead,
  canRead,
  canReadAssessment,
  canReadConversation,
  canReadDevelopmentSummary,
} from './policy.js'
import type { Role, Tier } from './types.js'

const viewer = (personId: string, ...roles: Role[]) => ({ personId, roles: ['employee', ...roles] as Role[] })

const self = viewer(people.analyst)
const manager = viewer(people.manager)
const director = viewer(people.director)
const peer = viewer(people.peer)
const peopleTeam = viewer(people.peopleTeam, 'people_team')
const payroll = viewer(people.payroll, 'payroll')
const recipient = viewer(people.recipient, 'listening_recipient')
const admin = viewer(people.admin, 'admin')

const expected: Record<Tier, Record<string, boolean>> = {
  general: {
    self: true,
    manager: true,
    director: true,
    peer: true,
    peopleTeam: true,
    payroll: true,
    recipient: true,
    admin: true,
  },
  personal: {
    self: true,
    manager: false,
    director: false,
    peer: false,
    peopleTeam: true,
    payroll: true,
    recipient: false,
    admin: false,
  },
  pay: {
    self: true,
    manager: false,
    director: false,
    peer: false,
    peopleTeam: false,
    payroll: true,
    recipient: false,
    admin: false,
  },
  health: {
    self: true,
    manager: false,
    director: false,
    peer: false,
    peopleTeam: false,
    payroll: true,
    recipient: false,
    admin: false,
  },
  self_declared: {
    self: true,
    manager: false,
    director: false,
    peer: false,
    peopleTeam: false,
    payroll: false,
    recipient: false,
    admin: false,
  },
  development: {
    self: true,
    manager: true,
    director: true,
    peer: false,
    peopleTeam: false,
    payroll: false,
    recipient: false,
    admin: false,
  },
  listening: {
    self: false,
    manager: false,
    director: false,
    peer: false,
    peopleTeam: false,
    payroll: false,
    recipient: true,
    admin: false,
  },
}

const viewers = { self, manager, director, peer, peopleTeam, payroll, recipient, admin }

describe('access policy', () => {
  for (const [tier, byViewer] of Object.entries(expected)) {
    for (const [name, allowed] of Object.entries(byViewer)) {
      it(`${name} ${allowed ? 'reads' : 'does not read'} ${tier} data of an analyst`, () => {
        const current = viewers[name as keyof typeof viewers]
        expect(canRead(current, people.analyst, tier as Tier, lines)).toBe(allowed)
      })
    }
  }

  it('gives the admin role nothing beyond general data', () => {
    const sensitive: Tier[] = ['personal', 'pay', 'health', 'self_declared', 'development', 'listening']
    for (const tier of sensitive) expect(canRead(admin, people.analyst, tier, lines)).toBe(false)
  })

  it('lets only the people in a conversation read its content, never the people team or leaders above', () => {
    const oneOnOne = [people.manager, people.analyst]
    expect(canReadConversation(manager, oneOnOne)).toBe(true)
    expect(canReadConversation(self, oneOnOne)).toBe(true)
    for (const other of [director, peer, peopleTeam, payroll, recipient, admin]) {
      expect(canReadConversation(other, oneOnOne)).toBe(false)
    }
  })

  it('lets the people team follow development summaries and alerts without reading development data', () => {
    expect(canRead(peopleTeam, people.analyst, 'development', lines)).toBe(false)
    for (const reader of [self, manager, director, peopleTeam]) {
      expect(canReadDevelopmentSummary(reader, people.analyst, lines)).toBe(true)
    }
    for (const other of [peer, payroll, recipient, admin]) {
      expect(canReadDevelopmentSummary(other, people.analyst, lines)).toBe(false)
    }
  })

  it('lets leaders above and the people team read an assessment of a person, never the person', () => {
    expect(canReadAssessment(manager, people.analyst, lines)).toBe(true)
    expect(canReadAssessment(director, people.analyst, lines)).toBe(true)
    expect(canReadAssessment(peopleTeam, people.analyst, lines)).toBe(true)
    for (const other of [self, peer, payroll, recipient, admin]) {
      expect(canReadAssessment(other, people.analyst, lines)).toBe(false)
    }
    expect(canReadAssessment(viewer(people.peopleTeam, 'people_team'), people.peopleTeam, lines)).toBe(false)
  })
})

describe('canAgentRead', () => {
  it('lets the admission agent read only the salary', () => {
    expect(canAgentRead('admission', 'salary')).toBe(true)
    expect(canAgentRead('admission', 'phone')).toBe(false)
    expect(canAgentRead('recruiting', 'salary')).toBe(false)
  })

  it('lets the access agent read only the personal e-mail', () => {
    expect(canAgentRead('access', 'personal_email')).toBe(true)
    for (const field of ['phone', 'cpf', 'address', 'salary', 'birth_date'])
      expect(canAgentRead('access', field)).toBe(false)
  })
})
