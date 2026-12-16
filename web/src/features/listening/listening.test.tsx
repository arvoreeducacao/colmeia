import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { reportSummarySchema } from './api.js'
import { exampleReports } from './example-data.js'
import { feature } from './feature.js'
import { ReportsTable } from './inbox-page.js'
import { countByFilter, daysSince, filterReports, needsAnswer, situationOf, sortReports } from './view.js'

const now = new Date('2026-12-16T15:00:00.000Z')

const session = (roles: Session['roles']): Session => ({ ...fixtureSession, roles })

const table = (filter: 'open' | 'closed' | 'all', query = '', reports = exampleReports()) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ReportsTable reports={reports} filter={filter} query={query} now={now} />
    </MemoryRouter>,
  )

const protocols = (reports: ReturnType<typeof exampleReports>) => reports.map((report) => report.protocol)

describe('listening inbox', () => {
  it('parses every example with the contract schema', () => {
    for (const report of exampleReports()) expect(reportSummarySchema.parse(report)).toEqual(report)
  })

  it('shows the menu entry only to recipients, in the menu they already use', () => {
    const peopleTeam = renderSignedIn('/listening', session(['employee', 'people_team']), [feature])
    expect(peopleTeam).not.toContain('href="/listening"')
    const recipientInPeopleTeam = renderSignedIn(
      '/listening',
      session(['employee', 'people_team', 'listening_recipient']),
      [feature],
    )
    expect(recipientInPeopleTeam).toContain('href="/listening"')
    const recipient = renderSignedIn('/listening', session(['employee', 'listening_recipient']), [feature])
    expect(recipient).toContain('href="/listening"')
    expect(recipient).toContain('Canal de escuta')
  })

  it('reads a report as new until someone answers, and waiting when the reporter wrote last', () => {
    expect(situationOf({ status: 'received', lastMessageFrom: null })).toBe('new')
    expect(situationOf({ status: 'received', lastMessageFrom: 'reporter' })).toBe('new')
    expect(situationOf({ status: 'in_review', lastMessageFrom: 'reporter' })).toBe('waiting')
    expect(situationOf({ status: 'in_review', lastMessageFrom: 'recipient' })).toBe('in_review')
    expect(situationOf({ status: 'in_review', lastMessageFrom: null })).toBe('in_review')
    expect(situationOf({ status: 'closed', lastMessageFrom: 'reporter' })).toBe('closed')
    expect(exampleReports().filter(needsAnswer)).toHaveLength(3)
  })

  it('puts the reports that wait longest for an answer first and the closed ones last', () => {
    expect(protocols(sortReports(exampleReports()))).toEqual([
      'W3PE-8HUS',
      'B4TR-9WNE',
      'KP7M-Q2XH',
      'H8ZC-3FLD',
      'M2QY-6RJA',
      'T9GN-4KVB',
    ])
  })

  it('counts the days in Brasília, so a message late at night is still that day', () => {
    expect(daysSince('2026-12-14', now)).toBe(2)
    expect(daysSince('2026-12-16', new Date('2026-12-17T02:30:00.000Z'))).toBe(0)
  })

  it('filters by situation and finds a protocol typed in any case, with or without the dash', () => {
    const reports = exampleReports()
    expect(countByFilter(reports)).toEqual({ open: 4, closed: 2, all: 6 })
    expect(protocols(filterReports(reports, 'closed', ''))).toEqual(['M2QY-6RJA', 'T9GN-4KVB'])
    expect(protocols(filterReports(reports, 'all', 'b4tr9w'))).toEqual(['B4TR-9WNE'])
    expect(protocols(filterReports(reports, 'open', 'm2qy-6rja'))).toEqual([])
  })

  it('links each row to the report and never shows who reported', () => {
    const html = table('all')
    expect(html).toContain('href="/listening/reports/6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f02"')
    expect(html).toContain('Espera resposta')
    expect(html).toContain('há 2 dias')
    expect(html).toContain('Com nome')
    expect(html).not.toContain('Nina')
    expect(html).not.toContain('Hugo')
  })

  it('explains an empty tab and a protocol that matches nothing', () => {
    expect(table('open', '', [])).toContain('Nenhum relato aberto')
    expect(table('all', 'ZZZZ')).toContain('Nenhum protocolo com esse código')
  })
})
