import { describe, expect, it } from 'vitest'
import { awayDays, barLook, dayClass, monthSpans, rowCells, weekdayInitial } from './calendar.js'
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

  it('marks rest days and holidays, and heads every day with its weekday and month', () => {
    const [monday, , , , , saturday] = dates
    const christmas = dates.find((date) => date.date === '2026-12-25')
    expect(monday && dayClass(monday)).toBeUndefined()
    expect(saturday && dayClass(saturday)).toBe('tf-we')
    expect(christmas && dayClass(christmas)).toBe('tf-hol')
    expect(dates.slice(0, 7).map((date) => weekdayInitial(date.date))).toEqual([
      'S',
      'T',
      'Q',
      'Q',
      'S',
      'S',
      'D',
    ])
    expect(monthSpans(dates)).toEqual([
      { month: '2026-12', label: 'dezembro', span: 18 },
      { month: '2027-01', label: 'janeiro', span: 10 },
    ])
  })

  it('counts who is at work only on the days someone is away, flagging the days below the minimum', () => {
    const coverage = [
      { date: '2026-12-14', present: 5 },
      { date: '2026-12-15', present: 4 },
      { date: '2026-12-19', present: null },
      { date: '2026-12-21', present: 2 },
    ]
    expect([...awayDays(coverage, 5, 3).values()]).toEqual([
      { date: '2026-12-15', present: 4, low: false },
      { date: '2026-12-21', present: 2, low: true },
    ])
    expect(awayDays(coverage.slice(0, 1), 5, null).size).toBe(0)
    expect(awayDays(coverage, 5, null).get('2026-12-21')?.low).toBe(false)
  })

  it('picks the bar look by status, team minimum and kind', () => {
    const [, caio, iara, davi] = boardExample.people
    expect(caio && barLook(caio.items[0] as never)).toBe('pend')
    expect(iara && barLook(iara.items[0] as never)).toBe('conf')
    expect(davi && barLook(davi.items[0] as never)).toBe('ok')
    expect(barLook({ ...item('2026-12-14', '2026-12-14'), kind: 'day_off' })).toBe('off')
  })
})
