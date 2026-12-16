import { describe, expect, it } from 'vitest'
import { compareText, peopleColumns, sortLabel } from './people-table.js'

describe('people table', () => {
  it('sorts names the Portuguese way, ignoring accents and case', () => {
    const names = ['Ícaro', 'igor', 'Henrique', 'Álvaro']
    expect([...names].sort(compareText)).toEqual(['Álvaro', 'Henrique', 'Ícaro', 'igor'])
    expect(compareText('Squad 2', 'Squad 10')).toBeLessThan(0)
  })

  it('has one sortable column per field, with the date only for arrivals and who left', () => {
    expect(peopleColumns(null).map((column) => column.id)).toEqual([
      'name',
      'position',
      'level',
      'team',
      'leader',
    ])
    expect(peopleColumns('startDate').map((column) => column.id)).toContain('startDate')
    expect(peopleColumns('endDate').map((column) => column.id)).toContain('endDate')
  })

  it('tells how each column is sorted', () => {
    expect(sortLabel('Time', false)).toBe('Ordenar por Time')
    expect(sortLabel('Time', 'asc')).toBe('Ordenado por Time, em ordem crescente')
    expect(sortLabel('Time', 'desc')).toBe('Ordenado por Time, em ordem decrescente')
  })
})
