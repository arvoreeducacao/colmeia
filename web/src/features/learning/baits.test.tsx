import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { BaitsBoard } from './baits-api.js'
import { BaitsView, eventText, stateText } from './baits-page.js'
import { ContentView } from './content-page.js'

const board: BaitsBoard = {
  sending: { enabled: true, provider: 'cloudflare', testOnly: false, plainReady: true },
  settings: { paused: false, review: true },
  people: { received: 12, fell: 1, reported: 0 },
  baits: [
    {
      key: 'billing',
      label: 'Boleto em aberto',
      difficulty: 1,
      fromAddress: 'financeiro@example-pagamentos.net',
      ready: true,
      received: 12,
      opened: 3,
      submitted: 1,
      reported: 0,
    },
  ],
  upcoming: {
    total: 41,
    pending: 1,
    sends: [
      {
        id: 's1',
        scenario: 'Boleto em aberto',
        track: 'Piloto',
        scheduledFor: '2026-12-23T13:00:00.000Z',
        review: 'pending',
      },
      {
        id: 's2',
        scenario: 'Entrega retida',
        track: 'Piloto',
        scheduledFor: '2026-12-24T13:00:00.000Z',
        review: null,
      },
    ],
  },
  history: [],
}

const render = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('baits', () => {
  it('hides the numbers of a bait that reached fewer than 5 people', () => {
    const few = { received: null, opened: null, submitted: null, reported: null }
    const html = render(
      <BaitsView
        initial={{ ...board, people: null, baits: board.baits.map((bait) => ({ ...bait, ...few })) }}
      />,
    )
    expect(html).toContain('menos de 5')
    expect(html.match(/escondido, menos de 5 pessoas/g)).toHaveLength(3)
    expect(html).toContain('Os números aparecem quando uma isca chega a 5 pessoas.')
    expect(html).not.toContain('pessoas receberam isca')
  })

  it('shows the totals, the result per bait and asks for a decision only where one is due', () => {
    const html = render(<BaitsView initial={board} />)
    expect(html).toContain('Iscas ligadas')
    expect(html).toContain('pessoas receberam isca')
    expect(html).toContain('<b class="e-num">1</b> caiu')
    expect(html).toContain('1 espera aprovação')
    expect(html.match(/>Aprovar</g)).toHaveLength(1)
    expect(html).toContain('Sai sozinha')
    expect(html).toContain('Mostrando 2 de 41')
    expect(html).toContain('Nada aconteceu com as iscas ainda.')
  })

  it('says why no bait leaves', () => {
    expect(stateText(board)).toContain('saem de verdade')
    expect(stateText({ ...board, settings: { paused: true, review: false } })).toContain('até alguém retomar')
    expect(stateText({ ...board, sending: { ...board.sending, enabled: false } })).toContain('desligado')
    expect(render(<BaitsView initial={{ ...board, settings: { paused: true, review: false } }} />)).toContain(
      'Retomar iscas',
    )
  })

  it('writes the history in plain words', () => {
    const event = { id: 'e', at: '2026-12-22T12:00:00.000Z', track: null, actor: null }
    expect(eventText({ ...event, kind: 'held', count: 3, scenario: null })).toBe(
      '3 iscas foram para aprovação',
    )
    expect(eventText({ ...event, kind: 'approved', count: null, scenario: 'Entrega retida' })).toBe(
      'Isca aprovada: Entrega retida',
    )
  })

  it('lists every question of a track by lesson', () => {
    const html = render(
      <ContentView
        content={{
          id: 'security',
          title: 'Segurança',
          lessons: [
            {
              id: 'l1',
              title: 'Pressa é pista',
              unit: 'E-mail que morde',
              questions: [{ id: 'q1', kind: 'spot', prompt: 'Toque na pista.' }],
            },
          ],
        }}
      />,
    )
    expect(html).toContain('Segurança · 1 lição · 1 pergunta')
    expect(html).toContain('Achar a pista')
    expect(render(<ContentView content={{ id: 'x', title: 'X', lessons: [] }} />)).toContain(
      'Nenhuma pergunta',
    )
  })
})
