import { describe, expect, it } from 'vitest'
import { emailSender } from './email-sender.js'

describe('who wrote an e-mail in a thread', () => {
  it('is the person at the registered address, in any case, even on the mailbox domain', () => {
    expect(emailSender('Leo@Example.org', { from: 'leo@example.org', sameDomain: false })).toBe('person')
    expect(emailSender('leo@example.com', { from: 'leo@example.com', sameDomain: true })).toBe('person')
  })

  it('is a colleague at another address on the mailbox domain', () => {
    expect(emailSender('leo@example.org', { from: 'dp@example.com', sameDomain: true })).toBe('colleague')
  })

  it('is somewhere else at any other address, or when nothing is registered', () => {
    expect(emailSender('leo@example.org', { from: 'leo@other.example.net', sameDomain: false })).toBe(
      'elsewhere',
    )
    expect(emailSender(null, { from: 'leo@example.org', sameDomain: false })).toBe('elsewhere')
  })

  it('is the person when the channel has no sender address', () => {
    expect(emailSender('leo@example.org', {})).toBe('person')
  })
})
