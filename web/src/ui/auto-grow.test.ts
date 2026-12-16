import { describe, expect, it } from 'vitest'
import { fitHeight } from './auto-grow.js'

describe('fitHeight', () => {
  it('grows a text area to its content plus its borders, so it never scrolls inside the page', () => {
    const element = { style: { height: '72px' }, scrollHeight: 180, offsetHeight: 74, clientHeight: 72 }
    fitHeight(element)
    expect(element.style.height).toBe('182px')
  })

  it('shrinks back when the text gets shorter', () => {
    const element = { style: { height: '300px' }, scrollHeight: 72, offsetHeight: 74, clientHeight: 72 }
    fitHeight(element)
    expect(element.style.height).toBe('74px')
  })
})
