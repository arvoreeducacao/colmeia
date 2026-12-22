import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { loadOverview, loadReview, type PastArea } from './api.js'
import { ReviewCriteria, reviewSummary, SurveyQuestions } from './detail-pages.js'
import { exampleOverview, exampleOverviews, exampleReview, exampleReviews, exampleSurvey } from './example.js'
import { FeedbacksTab, ReviewsTab, SurveysTab, tabsOf } from './history-page.js'
import { formatRange, isEmpty, PastHeader, reviewState, withYears } from './parts.js'

const render = (children: ReactNode) => renderToStaticMarkup(<MemoryRouter>{children}</MemoryRouter>)

describe('past reviews copy', () => {
  it('writes the years once when they are the same', () => {
    expect(withYears('5 avaliações', ['2022-06-30', '2026-06-30', null])).toBe(
      '5 avaliações, de 2022 a 2026.',
    )
    expect(withYears('1 avaliação', ['2026-06-30'])).toBe('1 avaliação, em 2026.')
    expect(withYears('1 avaliação', [null])).toBe('1 avaliação.')
  })

  it('writes the range with what it has', () => {
    expect(formatRange('2026-08-24', '2026-09-11')).toBe('24 de agosto a 11 de setembro de 2026')
    expect(formatRange('2025-12-01', '2026-01-10')).toBe('1 de dezembro de 2025 a 10 de janeiro de 2026')
    expect(formatRange(null, '2026-09-11')).toBe('11 de setembro de 2026')
    expect(formatRange(null, null)).toBe('')
  })

  it('writes the average with the scale and the zone when they exist', () => {
    const result = exampleReview.result
    expect(reviewSummary(result)).toBe('Média 3,6 de 5, Atende.')
    expect(reviewSummary({ ...result, scaleMax: null, zone: null })).toBe('Média 3,6.')
    expect(reviewSummary({ ...result, average: null })).toBe('Sem média.')
  })

  it('says who left before saying if the review was given', () => {
    expect(exampleReviews.slice(0, 3).map(reviewState)).toEqual([
      'Entregue',
      'Não entregue à pessoa',
      'Saiu da empresa',
    ])
  })
})

describe('past reviews lists', () => {
  it('shows only the tabs that have something', () => {
    expect(tabsOf(exampleOverview).map((tab) => tab.id)).toEqual(['reviews', 'feedbacks', 'surveys'])
    expect(tabsOf({ ...exampleOverview, feedbacks: [], surveys: null }).map((tab) => tab.id)).toEqual([
      'reviews',
    ])
    expect(isEmpty({ reviews: [], feedbacks: [], surveys: null })).toBe(true)
  })

  it('lists people and filters for the people team', () => {
    const html = render(<ReviewsTab reviews={exampleReviews} area="all" />)
    expect(html).toContain('Buscar pessoa')
    expect(html).toContain('href="/reviews/history/reviews/1"')
  })

  it('lists only the cycles in the own area', () => {
    const html = render(<ReviewsTab reviews={exampleOverviews.mine.reviews} area="mine" />)
    expect(html).not.toContain('Buscar pessoa')
    expect(html).not.toContain('Pessoa')
    expect(html).not.toContain('Marta')
    expect(html).toContain('Avaliação 2026')
    expect(html).toContain('href="/me/reviews/history/reviews/11"')
  })

  it('says in the own area if the feedback was received or given, without the person columns', () => {
    const html = render(
      <FeedbacksTab
        feedbacks={exampleOverviews.mine.feedbacks}
        area="mine"
        readerId={fixtureSession.person.id}
      />,
    )
    expect(html).toContain('Recebido de Ícaro Bastos')
    expect(html).toContain('Dado para Rafaela Monteiro')
    expect(html).toContain('href="/me/reviews/history/feedbacks/11"')
    expect(html).not.toContain('Buscar pessoa')
    expect(html).not.toContain('>Para<')
  })

  it('keeps the team list inside the team area', () => {
    const html = render(<ReviewsTab reviews={exampleOverviews.team.reviews} area="team" />)
    expect(html).toContain('Buscar pessoa')
    expect(html).toContain('href="/me/team/reviews/history/reviews/1"')
    expect(html).not.toContain('href="/reviews/history')
  })

  it('leads each area back to where it started', () => {
    const header = (area: PastArea) => render(<PastHeader area={area} current="Avaliação" />)
    expect(header('mine')).toContain('href="/me/reviews/history"')
    expect(header('mine')).toMatch(/href="\/me\/reviews"[^>]*>Minhas avaliações</)
    expect(header('team')).toContain('href="/me/team/reviews/history"')
    expect(header('team')).toMatch(/href="\/me\/team\/reviews"[^>]*>Avaliações</)
    expect(header('all')).toContain('href="/reviews/history"')
    expect(header('all')).toMatch(/href="\/reviews\/cycles"[^>]*>Avaliações</)
  })

  it('asks the server only for what the area shows', async () => {
    const fetchMock = vi.fn(async (_: string) => Response.json(exampleOverviews.mine))
    vi.stubGlobal('fetch', fetchMock)
    const { signal } = new AbortController()
    for (const area of ['mine', 'team', 'all'] as const) await loadOverview(area)(signal)
    await loadReview('1', 'team')(signal).catch(() => undefined)
    vi.unstubAllGlobals()
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/past-reviews?scope=mine',
      '/api/past-reviews?scope=team',
      '/api/past-reviews',
      '/api/past-reviews/reviews/1?scope=team',
    ])
  })

  it('links only the feedback that has a text and names an anonymous giver as such', () => {
    const html = render(<FeedbacksTab feedbacks={exampleOverview.feedbacks} area="all" readerId="" />)
    expect(html).toContain('/feedbacks/1"')
    expect(html).not.toContain('/feedbacks/2"')
    const [first] = exampleOverview.feedbacks
    expect(
      render(<FeedbacksTab feedbacks={first ? [{ ...first, giver: null }] : []} area="all" readerId="" />),
    ).toContain('Anônimo')
  })

  it('lists the surveys', () => {
    expect(render(<SurveysTab surveys={exampleOverview.surveys ?? []} />)).toContain('/surveys/1"')
  })
})

describe('past review pages', () => {
  it('names who wrote only when the server sends it', () => {
    const { criteria } = exampleReview.result
    expect(render(<ReviewCriteria criteria={criteria} />)).toContain('Ícaro Bastos')
    const hidden = criteria.map((criterion) => ({
      ...criterion,
      comments: criterion.comments.map(({ text }) => ({ text })),
    }))
    const html = render(<ReviewCriteria criteria={hidden} />)
    expect(html).not.toContain('Ícaro Bastos')
    expect(html).not.toContain('Autoria')
    expect(html).toContain('Antecipa os riscos')
  })

  it('hides the number of answers below the minimum', () => {
    const html = render(<SurveyQuestions questions={exampleSurvey.questions} />)
    expect(html).toContain('Menos de 5 respostas')
    expect(html).not.toContain('Nenhuma resposta')
    expect(html).toContain('72%')
    expect(html).toContain('Resposta escrita, só com o total')
  })
})
