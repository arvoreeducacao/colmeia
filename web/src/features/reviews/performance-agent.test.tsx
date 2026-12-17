import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { cycleInputSchema } from '../../../../src/reviews/performance/model.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { performanceDecisions } from '../decide/decisions.js'
import { present } from '../decide/view.js'
import { excludedLine, LateLine, ProposalCard, proposalInput, suggestionLine } from './performance-agent.js'
import {
  exampleCalibration,
  exampleCycle,
  exampleProposal,
  performanceExamples,
} from './performance-example.js'

describe('performance agent', () => {
  const proposal = exampleProposal()

  it('turns the proposal into a cycle the server accepts', () => {
    const input = proposalInput(proposal)
    expect(input.name).toBe('Avaliação de desempenho 2026')
    expect(input.selfReview).toBe(true)
    expect(cycleInputSchema.safeParse(input).success).toBe(true)
    expect(excludedLine(proposal)).toBe(
      'Ficam fora 14 que entraram há pouco, 6 em experiência, 3 sem liderança.',
    )
    expect(
      excludedLine({
        ...proposal,
        preview: { ...proposal.preview, excluded: { too_new: 0, probation: 0, no_leader: 0 } },
      }),
    ).toBeNull()
  })

  it('shows the proposal with the dates and the two ways forward', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProposalCard proposal={proposal} today="2026-12-17" />
      </MemoryRouter>,
    )
    expect(html).toContain('Proposta da IA')
    expect(html).toContain('152 pessoas avaliadas por 31 lideranças')
    expect(html).toContain('Abrir o ciclo')
    expect(html).toContain('Ajustar antes')
    expect(html).toContain('Com autoavaliação: a IA escreve um rascunho para cada pessoa revisar e assinar.')
    expect(html).not.toContain('A IA sugere abrir a partir de')
  })

  it('writes each calibration point with names from the cycle', () => {
    const cycle = exampleCycle(performanceExamples.openCycle.id, fixtureSession)
    const [skew, off] = exampleCalibration(cycle.id)
    expect(skew && suggestionLine(skew, cycle)).toMatch(/pôs 80% do time num extremo/)
    expect(
      suggestionLine(
        {
          kind: 'self_gap',
          reviewIds: [performanceExamples.ninaReview.id],
          proposed: { performance: 'below', culture: 'meets' },
          self: { performance: 'above', culture: 'above' },
        },
        cycle,
      ),
    ).toContain(
      'ficou com desempenho abaixo e cultura atende, mas se viu com desempenho supera e cultura supera na autoavaliação.',
    )
    expect(off && suggestionLine(off, cycle)).toContain(
      'ficou com desempenho atende e cultura atende, mas as evidências apontam desempenho supera e cultura atende.',
    )
  })

  it('puts the proposal and the calibration points in the decision box', () => {
    const cycle = performanceExamples.openCycle
    const decisions = performanceDecisions(proposal, [
      { cycle, suggestions: 2 },
      { cycle: { ...cycle, id: 'other' }, suggestions: 0 },
    ])
    expect(decisions.map((decision) => decision.id)).toEqual([
      'performance:proposal',
      `calibration:${cycle.id}`,
    ])
    expect(decisions.map((decision) => present(decision).title)).toEqual([
      'Abrir a avaliação de desempenho de 2026',
      `2 pontos para calibrar em ${cycle.name}`,
    ])
    expect(performanceDecisions(null, [])).toEqual([])
  })

  it('names the late leaders in ink with a warning dot, and the AI chase apart', () => {
    const cycle = exampleCycle(performanceExamples.openCycle.id, fixtureSession)
    const html = renderToStaticMarkup(<LateLine cycle={cycle} />)
    expect(html).toContain('class="e-dot warn"')
    expect(html).toContain('1 liderança passou do prazo:')
    expect(html).toContain('<p class="pf-late-chase">')
    expect(html).toContain('A IA cobra no Slack a cada três dias.')
  })
})
