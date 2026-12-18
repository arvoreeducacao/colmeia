import { beforeEach, describe, expect, it } from 'vitest'
import { createAccessModule } from './index.js'
import { InMemoryAccessRepository } from './repository.js'
import { AccessError, type AccessService, AccessService as Service } from './service.js'
import { employee, ids, memoryPeople, memoryTimeline, peopleTeam, person } from './testing.js'

const now = () => new Date('2026-12-15T15:00:00.000Z')

async function setup() {
  const repository = new InMemoryAccessRepository()
  const people = memoryPeople([
    person(ids.peopleLead, 'Lia Fontes'),
    person(ids.bruno, 'Bruno Tavares', { positionId: ids.sdr }),
    person(ids.ana, 'Ana Prado', { positionId: ids.support }),
    person(ids.rafael, 'Rafael Couto', {
      positionId: ids.data,
      status: 'onboarding',
      startDate: '2027-01-04',
    }),
  ])
  const timeline = memoryTimeline()
  let counter = 0
  const service = new Service({
    repository,
    people,
    timeline,
    now,
    newId: () => `00000000-0000-4000-9000-${String(++counter).padStart(12, '0')}`,
  })
  for (const [id, name] of [
    ['google', 'Google'],
    ['slack', 'Slack'],
    ['crm', 'CRM'],
    ['backoffice', 'Backoffice'],
  ] as const) {
    await service.saveSystem(peopleTeam, { id, name, icon: null })
  }
  await service.savePackage(peopleTeam, ids.sdr, [
    { systemId: 'google', scope: 'e-mail e agenda' },
    { systemId: 'crm', scope: 'carteira própria' },
  ])
  await service.savePackage(peopleTeam, ids.support, [
    { systemId: 'google', scope: null },
    { systemId: 'backoffice', scope: null },
  ])
  await service.savePackage(peopleTeam, ids.data, [{ systemId: 'slack', scope: null }])
  return { repository, people, timeline, service }
}

async function completeAll(service: AccessService) {
  const board = await service.board(peopleTeam)
  for (const row of board.people)
    for (const taskId of Object.values(row.tasks)) await service.completeTask(peopleTeam, taskId)
}

describe('access service', () => {
  let ctx: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => {
    ctx = await setup()
  })

  it('opens grant tasks from the packages and shows them as "vai ganhar"', async () => {
    const board = await ctx.service.board(peopleTeam)
    const bruno = board.people.find((row) => row.id === ids.bruno)
    expect(bruno?.cells).toEqual({ backoffice: 'none', crm: 'add', google: 'add', slack: 'none' })
    expect(board.systems.map((system) => system.name)).toEqual(['Backoffice', 'CRM', 'Google', 'Slack'])
    expect(board.pendingGrants).toBe(5)
    expect(board.people.find((row) => row.id === ids.rafael)?.note).toEqual({
      kind: 'joining',
      date: '2027-01-04',
    })
  })

  it('grants on completion and writes access_granted once', async () => {
    const board = await ctx.service.board(peopleTeam)
    const taskId = board.people.find((row) => row.id === ids.bruno)?.tasks.crm ?? ''
    await ctx.service.completeTask(peopleTeam, taskId)
    await expect(ctx.service.completeTask(peopleTeam, taskId)).rejects.toMatchObject({ code: 'not_open' })
    expect(ctx.timeline.events).toEqual([
      expect.objectContaining({
        id: taskId,
        personId: ids.bruno,
        type: 'access_granted',
        tier: 'general',
        source: 'access',
        summary: 'Acesso ao CRM liberado',
        occurredAt: '2026-12-15T15:00:00.000Z',
      }),
    ])
    const grants = await ctx.repository.listGrants(ids.bruno)
    expect(grants).toEqual([
      expect.objectContaining({
        systemId: 'crm',
        source: 'package',
        positionId: ids.sdr,
        scope: 'carteira própria',
      }),
    ])
    expect(ctx.timeline.events[0]?.ref).toBe(`access:grant:${grants[0]?.id}`)
  })

  it('suggests the leftovers of a position change and of someone who left, and removes them together', async () => {
    await completeAll(ctx.service)
    const ana = ctx.people.people.find((item) => item.id === ids.ana)
    const bruno = ctx.people.people.find((item) => item.id === ids.bruno)
    if (!ana || !bruno) throw new Error('missing people')
    Object.assign(ana, { positionId: ids.sdr })
    Object.assign(bruno, { status: 'offboarded', endDate: '2026-11-27' })
    await Promise.all([
      ctx.service.reconcile(ana),
      ctx.service.reconcile(bruno),
      ctx.service.reconcile(bruno),
    ])

    const board = await ctx.service.board(peopleTeam)
    expect(board.leftovers.people).toEqual([
      { id: ids.ana, name: 'Ana Prado', reason: 'position_changed' },
      { id: ids.bruno, name: 'Bruno Tavares', reason: 'offboarded' },
    ])
    expect(board.leftovers.taskIds).toHaveLength(3)
    expect(board.people[0]?.id).toBe(ids.ana)
    expect(board.people.find((row) => row.id === ids.ana)?.cells).toMatchObject({
      backoffice: 'remove',
      crm: 'add',
      google: 'has',
    })
    expect(board.people.find((row) => row.id === ids.ana)?.note).toEqual({
      kind: 'moved',
      fromPositionId: ids.support,
      toPositionId: ids.sdr,
    })
    expect(board.people.find((row) => row.id === ids.bruno)?.note).toEqual({
      kind: 'left',
      date: '2026-11-27',
    })

    expect(await ctx.service.completeLeftovers(peopleTeam)).toBe(3)
    const revoked = ctx.timeline.events.filter((event) => event.type === 'access_revoked')
    expect(revoked.map((event) => event.summary).sort()).toEqual([
      'Acesso ao Backoffice retirado',
      'Acesso ao CRM retirado',
      'Acesso ao Google retirado',
    ])
    const after = await ctx.service.board(peopleTeam)
    expect(after.leftovers.taskIds).toEqual([])
    expect(after.people.some((row) => row.id === ids.bruno)).toBe(false)
  })

  it('lets the people team ask for a grant or a revoke and dismiss a task', async () => {
    const asked = await ctx.service.request(peopleTeam, {
      personId: ids.ana,
      systemId: 'slack',
      action: 'grant',
      scope: 'canal do time',
    })
    expect(
      await ctx.service.request(peopleTeam, { personId: ids.ana, systemId: 'slack', action: 'grant' }),
    ).toEqual(asked)
    await ctx.service.reconcile(
      ctx.people.people.find((item) => item.id === ids.ana) ?? person(ids.ana, 'Ana Prado'),
    )
    expect((await ctx.repository.getTask(asked.id))?.status).toBe('open')
    const dismissed = await ctx.service.dismissTask(peopleTeam, asked.id)
    expect(dismissed).toMatchObject({ status: 'dismissed', closedBy: ids.peopleLead })
    await expect(
      ctx.service.request(peopleTeam, { personId: ids.ana, systemId: 'nope', action: 'grant' }),
    ).rejects.toMatchObject({
      code: 'unknown_system',
    })
    await expect(
      ctx.service.request(peopleTeam, {
        personId: '00000000-0000-4000-8000-0000000000ff',
        systemId: 'slack',
        action: 'grant',
      }),
    ).rejects.toMatchObject({ code: 'unknown_person' })
  })

  it('keeps everything to the people team and admins', async () => {
    const admin = { personId: ids.bruno, roles: ['admin' as const] }
    await expect(ctx.service.board(admin)).resolves.toBeDefined()
    for (const call of [
      () => ctx.service.board(employee),
      () => ctx.service.completeTask(employee, 'x'),
      () => ctx.service.completeLeftovers(employee),
      () => ctx.service.dismissTask(employee, 'x'),
      () => ctx.service.request(employee, { personId: ids.ana, systemId: 'slack', action: 'grant' }),
      () => ctx.service.saveSystem(employee, { id: 'aws', name: 'AWS', icon: null }),
      () => ctx.service.savePackage(employee, ids.sdr, []),
      () => ctx.service.board({ personId: ids.bruno, roles: ['payroll'] }),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(AccessError)
    }
  })

  it('tells which accesses of a person are still open and which are granted', async () => {
    const board = await ctx.service.board(peopleTeam)
    const tasks = board.people.find((row) => row.id === ids.bruno)?.tasks ?? {}
    expect(await ctx.service.personAccess(ids.bruno)).toEqual({
      pending: [
        { systemId: 'crm', name: 'CRM', state: 'open' },
        { systemId: 'google', name: 'Google', state: 'open' },
      ],
      granted: [],
    })

    await ctx.service.completeTask(peopleTeam, tasks.crm ?? '')
    await ctx.service.dismissTask(peopleTeam, tasks.google ?? '')
    await ctx.service.request(peopleTeam, { personId: ids.bruno, systemId: 'slack', action: 'grant' })
    await ctx.service.request(peopleTeam, { personId: ids.bruno, systemId: 'crm', action: 'revoke' })
    expect(await ctx.service.personAccess(ids.bruno)).toEqual({
      pending: [{ systemId: 'slack', name: 'Slack', state: 'open' }],
      granted: [{ systemId: 'crm', name: 'CRM' }],
    })

    const revoke = (await ctx.repository.listTasks({ personId: ids.bruno, status: 'open' })).find(
      (task) => task.action === 'revoke',
    )
    await ctx.service.completeTask(peopleTeam, revoke?.id ?? '')
    expect(await ctx.service.personAccess(ids.bruno)).toEqual({
      pending: [{ systemId: 'slack', name: 'Slack', state: 'open' }],
      granted: [],
    })
    expect(await ctx.service.personAccess('00000000-0000-4000-8000-0000000000ff')).toEqual({
      pending: [],
      granted: [],
    })
  })

  it('exposes the access of a person on the module', async () => {
    const access = createAccessModule({
      people: ctx.people,
      timeline: ctx.timeline,
      repository: ctx.repository,
      now,
    })
    expect(await access.personAccess(ids.ana)).toEqual({
      pending: [
        { systemId: 'backoffice', name: 'Backoffice', state: 'open' },
        { systemId: 'google', name: 'Google', state: 'open' },
      ],
      granted: [],
    })
  })

  it('refuses a package with a system that is not in the directory', async () => {
    await expect(
      ctx.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'nope', scope: null }]),
    ).rejects.toMatchObject({
      code: 'unknown_system',
    })
  })
})
