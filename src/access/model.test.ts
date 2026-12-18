import { describe, expect, it } from 'vitest'
import {
  type AccessPackage,
  type AccessTask,
  cellState,
  type Grant,
  personAccessOf,
  planReconcile,
} from './model.js'
import { ids, person } from './testing.js'

const packages = new Map<string, AccessPackage>([
  [
    ids.sdr,
    {
      positionId: ids.sdr,
      items: [
        { systemId: 'google', scope: 'e-mail e agenda' },
        { systemId: 'crm', scope: 'carteira própria' },
      ],
    },
  ],
  [
    ids.support,
    {
      positionId: ids.support,
      items: [
        { systemId: 'google', scope: null },
        { systemId: 'backoffice', scope: null },
      ],
    },
  ],
])

const grant = (systemId: string, overrides: Partial<Grant> = {}): Grant => ({
  id: `grant-${systemId}`,
  personId: ids.ana,
  systemId,
  scope: null,
  source: 'package',
  positionId: ids.support,
  status: 'active',
  grantedAt: '2026-01-01T12:00:00.000Z',
  revokedAt: null,
  accountRef: null,
  ...overrides,
})

const task = (systemId: string, overrides: Partial<AccessTask> = {}): AccessTask => ({
  id: `task-${systemId}`,
  personId: ids.ana,
  systemId,
  action: 'grant',
  reason: 'joined',
  scope: null,
  fromPositionId: null,
  status: 'open',
  state: 'open',
  error: null,
  createdAt: '2026-01-01T12:00:00.000Z',
  closedAt: null,
  closedBy: null,
  ...overrides,
})

describe('access plan', () => {
  it('opens grant tasks for the package of someone who joins', () => {
    const plan = planReconcile({
      person: person(ids.rafael, 'Rafael Couto', { positionId: ids.sdr, status: 'onboarding' }),
      packages,
      grants: [],
      openTasks: [],
    })
    expect(plan.dismiss).toEqual([])
    expect(plan.open).toEqual([
      {
        personId: ids.rafael,
        systemId: 'google',
        action: 'grant',
        reason: 'joined',
        scope: 'e-mail e agenda',
        fromPositionId: null,
      },
      {
        personId: ids.rafael,
        systemId: 'crm',
        action: 'grant',
        reason: 'joined',
        scope: 'carteira própria',
        fromPositionId: null,
      },
    ])
  })

  it('adds the new package and marks the old one as leftover after a position change', () => {
    const plan = planReconcile({
      person: person(ids.ana, 'Ana Prado', { positionId: ids.sdr }),
      packages,
      grants: [grant('google'), grant('backoffice'), grant('github', { source: 'manual' })],
      openTasks: [],
    })
    expect(
      plan.open.map((draft) => [draft.action, draft.systemId, draft.reason, draft.fromPositionId]),
    ).toEqual([
      ['grant', 'crm', 'position_changed', null],
      ['revoke', 'backoffice', 'position_changed', ids.support],
    ])
  })

  it('revokes everything, manual grants included, when someone leaves', () => {
    const plan = planReconcile({
      person: person(ids.ana, 'Ana Prado', { positionId: ids.support, status: 'offboarded' }),
      packages,
      grants: [grant('google'), grant('github', { source: 'manual' }), grant('slack', { status: 'revoked' })],
      openTasks: [task('backoffice')],
    })
    expect(plan.dismiss).toEqual(['task-backoffice'])
    expect(plan.open.map((draft) => [draft.action, draft.systemId, draft.reason])).toEqual([
      ['revoke', 'google', 'offboarded'],
      ['revoke', 'github', 'offboarded'],
    ])
  })

  it('is idempotent and keeps requested tasks', () => {
    const openTasks = [
      task('crm', { personId: ids.ana }),
      task('backoffice', { action: 'revoke', reason: 'position_changed', fromPositionId: ids.support }),
      task('aws', { reason: 'requested' }),
    ]
    const plan = planReconcile({
      person: person(ids.ana, 'Ana Prado', { positionId: ids.sdr }),
      packages,
      grants: [grant('google'), grant('backoffice')],
      openTasks,
    })
    expect(plan).toEqual({ open: [], dismiss: [] })
  })

  it('takes back a leftover when the person returns to a position that uses it', () => {
    const plan = planReconcile({
      person: person(ids.ana, 'Ana Prado', { positionId: ids.support }),
      packages,
      grants: [grant('google'), grant('backoffice')],
      openTasks: [task('backoffice', { action: 'revoke', reason: 'position_changed' }), task('crm')],
    })
    expect(plan.dismiss.sort()).toEqual(['task-backoffice', 'task-crm'])
    expect(plan.open).toEqual([])
  })

  it('marks a package grant as leftover when the package drops the system', () => {
    const plan = planReconcile({
      person: person(ids.ana, 'Ana Prado', { positionId: ids.support }),
      packages: new Map([
        [ids.support, { positionId: ids.support, items: [{ systemId: 'google', scope: null }] }],
      ]),
      grants: [grant('google'), grant('backoffice')],
      openTasks: [],
    })
    expect(plan.open.map((draft) => [draft.systemId, draft.reason])).toEqual([
      ['backoffice', 'package_changed'],
    ])
  })

  it('names the state of each cell', () => {
    const grants = [grant('google'), grant('slack', { status: 'revoked' }), grant('backoffice')]
    const tasks = [task('crm'), task('backoffice', { action: 'revoke' }), task('aws', { status: 'done' })]
    expect(
      ['google', 'slack', 'crm', 'backoffice', 'aws'].map((id) => cellState(ids.ana, id, grants, tasks)),
    ).toEqual(['has', 'none', 'add', 'remove', 'none'])
  })
})

describe('personAccessOf', () => {
  const systems = [
    { id: 'google', name: 'Google', icon: null },
    { id: 'crm', name: 'CRM', icon: null },
    { id: 'backoffice', name: 'Backoffice', icon: null },
  ]

  it('lists open grant tasks as pending and active grants as granted', () => {
    expect(
      personAccessOf(
        ids.ana,
        systems,
        [
          grant('google'),
          grant('backoffice', { id: 'grant-old', status: 'revoked', revokedAt: '2026-11-01T12:00:00.000Z' }),
          grant('crm', { personId: ids.bruno }),
        ],
        [
          task('crm'),
          task('google', { id: 'task-revoke', action: 'revoke' }),
          task('backoffice', { id: 'task-done', status: 'done' }),
          task('backoffice', { id: 'task-dismissed', status: 'dismissed' }),
          task('erp', { id: 'task-erp' }),
          task('crm', { id: 'task-bruno', personId: ids.bruno }),
        ],
      ),
    ).toEqual({
      pending: [
        { systemId: 'crm', name: 'CRM', state: 'open' },
        { systemId: 'erp', name: 'erp', state: 'open' },
      ],
      granted: [{ systemId: 'google', name: 'Google' }],
    })
  })
})
