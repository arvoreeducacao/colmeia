import { describe, expect, it } from 'vitest'
import { type BoardSource, boardRow, boardSets, boardState, weekOf } from './board.js'

const now = new Date('2026-12-22T15:00:00.000Z')
const me = 'me'
const attempt = (change: Partial<BoardSource['attempts'][number]> = {}): BoardSource['attempts'][number] => ({
  id: 'attempt',
  position: 0,
  status: 'done',
  challengeId: 'one',
  spentUsd: 0.5,
  budgetUsd: 2,
  startedAt: '2026-12-21T12:00:00.000Z',
  finishedAt: '2026-12-21T13:00:00.000Z',
  decision: null,
  passed: 3,
  checks: 4,
  reviewers: [],
  ...change,
})
const source = (change: Partial<BoardSource> = {}): BoardSource => ({
  trialId: 'trial',
  applicationId: 'application',
  applicationActive: true,
  openingId: 'opening',
  openingTitle: 'Dev Pleno',
  candidateName: 'Pessoa Fictícia',
  status: 'invited',
  invitedAt: '2026-12-20T12:00:00.000Z',
  expiresAt: '2026-12-27T12:00:00.000Z',
  plan: { challengeIds: ['one', 'two'] },
  attempts: [],
  ...change,
})
const challenges = new Map([
  ['one', { title: 'Estoque', minutes: 60, budgetUsd: 2 }],
  ['two', { title: 'Pedidos', minutes: 30, budgetUsd: 1 }],
])
const row = (change: Partial<BoardSource> = {}) => boardRow(source(change), challenges, me, now)

describe('coding board', () => {
  it('names the state of each interview', () => {
    expect(boardState(source(), now)).toBe('waiting')
    expect(boardState(source({ expiresAt: '2026-12-22T14:00:00.000Z' }), now)).toBe('expired')
    expect(boardState(source({ applicationActive: false }), now)).toBe('expired')
    expect(boardState(source({ attempts: [attempt(), attempt({ status: 'running' })] }), now)).toBe('live')
    expect(boardState(source({ status: 'done', attempts: [attempt()] }), now)).toBe('review')
    expect(boardState(source({ attempts: [attempt({ decision: 'talk' })] }), now)).toBe('decided')
    expect(boardState(source({ applicationActive: false, attempts: [attempt()] }), now)).toBe('decided')
    expect(boardState(source({ status: 'failed', attempts: [attempt({ status: 'failed' })] }), now)).toBe(
      'failed',
    )
  })

  it('adds up time, AI and tests of the whole set, unless the plan says otherwise', () => {
    expect(row()).toMatchObject({
      challenges: ['Estoque', 'Pedidos'],
      minutes: 90,
      budgetUsd: 3,
      spentUsd: 0,
    })
    expect(row({ plan: { challengeIds: ['one'], minutes: 45, budgetUsd: 8, format: 'live' } })).toMatchObject(
      {
        minutes: 45,
        budgetUsd: 8,
        format: 'live',
      },
    )
    expect(
      row({ attempts: [attempt({ reviewers: [me] }), attempt({ position: 1, reviewers: [me, 'other'] })] }),
    ).toMatchObject({ passed: 6, checks: 8, spentUsd: 1, position: 1, reviewed: 2, reviewedByMe: true })
  })

  it('counts each set of challenges and the week', () => {
    const rows = [
      row(),
      row({ attempts: [attempt({ decision: 'advance' })], invitedAt: '2026-12-21T12:00:00.000Z' }),
      row({ plan: { challengeIds: ['two'] }, invitedAt: '2026-12-01T12:00:00.000Z' }),
    ]
    expect(boardSets(rows)).toEqual([
      {
        challenges: ['Estoque', 'Pedidos'],
        invited: 2,
        took: 1,
        reviewed: 1,
        advanced: 1,
        lastInvitedAt: '2026-12-21T12:00:00.000Z',
        lastTrialId: 'trial',
      },
      expect.objectContaining({ challenges: ['Pedidos'], invited: 1, took: 0 }),
    ])
    expect(weekOf(rows, now)).toEqual({ invited: 2, notStarted: 1 })
  })
})
