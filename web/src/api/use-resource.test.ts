import { afterEach, describe, expect, it, vi } from 'vitest'
import { announceChange, type Resource, startLoading } from './use-resource.js'

describe('startLoading', () => {
  it('keeps the data on screen and marks it as refreshing when it loads again', () => {
    const ready: Resource<string[]> = { status: 'ready', data: ['Abertas'] }
    expect(startLoading(ready)).toEqual({ status: 'ready', data: ['Abertas'], refreshing: true })
  })

  it('shows the skeleton on the first load and after an error', () => {
    expect(startLoading<string>({ status: 'loading' })).toEqual({ status: 'loading' })
    expect(startLoading<string>({ status: 'error', error: new Error('down') })).toEqual({ status: 'loading' })
  })
})

describe('announceChange', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('tells the live resources on the page to load again', () => {
    const page = new EventTarget()
    let heard = 0
    page.addEventListener('colmeia:changed', () => {
      heard += 1
    })
    vi.stubGlobal('window', page)
    announceChange()
    expect(heard).toBe(1)
  })

  it('does nothing outside a browser', () => {
    expect(() => announceChange()).not.toThrow()
  })
})
