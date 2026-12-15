import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildOfficeMap } from '../../../../src/org/office.js'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { layoutPlan } from '../../../../src/org/plan.js'
import { DeskCard, FreeDesks, MyDeskSummary, MyDeskToast } from './desk-card.js'
import type { MyDeskNotice, OfficeViewer } from './my-desk.js'
import type { MyDesk } from './use-my-desk.js'

const map = buildOfficeMap({ ...layoutPlan(exampleOfficePlan), ...exampleOrg, today: '2026-12-15' })
const id = (key: string) => examplePeopleIds[key] as string
const viewerOf = (key: string, present = true): OfficeViewer => ({
  person: { id: id(key), name: key, teamName: null },
  present,
})
const deskState = (overrides: Partial<MyDesk> = {}): MyDesk => ({
  map,
  pending: null,
  notice: null,
  choose: () => undefined,
  dismiss: () => undefined,
  ...overrides,
})

function card(
  floor: number,
  number: number,
  viewer: OfficeViewer | undefined = viewerOf('marta'),
  desk = deskState(),
) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <DeskCard deskId={exampleDeskId(floor, number)} viewer={viewer} desk={desk} onClose={() => undefined} />
    </MemoryRouter>,
  )
}

describe('desk card', () => {
  it('offers a free desk and says which desk the person leaves', () => {
    const html = card(4, 7)
    expect(html).toContain('<h2 id="')
    expect(html).toContain('>Mesa 7</h2>')
    expect(html).toContain('4º andar · Novos Negócios')
    expect(html).toContain('Livre')
    expect(html).toContain('>Sentar aqui</button>')
    expect(html).toContain('Você sai da mesa 25.')
    expect(html).toContain('aria-label="Fechar"')
  })

  it('offers a free desk without a move hint to someone without a desk', () => {
    const html = card(4, 7, viewerOf('murilo'))
    expect(html).toContain('>Sentar aqui</button>')
    expect(html).not.toContain('Você sai da mesa')
  })

  it('offers to leave my own desk', () => {
    const html = card(4, 25)
    expect(html).toContain('Esta é a sua mesa')
    expect(html).toContain('>Sair desta mesa</button>')
  })

  it('shows who sits at a taken desk, links to their page and offers nothing to change', () => {
    const html = card(4, 26)
    expect(html).toContain('Ocupada por Joana Prates')
    expect(html).toContain('Só o time de Gente muda a mesa de outra pessoa.')
    expect(html).toContain(`href="/people/${id('joana')}"`)
    expect(html).not.toContain('Sentar aqui')
  })

  it('explains why a reserved desk or a desk kept for a new hire is not free', () => {
    const reserved = card(4, 30)
    expect(reserved).toContain('Reservada: Visitantes')
    expect(reserved).toContain('O time de Gente reservou esta mesa, então ela não fica livre para escolher.')
    expect(reserved).not.toContain('Sentar aqui')
    const kept = card(4, 18)
    expect(kept).toContain('Guardada para quem está chegando')
    expect(kept).not.toContain('Sentar aqui')
  })

  it('waits for the first day of a new hire', () => {
    const html = card(4, 7, viewerOf('murilo', false))
    expect(html).toContain('Você escolhe a sua mesa a partir do seu primeiro dia.')
    expect(html).not.toContain('Sentar aqui')
  })

  it('keeps the button focusable while saving', () => {
    const html = card(4, 7, viewerOf('marta'), deskState({ pending: { deskId: exampleDeskId(4, 7) } }))
    expect(html).toContain('aria-disabled="true" aria-busy="true"')
    expect(html).toContain('Salvando…')
    expect(html).not.toMatch(/<button[^>]* disabled=""/)
  })

  it('renders nothing for a desk that is gone', () => {
    expect(card(9, 99)).toBe('')
  })
})

describe('my desk summary', () => {
  const summary = (viewer: OfficeViewer) =>
    renderToStaticMarkup(
      <MyDeskSummary map={map} viewer={viewer} desk={deskState()} onShow={() => undefined} />,
    )

  it('shows where I sit with a way to see it and to leave', () => {
    const html = summary(viewerOf('marta'))
    expect(html).toContain('Mesa 25 · 4º andar')
    expect(html).toContain('Mostrar na planta')
    expect(html).toContain('Sair da minha mesa')
  })

  it('does not offer to leave before the first day', () => {
    expect(summary(viewerOf('marta', false))).not.toContain('Sair da minha mesa')
  })
})

describe('desk notice', () => {
  const toast = (notice: MyDeskNotice | null) =>
    renderToStaticMarkup(<MyDeskToast desk={deskState({ notice })} />)

  it('keeps a polite live region even when empty', () => {
    expect(toast(null)).toBe('<div class="desk-toast-region" role="status" aria-live="polite"></div>')
  })

  it('confirms with an undo and explains a failure with a retry', () => {
    const done = toast({ tone: 'success', message: 'Pronto!', undo: { deskId: null } })
    expect(done).toContain('desk-toast is-success')
    expect(done).toContain('Desfazer')
    const failed = toast({ tone: 'error', message: 'Não conseguimos.', retry: { deskId: null } })
    expect(failed).toContain('desk-toast is-error')
    expect(failed).toContain('Tentar de novo')
    expect(failed).toContain('aria-label="Fechar o aviso"')
  })
})

describe('free desks', () => {
  const fourth = map.floors[1]
  if (!fourth) throw new Error('example office needs two floors')
  const html = renderToStaticMarkup(
    <FreeDesks floor={fourth} selectedId={exampleDeskId(4, 7)} onPick={() => undefined} />,
  )

  it('lists only the desks anyone can take, grouped by team', () => {
    expect(html).toContain('Mesas livres neste andar<span class="e-num">29</span>')
    expect(html).toContain('<legend>Novos Negócios</legend>')
    expect(html).toContain('aria-label="Mesa 5, livre, Novos Negócios"')
    expect(html).toContain('aria-label="Mesa 34, livre, Atendimento"')
    expect(html).not.toContain('aria-label="Mesa 30,')
    expect(html).not.toContain('aria-label="Mesa 18,')
    expect(html).not.toContain('aria-label="Mesa 25,')
  })

  it('marks the desk picked on the plan', () => {
    expect(html).toContain('aria-label="Mesa 7, livre, Novos Negócios" aria-pressed="true"')
  })

  it('says so when the floor has no free desk', () => {
    const full = { ...fourth, islands: [] }
    expect(
      renderToStaticMarkup(<FreeDesks floor={full} selectedId={null} onPick={() => undefined} />),
    ).toContain('Nenhuma mesa livre neste andar.')
  })
})
