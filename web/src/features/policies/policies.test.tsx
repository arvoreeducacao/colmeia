import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { boardSchema } from '../../../../src/policies/model.js'
import { policyDecisions } from '../decide/decisions.js'
import { present } from '../decide/view.js'
import { BoardView, initialItems, pendingItems, primaryItem } from './board-page.js'
import { PolicyEditor } from './editor-page.js'
import { exampleBoard, examplePolicy, exampleReadable } from './example.js'
import { MinePoliciesView } from './mine-page.js'
import { anchorOf, joinBody, noticeDoneLine, sectionPath, splitBody, suggestionTitle } from './view.js'

const render = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('policies screens', () => {
  const board = exampleBoard()

  it('keeps the example in the shape the server sends', () => {
    expect(boardSchema.safeParse(board).success).toBe(true)
  })

  it('writes the doubts the way the people team reads them', () => {
    const [creche, travel] = board.suggestions
    if (!creche || !travel) throw new Error('example suggestions missing')
    expect(suggestionTitle(creche)).toBe(
      '3 pessoas perguntaram sobre auxílio creche e a política não responde',
    )
    expect(suggestionTitle(travel)).toBe(
      '4 pessoas perguntaram sobre reembolso de viagem, mesmo com a resposta no texto',
    )
  })

  it('puts the notice first, with one primary action in the list', () => {
    const items = initialItems(board)
    expect(primaryItem(items)).toBe('notice:example-notice-travel')
    expect(pendingItems(items)).toBe(3)
    const html = render(<BoardView board={board} />)
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html).toContain('Aprovar e mandar')
    expect(html).toContain('Ver mensagem')
    expect(html).toMatch(/<h2[^>]*>3 decisões esperando você<\/h2>/)
    expect(html).toContain('nada é publicado nem enviado sem o seu ok')
    expect(html).toContain('Todo mundo (152 pessoas)')
    expect(html).toContain('Perguntas reescritas pela IA')
    expect(html).not.toMatch(/<button[^>]*disabled/)
  })

  it('tells who got the notice after it is sent', () => {
    const notice = {
      ...board.notices[0],
      status: 'sent',
      sent: 152,
      decidedAt: '2026-12-17T13:05:00Z',
    } as const
    if (!notice.id) throw new Error('example notice missing')
    expect(noticeDoneLine(notice as never)).toBe(
      'Mandou o aviso de Política de viagens para 152 pessoas às 10:05',
    )
  })

  it('shows the gate on the empty board instead of the doubts', () => {
    const html = render(<BoardView board={{ policies: [], suggestions: [], notices: [] }} />)
    expect(html).toContain('Nenhuma política publicada')
    expect(html).not.toContain('e-asks')
  })

  it('splits the text into sections and joins it back', () => {
    const body = 'Abertura.\n\n## Reembolso\n\nEm 30 dias.\n\n## Hospedagem\n\nAté R$ 380.\n'
    const parts = splitBody(body, ['Hospedagem'])
    expect(parts.intro).toBe('Abertura.')
    expect(parts.sections.map((section) => [section.heading, section.ai])).toEqual([
      ['Reembolso', false],
      ['Hospedagem', true],
    ])
    expect(joinBody(parts.intro, parts.sections)).toBe(body)
  })

  it('marks the section the AI wrote until someone edits it', () => {
    const editable = examplePolicy('example-quality')
    const withAi = {
      ...editable,
      version: {
        ...editable.version,
        body: `${editable.version.body}\n\n## Auxílio creche\n\nTexto da IA.`,
        aiSections: ['Auxílio creche'],
        publishedAt: null,
      },
    }
    const html = render(<PolicyEditor initial={withAi} policyId="example-quality" />)
    expect(html.match(/Escrita pela IA/g)).toHaveLength(1)
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
  })

  it('blocks publishing while a value is still to be filled in', () => {
    const editable = examplePolicy('example-quality')
    const withGap = {
      ...editable,
      version: {
        ...editable.version,
        body: `${editable.version.body}\n\n## Auxílio creche\n\nRecebe [valor a definir] até [idade a definir] anos.`,
        aiSections: ['Auxílio creche'],
        publishedAt: null,
      },
    }
    const html = render(<PolicyEditor initial={withGap} policyId="example-quality" />)
    expect(html.match(/class="po-gap"/g)).toHaveLength(2)
    expect(html).toContain('Preencha 2 valores antes de publicar.')
    expect(html).not.toMatch(/<button[^>]*disabled/)
  })

  it('shows the ask box and every policy the person can read', () => {
    const html = render(<MinePoliciesView policies={exampleReadable()} focus={null} />)
    expect(html).toContain('Perguntar')
    expect(html).not.toMatch(/<button[^>]*disabled/)
    expect(html).toContain('Como trabalhamos')
    expect(html).not.toContain('Guia de lideranças')
  })

  it('opens the policy a link points to, with the cited section', () => {
    const [first] = exampleReadable()
    if (!first) throw new Error('no readable policy in the example')
    expect(sectionPath(first.id, 'Férias e ausências')).toBe(
      `/me/policies?policy=${first.id}&section=F%C3%A9rias%20e%20aus%C3%AAncias`,
    )
    const html = render(<MinePoliciesView policies={[first]} focus={first.id} section="Qualquer" />)
    expect(html).toContain('<details class="e-card po-policy" open="">')
    expect(anchorOf(first.id, 'Férias e ausências')).toBe(`policy-${first.id}-ferias-e-ausencias`)
  })

  it('hides the ask box while nothing is published', () => {
    const html = render(<MinePoliciesView policies={[]} focus={null} />)
    expect(html).toContain('O time de Gente ainda não publicou políticas aqui.')
    expect(html).not.toContain('Perguntar')
  })

  it('brings notices and doubts to the decisions inbox', () => {
    const decisions = policyDecisions(board)
    expect(decisions).toHaveLength(3)
    const first = decisions[0]
    if (!first) throw new Error('decision missing')
    expect(present(first)).toEqual(
      expect.objectContaining({ title: 'Avisar sobre Política de viagens', to: '/policies' }),
    )
  })
})
