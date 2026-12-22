import { describe, expect, it } from 'vitest'
import { sourcesOf } from './sources.js'

describe('origins of an opening', () => {
  it('lists the origins from the largest to the smallest, with the total', () => {
    expect(
      sourcesOf(
        new Map([
          ['careers_page', 2],
          ['linkedin', 5],
          ['indeed', 2],
        ]),
      ),
    ).toEqual({
      total: 9,
      sources: [
        { source: 'linkedin', count: 5 },
        { source: 'careers_page', count: 2 },
        { source: 'indeed', count: 2 },
      ],
    })
  })

  it('groups an origin it does not know, so a made-up one never reaches the page', () => {
    expect(
      sourcesOf(
        new Map([
          ['<b>x</b>', 1],
          ['toString', 2],
        ]),
      ),
    ).toEqual({ total: 3, sources: [{ source: 'other', count: 3 }] })
    expect(sourcesOf(new Map())).toEqual({ total: 0, sources: [] })
  })
})
