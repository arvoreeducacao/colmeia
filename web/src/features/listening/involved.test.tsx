import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { reportDetailSchema } from './api.js'
import { exampleReport, exampleReportRows } from './example-data.js'
import { InvolvedBox } from './involved.js'
import { groupOpenings, ReportBody } from './report-page.js'

const rita = { id: 'p-rita', name: 'Rita Fictícia' }
const rafael = { id: 'p-rafael', name: 'Rafael Moreira' }

describe('the people a report involves', () => {
  const box = (involved: { id: string; name: string }[]) =>
    renderToStaticMarkup(<InvolvedBox reportId="r-1" initial={involved} />)

  it('offers to add a person when nobody was added', () => {
    const html = box([])
    expect(html).toContain('Quem está envolvido')
    expect(html).toContain('Ninguém foi adicionado ainda.')
    expect(html).toContain('Adicionar pessoa')
  })

  it('lists who is involved, with a way to remove each one and no search', () => {
    const html = box([rafael])
    expect(html).toContain('Rafael Moreira')
    expect(html).toContain('aria-label="Tirar Rafael Moreira do relato"')
    expect(html).not.toContain('e-btn-primary')
    expect(html).not.toContain('Buscar')
  })

  it('sits in the side column of the report with the name of the report intact', () => {
    const report = { ...exampleReport(exampleReportRows[0]?.id as string), involved: [rafael] }
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReportBody report={report} onSaved={() => {}} />
      </MemoryRouter>,
    )
    expect(html.indexOf('Quem está envolvido')).toBeGreaterThan(html.indexOf('>Situação</h2>'))
    expect(html.indexOf('Quem está envolvido')).toBeLessThan(html.indexOf('>Detalhes</h2>'))
  })

  it('parses a report that has no involved list as an empty one', () => {
    const { involved: _drop, ...rest } = exampleReport(exampleReportRows[0]?.id as string)
    expect(reportDetailSchema.parse(rest).involved).toEqual([])
  })
})

describe('the access history with searches made before', () => {
  it('lists each search apart from the readers, with who searched and about whom', () => {
    const openings = [
      {
        person: rita,
        about: null,
        purpose: 'listening_report',
        allowed: true,
        at: '2026-12-17T13:00:00.000Z',
      },
      {
        person: rita,
        about: rafael,
        purpose: 'listening_context',
        allowed: true,
        at: '2026-12-17T14:00:00.000Z',
      },
    ]
    const { readers, searches } = groupOpenings(openings)
    expect(readers).toHaveLength(1)
    expect(readers[0]?.times).toBe(1)
    expect(searches.map((entry) => [entry.who, entry.about])).toEqual([['Rita Fictícia', 'Rafael Moreira']])
    const report = { ...exampleReport(exampleReportRows[0]?.id as string), openings }
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReportBody report={report} onSaved={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Rita Fictícia buscou o contexto de Rafael Moreira')
    expect(html).not.toContain('Ninguém abriu ainda.')
  })
})
