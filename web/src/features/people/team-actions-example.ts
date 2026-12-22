import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import type { ProbationSummary } from '../reviews/probation-api.js'

const brief = (key: string) => {
  const id = examplePeopleIds[key] ?? key
  const name = exampleOrg.people.find((person) => person.id === id)?.name ?? key
  return { id, name, preferredName: null }
}

export function examplePeriods(): ProbationSummary[] {
  const caetano = brief('caetano')
  return [
    {
      id: 'b1c2d3e4-5f6a-4b7c-9d8e-0f1a2b3c4d5e',
      person: { ...caetano, positionTitle: 'Analista de Gente', teamName: 'Gente' },
      leader: brief('marta'),
      startDate: '2026-09-26',
      day: 83,
      lastDay: 90,
      endsOn: '2026-12-24',
      status: 'open',
      current: { day: 90, dueOn: '2026-12-24', status: 'ready', held: false },
      risk: null,
      waitingDecision: true,
      overdue: false,
    },
  ]
}
