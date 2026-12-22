import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { createMockRecruitingClient } from './api/mock.js'
import { type CodingBoard, type CodingBoardRow, codingBoardSchema } from './api/schemas.js'
import { boardLine, boardPath, expiresIn, reviewQueue, rowsOf, waitingInvites } from './coding-board.js'
import { CodingOverviewView } from './coding-overview-page.js'
import { CodingSessionsView } from './coding-sessions-page.js'

const now = new Date('2026-12-22T15:00:00.000Z')
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const row = (n: number, change: Partial<CodingBoardRow> = {}): CodingBoardRow => ({
  trialId: uuid(n),
  applicationId: uuid(100 + n),
  openingId: uuid(200),
  openingTitle: 'Dev Pleno',
  candidateName: `Pessoa ${n}`,
  state: 'waiting',
  challenges: ['Estoque'],
  format: 'home',
  minutes: 60,
  position: 0,
  spentUsd: 0,
  budgetUsd: 5,
  invitedAt: '2026-12-20T12:00:00.000Z',
  expiresAt: '2026-12-27T12:00:00.000Z',
  scheduledAt: null,
  startedAt: null,
  finishedAt: null,
  passed: 0,
  checks: 0,
  decision: null,
  reviewed: 0,
  reviewedByMe: false,
  liveAttemptId: null,
  ...change,
})
const finished = { state: 'review', startedAt: '2026-12-21T12:00:00.000Z', passed: 3, checks: 4 } as const
const rows = [
  row(1, { expiresAt: '2026-12-22T20:00:00.000Z' }),
  row(2, { ...finished, finishedAt: '2026-12-21T14:00:00.000Z' }),
  row(3, { ...finished, finishedAt: '2026-12-21T13:00:00.000Z' }),
  row(4, { ...finished, finishedAt: '2026-12-21T12:30:00.000Z', reviewedByMe: true }),
  row(5, { state: 'live', liveAttemptId: uuid(9), startedAt: '2026-12-22T14:30:00.000Z' }),
  row(6),
]
const board: CodingBoard = {
  rows,
  sets: [
    {
      challenges: ['Estoque'],
      invited: 6,
      took: 4,
      reviewed: 1,
      advanced: 0,
      lastInvitedAt: now.toISOString(),
      lastTrialId: uuid(1),
    },
  ],
  week: { invited: 6, notStarted: 2 },
  month: { spentUsd: 50, limitUsd: 200 },
}
const names = (list: readonly CodingBoardRow[]) => list.map((item) => item.candidateName)
const render = (element: React.ReactElement) => renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

describe('coding overview', () => {
  it('queues what waits for this person, oldest first, and the invites that end first', () => {
    expect(names(reviewQueue(rows))).toEqual(['Pessoa 3', 'Pessoa 2'])
    expect(names(waitingInvites(rows))).toEqual(['Pessoa 1', 'Pessoa 6'])
    expect(expiresIn(rows[0] as CodingBoardRow, now)).toEqual({ label: 'Vence hoje', soon: true })
    expect(expiresIn(rows[5] as CodingBoardRow, now)).toEqual({ label: 'Vence em 4 dias', soon: false })
    expect(boardLine(board)).toBe('2 provas esperam a sua avaliação e 1 está ao vivo.')
    expect(boardLine({ ...board, rows: [] })).toBe('Nenhuma prova espera você agora.')
  })

  it('opens the room, the report or the person', () => {
    expect(boardPath(rows[4] as CodingBoardRow)).toBe(`/assessments/coding/live/${uuid(9)}`)
    expect(boardPath(rows[1] as CodingBoardRow)).toContain(`/coding/${uuid(2)}`)
    expect(boardPath(rows[0] as CodingBoardRow)).toBe(`/openings/${uuid(200)}/applications/${uuid(101)}`)
  })

  it('shows the numbers, the queue, the invites and the funnel', () => {
    const html = render(<CodingOverviewView board={board} now={now} />)
    for (const part of ['Avaliar Pessoa', '3 de 4 testes', 'Vence hoje', '25% do limite de US$', 'Avançaram'])
      expect(html).toContain(part)
  })

  it('filters the list by state and by text', () => {
    const list = (filter: 'all' | 'review', query = '') =>
      render(
        <CodingSessionsView
          board={board}
          now={now}
          filter={filter}
          query={query}
          onChange={() => undefined}
        />,
      )
    expect(rowsOf(rows, 'review')).toHaveLength(3)
    expect(list('review')).not.toContain('Pessoa 1<')
    expect(list('all', 'pessoa 6')).toContain('Pessoa 6')
    expect(list('all', 'pessoa 6')).not.toContain('Pessoa 2<')
    expect(list('all', 'nada')).toContain('Nenhuma prova com esse filtro.')
  })

  it('reads the mock the same way as the server', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    const example = await mock.getCodingBoard()
    expect(codingBoardSchema.parse(example)).toEqual(example)
  })
})
