import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ContentView } from './content-page.js'
import type { EmailGroup, TrackEmailBoard } from './email-board-api.js'
import { EmailBoardView, eventText, groupWhen, Letter } from './email-board-page.js'
import { defaultEmailPlan } from './emails-api.js'

const none = { submitted: null, reported: null }

const board: TrackEmailBoard = {
  title: 'Primeiros dias',
  hasLessons: true,
  sending: { enabled: true, provider: 'cloudflare', testOnly: false, plainReady: true },
  emails: {
    status: 'running',
    round: 1,
    startedAt: null,
    nextSendAt: null,
    nextRoundAt: null,
    funnel: { planned: 0, sent: 0, clicked: null, submitted: null, reported: null },
    steps: 1,
    plan: defaultEmailPlan,
  },
  settings: { review: false, allPaused: false },
  totals: { plain: { received: 14, opened: 11 }, bait: null, baitFew: false },
  steps: [
    {
      id: 'hello',
      type: 'plain',
      title: 'Boas-vindas',
      detail: 'Que bom ter você aqui',
      timing: 'first',
      ready: true,
      few: false,
      received: 14,
      opened: 11,
      ...none,
    },
  ],
  baits: [],
  upcoming: { pending: 0, groups: [] },
  history: [],
}

const group: EmailGroup = {
  id: 'g1',
  type: 'plain',
  title: 'Boas-vindas',
  scenario: null,
  count: 5,
  from: '2026-12-23T13:00:00.000Z',
  to: '2026-12-23T18:30:00.000Z',
  review: 'pending',
  preview: { from: 'Exemplo <trilhas@example.com>', subject: 'Que bom', text: 'Olá, Ana,' },
}

const withBait: TrackEmailBoard = {
  ...board,
  totals: { plain: null, bait: null, baitFew: true },
  steps: [
    {
      id: 'bait',
      type: 'bait',
      title: 'Isca 1',
      detail: 'Boleto em aberto',
      timing: 'next',
      ready: true,
      few: true,
      received: null,
      opened: null,
      ...none,
    },
  ],
  baits: [
    {
      key: 'billing',
      label: 'Boleto em aberto',
      difficulty: 1,
      fromAddress: 'financeiro@example-pagamentos.net',
      ready: true,
      few: true,
      received: null,
      opened: null,
      ...none,
    },
  ],
}

const page = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const render = (data: TrackEmailBoard) =>
  page(<EmailBoardView trackId="first-days" board={data} onChanged={() => {}} />)

describe('e-mails of a track', () => {
  it('shows a track without baits with no word about baits', () => {
    const html = render(board)
    expect(html).toContain('pessoas receberam e-mail')
    expect(html).toContain('abriram o link')
    expect(html).toContain('Em até 10 dias')
    expect(html).toContain('href="/tracks/first-days/edit"')
    expect(html).toContain('Mudar e-mails')
    expect(html).not.toMatch(/isca|senha|Reportaram|Dificuldade/i)
    expect(html).not.toContain('de verdade')
  })

  it('puts the next sends before the numbers only while something waits for approval', () => {
    const waiting = render({ ...board, upcoming: { pending: 1, groups: [group, { ...group, id: 'g2' }] } })
    expect(waiting.indexOf('id="eb-upcoming"')).toBeLessThan(waiting.indexOf('pessoas receberam e-mail'))
    expect(waiting.match(/e-btn-primary/g)).toHaveLength(1)
    const calm = render({ ...board, upcoming: { pending: 0, groups: [{ ...group, review: null }] } })
    expect(calm.indexOf('id="eb-upcoming"')).toBeGreaterThan(calm.indexOf('id="eb-sequence"'))
    expect(calm).toContain('Sai sozinho')
    expect(calm).not.toContain('>Aprovar<')
  })

  it('hides the numbers of a bait that reached fewer than 5 people', () => {
    const html = render(withBait)
    expect(html.match(/menos de 5</g)).toHaveLength(2)
    expect(html.match(/escondido, menos de 5 pessoas/g)).toHaveLength(6)
    expect(html).toContain('Os números das iscas aparecem quando uma isca chega a 5 pessoas.')
    expect(html).toContain('Dificuldade')
  })

  it('warns only when sending is off, on the test list or paused', () => {
    expect(render({ ...board, sending: { ...board.sending, enabled: false } })).toContain('desligado')
    expect(render({ ...board, sending: { ...board.sending, testOnly: true } })).toContain('lista de teste')
    expect(render(board)).not.toContain('Retomar todas as trilhas')
    expect(render({ ...board, settings: { review: false, allPaused: true } })).toContain(
      'Retomar todas as trilhas',
    )
  })

  it('says a bait is a bait to who reads it before approving', () => {
    expect(page(<Letter group={{ ...group, type: 'bait' }} />)).toContain('Isto é uma isca')
    expect(page(<Letter group={group} />)).not.toContain('isca')
    expect(page(<Letter group={{ ...group, preview: null }} />)).toContain('não tem mais texto')
  })

  it('keeps the old numbers when the sequence is empty and guides a track that never had e-mails', () => {
    const old = render({ ...withBait, emails: null, steps: [] })
    expect(old).toContain('Nenhum e-mail na sequência agora')
    expect(old).toContain('Resultado por isca')
    const empty = render({
      ...board,
      emails: null,
      steps: [],
      totals: { plain: null, bait: null, baitFew: false },
    })
    expect(empty).toContain('Esta trilha não tem e-mails')
    expect(empty).toContain('Adicionar e-mails')
  })

  it('writes the moments and the history in plain words', () => {
    expect(groupWhen(group)).toBe('23 de dez, 10:00 às 15:30')
    expect(groupWhen({ from: group.from, to: group.from })).toBe('23 de dez, 10:00')
    expect(groupWhen({ from: group.from, to: '2026-12-24T13:00:00.000Z' })).toBe(
      '23 de dez, 10:00 a 24 de dez, 10:00',
    )
    const event = { id: 'e', at: group.from, actor: null }
    expect(eventText({ ...event, kind: 'held', count: 3, email: null })).toBe('3 envios foram para aprovação')
    expect(eventText({ ...event, kind: 'approved', count: 5, email: 'Boas-vindas' })).toBe(
      'Aprovado: Boas-vindas',
    )
  })

  it('lists every question of a track by lesson', () => {
    const html = page(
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
    expect(page(<ContentView content={{ id: 'x', title: 'X', lessons: [] }} />)).toContain('Nenhuma pergunta')
  })
})
