import type { OwnExit } from './api.js'

const id = (last: number) => `00000000-0000-4000-8000-00000000000${last}`

export const exampleOwnExit = (ask: OwnExit['ask'] = null): OwnExit => ({
  open: true,
  today: '2027-01-11',
  suggestedLastDay: '2027-02-10',
  latestLastDay: '2028-01-11',
  reasons: [
    { id: id(1), name: 'Carga de trabalho' },
    { id: id(2), name: 'Crescimento na carreira' },
    { id: id(3), name: 'Outra oportunidade de trabalho' },
    { id: id(4), name: 'Motivos pessoais' },
  ],
  email: 'lara.pires@example.org',
  ask,
})

export const exampleAsk: NonNullable<OwnExit['ask']> = {
  askedAt: '2027-01-11T12:00:00.000Z',
  lastDay: '2027-02-10',
  reason: 'Outra oportunidade de trabalho',
  comment: 'Recebi uma proposta para liderar um time.',
  email: 'lara.pires@example.org',
  state: 'waiting',
  canCancel: true,
}
