import { describe, expect, it } from 'vitest'
import { defaultWorkingHours } from '../slots.js'
import { type InviteFacts, inviteText } from './invite-text.js'

const facts: InviteFacts = {
  kind: 'coding',
  name: 'Ada Moura',
  openingTitle: 'Dev Pleno',
  stageName: 'Entrevista de código',
  locale: 'pt',
  format: 'home',
  scheduledAt: null,
  expiresAt: '2026-12-29T21:00:00.000Z',
  link: 'https://example.com/l',
}
const text = (change: Partial<InviteFacts>) => inviteText({ ...facts, ...change }, defaultWorkingHours)

describe('invite text', () => {
  it('keeps the deadline when no date is set', () => {
    expect(text({})).toContain('Faça até 29/12 às 18h por este link: https://example.com/l')
    expect(text({ link: null })).toContain('Faça até 29/12 às 18h, pelo mesmo link que já enviamos.')
  })

  it('gives the date of the interview', () => {
    const body = text({ scheduledAt: '2026-12-28T17:30:00.000Z', link: null })
    expect(body).toContain('está marcada para 28/12 às 14h30, no horário de Brasília.')
    expect(body).toContain('Nesse horário, abra o link que já enviamos. Até lá, ele mostra o preparo.')
    expect(body).not.toContain('29/12')
  })

  it('asks to agree on a time when the interview is live', () => {
    const body = text({ format: 'live' })
    expect(body).toContain(
      'Vamos estar com você numa chamada. Combine um horário com a gente até 29/12 às 18h',
    )
    expect(body).not.toContain('Faça até')
    expect(text({ format: 'live', scheduledAt: '2026-12-28T17:30:00.000Z' })).toContain(
      'Vamos estar com você numa chamada. Nesse horário, abra o link abaixo.',
    )
    expect(text({ format: 'live', locale: 'en' })).toContain('We will be on a call with you.')
  })

  it('writes the whole message in English', () => {
    expect(text({ locale: 'en' })).toBe(
      'Hi, Ada! The next step for Dev Pleno is the coding interview. You solve a coding problem in the browser, working with AI agents. Do it by December 29 at 6:00 PM (Brasília time). Link: https://example.com/l',
    )
    expect(text({ locale: 'en', scheduledAt: '2026-12-28T17:30:00.000Z', link: null })).toContain(
      'is set for December 28 at 2:30 PM (Brasília time). ',
    )
  })
})
