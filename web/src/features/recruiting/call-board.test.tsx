import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { buildExampleData } from './api/example-data.js'
import { buildExampleCallBoard, exampleSalesCallIds, exampleTrialExercise } from './api/example-sales-call.js'
import type { Application, CallBoardRow, TrialCalls } from './api/schemas.js'
import {
  callColumnTitles,
  callRowPath,
  callStateLabel,
  canRenewLink,
  openingsOf,
  rowsOfOpening,
} from './call-board.js'
import { CallBoardView } from './call-board-page.js'
import { dayAhead } from './call-link.js'
import { lineDiff } from './line-diff.js'
import { talkShare } from './sales-call.js'
import { SalesCallView } from './sales-call-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const rows = buildExampleCallBoard(now)
const data = buildExampleData(now)
const review = data.trialCalls[exampleSalesCallIds.discountTrial] as TrialCalls
const [first] = rows as [CallBoardRow]

const linkClient = {
  previewCallLink: vi.fn(async () => ({ text: 'Oi, Bruno! Faça por este link: …', waitsReply: false })),
  renewCallLink: vi.fn(async () => ({ sent: true })),
}

const board = (list: CallBoardRow[], openingId = '') =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CallBoardView
        rows={list}
        openingId={openingId}
        onOpening={() => undefined}
        client={linkClient}
        onRenewed={() => undefined}
      />
    </MemoryRouter>,
  )

const result = (initialCall?: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <SalesCallView
        data={{
          application: data.applications[0] as Application,
          review,
          personas: {},
          exercise: exampleTrialExercise,
          row: first,
        }}
        audioUrl={() => null}
        initialCall={initialCall}
      />
    </MemoryRouter>,
  )

describe('call board', () => {
  it('ranks the candidates of one opening and names a column per call', () => {
    const other = {
      ...first,
      trialId: crypto.randomUUID(),
      openingId: crypto.randomUUID(),
      openingTitle: 'CS',
    }
    expect(openingsOf([...rows, other]).map(({ title }) => title)).toEqual(['SDR Leitura', 'CS'])
    expect(rowsOfOpening([...rows, other], first.openingId).map((row) => row.candidateName)).toEqual([
      'Marina Alves',
      'Igor Lemos',
      'Caio Prado',
      'Helena Dias',
      'Bruno Reis',
    ])
    expect(callColumnTitles(rows)).toEqual(['Diretora que pede desconto', 'Coordenadora sem tempo'])
    const changed = { ...first, calls: [{ title: 'Outro', score: 5, durationSeconds: 60 }] }
    expect(callColumnTitles([...rows, changed])).toEqual(['Ligação 1', 'Coordenadora sem tempo'])
  })

  it('opens the result only when there is one', () => {
    expect(callRowPath(first)).toContain(`/calls/${first.trialId}`)
    expect(callRowPath(rows[3] as CallBoardRow)).not.toContain('/calls/')
    expect(callStateLabel(rows[2] as CallBoardRow)).toMatch(/^Fez 1 de 3, vale até /)
  })

  it('offers a new link only to who still has the calls open', () => {
    expect(rows.filter(canRenewLink).map((row) => row.candidateName)).toEqual([
      'Caio Prado',
      'Helena Dias',
      'Bruno Reis',
    ])
    const html = board(rows)
    expect(html).toContain('Mandar o convite de novo para Bruno Reis')
    expect(html).not.toContain('Mandar o convite de novo para Marina Alves')
    expect(board([first])).not.toContain('Mandar de novo')
  })

  it('counts the days of the deadline in the local calendar', () => {
    expect(dayAhead(7, new Date(2026, 11, 28, 23, 30))).toBe('2027-01-04')
  })

  it('shows the figures, the scores and the decision', () => {
    const html = board(rows)
    for (const text of [
      'Fizeram tudo',
      '2 ainda no prazo, 1 com o link vencido',
      'a vaga pede 7',
      '8,6',
      'Não seguiu',
      'A decidir',
    ])
      expect(html).toContain(text)
    expect(board([])).toContain('Nenhuma ligação simulada ainda')
  })
})

describe('call result', () => {
  it('shows the score among the others and how much the person spoke', () => {
    const html = result()
    expect(html).toContain('1º lugar')
    expect(html).toContain('de 2 que terminaram')
    expect(talkShare(review)).toBeGreaterThan(40)
    expect(talkShare({ steps: [] })).toBeNull()
  })

  it('shows what the person changed and what the AI answered', () => {
    const html = result('exercise')
    expect(html).toContain('Entregou o teste 2')
    expect(html).toContain('Obrigado! Você me passa o contato da coordenadora?')
    expect(html).toContain('Acertou 1 de 1 e manteve 1 de 1 que já funcionavam.')
  })

  it('compares two texts line by line', () => {
    expect(lineDiff('a\nb\nc', 'a\nd\nc').map((line) => line.kind + line.text)).toEqual([
      'ctxa',
      'delb',
      'addd',
      'ctxc',
    ])
  })
})
