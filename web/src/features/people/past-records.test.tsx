import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import type { PastOverview } from '../past-reviews/api.js'
import { PastRecordsList, pastRecordsOf, type RecordAreas, recordAreas } from './past-records.js'

const lara = { id: 'lara', name: 'Lara', left: false }
const igor = { id: 'igor', name: 'Igor', left: false }
const cycle = { id: 1, name: 'Ciclo 2025', startsOn: '2025-01-01', endsOn: '2025-12-15' }
const feedback = (id: number, extra: Partial<PastOverview['feedbacks'][number]> = {}) => ({
  id,
  giver: igor,
  receiver: lara,
  kind: 'positive' as const,
  givenOn: '2026-05-10',
  hasText: true,
  ...extra,
})
const overview: PastOverview = {
  reviews: [
    { id: 1, cycle, person: lara, own: false, released: false },
    { id: 2, cycle, person: igor, own: false, released: true },
  ],
  feedbacks: [feedback(7), feedback(8, { giver: null }), feedback(9, { giver: lara, receiver: igor })],
  surveys: null,
}

const company: RecordAreas = { reviews: 'all', feedbacks: 'all' }

const render = (records: ReturnType<typeof pastRecordsOf>) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PastRecordsList records={records} />
    </MemoryRouter>,
  )

describe('past reviews and feedbacks on the person page', () => {
  it('lists what the person received, the latest first', () => {
    const records = pastRecordsOf('lara', overview, company)
    expect(records.map((record) => record.key)).toEqual(['feedback:7', 'feedback:8', 'review:1'])
    const html = render(records)
    expect(html).toContain('href="/reviews/history/reviews/1"')
    expect(html).toContain('Não entregue à pessoa')
    expect(html).toContain('Feedback de Igor')
  })

  it('opens each record in the area the reader came from', () => {
    const leader: Session = { ...fixtureSession, roles: ['employee'] }
    const targets = (session: Session, mine = false) =>
      pastRecordsOf('lara', overview, recordAreas('lara', session, mine)).map((record) => record.to)
    expect(targets(fixtureSession)).toContain('/reviews/history/reviews/1')
    expect(targets(leader)).toContain('/me/team/reviews/history/reviews/1')
    expect(targets(leader)).toContain('/me/reviews/history/feedbacks/7')
    expect(targets(fixtureSession, true)).toContain('/me/reviews/history/reviews/1')
    expect(recordAreas(leader.person.id, leader, false).reviews).toBe('mine')
  })

  it('shows nothing without records and ten at first when there are many', () => {
    expect(render(pastRecordsOf('nobody', overview, company))).toBe('')
    const many = { ...overview, feedbacks: Array.from({ length: 12 }, (_, index) => feedback(index + 20)) }
    const html = render(pastRecordsOf('lara', many, company))
    expect(html.match(/<li>/g)).toHaveLength(10)
    expect(html).toContain('Mostrar todos os 13')
  })
})
