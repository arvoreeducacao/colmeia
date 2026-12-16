import { describe, expect, it } from 'vitest'
import { type Resource, startLoading } from './use-resource.js'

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
