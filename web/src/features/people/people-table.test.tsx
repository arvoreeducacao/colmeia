import { describe, expect, it } from 'vitest'
import { peopleColumns } from './people-table.js'

describe('people table', () => {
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
})
