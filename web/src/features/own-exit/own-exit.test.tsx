import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { OwnExitError, sendOwnExit } from './api.js'
import { exampleAsk, exampleOwnExit } from './example.js'
import {
  draftOf,
  OwnExitClosed,
  OwnExitForm,
  OwnExitSent,
  problemsFrom,
  problemsOf,
} from './own-exit-page.js'

const nothing = async () => undefined

describe('the page of who wants to leave', () => {
  it('starts with 30 days of notice and the address of the admission', () => {
    expect(draftOf(exampleOwnExit())).toEqual({
      lastDay: '2027-02-10',
      reasonId: null,
      comment: '',
      email: 'lara.pires@example.org',
    })
    const html = renderToStaticMarkup(
      <OwnExitForm exit={exampleOwnExit()} send={nothing} onSent={() => undefined} />,
    )
    expect(html).toContain('A sua liderança só fica sabendo depois que o time de Gente aceitar.')
    expect(html).toContain('value="10/02/2027"')
    expect(html).toContain('Só o time de Gente e o DP leem.')
  })

  it('sends the person to the people team while the request is closed', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OwnExitClosed />
      </MemoryRouter>,
    )
    expect(html).toContain('procure o time de Gente')
    expect(html).not.toContain('<form')
  })

  it('points at what is missing before asking to confirm', () => {
    const draft = draftOf(exampleOwnExit())
    expect(problemsOf(draft)).toEqual({ reasonId: 'Escolha um motivo.' })
    expect(problemsOf({ ...draft, lastDay: null, reasonId: 'x', email: 'lara' })).toEqual({
      lastDay: 'Escolha o último dia.',
      email: 'Escreva um e-mail válido.',
    })
    expect(problemsFrom('work_email')).toHaveProperty('email')
    expect(problemsFrom('unknown_reason')).toHaveProperty('reasonId')
    expect(problemsFrom('failed')).toBeNull()
  })

  it('shows what was sent, and offers to cancel only while the people team did not take it', () => {
    const show = (ask: typeof exampleAsk) =>
      renderToStaticMarkup(<OwnExitSent ask={ask} cancel={nothing} onCancelled={() => undefined} />)
    const waiting = show(exampleAsk)
    expect(waiting).toContain('O seu pedido está com o time de Gente')
    expect(waiting).toContain('Enviado em 11 de janeiro de 2027.')
    expect(waiting).toContain('Recebi uma proposta para liderar um time.')
    expect(waiting).toContain('Cancelar o pedido')
    const accepted = show({ ...exampleAsk, state: 'accepted', canCancel: false })
    expect(accepted).toContain('O time de Gente aceitou o seu pedido')
    expect(accepted).toContain('Seu último dia é 10 de fevereiro de 2027.')
    expect(accepted).not.toContain('Cancelar o pedido')
  })

  it('keeps the reason of a refusal', async () => {
    const fetcher = vi.fn(async () => Response.json({ error: 'work_email' }, { status: 422 }))
    const sent = sendOwnExit(
      { lastDay: '2027-02-10', reasonId: 'x', comment: null, email: 'lara@example.com' },
      fetcher as unknown as typeof fetch,
    )
    await expect(sent).rejects.toEqual(new OwnExitError('work_email'))
  })
})
