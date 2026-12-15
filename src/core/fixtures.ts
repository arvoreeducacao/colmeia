import type { ReportingLines } from './org.js'

export const people = {
  ceo: '00000000-0000-4000-8000-000000000001',
  director: '00000000-0000-4000-8000-000000000002',
  manager: '00000000-0000-4000-8000-000000000003',
  analyst: '00000000-0000-4000-8000-000000000004',
  peer: '00000000-0000-4000-8000-000000000005',
  peopleTeam: '00000000-0000-4000-8000-000000000006',
  payroll: '00000000-0000-4000-8000-000000000007',
  recipient: '00000000-0000-4000-8000-000000000008',
  admin: '00000000-0000-4000-8000-000000000009',
} as const

export const lines: ReportingLines = new Map<string, string | null>([
  [people.ceo, null],
  [people.director, people.ceo],
  [people.manager, people.director],
  [people.analyst, people.manager],
  [people.peer, people.manager],
  [people.peopleTeam, people.ceo],
  [people.payroll, people.ceo],
  [people.recipient, people.ceo],
  [people.admin, people.ceo],
])
