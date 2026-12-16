import { describe, expect, it } from 'vitest'
import { sessionTokenOf } from './middleware.js'

describe('the session cookie of a raw request', () => {
  it('reads the session token from a cookie header, falling back to the previous name', () => {
    expect(sessionTokenOf('theme=dark; colmeia_session=abc%3D; x=1')).toBe('abc=')
    expect(sessionTokenOf('enxame_session=old')).toBe('old')
    expect(sessionTokenOf('colmeia_session=new; enxame_session=old')).toBe('new')
    expect(sessionTokenOf('colmeia_session=%zz')).toBeUndefined()
    expect(sessionTokenOf(undefined)).toBeUndefined()
  })
})
