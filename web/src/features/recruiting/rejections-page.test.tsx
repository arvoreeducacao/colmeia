import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import type { OpeningDetail, RejectionsReview } from './api/schemas.js'
import { feature } from './feature.js'
import {
  canReviewRejections,
  criterionLabel,
  filterRejections,
  noRejectionFilter,
  type RejectionFilter,
  RejectionsLoading,
  RejectionsView,
  stageName,
  stagesOfRejections,
} from './rejections-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const opening = data.openings[0] as OpeningDetail
const review = data.rejections[exampleIds.sdrOpening] as RejectionsReview

const render = (props: { review?: RejectionsReview; filter?: Partial<RejectionFilter> } = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <RejectionsView
        opening={opening}
        review={props.review ?? review}
        now={now}
        initialFilter={{ ...noRejectionFilter, ...props.filter }}
      />
    </MemoryRouter>,
  )

const names = (filter: Partial<RejectionFilter>) =>
  filterRejections(review.rejections, { ...noRejectionFilter, ...filter }).map((row) => row.candidate.name)

describe('rejections helpers', () => {
  it('lets only the people team and admins review', () => {
    expect(canReviewRejections(['employee', 'people_team'])).toBe(true)
    expect(canReviewRejections(['admin'])).toBe(true)
    expect(canReviewRejections(['employee', 'manager'])).toBe(false)
  })

  it('names the stage from the opening', () => {
    expect(stageName('ai-test', opening.stages)).toBe('Prova de IA')
    expect(stageName('gone', opening.stages)).toBe('gone')
    expect(stageName(null, opening.stages)).toBe('Etapa sem registro')
    expect(stageName('unknown', opening.stages)).toBe('Etapa sem registro')
  })

  it('filters by who rejected', () => {
    expect(names({})).toHaveLength(3)
    expect(names({ who: 'agent' })).toEqual(['Caio Mendes'])
    expect(names({ who: 'person' })).toHaveLength(2)
  })

  it('searches by name, ignoring case and accents', () => {
    expect(names({ query: 'HELÉNA' })).toEqual(['Helena Prado'])
    expect(names({ query: '  ' })).toHaveLength(3)
    expect(names({ query: 'ninguém' })).toEqual([])
  })

  it('filters by stage and combines the filters', () => {
    expect(names({ stage: 'whatsapp' })).toEqual(['Helena Prado'])
    expect(names({ stage: 'whatsapp', who: 'agent' })).toEqual([])
    expect(names({ stage: 'ai-test', query: 'caio' })).toEqual(['Caio Mendes'])
  })

  it('lists the stages that have rejections, in the order of the opening', () => {
    const stages = stagesOfRejections(review.rejections, opening.stages)
    const order = opening.stages.map((stage) => stage.id)
    expect(stages.map((stage) => stage.value)).toEqual(
      [...stages.map((stage) => stage.value)].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
    )
    expect(stages.map((stage) => stage.label)).toContain('Prova de IA')
    const withUnknown = stagesOfRejections(
      [
        ...review.rejections,
        { ...(review.rejections[0] as RejectionsReview['rejections'][number]), stage: null },
      ],
      opening.stages,
    )
    expect(withUnknown.at(-1)).toEqual({ value: 'unknown', label: 'Etapa sem registro' })
  })
})

describe('rejections page', () => {
  it('shows the path back to the opening', () => {
    const html = render()
    expect(html).toMatch(new RegExp(`href="/openings/${exampleIds.sdrOpening}"[^>]*>SDR Júnior</a>`))
    expect(html).toContain('<span aria-current="page">Reprovações</span>')
  })

  it('shows reason, score, who rejected and the criteria in a table', () => {
    const html = render()
    expect(html).toContain('<table class="e-tbl e-data rc-rj-tbl">')
    expect(html).toContain('Caio Mendes')
    expect(html).toContain(
      `href="/openings/${exampleIds.sdrOpening}/applications/${exampleIds.caioApplication}"`,
    )
    expect(html).toContain('Nota 5,8 na prova, abaixo de 7.')
    expect(html).toMatch(/<td data-label="Nota" class="e-num">5,8<\/td>/)
    expect(html).toContain('<span class="e-chip e-chip-line">Prova de IA</span>')
    expect(html).toMatch(/class="rc-actor"><svg class="e-ai-mark"[\s\S]*?<\/svg>IA<\/span>/)
    expect(html).toContain('Joana Ribeiro')
    expect(html).toContain('<p class="rc-rj-missed">Faltou 1 critério</p>')
    expect(html).toMatch(
      /<ul class="rc-rj-missed-list"><li><svg[\s\S]*?<\/svg>Propõe um próximo passo<\/li><\/ul>/,
    )
    expect(html).toMatch(
      /<summary><svg[^>]*class="rc-rj-caret"[\s\S]*?<\/svg>2 de 3 critérios atendidos<\/summary>/,
    )
    expect(html).toMatch(
      /<summary><svg[^>]*class="rc-rj-caret"[\s\S]*?<\/svg>3 de 3 critérios atendidos<\/summary>/,
    )
    expect(html.match(/class="rc-rj-criterion( missed)?"/g)).toHaveLength(6)
    expect(html).toContain('<span class="e-visually-hidden">não atendeu: </span>Propõe um próximo passo')
    expect(html).toContain('Sem critérios da triagem.')
  })

  it('drops the final period of each missed criterion', () => {
    expect(criterionLabel('Explica sem jargão excessivo.')).toBe('Explica sem jargão excessivo')
    expect(criterionLabel('Mostra curiosidade')).toBe('Mostra curiosidade')
  })

  it('sorts the newest rejection first', () => {
    const html = render()
    expect(html.indexOf('Caio Mendes')).toBeLessThan(html.indexOf('Helena Prado'))
    expect(html).toContain('aria-sort="descending"')
  })

  it('flags a rejection that cites a protected attribute', () => {
    const html = render()
    expect(html.match(/class="rc-rj-flag"/g)).toHaveLength(1)
    expect(html).toContain('Cita atributo protegido')
  })

  it('counts rejections per stage and shows the toolbar', () => {
    const html = render()
    expect(html).toContain('<dt>WhatsApp</dt><dd class="e-num">0 pela IA · 1 por pessoa</dd>')
    expect(html).toContain('<legend class="e-visually-hidden">Filtrar reprovações</legend>')
    expect(html).toContain('placeholder="Buscar candidato"')
    expect(html).toContain('Todas as etapas')
    expect(html).toContain('IA e pessoas')
    expect(html).toContain('<span class="e-toolbar-count e-num" role="status">3 reprovações</span>')
    expect(html).not.toContain('Limpar filtros')
  })

  it('counts what the filter shows and offers to clear it', () => {
    const html = render({ filter: { who: 'person' } })
    expect(html).toContain('role="status">2 reprovações</span>')
    expect(html).toContain('Limpar filtros')
    expect(html).not.toContain('Caio Mendes')
  })

  it('has an empty state for the opening and for the filter', () => {
    const empty = render({ review: { rejections: [], byStage: [] } })
    expect(empty).toContain('Nenhuma reprovação nesta vaga')
    const none = render({ filter: { query: 'ninguém' } })
    expect(none).toContain('Nenhuma reprovação com esses filtros.')
    expect(none).toContain('role="status">Nenhuma reprovação</span>')
  })

  it('opens inside the opening with a skeleton first', () => {
    const html = renderSignedIn(`/openings/${exampleIds.sdrOpening}/rejections`, fixtureSession, [feature])
    expect(html).toContain('<span aria-current="page">Reprovações</span>')
    expect(html).toContain('role="status"')
  })

  it('draws the skeleton with the shape of the review, so nothing jumps when it loads', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RejectionsLoading />
      </MemoryRouter>,
    )
    expect(html).toContain('<i class="sk-bone rc-rj-crumb-bone" aria-hidden="true"></i>')
    expect(html).toContain('<span class="e-visually-hidden">Carregando</span>')
    expect(html.match(/<div class="rc-rj-stage">/g)).toHaveLength(3)
    expect(html).toContain('<i class="sk-bone e-search-bone"></i>')
    expect(html.match(/rc-rj-filter-bone/g)).toHaveLength(2)
    expect(html.match(/class="sk-table-row"/g)).toHaveLength(3)
  })
})
