import { CoreEventBus } from '../core/events.js'
import type { Person, Position, Team, TimelineEvent } from '../core/types.js'
import type { CoreWriter } from './apply.js'

type EmployeeInput = {
  id: number
  name: string
  email: string | null
  resignated?: boolean
  socialName?: string
  telephone?: string
  birthDate?: string
  address?: string
  admissionDate?: string | null
  workleave?: { startDate: string; endDate: string | null }
  position?: { id: number; name: string }
  positionHistory?: { position: { id: number; name: string }; startDate: string }[]
  roleLevelHistory?: { roleLevel: number; startDate: string; reason?: string }[]
  teams?: number[]
  exMembers?: { team: number; memberStartDate: string; memberEndDate: string }[]
  leaders?: number[]
}

export function employee(input: EmployeeInput) {
  return {
    id: input.id,
    name: input.name,
    socialName: input.socialName ?? null,
    contactEmail: input.email,
    telephone: input.telephone ?? null,
    birthDate: input.birthDate ?? null,
    address: input.address ?? null,
    admissionDate: input.admissionDate === undefined ? '2024-02-01' : input.admissionDate,
    resignated: input.resignated ?? false,
    workleave: input.workleave ?? null,
    position: input.position ?? null,
    positionHistory: input.positionHistory ?? [],
    roleLevelHistory: (input.roleLevelHistory ?? []).map((entry) => ({ reason: null, ...entry })),
    teams: (input.teams ?? []).map((id) => ({ id, name: `team ${id}` })),
    exMembers: (input.exMembers ?? []).map((member) => ({ ...member, reason: 'free text', type: 'MOVED' })),
    leaders: (input.leaders ?? []).map((id) => ({ id, contactEmail: null })),
    cpf: '00000000000',
  }
}

const analyst = { id: 900, name: 'Analista de Dados' }
const head = { id: 901, name: 'Head de Produto' }

export function exampleExport() {
  return {
    source: 'teamguide',
    takenAt: '2026-12-16T12:00:00.000Z',
    teams: [
      { id: 12, name: 'Dados', parentId: 11, leader: { id: 2, contactEmail: 'bruno@example.com' } },
      { id: 10, name: 'Empresa', parentId: null, leader: null },
      { id: 11, name: 'Produto', parentId: 10, leader: { id: 1, contactEmail: 'ana@example.com' } },
      { id: 13, name: 'Antigo', parentId: 10, leader: { id: 77, contactEmail: null } },
    ],
    roleLevels: [
      { id: 50, name: 'Pleno' },
      { id: 51, name: 'Sênior' },
      { id: 52, name: 'Liderança' },
    ],
    contractTypes: [{ id: 2, name: 'CLT' }],
    resignations: [
      {
        employee: 4,
        date: '2025-06-30',
        type: 'FIRED',
        reasonType: 'Nova oportunidade',
        lastTeam: 12,
        lastSalary: { value: 1 },
      },
      { employee: 6, date: '2023-03-31', type: 'LEFT', reasonType: null, lastTeam: 12 },
    ],
    employees: [
      employee({
        id: 3,
        name: 'Carla Souza',
        email: 'carla@example.com',
        telephone: '+55 11 90000-0003',
        birthDate: '1990-05-01',
        address: 'Rua Inventada, 3',
        position: analyst,
        positionHistory: [
          { position: { id: 899, name: 'Estagiária de Dados' }, startDate: '2024-02-01' },
          { position: analyst, startDate: '2025-03-01' },
        ],
        roleLevelHistory: [
          { roleLevel: 50, startDate: '2025-03-01', reason: 'Promoção' },
          { roleLevel: 51, startDate: '2026-04-01', reason: 'Alteração de nível' },
        ],
        teams: [12, 11],
        exMembers: [{ team: 11, memberStartDate: '2024-02-01', memberEndDate: '2025-03-01' }],
        leaders: [1, 2],
      }),
      employee({
        id: 1,
        name: 'Ana Lima',
        email: 'ANA@example.com',
        position: head,
        roleLevelHistory: [{ roleLevel: 52, startDate: '2022-01-10' }],
        teams: [11],
      }),
      employee({
        id: 2,
        name: 'Bruno Alves',
        email: 'bruno@example.com',
        socialName: 'Bia Alves',
        position: head,
        roleLevelHistory: [{ roleLevel: 52, startDate: '2023-01-10' }],
        teams: [12],
        leaders: [1],
        workleave: { startDate: '2026-12-01', endDate: '2027-01-31' },
      }),
      employee({
        id: 4,
        name: 'Davi Rocha',
        email: 'davi@example.com',
        resignated: true,
        telephone: '+55 11 90000-0004',
        position: analyst,
      }),
      employee({ id: 5, name: 'Eva Prado', email: 'eva@example.com', teams: [12], leaders: [77] }),
      employee({ id: 6, name: 'Eva Prado', email: 'eva@example.com', resignated: true }),
      employee({ id: 7, name: 'Sem Email', email: null, resignated: true }),
      employee({ id: 8, name: 'Fora', email: 'fora@other.org', resignated: true, admissionDate: null }),
    ],
  }
}

export class InMemoryCore implements CoreWriter {
  readonly events = new CoreEventBus()
  readonly people = new Map<string, Person>()
  readonly teams = new Map<string, Team>()
  readonly positions = new Map<string, Position>()
  readonly fields = new Map<string, string>()
  readonly timeline = new Map<string, TimelineEvent>()
  writes = 0

  async upsertTeam(team: Team) {
    if (team.parentId && !this.teams.has(team.parentId)) throw new Error('parent team missing')
    if (team.leadId && !this.people.has(team.leadId)) throw new Error('lead missing')
    this.writes++
    this.teams.set(team.id, team)
    return team
  }

  async upsertPosition(position: Position) {
    this.writes++
    this.positions.set(position.id, position)
    return position
  }

  async upsertPerson(person: Person) {
    if (person.leaderId && !this.people.has(person.leaderId)) throw new Error('leader missing')
    if (person.teamId && !this.teams.has(person.teamId)) throw new Error('team missing')
    if (person.positionId && !this.positions.has(person.positionId)) throw new Error('position missing')
    this.writes++
    this.people.set(person.id, person)
    return person
  }

  async writeField(personId: string, field: string, value: string | null) {
    if (value === null) this.fields.delete(`${personId}:${field}`)
    else this.fields.set(`${personId}:${field}`, value)
  }

  async fieldsChangedByPerson() {
    return new Set<string>()
  }

  async appendEvent(input: Omit<TimelineEvent, 'id'> & { id?: string }) {
    const event = { ...input, id: input.id ?? String(this.timeline.size) }
    if (!this.timeline.has(event.id)) {
      this.timeline.set(event.id, event)
      this.events.emit('timeline.appended', event)
    }
    return event
  }

  async listPeople() {
    return [...this.people.values()]
  }

  async listTeams() {
    return [...this.teams.values()]
  }

  async listPositions() {
    return [...this.positions.values()]
  }
}
