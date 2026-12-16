import { describe, expect, it } from 'vitest'
import { completedEntries } from './partial-json.js'

describe('completedEntries', () => {
  it('returns only the fields whose value is finished', () => {
    expect(completedEntries('{"title": "SDR", "teamName": "Vend')).toEqual([['title', 'SDR']])
    expect(completedEntries('{"title": "SDR", "teamName": "Vendas",')).toEqual([
      ['title', 'SDR'],
      ['teamName', 'Vendas'],
    ])
  })

  it('waits for nested objects and lists to close', () => {
    const text = '{"headcount": 2, "workplace": {"mode": "hybrid", "city": "Rio"'
    expect(completedEntries(text)).toEqual([['headcount', 2]])
    expect(completedEntries(`${text}, "onsiteDays": 3}, "tags": ["a", "b"]`)).toEqual([
      ['headcount', 2],
      ['workplace', { mode: 'hybrid', city: 'Rio', onsiteDays: 3 }],
    ])
  })

  it('reads the last field once the object closes', () => {
    expect(completedEntries('{"a": 1, "b": [1, 2]}')).toEqual([
      ['a', 1],
      ['b', [1, 2]],
    ])
  })

  it('ignores commas, braces and quotes inside strings', () => {
    expect(completedEntries('{"summary": "Vende, liga e {anota} \\"tudo\\"", "x": ')).toEqual([
      ['summary', 'Vende, liga e {anota} "tudo"'],
    ])
  })

  it('returns nothing before the object starts', () => {
    expect(completedEntries('')).toEqual([])
    expect(completedEntries('{')).toEqual([])
  })
})
