import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { buildExampleData } from './api/example-data.js'
import { buildExampleCallBoard, exampleSalesCallIds, exampleTeamAverages } from './api/example-sales-call.js'
import type { Application, TeamAverages, TrialCalls } from './api/schemas.js'
import { CallBoardView } from './call-board-page.js'
import { SalesCallView } from './sales-call-page.js'
import { averageOf, gapInWords, signedGap } from './team-averages.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)

const board = (averages: TeamAverages | null) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CallBoardView
        rows={buildExampleCallBoard(now)}
        openingId=""
        onOpening={() => undefined}
        client={{ previewCallLink: vi.fn(), renewCallLink: vi.fn() }}
        onRenewed={() => undefined}
        averages={averages}
      />
    </MemoryRouter>,
  )

const result = (averages: TeamAverages | null) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <SalesCallView
        data={{
          application: data.applications[0] as Application,
          review: data.trialCalls[exampleSalesCallIds.discountTrial] as TrialCalls,
          personas: {},
          exercise: null,
          row: null,
          averages,
        }}
        audioUrl={() => null}
      />
    </MemoryRouter>,
  )

describe('average of the SDRs beside the candidate', () => {
  it('says how far a score is from the average, in signs and in words', () => {
    expect([signedGap(8, 7.2), signedGap(6.5, 7.2), signedGap(7.24, 7.2)]).toEqual(['+0,8', '−0,7', '='])
    expect(gapInWords(8, 7.2)).toBe('0,8 acima')
    expect(averageOf(exampleTeamAverages, ' diretora que pede  desconto ')?.overall.average).toBe(7.2)
    expect(averageOf(exampleTeamAverages, 'Outro')).toBeNull()
  })

  it('shows the averages of the calls of the opening and says why there is none', () => {
    const html = board(exampleTeamAverages)
    expect(html).toContain('Média dos SDRs no treino')
    expect(html).toContain('da média dos SDRs')
    expect(board({ available: true, scenarios: [] })).toContain('ainda não há 5 pessoas')
    expect(board({ available: false, scenarios: [] })).toContain('não deu para ler agora')
    expect(board(null)).not.toContain('Média dos SDRs')
  })

  it('compares the grade and each criterion of one call', () => {
    const html = result(exampleTeamAverages)
    expect(html).toContain('Média dos SDRs:')
    expect(html).toContain('SDRs 6,4')
    expect(result({ available: true, scenarios: [] })).not.toContain('SDRs')
  })
})
