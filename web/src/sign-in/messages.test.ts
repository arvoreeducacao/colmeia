import { describe, expect, it } from 'vitest'
import { signInErrorMessage } from './messages.js'

describe('signInErrorMessage', () => {
  it('has nothing to say without an error', () => {
    expect(signInErrorMessage(null)).toBeNull()
  })

  it('explains each refusal the auth module sends', () => {
    expect(signInErrorMessage('domain_not_allowed')).toBe('Use a conta Google de trabalho para entrar.')
    expect(signInErrorMessage('not_open_yet')).toBe(
      'A Colmeia ainda não abriu para toda a empresa. O time de Gente avisa quando a sua entrada for liberada.',
    )
    expect(signInErrorMessage('access_denied')).toBe('A entrada foi cancelada no Google. Tente de novo.')
  })

  it('falls back to a general message for any other code', () => {
    expect(signInErrorMessage('toString')).toBe('Não deu para entrar. Tente de novo.')
  })
})
