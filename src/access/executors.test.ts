import { beforeEach, describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { createAccessModule } from './index.js'
import type { Grant } from './model.js'
import { type AccessExecutor, ExecutorFailure } from './ports.js'
import { InMemoryAccessRepository } from './repository.js'
import { AccessService } from './service.js'
import { ids, memoryPeople, memoryTimeline, peopleTeam, person } from './testing.js'

const now = () => new Date('2026-12-15T15:00:00.000Z')

type Calls = { grant: Person[]; revoke: { person: Person; grant: Grant }[]; groups: (string[] | undefined)[] }

function fakeExecutor(
  systemId: string,
  behavior: {
    grant?: () => Promise<{ outcome: 'created' | 'existing'; accountRef: string }>
    fail?: boolean
  } = {},
) {
  const calls: Calls = { grant: [], revoke: [], groups: [] }
  const state = { fail: behavior.fail ?? false }
  const executor: AccessExecutor = {
    systemId,
    async grant(target, options) {
      calls.grant.push(target)
      calls.groups.push(options.groups)
      if (state.fail) throw new ExecutorFailure('refused', 'A plataforma recusou o pedido.')
      return behavior.grant ? behavior.grant() : { outcome: 'created', accountRef: '501' }
    },
    async revoke(target, grant) {
      calls.revoke.push({ person: target, grant })
      if (state.fail) throw new Error('socket hang up with secret details')
      return { outcome: 'removed' }
    },
  }
  return { executor, calls, state }
}

async function setup(executors: AccessExecutor[]) {
  const repository = new InMemoryAccessRepository()
  const people = memoryPeople([
    person(ids.peopleLead, 'Lia Fontes'),
    person(ids.bruno, 'Bruno Tavares', { positionId: ids.sdr }),
  ])
  const timeline = memoryTimeline()
  let counter = 0
  const service = new AccessService({
    repository,
    people,
    timeline,
    executors,
    now,
    newId: () => `00000000-0000-4000-9000-${String(++counter).padStart(12, '0')}`,
  })
  for (const [id, name] of [
    ['arvore', 'Plataforma Árvore'],
    ['slack', 'Slack'],
  ] as const) {
    await service.saveSystem(peopleTeam, { id, name, icon: null })
  }
  await service.savePackage(peopleTeam, ids.sdr, [
    { systemId: 'arvore', scope: 'admin' },
    { systemId: 'slack', scope: null },
  ])
  return { repository, people, timeline, service }
}

const taskOf = async (ctx: Awaited<ReturnType<typeof setup>>, systemId: string) => {
  const board = await ctx.service.board(peopleTeam)
  return board.people.find((row) => row.id === ids.bruno)?.tasks[systemId] ?? ''
}

const leave = async (ctx: Awaited<ReturnType<typeof setup>>) => {
  const bruno = ctx.people.people.find((item) => item.id === ids.bruno)
  if (!bruno) throw new Error('missing person')
  Object.assign(bruno, { status: 'offboarded', endDate: '2026-12-15' })
  await ctx.service.reconcile(bruno)
  return bruno
}

describe('access executors', () => {
  let arvore: ReturnType<typeof fakeExecutor>
  let ctx: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => {
    arvore = fakeExecutor('arvore')
    ctx = await setup([arvore.executor])
  })

  it('runs the executor on completion, closes the task and saves the account reference', async () => {
    const closed = await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    expect(closed).toMatchObject({ status: 'done', state: 'done', error: null, closedBy: ids.peopleLead })
    expect(arvore.calls.grant).toHaveLength(1)
    expect(arvore.calls.grant[0]?.id).toBe(ids.bruno)
    expect(arvore.calls.groups).toEqual([['admin']])
    expect(await ctx.repository.listGrants(ids.bruno)).toEqual([
      expect.objectContaining({ systemId: 'arvore', accountRef: '501', status: 'active' }),
    ])
    expect(ctx.timeline.events).toHaveLength(1)
  })

  it('closes the task when the account already exists', async () => {
    const existing = fakeExecutor('arvore', {
      grant: async () => ({ outcome: 'existing', accountRef: '77' }),
    })
    const other = await setup([existing.executor])
    await other.service.completeTask(peopleTeam, await taskOf(other, 'arvore'))
    expect(await other.repository.listGrants(ids.bruno)).toEqual([
      expect.objectContaining({ systemId: 'arvore', accountRef: '77' }),
    ])
  })

  it('keeps the task open with the error and lets the person retry', async () => {
    arvore.state.fail = true
    const taskId = await taskOf(ctx, 'arvore')
    await expect(ctx.service.completeTask(peopleTeam, taskId)).rejects.toMatchObject({
      code: 'executor_failed',
      reason: 'A plataforma recusou o pedido.',
    })
    expect(await ctx.repository.getTask(taskId)).toMatchObject({
      status: 'open',
      state: 'error',
      error: 'A plataforma recusou o pedido.',
    })
    expect(await ctx.repository.listGrants(ids.bruno)).toEqual([])
    expect(ctx.timeline.events).toEqual([])
    expect(await ctx.service.personAccess(ids.bruno)).toMatchObject({
      pending: [
        { systemId: 'arvore', state: 'error', error: 'A plataforma recusou o pedido.' },
        { systemId: 'slack', state: 'open' },
      ],
    })
    const board = await ctx.service.board(peopleTeam)
    expect(board.people.find((row) => row.id === ids.bruno)?.taskStates.arvore).toEqual({
      state: 'error',
      error: 'A plataforma recusou o pedido.',
    })

    arvore.state.fail = false
    await ctx.service.completeTask(peopleTeam, taskId)
    expect(await ctx.repository.getTask(taskId)).toMatchObject({ status: 'done', state: 'done', error: null })
  })

  it('hides the details of an unexpected failure', async () => {
    const taskId = await taskOf(ctx, 'arvore')
    await ctx.service.completeTask(peopleTeam, taskId)
    await leave(ctx)
    arvore.state.fail = true
    const revoke = (await ctx.service.openTasksFor(ids.bruno)).find((task) => task.action === 'revoke')
    await expect(ctx.service.completeTask(peopleTeam, revoke?.id ?? '')).rejects.toMatchObject({
      code: 'executor_failed',
      reason: 'Não deu para concluir no sistema. Tente de novo.',
    })
  })

  it('marks the task as running while the executor works', async () => {
    let seen: string | undefined
    let release: () => void = () => undefined
    const slow = fakeExecutor('arvore', {
      grant: async () => {
        seen = (await other.repository.listTasks({ status: 'open' })).find(
          (task) => task.systemId === 'arvore',
        )?.state
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return { outcome: 'created', accountRef: '9' }
      },
    })
    const other = await setup([slow.executor])
    const taskId = await taskOf(other, 'arvore')
    const running = other.service.completeTask(peopleTeam, taskId)
    await new Promise((resolve) => setTimeout(resolve, 0))
    release()
    await running
    expect(seen).toBe('running')
  })

  it('keeps the manual behavior for systems without an executor', async () => {
    const closed = await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'slack'))
    expect(closed).toMatchObject({ status: 'done', state: 'done' })
    expect(arvore.calls.grant).toEqual([])
    expect(await ctx.repository.listGrants(ids.bruno)).toEqual([
      expect.objectContaining({ systemId: 'slack', accountRef: null }),
    ])
  })

  it('leaves the grant to the people team and runs the revoke for an executor that only removes', async () => {
    const removed: string[] = []
    const slack: AccessExecutor = {
      systemId: 'slack',
      async revoke(target) {
        removed.push(target.id)
        return { outcome: 'removed' }
      },
    }
    const local = await setup([arvore.executor, slack])
    const granted = await local.service.completeTask(peopleTeam, await taskOf(local, 'slack'))
    expect(granted).toMatchObject({ status: 'done', state: 'done' })
    expect(removed).toEqual([])
    await local.service.completeTask(peopleTeam, await taskOf(local, 'arvore'))
    await leave(local)
    expect(await local.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 2, failed: 0 })
    expect(removed).toEqual([ids.bruno])
    expect(await local.service.openTasksFor(ids.bruno)).toEqual([])
  })

  it.each(['position_changed', 'requested'] as const)(
    'closes a %s revoke by hand when the executor removes the whole account and the person stays',
    async (reason) => {
      const whole = fakeExecutor('slack')
      const local = await setup([arvore.executor, { ...whole.executor, removesWholeAccount: true }])
      await local.service.completeTask(peopleTeam, await taskOf(local, 'slack'))
      const bruno = local.people.people.find((item) => item.id === ids.bruno)
      if (!bruno) throw new Error('missing person')
      if (reason === 'requested') {
        await local.service.request(peopleTeam, {
          personId: ids.bruno,
          systemId: 'slack',
          action: 'revoke',
        })
      } else {
        bruno.positionId = ids.support
        await local.service.reconcile(bruno)
      }
      const revoke = (await local.service.openTasksFor(ids.bruno)).find((task) => task.action === 'revoke')
      expect(revoke).toMatchObject({ systemId: 'slack', reason })
      if (reason === 'requested') await local.service.completeTask(peopleTeam, revoke?.id ?? '')
      else expect(await local.service.completeLeftovers(peopleTeam)).toBe(1)
      expect(whole.calls.revoke).toEqual([])
      expect(await local.repository.listGrants(ids.bruno)).toEqual([
        expect.objectContaining({ systemId: 'slack', status: 'revoked' }),
      ])
    },
  )

  it('removes the whole account once the person has left', async () => {
    const whole = fakeExecutor('slack')
    const local = await setup([arvore.executor, { ...whole.executor, removesWholeAccount: true }])
    await local.service.completeTask(peopleTeam, await taskOf(local, 'slack'))
    await leave(local)
    expect(await local.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 1, failed: 0 })
    expect(whole.calls.revoke).toHaveLength(1)
  })

  it('waits on the board for the approval, then runs the revokes when it comes', async () => {
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'slack'))
    await leave(ctx)
    expect(arvore.calls.revoke).toEqual([])
    expect((await ctx.service.openTasksFor(ids.bruno)).map((task) => task.systemId).sort()).toEqual([
      'arvore',
      'slack',
    ])

    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 1, failed: 0 })
    expect(arvore.calls.revoke).toHaveLength(1)
    expect(arvore.calls.revoke[0]?.grant.accountRef).toBe('501')
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([
      expect.objectContaining({ systemId: 'slack', action: 'revoke' }),
    ])
    const grants = await ctx.repository.listGrants(ids.bruno)
    expect(grants.find((grant) => grant.systemId === 'arvore')).toMatchObject({ status: 'revoked' })
    const done = (await ctx.repository.listTasks({ status: 'done' })).find(
      (task) => task.systemId === 'arvore' && task.action === 'revoke',
    )
    expect(done?.closedBy).toBe(ids.peopleLead)
  })

  it('runs the revokes at once when the approval came before the offboarding', async () => {
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'slack'))
    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 0, failed: 0 })
    expect(arvore.calls.revoke).toEqual([])
    const bruno = await leave(ctx)
    expect(arvore.calls.revoke).toHaveLength(1)
    expect((await ctx.service.openTasksFor(ids.bruno)).map((task) => task.systemId)).toEqual(['slack'])
    await ctx.service.reconcile(bruno)
    expect(arvore.calls.revoke).toHaveLength(1)
  })

  it('keeps a failed revoke open and does not retry it on every reconcile', async () => {
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    arvore.state.fail = true
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    const bruno = await leave(ctx)
    const failed = (await ctx.service.openTasksFor(ids.bruno)).find((task) => task.systemId === 'arvore')
    expect(failed).toMatchObject({
      state: 'error',
      error: 'Não deu para concluir no sistema. Tente de novo.',
    })
    await ctx.service.reconcile(bruno)
    expect(arvore.calls.revoke).toHaveLength(1)

    arvore.state.fail = false
    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 1, failed: 0 })
    expect(arvore.calls.revoke).toHaveLength(2)
  })

  it('does not duplicate tasks when reconcile runs twice', async () => {
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    const bruno = await leave(ctx)
    const count = async () => (await ctx.repository.listTasks({ personId: ids.bruno })).length
    const before = await count()
    await ctx.service.reconcile(bruno)
    await ctx.service.reconcile(bruno)
    expect(await count()).toBe(before)
  })

  it('uses the approval once and waits for the people team after a rehire', async () => {
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'slack'))
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    const bruno = await leave(ctx)
    expect(arvore.calls.revoke).toHaveLength(1)
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeDefined()
    const slackRevoke = (await ctx.service.openTasksFor(ids.bruno)).find((task) => task.systemId === 'slack')
    await ctx.service.dismissTask(peopleTeam, slackRevoke?.id ?? '')
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeUndefined()

    Object.assign(bruno, { status: 'active', endDate: null, startDate: '2027-02-01' })
    await ctx.service.reconcile(bruno)
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    await ctx.repository.saveRevocationApproval({
      personId: ids.bruno,
      approvedBy: ids.peopleLead,
      approvedAt: '2026-12-15T15:00:00.000Z',
    })
    Object.assign(bruno, { status: 'offboarded', endDate: '2027-06-01' })
    await ctx.service.reconcile(bruno)
    expect(arvore.calls.revoke).toHaveLength(1)
    expect((await ctx.service.openTasksFor(ids.bruno)).map((task) => task.systemId)).toContain('arvore')
  })

  it('keeps the approval while an offboarding revoke is open and drops it when all close', async () => {
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'arvore'))
    await ctx.service.completeTask(peopleTeam, await taskOf(ctx, 'slack'))
    await leave(ctx)
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeDefined()
    const slackRevoke = (await ctx.service.openTasksFor(ids.bruno)).find((task) => task.systemId === 'slack')
    await ctx.service.completeTask(peopleTeam, slackRevoke?.id ?? '')
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeUndefined()
  })

  it('refuses the approval of an unknown person', async () => {
    await expect(
      ctx.service.approveRevocations('00000000-0000-4000-8000-0000000000ff', ids.peopleLead),
    ).rejects.toMatchObject({ code: 'unknown_person' })
  })

  it('exposes the approval and the open tasks on the module', async () => {
    const access = createAccessModule({
      people: ctx.people,
      timeline: ctx.timeline,
      repository: ctx.repository,
      executors: [arvore.executor],
      now,
    })
    expect((await access.openTasksFor(ids.bruno)).map((task) => task.systemId).sort()).toEqual([
      'arvore',
      'slack',
    ])
    expect(await access.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 0, failed: 0 })
  })
})

describe('closing one account when the exit talk is confirmed', () => {
  const setupLeaving = async () => {
    const google = fakeExecutor('arvore')
    const slack = fakeExecutor('slack')
    const ctx = await setup([google.executor, slack.executor])
    return { ctx, google, slack }
  }

  it('removes the account of a person who is still active, marked as leaving', async () => {
    const leaving: (boolean | undefined)[] = []
    const ctx = await setup([
      {
        systemId: 'arvore',
        removesWholeAccount: true,
        async revoke(_person, _grant, options) {
          leaving.push(options?.leaving)
          return { outcome: 'removed' }
        },
      },
    ])
    expect(await ctx.service.cutAccount(ids.bruno, 'arvore', ids.peopleLead)).toEqual({ outcome: 'removed' })
    expect(leaving).toEqual([true])
    expect(await ctx.repository.listTasks({ personId: ids.bruno, status: 'open' })).toEqual([
      expect.objectContaining({ systemId: 'arvore', action: 'grant' }),
      expect.objectContaining({ systemId: 'slack', action: 'grant' }),
    ])
  })

  it('says a person has to do it when no executor reaches the system or the account is in doubt', async () => {
    const { ctx, google } = await setupLeaving()
    expect(await ctx.service.cutAccount(ids.bruno, 'github', ids.peopleLead)).toEqual({
      outcome: 'by_hand',
      reason: null,
    })
    google.executor.revoke = async () => {
      throw new ExecutorFailure('check_by_hand', 'Confira à mão.')
    }
    expect(await ctx.service.cutAccount(ids.bruno, 'arvore', ids.peopleLead)).toEqual({
      outcome: 'by_hand',
      reason: 'Confira à mão.',
    })
    google.executor.revoke = async () => {
      throw new ExecutorFailure('not_approved', 'Falta o ok.')
    }
    expect(await ctx.service.cutAccount(ids.bruno, 'arvore', ids.peopleLead)).toEqual({
      outcome: 'failed',
      reason: 'Falta o ok.',
      code: 'not_approved',
    })
    google.executor.revoke = async () => {
      throw new Error('socket hang up with secret details')
    }
    const failed = await ctx.service.cutAccount(ids.bruno, 'arvore', ids.peopleLead)
    expect(failed.outcome).toBe('failed')
    expect(JSON.stringify(failed)).not.toContain('secret')
  })

  it('leaves a held system out of the removals of the last day and closes its task later', async () => {
    const { ctx, google, slack } = await setupLeaving()
    for (const systemId of ['arvore', 'slack'])
      await ctx.service.completeTask(peopleTeam, await taskOf(ctx, systemId))
    ctx.service.holdRevocations(async (_personId, systemId) => systemId === 'slack')
    await leave(ctx)
    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 1, failed: 0 })
    expect(google.calls.revoke).toHaveLength(1)
    expect(slack.calls.revoke).toHaveLength(0)
    expect(await ctx.service.cutAccount(ids.bruno, 'slack', ids.peopleLead)).toEqual({ outcome: 'removed' })
    expect(slack.calls.revoke).toHaveLength(1)
    expect(await ctx.repository.listTasks({ personId: ids.bruno, status: 'open' })).toEqual([])
  })
})
