import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData } from './api/example-data.js'
import type { AssessmentRow } from './api/schemas.js'
import {
  AssessmentsView,
  aiCost,
  assessmentSummary,
  catalogueMissing,
  filterAssessments,
  kindsIn,
  noAssessmentFilter,
} from './assessments-page.js'
import { feature } from './feature.js'

const rows = buildExampleData(new Date(2026, 11, 15, 15, 0)).assessments
const first = rows[0] as AssessmentRow

const render = (list: readonly AssessmentRow[] = rows) =>
  renderToStaticMarkup(<AssessmentsView rows={list} />)

describe('assessment summary', () => {
  it('names the kind and the size in the right unit', () => {
    expect(assessmentSummary({ kind: 'ai_writing', size: { unit: 'minutes', value: 20 } })).toBe(
      'escrita com IA · 20 min',
    )
    expect(assessmentSummary({ kind: 'simulated_call', size: { unit: 'calls', value: 1 } })).toBe(
      'ligação simulada · 1 ligação',
    )
    expect(assessmentSummary({ kind: 'simulated_call', size: { unit: 'calls', value: 2 } })).toBe(
      'ligação simulada · 2 ligações',
    )
    expect(assessmentSummary({ kind: 'ai_instructions', size: { unit: 'tests', value: 3 } })).toBe(
      'instruções de IA · 3 testes',
    )
  })
})

describe('ai cost', () => {
  it('rounds cents to whole reais', () => {
    expect(aiCost(4100)).toBe('R$ 41')
    expect(aiCost(9649)).toBe('R$ 96')
    expect(aiCost(120000)).toBe('R$ 1.200')
    expect(aiCost(null)).toBeNull()
  })
})

describe('missing catalogue', () => {
  it('treats a not found catalogue as no assessment yet and any other failure as an error', () => {
    expect(catalogueMissing(new ApiError(404, '/api/recruiting/assessments'))).toBe(true)
    expect(catalogueMissing(new ApiError(500, '/api/recruiting/assessments'))).toBe(false)
    expect(catalogueMissing(new Error('offline'))).toBe(false)
  })
})

describe('assessments search and filter', () => {
  it('finds an assessment by name, type or opening, without accents or case', () => {
    expect(filterAssessments(rows, { query: 'escola', kind: null }).map((row) => row.name)).toEqual([
      'Mensagem para escola que sumiu',
    ])
    expect(filterAssessments(rows, { query: 'LIGACAO', kind: null }).map((row) => row.name)).toContain(
      'Ligação para a diretora',
    )
    expect(filterAssessments(rows, { query: 'dev pleno', kind: null }).map((row) => row.name)).toEqual([
      'Estoque de livros',
    ])
    expect(filterAssessments(rows, noAssessmentFilter)).toHaveLength(rows.length)
  })

  it('filters by type and offers only the types in the list', () => {
    expect(filterAssessments(rows, { query: '', kind: 'code' }).map((row) => row.name)).toEqual([
      'Estoque de livros',
    ])
    expect(kindsIn(rows)).toEqual(['ai_writing', 'simulated_call', 'ai_instructions', 'code', 'data'])
  })

  it('shows the search, the type filter, the count and a sortable header', () => {
    const html = render()
    expect(html).toContain('placeholder="Buscar prova ou vaga"')
    expect(html).toContain('<span class="e-select-value">Todos os tipos</span>')
    expect(html).toContain(`>${rows.length} provas</span>`)
    expect(html).toContain('title="Ordenar por Nota média"')
    expect(html).not.toContain('Limpar filtros')
  })

  it('says when no assessment matches and offers to clear', () => {
    const html = renderToStaticMarkup(
      <AssessmentsView rows={rows} initialFilter={{ query: 'zzz', kind: null }} />,
    )
    expect(html).toContain('Nenhuma prova com esses filtros.')
    expect(html).toContain('Limpar filtros')
    expect(html).not.toContain('<table')
  })
})

describe('assessments list', () => {
  it('shows one row per assessment with openings, count, score and cost', () => {
    const html = render()
    expect(html).toContain('<h1>Provas</h1>')
    expect(html.match(/<tr>/g)).toHaveLength(rows.length + 1)
    expect(html).toContain('<b class="rc-assessment-name">Mensagem para escola que sumiu</b>')
    expect(html).toContain('<small class="rc-assessment-meta">escrita com IA · 20 min</small>')
    expect(html).toContain('<td data-label="Vagas">SDR, Closer</td>')
    expect(html).toContain('<td data-label="Feitas em 30 dias" class="e-num">58</td>')
    expect(html).toContain('<td data-label="Nota média" class="e-num">7,1</td>')
    expect(html).toContain('<td data-label="Custo de IA" class="e-num">R$ 41</td>')
  })

  it('explains the check and shows its result', () => {
    const html = render()
    expect(html).toContain('aria-label="Como funciona a checagem"')
    expect(html).toContain('a resposta de referência precisa passar e a resposta fraca precisa falhar')
    expect(html).toContain('<span class="e-dot ok" aria-hidden="true"></span>passou')
    expect(html).toContain('<span class="e-dot warn" aria-hidden="true"></span>a referência falhou')
  })

  it('flags a weak answer that passed', () => {
    const html = render([{ ...first, check: 'weak_passed' }])
    expect(html).toContain('<span class="e-dot warn" aria-hidden="true"></span>a resposta fraca passou')
  })

  it('shows a stage without an AI check as not checked', () => {
    const html = render([{ ...first, check: null }])
    expect(html).toContain('<span class="e-dot idle" aria-hidden="true"></span>não checada pela IA')
  })

  it('shows a dash with a hidden label when nobody took the assessment', () => {
    const html = render([{ ...first, takenLast30Days: 0, averageScore: null, aiCostCents: null }])
    expect(html).toContain('<td data-label="Feitas em 30 dias" class="e-num">0</td>')
    expect(
      html.match(/<span aria-hidden="true">—<\/span><span class="e-visually-hidden">sem dado<\/span>/g),
    ).toHaveLength(2)
  })

  it('shows the empty state when there is no assessment', () => {
    const html = render([])
    expect(html).toContain('Nenhuma prova ainda')
    expect(html).not.toContain('<table')
  })

  it('opens from the menu while loading the list', () => {
    const html = renderSignedIn('/assessments', fixtureSession, [feature])
    expect(html).toContain('href="/assessments"')
    expect(html).toContain('<h1 class="e-visually-hidden">Provas</h1>')
    expect(html).toContain('Carregando')
  })

  it('loads with the example tag and the real table columns, so nothing moves when the rows arrive', () => {
    const html = renderSignedIn('/assessments', fixtureSession, [feature])
    expect(html).toContain('dados de exemplo')
    expect(html).toContain('<div class="rc-assessments-loading" role="status" aria-busy="true">')
    for (const title of ['Prova', 'Vagas', 'Feitas em 30 dias', 'Nota média', 'Custo de IA']) {
      expect(html).toContain(`<th scope="col">${title}</th>`)
    }
    expect(html).toContain('<table class="e-tbl rc-assessments" aria-hidden="true">')
    expect(html.match(/<td data-label="Feitas em 30 dias">/g)).toHaveLength(4)
    expect(html).not.toContain('sk-table')
  })

  it('marks the check with its own class, apart from the check list of an application', () => {
    const html = render([{ ...first, check: 'passed' }])
    expect(html).toContain('<span class="rc-check-status">')
    expect(html).not.toContain('class="rc-check"')
  })

  it('links the sales call scenarios and the coding challenges only for the people team', () => {
    const peopleTeam = renderSignedIn('/assessments', fixtureSession, [feature])
    expect(peopleTeam).toContain('href="/assessments/sales-call"')
    expect(peopleTeam).toContain('href="/assessments/coding"')
    const employee = renderSignedIn('/assessments', { ...fixtureSession, roles: ['employee'] }, [feature])
    expect(employee).not.toContain('href="/assessments/sales-call"')
    expect(employee).not.toContain('href="/assessments/coding"')
  })
})
