import { describe, expect, it } from 'vitest'
import { googleCreator } from '../accounts/google-creator.js'
import type { GoogleFederationConfig } from '../accounts/google-federation.js'
import type { Person } from '../core/types.js'
import { createAccessModule } from './index.js'
import type { AccessExecutor, AccountReadingSource, ReadSystem } from './ports.js'
import { DAILY_LIMIT, ExecutorFailure } from './ports.js'
import { InMemoryAccessRepository } from './repository.js'
import { AccessService, limitReason } from './service.js'
import { ids, memoryPeople, memoryTimeline, peopleTeam, person } from './testing.js'

const now = () => new Date('2026-12-15T15:00:00.000Z')

type Behavior = { revoke?: 'removed' | 'absent' | 'fail' | 'limit'; grant?: 'created' | 'fail' }

function finder(systemId: string, behavior: Behavior = {}) {
  const calls = { revoke: [] as Person[], grant: [] as { person: Person; groups?: string[] }[] }
  const executor: AccessExecutor = {
    systemId,
    removesWholeAccount: true,
    findsAccount: true,
    async grant(target, options) {
      calls.grant.push({ person: target, groups: options.groups })
      if (behavior.grant === 'fail') throw new ExecutorFailure('needs_person', 'Falta o login do GitHub.')
      return { outcome: 'created', accountRef: target.workEmail }
    },
    async revoke(target) {
      calls.revoke.push(target)
      if (behavior.revoke === 'fail') throw new ExecutorFailure('needs_person', 'Há um app preso na conta.')
      if (behavior.revoke === 'limit') throw new ExecutorFailure(DAILY_LIMIT, 'Limite do dia.')
      return { outcome: behavior.revoke ?? 'absent' }
    },
  }
  return { executor, calls }
}

function readings(holders: Record<string, string[]>): AccountReadingSource & { holders: typeof holders } {
  return {
    holders,
    view: () =>
      Object.entries(holders).map(
        ([id, people]): ReadSystem => ({
          id,
          name: id === 'slack' ? 'Slack' : id,
          icon: 'circle',
          state: 'ok',
          readAt: '2026-12-15T14:00:00.000Z',
          accounts: people.length,
          holders: new Set(people),
          strays: [],
        }),
      ),
  }
}

async function setup(executors: AccessExecutor[], reading = readings({}), executorsReady?: () => boolean) {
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
    readings: reading,
    executorsReady,
    now,
    newId: () => `00000000-0000-4000-9000-${String(++counter).padStart(12, '0')}`,
  })
  for (const [id, name] of [
    ['dokploy', 'Dokploy'],
    ['github', 'GitHub'],
    ['metabase', 'Metabase'],
  ] as const) {
    await service.saveSystem(peopleTeam, { id, name, icon: null })
  }
  const bruno = () => people.people.find((item) => item.id === ids.bruno) as Person
  const leave = async () => {
    Object.assign(bruno(), { status: 'offboarded', endDate: '2026-12-15' })
    await service.reconcile(bruno())
  }
  return { repository, people, timeline, service, bruno, leave }
}

describe('revokes the approval orders in every system that finds the account', () => {
  it('opens one revoke per finding system on approval and runs it, without a grant in the Colmeia', async () => {
    const dokploy = finder('dokploy', { revoke: 'removed' })
    const metabase = finder('metabase')
    const ctx = await setup([dokploy.executor, metabase.executor])
    await ctx.leave()
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([])

    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 2, failed: 0 })
    expect(dokploy.calls.revoke.map((item) => item.id)).toEqual([ids.bruno])
    expect(metabase.calls.revoke).toHaveLength(1)
    const closed = await ctx.repository.listTasks({ personId: ids.bruno, status: 'done' })
    expect(closed.map((task) => [task.systemId, task.reason, task.closedBy])).toEqual([
      ['dokploy', 'offboarded', ids.peopleLead],
      ['metabase', 'offboarded', ids.peopleLead],
    ])
    expect(ctx.timeline.events.map((event) => event.summary)).toEqual(['Acesso ao Dokploy retirado'])
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeUndefined()
  })

  it('runs them when the person leaves after the approval', async () => {
    const dokploy = finder('dokploy', { revoke: 'removed' })
    const ctx = await setup([dokploy.executor])
    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 0, failed: 0 })
    expect(dokploy.calls.revoke).toEqual([])
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([])
    await ctx.leave()
    expect(dokploy.calls.revoke).toHaveLength(1)
  })

  it('lets the end of the exit read the tasks only after the removals of the approval ran', async () => {
    const dokploy = finder('dokploy', { revoke: 'fail' })
    const ctx = await setup([dokploy.executor])
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    Object.assign(ctx.bruno(), { status: 'offboarded', endDate: '2026-12-15' })
    void ctx.service.reconcile(ctx.bruno())
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([
      expect.objectContaining({ systemId: 'dokploy', state: 'error', error: 'Há um app preso na conta.' }),
    ])
  })

  it('keeps the approval until the executor systems are known, then runs on the next reconcile', async () => {
    const dokploy = finder('dokploy', { revoke: 'removed' })
    let ready = false
    const executors: AccessExecutor[] = []
    const ctx = await setup(executors, readings({}), () => ready)
    await ctx.leave()
    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 0, failed: 0 })
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeDefined()
    executors.push(dokploy.executor)
    ready = true
    await ctx.service.reconcileAll()
    expect(dokploy.calls.revoke).toHaveLength(1)
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeUndefined()
  })

  it('still writes the timeline for an executor that does not look the account up', async () => {
    const plain = finder('dokploy')
    const ctx = await setup([{ ...plain.executor, findsAccount: false }])
    await ctx.leave()
    const task = await ctx.service.request(peopleTeam, {
      personId: ids.bruno,
      systemId: 'dokploy',
      action: 'revoke',
    })
    await ctx.service.completeTask(peopleTeam, task.id)
    expect(ctx.timeline.events.map((event) => event.summary)).toEqual(['Acesso ao Dokploy retirado'])
  })

  it('does not let a revoke asked by hand hide the system from the approval', async () => {
    const dokploy = finder('dokploy', { revoke: 'removed' })
    const ctx = await setup([dokploy.executor])
    await ctx.service.request(peopleTeam, { personId: ids.bruno, systemId: 'dokploy', action: 'revoke' })
    await ctx.leave()
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    expect(dokploy.calls.revoke).toHaveLength(1)
  })

  it('never opens them without an approval', async () => {
    const dokploy = finder('dokploy')
    const ctx = await setup([dokploy.executor])
    await ctx.leave()
    await ctx.service.reconcile(ctx.bruno())
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([])
    expect(dokploy.calls.revoke).toEqual([])
  })

  it('keeps a revoke that needs a person open with the detail and does not open a second one', async () => {
    const dokploy = finder('dokploy', { revoke: 'fail' })
    const ctx = await setup([dokploy.executor])
    await ctx.leave()
    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 0, failed: 1 })
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([
      expect.objectContaining({
        systemId: 'dokploy',
        action: 'revoke',
        state: 'error',
        error: 'Há um app preso na conta.',
      }),
    ])
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    await ctx.service.reconcile(ctx.bruno())
    expect(await ctx.repository.listTasks({ personId: ids.bruno })).toHaveLength(1)
    expect(dokploy.calls.revoke).toHaveLength(2)
    expect(await ctx.repository.getRevocationApproval(ids.bruno)).toBeDefined()
  })

  it('tries a revoke stopped by the daily limit again by itself, and only that one', async () => {
    const waiting: Behavior = { revoke: 'limit' }
    const github = finder('github', waiting)
    const dokploy = finder('dokploy', { revoke: 'fail' })
    const ctx = await setup([github.executor, dokploy.executor])
    await ctx.leave()
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    const open = async () =>
      (await ctx.service.openTasksFor(ids.bruno)).map((task) => [task.systemId, task.state, task.error])
    expect(await open()).toContainEqual(['github', 'error', limitReason])

    expect(await ctx.service.retryLimited()).toEqual({ done: 0, failed: 1 })
    expect(await open()).toContainEqual(['github', 'error', limitReason])

    waiting.revoke = 'removed'
    Object.assign(ctx.bruno(), { status: 'active' })
    expect(await ctx.service.retryLimited()).toEqual({ done: 0, failed: 0 })
    Object.assign(ctx.bruno(), { status: 'offboarded' })
    expect(await ctx.service.retryLimited()).toEqual({ done: 1, failed: 0 })
    expect(await open()).toEqual([['dokploy', 'error', 'Há um app preso na conta.']])
    expect(dokploy.calls.revoke).toHaveLength(1)
    expect(await ctx.service.retryLimited()).toEqual({ done: 0, failed: 0 })
  })

  it('does not order the same system again in the same tenure, and does after a rehire', async () => {
    const dokploy = finder('dokploy')
    const ctx = await setup([dokploy.executor])
    await ctx.leave()
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    expect(dokploy.calls.revoke).toHaveLength(1)

    Object.assign(ctx.bruno(), { status: 'active', endDate: null, startDate: '2027-02-01' })
    await ctx.service.reconcile(ctx.bruno())
    await ctx.leave()
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    expect(dokploy.calls.revoke).toHaveLength(2)
  })

  it('reuses the revoke the grant already opened instead of adding one', async () => {
    const github = finder('github', { revoke: 'removed' })
    const ctx = await setup([github.executor])
    await ctx.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'github', scope: 'devs' }])
    const grant = (await ctx.service.openTasksFor(ids.bruno)).find((task) => task.action === 'grant')
    await ctx.service.completeTask(peopleTeam, grant?.id ?? '')
    await ctx.leave()
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    const revokes = (await ctx.repository.listTasks({ personId: ids.bruno })).filter(
      (task) => task.action === 'revoke',
    )
    expect(revokes).toHaveLength(1)
    expect(github.calls.revoke).toHaveLength(1)
  })

  it('skips a finding system the Colmeia does not know', async () => {
    const unknown = finder('pritunl')
    const ctx = await setup([unknown.executor])
    await ctx.leave()
    expect(await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)).toEqual({ done: 0, failed: 0 })
    expect(await ctx.repository.listTasks({ personId: ids.bruno })).toEqual([])
  })

  it('leaves executors that do not find accounts to the grants, as before', async () => {
    const plain = finder('dokploy')
    const ctx = await setup([{ ...plain.executor, findsAccount: false }])
    await ctx.leave()
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    expect(plain.calls.revoke).toEqual([])
  })
})

describe('grants on arrival', () => {
  it('runs the package grants that have an executor, and leaves the rest to the people team', async () => {
    const github = finder('github')
    const ctx = await setup([github.executor])
    await ctx.service.savePackage(peopleTeam, ids.sdr, [
      { systemId: 'github', scope: 'devs' },
      { systemId: 'metabase', scope: null },
    ])
    expect(await ctx.service.runArrivalGrants(ids.bruno)).toEqual({ done: 1, failed: 0 })
    expect(github.calls.grant).toEqual([expect.objectContaining({ groups: ['devs'] })])
    expect(await ctx.repository.listGrants(ids.bruno)).toEqual([
      expect.objectContaining({
        systemId: 'github',
        source: 'package',
        accountRef: 'bruno.tavares@example.com',
      }),
    ])
    expect((await ctx.service.openTasksFor(ids.bruno)).map((task) => task.systemId)).toEqual(['metabase'])
    expect(ctx.timeline.events.map((event) => event.type)).toEqual(['access_granted'])
  })

  it('keeps a grant that needs a person open with the detail and does not retry it by itself', async () => {
    const github = finder('github', { grant: 'fail' })
    const ctx = await setup([github.executor])
    await ctx.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'github', scope: null }])
    expect(await ctx.service.runArrivalGrants(ids.bruno)).toEqual({ done: 0, failed: 1 })
    expect(await ctx.service.runArrivalGrants(ids.bruno)).toEqual({ done: 0, failed: 0 })
    expect(github.calls.grant).toHaveLength(1)
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([
      expect.objectContaining({ systemId: 'github', state: 'error', error: 'Falta o login do GitHub.' }),
    ])
  })

  it('does not run grants the people team asked for by hand or that came from a role change', async () => {
    const github = finder('github')
    const ctx = await setup([github.executor])
    await ctx.service.request(peopleTeam, { personId: ids.bruno, systemId: 'github', action: 'grant' })
    expect(await ctx.service.runArrivalGrants(ids.bruno)).toEqual({ done: 0, failed: 0 })
    expect(github.calls.grant).toEqual([])
  })

  it('creates the Google account on arrival and keeps the task open when the personal e-mail is missing', async () => {
    const posts: unknown[] = []
    const fetcher = (async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return new Response(JSON.stringify({ id: 'g-1' }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    }) as typeof fetch
    let recovery: string | null = null
    const google: AccessExecutor = {
      systemId: 'google',
      async revoke() {
        return { outcome: 'absent' }
      },
      grant: googleCreator({} as GoogleFederationConfig, {
        recoveryEmail: async () => recovery,
        fetcher,
        writeToken: async () => 'token',
      }),
    }
    const ctx = await setup([google])
    await ctx.service.saveSystem(peopleTeam, { id: 'google', name: 'Google', icon: null })
    await ctx.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'google', scope: null }])
    expect(await ctx.service.runArrivalGrants(ids.bruno)).toEqual({ done: 0, failed: 1 })
    expect(posts).toEqual([])
    recovery = 'bruno.pessoal@example.org'
    const [task] = await ctx.service.openTasksFor(ids.bruno)
    await ctx.service.completeTask(peopleTeam, task?.id as string)
    expect(posts).toEqual([expect.objectContaining({ recoveryEmail: 'bruno.pessoal@example.org' })])
    expect(await ctx.repository.listGrants(ids.bruno)).toEqual([
      expect.objectContaining({ systemId: 'google', accountRef: 'g-1' }),
    ])
  })
})

describe('sign-up systems', () => {
  it('closes the grant once the reading shows the account and tells the timeline', async () => {
    const reading = readings({ slack: [] })
    const ctx = await setup([], reading)
    await ctx.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'slack', scope: null }])
    expect(await ctx.service.closeSignedUp(['slack'])).toBe(0)
    expect((await ctx.service.openTasksFor(ids.bruno)).map((task) => task.systemId)).toEqual(['slack'])

    reading.holders.slack = [ids.bruno]
    expect(await ctx.service.closeSignedUp(['slack'])).toBe(1)
    expect(await ctx.service.openTasksFor(ids.bruno)).toEqual([])
    const [closed] = await ctx.repository.listTasks({ personId: ids.bruno, status: 'done' })
    expect(closed).toMatchObject({ systemId: 'slack', closedBy: null })
    expect(ctx.timeline.events).toEqual([
      expect.objectContaining({ type: 'access_granted', summary: 'Acesso ao Slack liberado' }),
    ])
    expect(await ctx.service.closeSignedUp(['slack'])).toBe(0)
  })

  it('closes the sign-up grant by hand even when an executor could grant it', async () => {
    const slack = finder('slack', { grant: 'fail' })
    const reading = readings({ slack: [ids.bruno] })
    const ctx = await setup([slack.executor], reading)
    await ctx.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'slack', scope: null }])
    expect(await ctx.service.closeSignedUp(['slack'])).toBe(1)
    expect(slack.calls.grant).toEqual([])
  })

  it('leaves other systems alone even when the reading shows the account', async () => {
    const ctx = await setup([], readings({ slack: [ids.bruno], metabase: [ids.bruno] }))
    await ctx.service.savePackage(peopleTeam, ids.sdr, [{ systemId: 'metabase', scope: null }])
    expect(await ctx.service.closeSignedUp(['slack'])).toBe(0)
    expect((await ctx.service.openTasksFor(ids.bruno)).map((task) => task.systemId)).toEqual(['metabase'])
  })
})

describe('system registration', () => {
  it('adds the systems the executor lists and keeps the names the people team chose', async () => {
    const ctx = await setup([])
    const access = createAccessModule({
      people: ctx.people,
      timeline: ctx.timeline,
      repository: ctx.repository,
      now,
    })
    expect(
      await access.registerSystems([
        { id: 'dokploy', name: 'Dokploy (novo)', icon: null },
        { id: 'pritunl', name: 'VPN', icon: null },
      ]),
    ).toBe(1)
    const systems = await ctx.repository.listSystems()
    expect(systems.find((system) => system.id === 'dokploy')?.name).toBe('Dokploy')
    expect(systems.find((system) => system.id === 'pritunl')?.name).toBe('VPN')
    expect(await access.registerSystems([{ id: 'pritunl', name: 'VPN', icon: null }])).toBe(0)
  })
})

describe('retry of the removals that failed after the last day', () => {
  const failing = async () => {
    const google: Behavior = { revoke: 'fail' }
    const broken = finder('dokploy', google)
    const github = finder('github', { revoke: 'removed' })
    const chat = finder('slack', { revoke: 'fail' })
    const ctx = await setup(
      [broken.executor, github.executor, chat.executor],
      readings({ slack: [ids.bruno] }),
    )
    await ctx.leave()
    await ctx.service.approveRevocations(ids.bruno, ids.peopleLead)
    for (const item of [broken, github, chat]) item.calls.revoke.length = 0
    return { ctx, google, broken, github, chat }
  }
  const failedIn = async (ctx: Awaited<ReturnType<typeof setup>>) =>
    (await ctx.service.failedRevocations(ids.bruno)).failed.map((item) => item.systemId).sort()

  it('tries only what was approved and failed, and never what it is told to skip', async () => {
    const { ctx, google, broken, github, chat } = await failing()
    expect(await failedIn(ctx)).toEqual(['dokploy', 'slack'])
    expect(await ctx.service.retryFailedRevocations(ids.bruno, ['slack'])).toEqual({
      done: [],
      failed: [],
      byHand: ['dokploy'],
    })
    google.revoke = 'removed'
    expect(await ctx.service.retryFailedRevocations(ids.bruno, ['slack'])).toMatchObject({
      done: ['dokploy'],
    })
    expect(broken.calls.revoke).toHaveLength(2)
    expect(github.calls.revoke).toEqual([])
    expect(chat.calls.revoke).toEqual([])
    expect(await failedIn(ctx)).toEqual(['slack'])
  })

  it('closes the task when the account is already gone in the system', async () => {
    const { ctx, google } = await failing()
    google.revoke = 'absent'
    expect(await ctx.service.retryFailedRevocations(ids.bruno, ['slack'])).toMatchObject({
      done: ['dokploy'],
    })
    expect(await failedIn(ctx)).toEqual(['slack'])
  })

  it('does nothing without the approval, for who stays, or after someone finished by hand', async () => {
    const { ctx, broken } = await failing()
    const none = { done: [], failed: [], byHand: [] }
    Object.assign(ctx.bruno(), { status: 'active', endDate: null })
    expect(await ctx.service.retryFailedRevocations(ids.bruno, [])).toEqual(none)
    Object.assign(ctx.bruno(), { status: 'offboarded', endDate: '2026-12-15' })
    await ctx.repository.deleteRevocationApproval(ids.bruno)
    expect((await ctx.service.failedRevocations(ids.bruno)).approved).toBe(false)
    expect(await ctx.service.retryFailedRevocations(ids.bruno, [])).toEqual(none)
    await ctx.repository.saveRevocationApproval({
      personId: ids.bruno,
      approvedBy: ids.peopleLead,
      approvedAt: now().toISOString(),
    })
    await ctx.service.settleCut(ids.bruno, 'dokploy', ids.peopleLead)
    expect(await ctx.service.retryFailedRevocations(ids.bruno, ['slack'])).toEqual(none)
    expect(broken.calls.revoke).toEqual([])
  })

  it('leaves the daily limit to its own hourly retry', async () => {
    const { ctx, google } = await failing()
    google.revoke = 'limit'
    await ctx.service.retryFailedRevocations(ids.bruno, ['slack'])
    expect(await failedIn(ctx)).toEqual(['slack'])
  })
})
