import { describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { type AccessExecutor, ExecutorFailure, type ReadSystem } from './ports.js'
import { InMemoryAccessRepository } from './repository.js'
import { AccessService } from './service.js'
import { employee, ids, memoryPeople, memoryTimeline, peopleTeam, person } from './testing.js'

const now = () => new Date('2026-12-15T15:00:00.000Z')

function reading(
  id: string,
  name: string,
  holders: string[],
  overrides: Partial<ReadSystem> = {},
): ReadSystem {
  return {
    id,
    name,
    icon: `${id}-logo`,
    state: 'ok',
    readAt: '2026-12-15T14:00:00.000Z',
    accounts: holders.length + 1,
    holders: new Set(holders),
    heldAs: new Map(
      holders.map((holder) => [holder, [{ account: `${holder}@example.com`, by: 'email' as const }]]),
    ),
    strays: [{ label: 'contato@example.com', name: null, kind: 'company' as const }],
    ...overrides,
  }
}

function setup(
  readings: (people: readonly Person[]) => ReadSystem[],
  extra: { executors?: AccessExecutor[]; readNow?: () => Promise<boolean> } = {},
) {
  const repository = new InMemoryAccessRepository()
  const people = memoryPeople([
    person(ids.bruno, 'Bruno Tavares', { positionId: ids.sdr }),
    person(ids.ana, 'Ana Prado', { status: 'offboarded', endDate: '2026-12-01' }),
    person(ids.rafael, 'Rafael Couto', {
      positionId: ids.data,
      status: 'onboarding',
      startDate: '2027-01-04',
    }),
  ])
  let counter = 0
  const service = new AccessService({
    repository,
    people,
    timeline: memoryTimeline(),
    readings: { view: readings },
    ...extra,
    now,
    newId: () => `00000000-0000-4000-9000-${String(++counter).padStart(12, '0')}`,
  })
  return { service, repository, people }
}

describe('access board with account readings', () => {
  it('fills the board from the reading without any system registered', async () => {
    const { service } = setup(() => [
      reading('google', 'Google Workspace', [ids.bruno, ids.ana]),
      reading('github', 'GitHub', [], { state: 'off', readAt: null, accounts: 0, strays: [] }),
    ])
    const board = await service.board(peopleTeam)
    expect(board.systems.map((system) => system.id)).toEqual(['google'])
    const cells = Object.fromEntries(board.people.map((row) => [row.name, row.cells.google]))
    expect(cells).toEqual({ 'Ana Prado': 'remove', 'Bruno Tavares': 'has', 'Rafael Couto': 'none' })
    expect(board.leftovers.accounts).toEqual([
      {
        personId: ids.ana,
        systemId: 'google',
        held: [{ account: `${ids.ana}@example.com`, by: 'email' }],
      },
    ])
    expect(board.reading.some((item) => 'heldAs' in item)).toBe(false)
    expect(board.leftovers.people).toEqual([{ id: ids.ana, name: 'Ana Prado', reason: 'offboarded' }])
    expect(board.reading.map((item) => [item.id, item.state, item.strays.length])).toEqual([
      ['google', 'ok', 1],
      ['github', 'off', 0],
    ])
    expect(board.reading[0]).not.toHaveProperty('holders')
  })

  it('registers a system it only reads when Gente puts it in a package or asks to remove an account', async () => {
    const { service, repository } = setup(() => [
      reading('slack', 'Slack', [ids.bruno]),
      reading('google', 'Google Workspace', [ids.bruno, ids.ana]),
    ])
    await service.savePackage(peopleTeam, ids.data, [{ systemId: 'slack', scope: null }])
    await service.request(peopleTeam, { personId: ids.ana, systemId: 'google', action: 'revoke' })
    expect((await repository.listSystems()).map((system) => [system.id, system.name, system.icon])).toEqual([
      ['slack', 'Slack', 'slack-logo'],
      ['google', 'Google Workspace', 'google-logo'],
    ])
    await expect(
      service.savePackage(peopleTeam, ids.data, [{ systemId: 'nope', scope: null }]),
    ).rejects.toMatchObject({ code: 'unknown_system' })
  })

  it('keeps someone who left out of the board once the account is gone', async () => {
    const { service } = setup(() => [reading('google', 'Google Workspace', [ids.bruno])])
    const board = await service.board(peopleTeam)
    expect(board.people.map((row) => row.name)).toEqual(['Bruno Tavares', 'Rafael Couto'])
    expect(board.leftovers.accounts).toEqual([])
  })

  it('asks for the account a package wants until the reading finds it', async () => {
    const holders: string[] = []
    const { service } = setup(() => [reading('slack', 'Slack', holders)])
    await service.savePackage(peopleTeam, ids.data, [{ systemId: 'slack', scope: null }])
    let board = await service.board(peopleTeam)
    const rafael = () => board.people.find((row) => row.id === ids.rafael)
    expect(rafael()?.cells.slack).toBe('add')
    expect(rafael()?.tasks.slack).toBeDefined()
    expect(board.pendingGrants).toBe(1)
    expect((await service.personAccess(ids.rafael)).pending.map((item) => item.name)).toEqual(['Slack'])

    holders.push(ids.rafael)
    board = await service.board(peopleTeam)
    expect(rafael()?.cells.slack).toBe('has')
    expect(rafael()?.tasks.slack).toBeUndefined()
    expect(board.pendingGrants).toBe(0)
    expect(await service.personAccess(ids.rafael)).toEqual({
      pending: [],
      granted: [{ systemId: 'slack', name: 'Slack' }],
    })
  })

  it('tells offboarding which read accounts are still open', async () => {
    const { service } = setup(() => [
      reading('google', 'Google Workspace', [ids.ana]),
      reading('aws', 'AWS', []),
    ])
    expect((await service.personAccess(ids.ana)).granted.map((item) => item.name)).toEqual([
      'Google Workspace',
    ])
  })

  it('ignores a reader that never answered and keeps the marked grants', async () => {
    const { service, repository } = setup(() => [
      reading('slack', 'Slack', [], { state: 'failed', readAt: null, accounts: 0, strays: [] }),
    ])
    await service.saveSystem(peopleTeam, { id: 'slack', name: 'Slack', icon: null })
    await repository.saveGrant({
      id: 'g1',
      personId: ids.bruno,
      systemId: 'slack',
      scope: null,
      source: 'manual',
      positionId: null,
      status: 'active',
      grantedAt: '2026-11-01T00:00:00.000Z',
      revokedAt: null,
      accountRef: null,
    })
    const board = await service.board(peopleTeam)
    expect(board.people.find((row) => row.id === ids.bruno)?.cells.slack).toBe('has')
    expect(board.reading[0]?.state).toBe('failed')
  })

  it('keeps the last good reading when the next one fails', async () => {
    const { service } = setup(() => [reading('google', 'Google Workspace', [ids.ana], { state: 'failed' })])
    const board = await service.board(peopleTeam)
    expect(board.people.find((row) => row.id === ids.ana)?.cells.google).toBe('remove')
  })

  it('removes by e-mail where the Colmeia reaches and leaves the rest as tasks by hand', async () => {
    const removed: string[] = []
    const google: AccessExecutor = {
      systemId: 'google',
      async revoke(person) {
        removed.push(person.id)
        return { outcome: 'removed' }
      },
    }
    const { service, repository } = setup(
      () => [
        reading('google', 'Google Workspace', [ids.bruno, ids.ana]),
        reading('hubspot', 'HubSpot', [ids.ana]),
        reading('slack', 'Slack', [ids.ana], {
          heldAs: new Map([[ids.ana, [{ account: 'ana@example.org', by: 'name' as const }]]]),
        }),
      ],
      { executors: [google] },
    )
    expect(await service.removeLeftovers(peopleTeam)).toEqual({ done: 1, byHand: 1, failed: 0 })
    expect(removed).toEqual([ids.ana])
    const open = await repository.listTasks({ status: 'open' })
    expect(open.map((task) => [task.systemId, task.action, task.reason])).toEqual([
      ['hubspot', 'revoke', 'offboarded'],
    ])
    expect((await repository.listSystems()).map((system) => system.id).sort()).toEqual(['google', 'hubspot'])
    expect(await service.removeLeftovers(peopleTeam)).toEqual({ done: 0, byHand: 0, failed: 0 })
    expect(removed).toEqual([ids.ana])
    expect((await repository.listTasks({ status: 'open' })).length).toBe(1)
  })

  it('stops offering the removal of an account Gente decided to keep', async () => {
    const removed: string[] = []
    const google: AccessExecutor = {
      systemId: 'google',
      async revoke(person) {
        removed.push(person.id)
        return { outcome: 'removed' }
      },
    }
    const { service } = setup(
      () => [reading('google', 'Google Workspace', [ids.ana]), reading('hubspot', 'HubSpot', [ids.ana])],
      { executors: [google] },
    )
    const task = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
    })
    await service.dismissTask(peopleTeam, task.id)
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts.map((item) => item.systemId)).toEqual(['hubspot'])
    expect(board.people.find((row) => row.id === ids.ana)?.cells.google).toBe('has')
    expect(await service.removeLeftovers(peopleTeam)).toEqual({ done: 0, byHand: 1, failed: 0 })
    expect(removed).toEqual([])
  })

  it('stops listing a kept account as still to revoke for the departure checklist', async () => {
    const { service } = setup(() => [
      reading('google', 'Google Workspace', [ids.ana]),
      reading('hubspot', 'HubSpot', [ids.ana]),
    ])
    const task = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
    })
    await service.dismissTask(peopleTeam, task.id)
    expect((await service.personAccess(ids.ana)).granted.map((item) => item.systemId)).toEqual(['hubspot'])
    await service.request(peopleTeam, { personId: ids.ana, systemId: 'google', action: 'revoke' })
    expect((await service.personAccess(ids.ana)).granted.map((item) => item.systemId).sort()).toEqual([
      'google',
      'hubspot',
    ])
  })

  it('does not reopen the removal of a kept account when the person is reconciled again', async () => {
    const { service, repository, people } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    await repository.saveGrant({
      id: 'ana-google',
      personId: ids.ana,
      systemId: 'google',
      scope: null,
      source: 'manual',
      positionId: null,
      status: 'active',
      grantedAt: '2025-01-01T10:00:00.000Z',
      revokedAt: null,
      accountRef: null,
    })
    const ana = people.people.find((item) => item.id === ids.ana)
    if (!ana) throw new Error('missing person')
    await service.reconcile(ana)
    const [opened] = await repository.listTasks({ personId: ids.ana, status: 'open' })
    await service.dismissTask(peopleTeam, opened?.id ?? '')
    await service.reconcile(ana)
    expect(await repository.listTasks({ personId: ids.ana, status: 'open' })).toEqual([])
    expect((await service.personAccess(ids.ana)).granted).toEqual([])
  })

  it('offers the removal again when the person came back and left after the account was kept', async () => {
    const { service, people } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    const task = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
    })
    await service.dismissTask(peopleTeam, task.id)
    const ana = people.people.find((item) => item.id === ids.ana)
    if (ana) Object.assign(ana, { startDate: '2027-01-04', endDate: '2027-02-01' })
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts.map((item) => item.systemId)).toEqual(['google'])
  })

  it('keeps the account when Gente decided during the notice period', async () => {
    const { service, repository, people } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    const ana = people.people.find((item) => item.id === ids.ana)
    if (ana) Object.assign(ana, { startDate: '2025-03-01', endDate: '2027-01-15' })
    await repository.saveTask({
      id: 'notice-revoke',
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
      reason: 'offboarded',
      scope: null,
      fromPositionId: null,
      status: 'open',
      state: 'open',
      error: null,
      createdAt: '2026-12-10T10:00:00.000Z',
      closedAt: null,
      closedBy: null,
    })
    await service.dismissTask(peopleTeam, 'notice-revoke')
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts).toEqual([])
  })

  it('offers the removal when the revoke was dismissed while the person still worked here', async () => {
    const { service, people } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    const ana = people.people.find((item) => item.id === ids.ana)
    if (ana) Object.assign(ana, { status: 'active', startDate: '2025-03-01', endDate: null })
    const task = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
    })
    await service.dismissTask(peopleTeam, task.id)
    if (ana) Object.assign(ana, { status: 'offboarded', endDate: '2027-01-15' })
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts.map((item) => item.systemId)).toEqual(['google'])
  })

  it('offers the removal when an old departure revoke was dismissed after a rehire', async () => {
    const { service, repository, people } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    const ana = people.people.find((item) => item.id === ids.ana)
    if (ana) Object.assign(ana, { status: 'active', startDate: '2026-11-01', endDate: null })
    await repository.saveTask({
      id: 'old-departure',
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
      reason: 'offboarded',
      scope: null,
      fromPositionId: null,
      status: 'open',
      state: 'open',
      error: null,
      createdAt: '2026-06-01T10:00:00.000Z',
      closedAt: null,
      closedBy: null,
    })
    await service.dismissTask(peopleTeam, 'old-departure')
    if (ana) Object.assign(ana, { status: 'offboarded', endDate: '2027-01-15' })
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts.map((item) => item.systemId)).toEqual(['google'])
  })

  it('keeps the account when a requested revoke is dismissed during the notice period', async () => {
    const { service, people } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    const ana = people.people.find((item) => item.id === ids.ana)
    if (ana) Object.assign(ana, { status: 'active', startDate: '2025-03-01', endDate: '2027-01-15' })
    const task = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
    })
    await service.dismissTask(peopleTeam, task.id)
    if (ana) Object.assign(ana, { status: 'offboarded' })
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts).toEqual([])
  })

  it('shows the account to remove again when someone asks to revoke it after keeping it', async () => {
    const { service } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    const kept = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
    })
    await service.dismissTask(peopleTeam, kept.id)
    const again = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
    })
    const board = await service.board(peopleTeam)
    const row = board.people.find((item) => item.id === ids.ana)
    expect(row?.cells.google).toBe('remove')
    expect(row?.tasks.google).toBe(again.id)
  })

  it('does not read a revoke replaced by another request as a decision to keep', async () => {
    const { service } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    await service.request(peopleTeam, { personId: ids.ana, systemId: 'google', action: 'revoke' })
    const grant = await service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'google',
      action: 'grant',
    })
    await service.dismissTask(peopleTeam, grant.id)
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts.map((item) => item.systemId)).toEqual(['google'])
  })

  it('still offers the removal when the task was dropped by a package change and not by a person', async () => {
    const { service, repository } = setup(() => [reading('google', 'Google Workspace', [ids.ana])])
    await repository.saveTask({
      id: 'auto-dropped',
      personId: ids.ana,
      systemId: 'google',
      action: 'revoke',
      reason: 'position_changed',
      scope: null,
      fromPositionId: null,
      status: 'dismissed',
      state: 'open',
      error: null,
      createdAt: '2026-11-01T10:00:00.000Z',
      closedAt: '2026-11-02T10:00:00.000Z',
      closedBy: null,
    })
    const board = await service.board(peopleTeam)
    expect(board.leftovers.accounts.map((item) => item.systemId)).toEqual(['google'])
  })

  it('leaves alone a person who came back before the removal ran', async () => {
    const removed: string[] = []
    const google: AccessExecutor = {
      systemId: 'google',
      async revoke(person) {
        removed.push(person.id)
        return { outcome: 'removed' }
      },
    }
    const { service, people } = setup(() => [reading('google', 'Google Workspace', [ids.ana])], {
      executors: [google],
    })
    const listed = people.listPeople
    let calls = 0
    people.listPeople = async () => {
      calls += 1
      const list = await listed()
      return calls === 1
        ? list
        : list.map((entry) => (entry.id === ids.ana ? { ...entry, status: 'active' } : entry))
    }
    expect(await service.removeLeftovers(peopleTeam)).toEqual({ done: 0, byHand: 0, failed: 0 })
    expect(removed).toEqual([])
  })

  it('counts a removal that the system refused and keeps the task open', async () => {
    const google: AccessExecutor = {
      systemId: 'google',
      async revoke() {
        throw new ExecutorFailure('down', 'fora do ar')
      },
    }
    const { service, repository } = setup(() => [reading('google', 'Google Workspace', [ids.ana])], {
      executors: [google],
    })
    expect(await service.removeLeftovers(peopleTeam)).toEqual({ done: 0, byHand: 0, failed: 1 })
    expect((await repository.listTasks({ status: 'open' }))[0]?.state).toBe('error')
  })

  it('reads now only for the people team and only when a reader loop exists', async () => {
    let reads = 0
    const { service } = setup(() => [], {
      readNow: async () => {
        reads += 1
        return true
      },
    })
    expect(await service.readNow(peopleTeam)).toBe('read')
    expect(reads).toBe(1)
    await expect(service.readNow(employee)).rejects.toThrow('forbidden')
    const { service: without } = setup(() => [])
    expect(await without.readNow(peopleTeam)).toBe('off')
    const { service: busy } = setup(() => [], { readNow: async () => false })
    expect(await busy.readNow(peopleTeam)).toBe('busy')
  })
})
