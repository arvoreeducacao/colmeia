import { describe, expect, it } from 'vitest'
import { keyMessage, modifiersOf, pointIn } from './browser-input.js'

const key = (input: Partial<Parameters<typeof keyMessage>[0]>) => ({
  key: 'a',
  code: 'KeyA',
  keyCode: 65,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...input,
})

describe('browser input', () => {
  it('sends the typed character with the key', () => {
    expect(keyMessage(key({ key: 'ç' }), 'down')).toMatchObject({ event: 'keyDown', key: 'ç', text: 'ç' })
    expect(keyMessage(key({}), 'up')).not.toHaveProperty('text')
  })

  it('turns the Mac command key into control, without typing the letter', () => {
    const message = keyMessage(key({ metaKey: true }), 'down')
    expect(message).toMatchObject({ event: 'rawKeyDown', modifiers: 2 })
    expect(message).not.toHaveProperty('text')
  })

  it('submits a form with Enter', () => {
    expect(keyMessage(key({ key: 'Enter' }), 'down')).toMatchObject({ event: 'keyDown', text: '\r' })
  })

  it('adds the modifiers up', () => {
    expect(modifiersOf(key({ altKey: true, shiftKey: true }))).toBe(9)
  })

  it('maps a click on a scaled frame to the page', () => {
    expect(
      pointIn({ x: 110, y: 70 }, { left: 10, top: 20, width: 400, height: 300 }, { width: 800, height: 600 }),
    ).toEqual({ x: 200, y: 100 })
  })
})
