import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { exampleReports } from '../listening/example-data.js'
import { exampleList } from '../reviews/probation-example.js'
import { boardExample } from '../time/example-data.js'
import { type Decision, listeningDecisions, probationDecisions, timeOffDecisions } from './decisions.js'
import { calendarDay, groupByUrgency, rank } from './urgency.js'

const today = '2026-12-18'

function withDue(decision: Decision, due: string): Decision {
  if (decision.area === 'time_off' && 'card' in decision)
    return { ...decision, card: { ...decision.card, startDate: due } }
  if (decision.area === 'probation')
    return { ...decision, period: { ...decision.period, endsOn: due, overdue: false } }
  return decision
}

const timeOff = () => {
  const [first] = timeOffDecisions(boardExample.pending)
  if (!first) throw new Error('time off example is empty')
  return first
}

describe('urgency', () => {
  it('reads the calendar day in the Sao Paulo time zone', () => {
    expect(calendarDay(new Date('2026-12-19T02:00:00Z'))).toBe('2026-12-18')
  })

  it('puts overdue and due today in Hoje, up to 7 days in Esta semana and the rest in Pode esperar', () => {
    expect(rank(withDue(timeOff(), '2026-12-15'), today)).toMatchObject({ urgency: 'today', overdue: true })
    expect(rank(withDue(timeOff(), today), today)).toMatchObject({ urgency: 'today', overdue: false })
    expect(rank(withDue(timeOff(), '2026-12-25'), today).urgency).toBe('week')
    expect(rank(withDue(timeOff(), '2026-12-26'), today).urgency).toBe('later')
  })

  it('treats a probation flagged overdue as overdue and an item without a date as Pode esperar', () => {
    const [period] = probationDecisions(fixtureProbation())
    if (period?.area !== 'probation') throw new Error('probation example is empty')
    const flagged: Decision = { ...period, period: { ...period.period, endsOn: '2027-01-30', overdue: true } }
    expect(rank(flagged, today)).toMatchObject({ urgency: 'today', overdue: true })
    const payroll = timeOffDecisions([], 2)[0]
    if (!payroll) throw new Error('payroll decision missing')
    expect(rank(payroll, today)).toMatchObject({ due: null, urgency: 'later' })
  })

  it('makes the item overdue the longest the hero and keeps it out of the groups', () => {
    const late = withDue(timeOff(), '2026-12-10')
    const later = { ...withDue(timeOff(), '2026-12-16'), id: 'time-off:other' }
    const soon = { ...withDue(timeOff(), '2026-12-22'), id: 'time-off:soon' }
    const reports = listeningDecisions(exampleReports())
    const grouped = groupByUrgency([soon, later, late, ...reports], today)
    expect(grouped.hero?.decision.id).toBe(late.id)
    const ids = grouped.groups.flatMap((group) => group.items.map((item) => item.decision.id))
    expect(ids).not.toContain(late.id)
    expect(grouped.groups.map((group) => group.urgency)).toContain('week')
  })
})

function fixtureProbation() {
  return exampleList('open', { ...fixtureSession, roles: ['people_team'] })
}
