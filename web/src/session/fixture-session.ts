import type { Session } from './session.js'

export const fixtureSession: Session = {
  person: {
    id: '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e60',
    name: 'Marta Quintela',
    preferredName: 'Marta',
    workEmail: 'marta.quintela@example.com',
    positionId: null,
    teamId: null,
    leaderId: null,
    status: 'active',
    startDate: '2023-03-06',
    endDate: null,
  },
  roles: ['employee', 'people_team'],
  leads: true,
  clock: true,
}
