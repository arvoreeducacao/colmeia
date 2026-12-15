import { describe, expect, it } from 'vitest'
import { barLook, dayClass, rowCells, showsDayNumber } from './calendar.js'
import { boardDates, boardExample } from './example-data.js'

const dates = boardDates('2026-12-14', 28, ['2026-12-25'])
const item = (startDate: string, endDate: string, id = startDate) => ({
  id,
  kind: 'vacation' as const,
  status: 'approved' as const,
  startDate,
  endDate,
  days: 1,
  belowMinimum: false,
})

describe('calendar rows', () => {
  it('spans an item over its days and keeps one cell per free day', () => {
    const cells = rowCells(dates, [item('2026-12-21', '2026-12-30')])
    expect(cells).toHaveLength(28 - 10 + 1)
    const bar = cells[7]
    expect(bar?.type).toBe('item')
    expect(bar?.type === 'item' && bar.span).toBe(10)
  })

  it('clips items that start before or end after the window', () => {
    const cells = rowCells(dates, [item('2026-12-01', '2026-12-15'), item('2027-01-08', '2027-02-01')])
    expect(cells[0]).toMatchObject({ type: 'item', span: 2 })
    expect(cells[cells.length - 1]).toMatchObject({ type: 'item', span: 3 })
    expect(cells.reduce((total, cell) => total + (cell.type === 'item' ? cell.span : 1), 0)).toBe(28)
  })

  it('draws an overlapping item from the first free day', () => {
    const cells = rowCells(dates, [
      item('2026-12-14', '2026-12-16', 'a'),
      item('2026-12-15', '2026-12-18', 'b'),
    ])
    expect(cells[0]).toMatchObject({ type: 'item', span: 3 })
    expect(cells[1]).toMatchObject({ type: 'item', span: 2 })
  })

  it('marks rest days, holidays and the day numbers it prints', () => {
    const [monday, , , , , saturday] = dates
    const christmas = dates.find((date) => date.date === '2026-12-25')
    expect(monday && dayClass(monday)).toBeUndefined()
    expect(saturday && dayClass(saturday)).toBe('tf-we')
    expect(christmas && dayClass(christmas)).toBe('tf-hol')
    expect(dates.filter((date, index) => showsDayNumber(date, index)).map((date) => date.date)).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-25',
      '2026-12-28',
      '2027-01-04',
    ])
  })

  it('picks the bar look by status, team minimum and kind', () => {
    const [, caio, iara, davi] = boardExample.people
    expect(caio && barLook(caio.items[0] as never)).toBe('pend')
    expect(iara && barLook(iara.items[0] as never)).toBe('conf')
    expect(davi && barLook(davi.items[0] as never)).toBe('ok')
    expect(barLook({ ...item('2026-12-14', '2026-12-14'), kind: 'day_off' })).toBe('off')
  })
})
