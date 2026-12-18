import { describe, expect, it } from 'vitest'
import { signConnectState, verifyConnectState } from './state.js'

const personId = '00000000-0000-4000-8000-000000000004'

describe('slack connection state', () => {
  it('carries the person and the nonce', () => {
    const state = signConnectState('secret', personId, 'nonce-1', 1_000)
    expect(verifyConnectState('secret', state, 2_000)).toEqual({ nonce: 'nonce-1', personId })
  })

  it('rejects another secret, tampering, expiry and garbage', () => {
    const state = signConnectState('secret', personId, 'nonce-1', 1_000)
    expect(verifyConnectState('other', state, 2_000)).toBeUndefined()
    expect(
      verifyConnectState('secret', state.replace(personId, personId.replace('4', '5')), 2_000),
    ).toBeUndefined()
    expect(verifyConnectState('secret', state, 1_000 + 11 * 60 * 1000)).toBeUndefined()
    expect(verifyConnectState('secret', 'garbage', 2_000)).toBeUndefined()
  })
})
