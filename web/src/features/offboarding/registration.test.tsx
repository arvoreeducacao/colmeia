import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import {
  confirmContact,
  createReason,
  DuplicateReason,
  type OffboardingDetails,
  WorkEmailError,
} from './api.js'
import { exampleReasons } from './example.js'
import { ReasonsView, reasonProblem } from './reasons-page.js'
import { Registration } from './registration.js'

const details = (patch: Partial<OffboardingDetails> = {}): OffboardingDetails => ({
  requestId: 'r1',
  person: { id: 'p1', name: 'Lara Pires' },
  exitType: null,
  reason: null,
  lastDay: null,
  notice: null,
  approved: false,
  payBy: null,
  severance: [],
  adjust: null,
  maxWorkedNotice: 30,
  asks: [
    {
      byName: 'Lara Pires',
      own: true,
      lastDay: '2027-02-10',
      reason: 'Estudos',
      comment: 'Vou fazer mestrado.',
      askedAt: '2027-01-11T12:00:00.000Z',
      cancelledAt: null,
    },
  ],
  contact: {
    email: 'lara@example.org',
    source: 'admission',
    confirmedAt: null,
    confirmedByName: null,
  },
  ...patch,
})

const render = (data: OffboardingDetails, peopleTeam = true, open = true) =>
  renderToStaticMarkup(
    <Registration details={data} peopleTeam={peopleTeam} open={open} onChanged={() => undefined} />,
  )

const answering = (status: number, body: unknown) =>
  vi.fn(async () => Response.json(body, { status })) as unknown as typeof fetch

describe('the registration of an exit', () => {
  it('shows who asked, the day, the reason and the words', () => {
    const html = render(details())
    expect(html).toContain('Lara pediu para sair em 11 de jan')
    expect(html).toContain('10 de fev')
    expect(html).toContain('Estudos')
    expect(html).toContain('Vou fazer mestrado.')
  })

  it('keeps the two requests apart when both sides asked, and says which one was cancelled', () => {
    const [own] = details().asks
    if (!own) throw new Error('no ask')
    const html = render(
      details({
        asks: [
          {
            ...own,
            own: false,
            byName: 'Marcos Lima',
            lastDay: '2027-01-29',
            reason: null,
            comment: 'O projeto acabou.',
          },
          { ...own, cancelledAt: '2027-01-12T12:00:00.000Z' },
        ],
      }),
    )
    expect(html).toContain('Marcos Lima pediu este desligamento em 11 de jan')
    expect(html).toContain('Último dia previsto')
    expect(html).toContain('Lara cancelou esse pedido em 12 de jan.')
  })

  it('asks the people team to confirm the address that came from admission', () => {
    const waiting = render(details())
    expect(waiting).toContain('Veio da admissão. Confirme com a pessoa depois da conversa de desligamento.')
    expect(waiting).toContain('>Confirmar<')
    expect(render(details(), false)).not.toContain('>Confirmar<')
    expect(render(details(), true, false)).not.toContain('>Confirmar<')
    const confirmed = render(
      details({
        contact: {
          email: 'lara@example.org',
          source: 'person',
          confirmedAt: '2027-01-11T12:00:00.000Z',
          confirmedByName: 'Lara Pires',
        },
      }),
    )
    expect(confirmed).toContain('Confirmado por Lara Pires em 11 de jan.')
    expect(confirmed).not.toContain('>Confirmar<')
    const missing = render(details({ contact: null }))
    expect(missing).toContain('Falta o e-mail pessoal')
    expect(missing).toContain('>Escrever<')
  })

  it('tells a work address from a failure', async () => {
    await expect(
      confirmContact('r1', 'a@b.co', answering(422, { error: 'work_email' })),
    ).rejects.toBeInstanceOf(WorkEmailError)
    await expect(confirmContact('r1', 'a@b.co', answering(500, null))).rejects.not.toBeInstanceOf(
      WorkEmailError,
    )
  })
})

describe('the reasons of an exit', () => {
  it('lists them by who decides, with the archived ones last', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReasonsView
          reasons={exampleReasons()}
          actions={{ add: () => undefined, rename: () => undefined, archive: async () => true }}
        />
      </MemoryRouter>,
    )
    const order = ['Quando a pessoa decide sair', 'Quando a empresa decide', 'Arquivados'].map((title) =>
      html.indexOf(title),
    )
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBeGreaterThan(-1)
    expect(html).toContain('aria-label="Renomear Estudos"')
    expect(html).toContain('aria-label="Reativar Mudança de cidade"')
    expect(html).not.toContain('aria-label="Arquivar Mudança de cidade"')
  })

  it('says when the name is taken, and where it is', async () => {
    const taken = (archived: boolean) =>
      createReason('person', 'Estudos', answering(409, { error: 'duplicate_name', archived })).catch(
        (error: unknown) => error,
      )
    expect(await taken(false)).toBeInstanceOf(DuplicateReason)
    expect(reasonProblem(await taken(false))).toBe('Este motivo já está na lista.')
    expect(reasonProblem(await taken(true))).toBe('Este motivo está arquivado. Reative na lista.')
    expect(reasonProblem(new Error('down'))).toBeNull()
  })
})
