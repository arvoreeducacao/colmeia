import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import type { Board, Clock, MonthMirror, MyTimeOff, PendingCard } from './api.js'

export const clockExample: Clock = {
  date: '2026-12-16',
  status: 'working',
  openSince: '2026-12-16T16:30:00.000Z',
  workedMinutes: 318,
  punches: [
    { time: '09:02', kind: 'in' },
    { time: '12:10', kind: 'out' },
    { time: '13:30', kind: 'in' },
  ],
  week: [
    {
      date: '2026-12-14',
      workedMinutes: 482,
      expectedMinutes: 480,
      balanceMinutes: 2,
      incomplete: false,
      dayOff: false,
      punches: [
        { time: '09:01', kind: 'in' },
        { time: '12:03', kind: 'out' },
        { time: '13:00', kind: 'in' },
        { time: '18:01', kind: 'out' },
      ],
    },
    {
      date: '2026-12-15',
      workedMinutes: 250,
      expectedMinutes: 480,
      balanceMinutes: 0,
      incomplete: true,
      dayOff: false,
      punches: [
        { time: '09:10', kind: 'in' },
        { time: '13:20', kind: 'out' },
        { time: '14:20', kind: 'in' },
      ],
    },
    {
      date: '2026-12-16',
      workedMinutes: 318,
      expectedMinutes: 480,
      balanceMinutes: 0,
      incomplete: false,
      dayOff: false,
      punches: [
        { time: '09:02', kind: 'in' },
        { time: '12:10', kind: 'out' },
        { time: '13:30', kind: 'in' },
      ],
    },
    {
      date: '2026-12-17',
      workedMinutes: 0,
      expectedMinutes: 480,
      balanceMinutes: 0,
      incomplete: false,
      dayOff: false,
      punches: [],
    },
    {
      date: '2026-12-18',
      workedMinutes: 0,
      expectedMinutes: 0,
      balanceMinutes: 0,
      incomplete: false,
      dayOff: true,
      punches: [],
    },
    {
      date: '2026-12-19',
      workedMinutes: 0,
      expectedMinutes: 0,
      balanceMinutes: 0,
      incomplete: false,
      dayOff: true,
      punches: [],
    },
    {
      date: '2026-12-20',
      workedMinutes: 0,
      expectedMinutes: 0,
      balanceMinutes: 0,
      incomplete: false,
      dayOff: true,
      punches: [],
    },
  ],
  weekBalanceMinutes: 2,
  monthBalanceMinutes: 80,
  punchUrl: 'https://clock.example.com/punch',
  connected: true,
}

export function boardDates(from: string, count: number, holidays: readonly string[] = []): Board['dates'] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(`${from}T12:00:00Z`)
    date.setUTCDate(date.getUTCDate() + index)
    const iso = date.toISOString().slice(0, 10)
    const weekday = date.getUTCDay()
    const holiday = holidays.includes(iso)
    return { date: iso, rest: holiday || weekday === 0 || weekday === 6, holiday }
  })
}

export const shortCard: PendingCard = {
  id: 'request-2',
  personId: examplePeopleIds.caetano as string,
  name: 'Caetano Ribas',
  kind: 'vacation',
  startDate: '2026-12-28',
  endDate: '2027-01-03',
  days: 7,
  check: {
    minimum: 3,
    lowestPresent: 2,
    shortDays: [
      { date: '2026-12-28', present: 2 },
      { date: '2026-12-29', present: 2 },
      { date: '2026-12-30', present: 2 },
    ],
  },
  cltIssues: [],
  suggestion: { startDate: '2027-01-04', endDate: '2027-01-10' },
  canDecide: true,
  estimatedBalance: false,
}

export const fittingCard: PendingCard = {
  id: 'request-1',
  personId: examplePeopleIds.joana as string,
  name: 'Joana Prates',
  kind: 'vacation',
  startDate: '2026-12-21',
  endDate: '2026-12-30',
  days: 10,
  check: { minimum: 3, lowestPresent: 4, shortDays: [] },
  cltIssues: [],
  suggestion: null,
  canDecide: true,
  estimatedBalance: false,
}

const dates = boardDates('2026-12-14', 28, ['2026-12-25', '2027-01-01'])

export const boardExample: Board = {
  scope: 'team',
  teamId: 'team-1',
  from: '2026-12-14',
  to: '2027-01-10',
  dates,
  people: [
    { id: 'person-1', name: 'Lia Fontes', teamId: 'team-1', items: [] },
    {
      id: examplePeopleIds.joana as string,
      name: 'Joana Prates',
      teamId: 'team-1',
      items: [
        {
          id: 'request-1',
          kind: 'vacation',
          status: 'pending',
          startDate: '2026-12-21',
          endDate: '2026-12-30',
          days: 10,
          belowMinimum: false,
        },
      ],
    },
    {
      id: examplePeopleIds.caetano as string,
      name: 'Caetano Ribas',
      teamId: 'team-1',
      items: [
        {
          id: 'request-2',
          kind: 'vacation',
          status: 'pending',
          startDate: '2026-12-28',
          endDate: '2027-01-03',
          days: 7,
          belowMinimum: true,
        },
      ],
    },
    {
      id: 'person-4',
      name: 'Davi Serrano',
      teamId: 'team-1',
      items: [
        {
          id: 'approved-1',
          kind: 'vacation',
          status: 'approved',
          startDate: '2026-12-10',
          endDate: '2026-12-18',
          days: 9,
          belowMinimum: false,
        },
      ],
    },
  ],
  coverage: dates.map((date) => ({
    date: date.date,
    present: date.rest ? null : date.date >= '2026-12-28' && date.date <= '2026-12-30' ? 2 : 4,
  })),
  minimum: 3,
  pending: [fittingCard, shortCard],
  balancesDue: [
    {
      personId: 'person-1',
      name: 'Lia Fontes',
      remainingDays: 30,
      deadline: '2027-02-15',
      estimated: false,
      scheduled: { startDate: '2027-01-12', endDate: '2027-02-10' },
    },
    {
      personId: 'person-4',
      name: 'Davi Serrano',
      remainingDays: 18,
      deadline: '2027-03-03',
      estimated: false,
      scheduled: null,
    },
  ],
  stats: { approvedInWindow: 1, pendingToDecide: 2, balancesDueSoon: 2, teamSize: 4 },
  imported: false,
}
export const emptyBoardExample: Board = {
  ...boardExample,
  people: boardExample.people.map((person) => ({ ...person, items: [] })),
  pending: [],
  balancesDue: [],
  coverage: boardExample.coverage.map((day) => ({ ...day, present: day.present === null ? null : 4 })),
  stats: { approvedInWindow: 0, pendingToDecide: 0, balancesDueSoon: 0, teamSize: 4 },
}

export const monthExample: MonthMirror = {
  personId: 'example',
  month: '2026-12',
  days: clockExample.week.slice(0, 3),
  balanceMinutes: 80,
  connected: true,
}

export const mineExample: MyTimeOff = {
  requests: [
    {
      id: 'example-request',
      personId: 'example',
      kind: 'vacation',
      status: 'pending',
      startDate: '2027-01-11',
      endDate: '2027-01-22',
      requestedStartDate: '2027-01-11',
      requestedEndDate: '2027-01-22',
    },
    {
      id: 'example-day-off',
      personId: 'example',
      kind: 'day_off',
      status: 'approved',
      startDate: '2026-11-20',
      endDate: '2026-11-20',
      requestedStartDate: '2026-11-20',
      requestedEndDate: '2026-11-20',
    },
  ],
  periods: [
    {
      acquiredFrom: '2025-03-06',
      acquiredTo: '2026-03-05',
      deadline: '2027-03-05',
      preferredBy: '2027-01-05',
      inProgress: false,
      entitledDays: 30,
      takenDays: 10,
      remainingDays: 20,
      estimated: false,
    },
    {
      acquiredFrom: '2026-03-06',
      acquiredTo: '2027-03-05',
      deadline: '2028-03-05',
      preferredBy: '2028-01-05',
      inProgress: true,
      entitledDays: 30,
      takenDays: 0,
      remainingDays: 30,
      estimated: false,
    },
  ],
  imported: false,
  vacationNoticeDays: 15,
}
