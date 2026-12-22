import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Role } from '../../../../src/core/types.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { SessionProvider } from '../../session/session-context.js'
import { feature as recruiting } from '../recruiting/feature.js'
import type { HistoryJob } from './api.js'
import { exampleFile, exampleJob, exampleJobs, examplePeople } from './example.js'
import { feature } from './feature.js'
import {
  educationLine,
  experiencePeriod,
  formatPeriod,
  hiresUnknown,
  jobSummary,
  jobsSummary,
  resultLabel,
  textBlocks,
} from './format.js'
import { filterJobs, JobsTab } from './history-page.js'
import { JobRail, JobText } from './job-page.js'
import { canReadHistory, canReadResumes, HiringHistoryLink } from './parts.js'
import { PeopleTable } from './people-table.js'
import { FileBody } from './person-page.js'

const as = (roles: Role[], children: React.ReactNode) =>
  renderToStaticMarkup(
    <SessionProvider session={{ ...fixtureSession, roles }}>
      <MemoryRouter>{children}</MemoryRouter>
    </SessionProvider>,
  )

const first = exampleJobs[0] as HistoryJob

describe('hiring history copy', () => {
  it('writes the period in months, with the year once when it is the same', () => {
    expect(formatPeriod(first)).toBe('mar a mai de 2026')
    expect(formatPeriod(exampleJobs[2] as HistoryJob)).toBe('nov de 2025 a fev de 2026')
    expect(formatPeriod(exampleJobs[4] as HistoryJob)).toBe('desde ago de 2023')
    expect(formatPeriod({ ...first, closedAt: null, status: 'frozen' })).toBe('mar de 2026, pausada')
    expect(formatPeriod({ ...first, closedAt: first.startedAt })).toBe('mar de 2026')
    expect(formatPeriod({ ...first, startedAt: null })).toBe('')
  })

  it('sums the list and one opening in a sentence', () => {
    expect(jobsSummary(exampleJobs)).toBe('6 vagas e 8.329 candidaturas, de 2023 a 2026.')
    expect(jobSummary(first)).toBe('312 candidaturas e 2 contratações, de março a maio de 2026.')
    expect(jobSummary({ ...first, applications: 0, hired: 0, status: 'canceled', closedAt: null })).toBe(
      'Nenhuma candidatura e nenhuma contratação, em março de 2026.',
    )
  })

  it('says the hire is unknown, not zero, when a closed opening has no hire on record', () => {
    expect(hiresUnknown({ ...first, hired: 0 })).toBe(true)
    expect(jobSummary({ ...first, hired: 0 })).toBe(
      '312 candidaturas e nenhum registro de contratação, de março a maio de 2026.',
    )
    for (const status of ['published', 'frozen', 'canceled'])
      expect(hiresUnknown({ ...first, hired: 0, status })).toBe(false)
    expect(hiresUnknown({ ...first, hired: 0, type: 'vacancy_type_talent_pool' })).toBe(false)
    expect(as(['people_team'], <JobsTab jobs={exampleJobs} />).match(/Sem registro/g)).toHaveLength(1)
  })

  it('names the result and never shows a raw code', () => {
    expect(resultLabel({ status: 'hired', reason: null })).toBe('Entrou na empresa')
    expect(resultLabel({ status: 'reproved', reason: 'fulfilled_vacancy' })).toBe('Vaga preenchida')
    expect(resultLabel({ status: 'reproved', reason: 'a_new_code' })).toBe('Outro motivo')
    expect(resultLabel({ status: 'reproved', reason: 'hired_in_another_job' })).toBe(
      'Entrou em outra vaga da empresa',
    )
    expect(resultLabel({ status: 'reproved', reason: null })).toBe('Sem motivo registrado')
    expect(resultLabel({ status: 'something', reason: null })).toBe('Sem decisão')
  })

  it('writes the dates of a resume', () => {
    const job = { role: 'x', company: null, activities: null }
    expect(experiencePeriod({ ...job, start: '2023-02', end: null })).toBe('desde fev de 2023')
    expect(experiencePeriod({ ...job, start: '2019', end: '2022-12' })).toBe('2019 a dez de 2022')
    expect(experiencePeriod({ ...job, start: null, end: null })).toBe('')
    const entry = { course: 'x', institution: null, level: 'graduation', status: 'complete' }
    expect(educationLine({ ...entry, startYear: 2014, endYear: 2018 })).toBe('Graduação, 2014 a 2018')
    expect(educationLine({ ...entry, status: 'incomplete', startYear: 2014, endYear: null })).toBe(
      'Graduação, sem concluir, 2014',
    )
  })

  it('splits the job text in paragraphs and lists', () => {
    expect(textBlocks('Oi\n\n- Um\n• Dois\nFim')).toEqual([
      { kind: 'paragraph', text: 'Oi' },
      { kind: 'list', items: ['Um', 'Dois'] },
      { kind: 'paragraph', text: 'Fim' },
    ])
  })
})

describe('hiring history screens', () => {
  it('filters past openings by name, area and year', () => {
    const names = (filters: Partial<Parameters<typeof filterJobs>[1]>) =>
      filterJobs(exampleJobs, { query: '', area: '', year: '', ...filters }).map((job) => job.id)
    expect(names({ query: 'implantacao' })).toEqual([1])
    expect(names({ area: 'Vendas' })).toEqual([2])
    expect(names({ year: '2025' })).toEqual([3, 4, 6])
    expect(names({ query: 'sdr', year: '2025' })).toEqual([])
  })

  it('lists past openings with a link to each one', () => {
    const html = as(['people_team'], <JobsTab jobs={exampleJobs} />)
    expect(html).toContain('href="/openings/history/1"')
    expect(html).toContain('1.204')
    expect(html).toContain('Currículo não bate com a vaga')
    expect(html).toContain('Nenhuma')
    expect(html).toContain('6 vagas')
  })

  it('offers the resume to the people team only', () => {
    const table = (
      <PeopleTable
        data={examplePeople('', null)}
        empty={{ title: 'Ninguém', text: '' }}
        onPage={() => undefined}
      />
    )
    const people = as(['people_team'], table)
    expect(people).toContain('Ver currículo de Marina Couto')
    expect(people).toContain('Ver candidaturas de Teresa Vilhena')
    expect(people).toContain('href="/openings/history/1/people/1"')
    expect(as(['admin'], table)).not.toContain('Ver currículo')
  })

  it('shows the resume, the applications and the notes', () => {
    const html = as(['people_team'], <FileBody file={exampleFile(1)} />)
    expect(html).toContain('Editora Horizonte · desde fev de 2023')
    expect(html).toContain('Universidade Estadual do Vale · Graduação, 2014 a 2018')
    expect(html).toContain('Intermediário')
    expect(html).toContain('Entrou na empresa · mar de 2026')
    expect(html).toContain('A vaga foi pausada antes da última conversa.')
    expect(html).toContain('rel="noreferrer"')
  })

  it('opens a person on a page of its own, from an opening or from the search', () => {
    const session = { ...fixtureSession, roles: ['people_team'] as Role[] }
    const fromJob = renderSignedIn('/openings/history/1/people/1', session, [recruiting, feature])
    expect(fromJob).toContain('Abrindo o currículo')
    expect(fromJob).toContain('href="/openings/history/1"')
    const fromSearch = renderSignedIn('/openings/history/people/1', session, [recruiting, feature])
    expect(fromSearch).toContain('Abrindo o currículo')
    expect(fromSearch).toContain('href="/openings/history?tab=people"')
  })

  it('says why there is no resume', () => {
    const html = as(['people_team'], <FileBody file={exampleFile(7)} />)
    expect(html).toContain('a última candidatura tem mais de dois anos')
    expect(html).toContain('Candidaturas')
  })

  it('shows the text as a document and the reasons with their counts', () => {
    const text = as(['people_team'], <JobText text={exampleJob.text} />)
    expect(text).toContain('<h3>Responsabilidades</h3>')
    expect(text).toContain('<li>Treinar professores no uso da plataforma</li>')
    const rail = as(['people_team'], <JobRail job={exampleJob} />)
    expect(rail).toContain('Vaga preenchida')
    expect(rail).toContain('118')
    const steps = Array.from({ length: 8 }, (_, index) => ({ step: `Etapa ${index}`, count: 1 }))
    expect(as(['people_team'], <JobRail job={{ reasons: [], steps }} />)).toContain('e mais 2 etapas')
  })

  it('opens from the openings page, before the page of one opening', () => {
    expect(as(['people_team'], <HiringHistoryLink />)).toContain('href="/openings/history"')
    expect(as(['employee'], <HiringHistoryLink />)).toBe('')
    expect(canReadHistory(['admin'])).toBe(true)
    expect(canReadResumes(['admin'])).toBe(false)
    const session = { ...fixtureSession, roles: ['people_team'] as Role[] }
    const html = renderSignedIn('/openings/history', session, [recruiting, feature])
    expect(html).toContain('Vagas anteriores')
    expect(html).toContain('Carregando o histórico')
  })
})
