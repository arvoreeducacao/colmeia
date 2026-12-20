import type { PersonTimeOff } from './leader-load.js'

export const examplePersonTimeOff: PersonTimeOff = {
  personId: 'example',
  requests: [
    {
      id: 'example-vacation-next',
      kind: 'vacation',
      status: 'pending',
      startDate: '2027-01-11',
      endDate: '2027-01-22',
      days: 12,
    },
    {
      id: 'example-day-off',
      kind: 'day_off',
      status: 'approved',
      startDate: '2026-11-20',
      endDate: '2026-11-20',
      days: 1,
    },
    {
      id: 'example-vacation-past',
      kind: 'vacation',
      status: 'approved',
      startDate: '2026-07-06',
      endDate: '2026-07-20',
      days: 15,
    },
  ],
  periods: [
    {
      acquiredFrom: '2025-05-02',
      acquiredTo: '2026-05-01',
      deadline: '2027-05-01',
      entitledDays: 30,
      takenDays: 15,
      remainingDays: 15,
      estimated: false,
    },
  ],
}
