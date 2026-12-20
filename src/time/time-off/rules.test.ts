import { describe, expect, it } from 'vitest'
import { holidaysBetween } from '../holidays.js'
import {
  type AccrualPeriod,
  addMonths,
  addYears,
  availableDays,
  checkCoverage,
  cltIssues,
  isContractor,
  payrollVacationPeriods,
  periodToTake,
  presentByDate,
  suggestShift,
  vacationPeriods,
  withoutLaborDeadlines,
} from './rules.js'

const holidays = holidaysBetween('2026-01-01', '2027-12-31')
const range = (startDate: string, endDate: string) => ({ startDate, endDate })
const members = ['a', 'b', 'c', 'd', 'e', 'f']
const away = (entries: Record<string, string[]>) =>
  new Map(Object.entries(entries).map(([id, dates]) => [id, new Set(dates)]))

describe('labor rules for vacation', () => {
  it('accepts a vacation of five days or more that starts early in the week', () => {
    expect(cltIssues('vacation', range('2026-12-07', '2026-12-11'), holidays)).toEqual([])
  })

  it('flags a vacation shorter than five days', () => {
    expect(cltIssues('vacation', range('2026-12-07', '2026-12-10'), holidays)).toEqual(['too_short'])
  })

  it('flags a start in the two days before the weekend or a holiday, and on a rest day', () => {
    expect(cltIssues('vacation', range('2026-12-10', '2026-12-20'), holidays)).toEqual(['starts_before_rest'])
    expect(cltIssues('vacation', range('2026-12-23', '2027-01-05'), holidays)).toEqual(['starts_before_rest'])
    expect(cltIssues('vacation', range('2026-12-12', '2026-12-20'), holidays)).toEqual(['starts_on_rest'])
  })

  it('does not apply vacation rules to a day off', () => {
    expect(cltIssues('day_off', range('2026-12-11', '2026-12-11'), holidays)).toEqual([])
  })
})

describe('team coverage', () => {
  it('counts who stays on work days and skips rest days', () => {
    const present = presentByDate(
      members,
      away({ a: ['2026-12-24'] }),
      ['2026-12-24', '2026-12-25', '2026-12-26'],
      holidays,
    )
    expect([...present.values()]).toEqual([5, null, null])
  })

  it('finds the days a request leaves the team below the minimum', () => {
    const current = away({ a: ['2026-12-28', '2026-12-29'], b: ['2026-12-28'] })
    const check = checkCoverage('c', range('2026-12-28', '2026-12-30'), members, current, 4, holidays)
    expect(check).toEqual({ minimum: 4, lowestPresent: 3, shortDays: [{ date: '2026-12-28', present: 3 }] })
  })

  it('says nothing is short without a minimum', () => {
    const check = checkCoverage('c', range('2026-12-28', '2026-12-30'), members, away({}), null, holidays)
    expect(check.shortDays).toEqual([])
    expect(check.lowestPresent).toBe(5)
  })

  it('suggests the nearest dates of the same length that keep the minimum and the rules', () => {
    const current = away({ a: ['2027-01-04', '2027-01-05'], b: ['2027-01-04', '2027-01-05'] })
    const suggestion = suggestShift(
      'vacation',
      'c',
      range('2027-01-04', '2027-01-08'),
      members,
      current,
      4,
      holidays,
      '2026-12-15',
    )
    expect(suggestion).toEqual(range('2027-01-06', '2027-01-10'))
  })
})

describe('vacation balance', () => {
  it('adds a 30 day period per year worked with a deadline one year later', () => {
    const periods = vacationPeriods('2024-03-04', '2026-12-15', [])
    expect(periods.map((p) => [p.acquiredFrom, p.acquiredTo, p.deadline, p.remainingDays])).toEqual([
      ['2024-03-04', '2025-03-03', '2026-03-03', 30],
      ['2025-03-04', '2026-03-03', '2027-03-03', 30],
    ])
  })

  it('takes vacation from the oldest acquired period first', () => {
    const periods = vacationPeriods('2024-03-04', '2026-12-15', [
      range('2025-07-07', '2025-07-26'),
      range('2026-05-04', '2026-05-18'),
    ])
    expect(periods.map((p) => [p.takenDays, p.remainingDays])).toEqual([
      [30, 0],
      [5, 25],
    ])
  })

  it('keeps the last day of february in leap years', () => {
    expect(addYears('2024-02-29', 1)).toBe('2025-02-28')
  })
})

const accrual = (overrides: Partial<AccrualPeriod>): AccrualPeriod => ({
  id: 'p1',
  personId: 'person',
  startDate: '2024-03-04',
  endDate: '2025-03-03',
  entitledDays: 30,
  payrollTakenDays: 0,
  concessionDeadline: '2026-03-03',
  baseDate: null,
  origin: 'payroll',
  ...overrides,
})

describe('vacation balance from payroll periods', () => {
  const periods = [
    accrual({ id: 'p1', payrollTakenDays: 20, baseDate: '2026-10-31' }),
    accrual({
      id: 'p2',
      startDate: '2025-03-04',
      endDate: '2026-03-03',
      concessionDeadline: '2027-03-03',
      baseDate: '2026-10-31',
    }),
    accrual({ id: 'p3', startDate: '2026-03-04', endDate: '2027-03-03', concessionDeadline: null }),
  ]

  it('starts from the days payroll already counted and marks the period still being acquired', () => {
    const result = payrollVacationPeriods(periods, '2026-12-15', [])
    expect(
      result.map((p) => [p.id, p.takenDays, p.remainingDays, p.inProgress, p.deadline, p.preferredBy]),
    ).toEqual([
      ['p1', 20, 10, false, '2026-03-03', '2026-01-03'],
      ['p2', 0, 30, false, '2027-03-03', '2027-01-03'],
      ['p3', 0, 30, true, '2028-03-03', '2028-01-03'],
    ])
  })

  it('skips vacations payroll already counted and takes the rest, sold days included, from the linked period', () => {
    const result = payrollVacationPeriods(periods, '2026-12-15', [
      { startDate: '2026-07-06', endDate: '2026-07-15', accrualPeriodId: 'p1' },
      { startDate: '2026-11-09', endDate: '2026-11-23', accrualPeriodId: 'p2', soldDays: 10 },
      { startDate: '2027-01-11', endDate: '2027-01-20' },
    ])
    expect(result.map((p) => [p.id, p.remainingDays])).toEqual([
      ['p1', 0],
      ['p2', 5],
      ['p3', 30],
    ])
  })

  it('lets a vacation borrow from the period still being acquired and counts what is free on a date', () => {
    const result = payrollVacationPeriods(periods, '2026-12-15', [
      { startDate: '2026-11-09', endDate: '2026-12-08', accrualPeriodId: 'p2' },
      { startDate: '2027-01-11', endDate: '2027-01-30' },
    ])
    expect(result.map((p) => [p.id, p.remainingDays])).toEqual([
      ['p1', 0],
      ['p2', 0],
      ['p3', 20],
    ])
    expect(availableDays(payrollVacationPeriods(periods, '2026-12-15', []), '2026-01-10')).toBe(40)
    expect(periodToTake(payrollVacationPeriods(periods, '2026-12-15', []), '2027-01-11')?.id).toBe('p1')
  })

  it('marks the periods payroll did not send as estimated', () => {
    const result = payrollVacationPeriods(
      [
        accrual({ id: 'p1' }),
        accrual({ id: 'p2', startDate: '2025-03-04', endDate: '2026-03-03', origin: 'calculated' }),
      ],
      '2026-12-15',
      [],
    )
    expect(result.map((p) => [p.id, p.estimated])).toEqual([
      ['p1', false],
      ['p2', true],
    ])
    expect(vacationPeriods('2024-01-10', '2026-12-15', []).every((p) => p.estimated)).toBe(true)
  })

  it('tells a contractor apart from an employee and drops the labor deadlines', () => {
    const contractors = [
      'PJ',
      ' pj ',
      'Pessoa Jurídica',
      'PESSOA JURIDICA',
      'PJ - Prestador de Serviços',
      'pj prestador de servicos',
      'Prestador de Serviços',
      'Prestação de Serviços',
      'prestacao de servicos.',
      'Autônomo',
      'Contractor',
    ]
    expect(contractors.filter((type) => !isContractor(type))).toEqual([])
    const employees = [
      'CLT',
      'clt',
      'CLT (ex-PJ)',
      'Empregado CLT',
      'Celetista (ex-PJ)',
      'Empregada (ex-PJ)',
      'Efetivo (antes PJ)',
      'Funcionário ex-PJ',
      'Registrado em carteira, ex-PJ',
      'Estagiário',
      'Aprendiz',
      'Projeto',
      null,
      undefined,
      '',
    ]
    expect(employees.filter((type) => isContractor(type))).toEqual([])
    const [period] = withoutLaborDeadlines(payrollVacationPeriods([accrual({})], '2026-12-15', []))
    expect(period).toMatchObject({ deadline: null, preferredBy: null, remainingDays: 30 })
  })

  it('adds months and keeps the day inside the month', () => {
    expect(addMonths('2025-03-31', 10)).toBe('2026-01-31')
    expect(addMonths('2025-04-30', 10)).toBe('2026-02-28')
    expect(addMonths('2025-12-15', 1)).toBe('2026-01-15')
  })
})
