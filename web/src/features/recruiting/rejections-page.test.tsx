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
  filterRejections,
  type RejectionFilter,
  RejectionsLoading,
  RejectionsView,
  stageName,
} from './rejections-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const opening = data.openings[0] as OpeningDetail
const review = data.rejections[exampleIds.sdrOpening] as RejectionsReview

const render = (props: { review?: RejectionsReview; filter?: RejectionFilter } = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <RejectionsView
        opening={opening}
        review={props.review ?? review}
        now={now}
        initialFilter={props.filter}
      />
    </MemoryRouter>,
  )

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
    expect(filterRejections(review.rejections, 'all')).toHaveLength(3)
    expect(filterRejections(review.rejections, 'agent').map((row) => row.candidate.name)).toEqual([
      'Caio Mendes',
    ])
    expect(filterRejections(review.rejections, 'person')).toHaveLength(2)
  })
})

describe('rejections page', () => {
  it('shows the path back to the opening', () => {
    const html = render()
    expect(html).toMatch(new RegExp(`href="/openings/${exampleIds.sdrOpening}"[^>]*>SDR Júnior</a>`))
    expect(html).toContain('<span aria-current="page">Reprovações</span>')
  })

  it('shows reason, score, who rejected and the criteria side by side', () => {
    const html = render()
    expect(html).toContain('Caio Mendes')
    expect(html).toContain(
      `href="/openings/${exampleIds.sdrOpening}/applications/${exampleIds.caioApplication}"`,
    )
    expect(html).toContain('Nota 5,8 na prova, abaixo de 7.')
    expect(html).toContain('Nota 5,8</span>')
    expect(html).toContain('<span class="e-chip e-chip-line">Prova de IA</span>')
    expect(html).toMatch(/class="rc-actor"><span class="rc-swarm"[\s\S]*?<\/span>IA<\/span>/)
    expect(html).toContain('Joana Ribeiro')
    expect(html.match(/class="rc-rj-criterion( missed)?"/g)).toHaveLength(6)
    expect(html).toContain('<span class="e-visually-hidden">não atendeu: </span>Propõe um próximo passo')
    expect(html).toContain('Esta candidatura não tem critérios da triagem.')
  })

  it('flags a rejection that cites a protected attribute', () => {
    const html = render()
    expect(html.match(/class="rc-rj flagged"/g)).toHaveLength(1)
    expect(html).toContain('Cita atributo protegido')
  })

  it('counts rejections per stage and per who', () => {
    const html = render()
    expect(html).toContain('<dt>WhatsApp</dt><dd class="e-num">0 pela IA · 1 por pessoa</dd>')
    expect(html).toMatch(/Pela IA<b class="e-num">1<\/b>/)
    expect(html).toMatch(/Por pessoa<b class="e-num">2<\/b>/)
  })

  it('has an empty state for the opening and for the filter', () => {
    const empty = render({ review: { rejections: [], byStage: [] } })
    expect(empty).toContain('Nenhuma reprovação nesta vaga')
    const onlyPeople = render({
      review: { ...review, rejections: filterRejections(review.rejections, 'person') },
      filter: 'agent',
    })
    expect(onlyPeople).toContain('Nenhuma reprovação com este filtro.')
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
    expect(html).toContain('<div class="e-body rc-rj-page rc-rj-loading" role="status" aria-busy="true">')
    expect(html).toContain('<span class="e-visually-hidden">Carregando</span>')
    expect(html.match(/<div class="rc-rj-stage">/g)).toHaveLength(3)
    expect(html).toContain('>Pela IA</button>')
    expect(html.match(/<div class="rc-rj">/g)).toHaveLength(3)
    expect(html.match(/<div class="rc-rj-criterion">/g)).toHaveLength(9)
  })
})
