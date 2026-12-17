import { describe, expect, it } from 'vitest'
import { type CalibrationInput, chaseKind, proposeDates, suggestCalibration, workday } from './agent.js'

const meets = { performance: 'meets', culture: 'meets' } as const
const above = { performance: 'above', culture: 'above' } as const

const row = (
  reviewId: string,
  reviewerId: string,
  extra: Partial<CalibrationInput> = {},
): CalibrationInput => ({
  reviewId,
  reviewerId,
  proposed: meets,
  calibrated: null,
  fromEvidence: meets,
  evidence: 4,
  ...extra,
})

describe('performance review agent', () => {
  it('proposes the year after the last cycle, opening two weeks before it ends', () => {
    expect(proposeDates('2027-03-10', '2026-12-31')).toEqual({
      year: 2027,
      periodStart: '2027-01-01',
      periodEnd: '2027-12-31',
      opensOn: '2027-12-17',
      signBy: '2028-01-07',
      calibrationOn: '2028-01-14',
      conversationsBy: '2028-01-28',
    })
    expect(proposeDates('2026-12-17', null)).toMatchObject({
      year: 2026,
      opensOn: '2026-12-17',
      signBy: '2027-01-07',
    })
  })

  it('moves a weekend date to the next Monday', () => {
    expect(workday('2027-01-09')).toBe('2027-01-11')
    expect(workday('2027-01-10')).toBe('2027-01-11')
    expect(workday('2027-01-11')).toBe('2027-01-11')
  })

  it('chases three days before the deadline, then every three days', () => {
    expect(chaseKind('2027-01-11', '2027-01-15', null)).toBeNull()
    expect(chaseKind('2027-01-12', '2027-01-15', null)).toBe('due')
    expect(chaseKind('2027-01-14', '2027-01-15', '2027-01-12')).toBeNull()
    expect(chaseKind('2027-01-16', '2027-01-15', '2027-01-12')).toBe('late')
  })

  it('points out a leader who puts the whole team in one cell', () => {
    const rows = [row('a', 'lead'), row('b', 'lead'), row('c', 'lead'), row('d', 'other')].map((item) =>
      item.reviewerId === 'lead' ? { ...item, proposed: above, fromEvidence: above } : item,
    )
    expect(suggestCalibration(rows)).toEqual([
      { kind: 'leader_skew', reviewerId: 'lead', reviewIds: ['a', 'b', 'c'], cell: above, share: 1 },
    ])
  })

  it('points out a leader far above the others without one shared cell', () => {
    const rows = [
      row('a', 'lead', { proposed: above, fromEvidence: above }),
      row('b', 'lead', {
        proposed: { performance: 'above', culture: 'meets' },
        fromEvidence: { performance: 'above', culture: 'meets' },
      }),
      row('c', 'lead', {
        proposed: { performance: 'meets', culture: 'above' },
        fromEvidence: { performance: 'meets', culture: 'above' },
      }),
      row('d', 'other'),
      row('e', 'other'),
    ]
    expect(suggestCalibration(rows)).toMatchObject([{ kind: 'leader_skew', reviewerId: 'lead', cell: null }])
  })

  it('suggests the cell of the evidence when the leader is far from it, and meets when there is none', () => {
    const rows = [
      row('a', 'lead', {
        proposed: { performance: 'below', culture: 'meets' },
        fromEvidence: { performance: 'above', culture: 'meets' },
      }),
      row('b', 'lead', { proposed: { performance: 'above', culture: 'meets' }, fromEvidence: meets }),
      row('c', 'other', { proposed: above, evidence: 0 }),
      row('d', 'other', { proposed: above, fromEvidence: meets, calibrated: above }),
    ]
    expect(suggestCalibration(rows)).toEqual([
      {
        kind: 'off_evidence',
        reviewIds: ['a'],
        proposed: { performance: 'below', culture: 'meets' },
        suggested: { performance: 'above', culture: 'meets' },
      },
      { kind: 'no_evidence', reviewIds: ['c'], proposed: above, suggested: meets },
    ])
  })
})
