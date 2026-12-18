import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import type { ReviewRow } from '../reviews/performance-api.js'
import type { ProbationSummary } from '../reviews/probation-api.js'
import type { PendingCard } from '../time/api.js'
import type { TeamActionsInput } from './team-actions.js'

const brief = (key: string) => {
  const id = examplePeopleIds[key] ?? key
  const name = exampleOrg.people.find((person) => person.id === id)?.name ?? key
  return { id, name, preferredName: null }
}

const cycleId = '5b2d8f4a-6c1e-4a3b-9d7f-1e3c5a7b9d01'

export function examplePending(): PendingCard[] {
  const joana = brief('joana')
  return [
    {
      id: 'team-request-1',
      personId: joana.id,
      name: joana.name,
      kind: 'vacation',
      startDate: '2027-01-11',
      endDate: '2027-01-22',
      days: 10,
      check: { minimum: null, lowestPresent: 3, shortDays: [] },
      cltIssues: [],
      suggestion: null,
      canDecide: true,
    },
  ]
}

export function exampleReviews(): TeamActionsInput['reviews'][number][] {
  const row: ReviewRow = {
    id: 'a0b1c2d3-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    person: {
      ...brief('caetano'),
      positionTitle: 'Analista de Gente',
      teamName: 'Gente',
      startDate: '2025-02-03',
    },
    reviewer: brief('marta'),
    status: 'to_sign',
    excludedReason: null,
    placement: null,
    proposed: null,
    calibrated: null,
    signedAt: null,
    closedAt: null,
    selfStatus: 'signed',
  }
  return [{ cycleId, row }]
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
      current: { day: 90, dueOn: '2026-12-24', status: 'ready' },
      risk: null,
      waitingDecision: true,
      overdue: false,
    },
  ]
}
