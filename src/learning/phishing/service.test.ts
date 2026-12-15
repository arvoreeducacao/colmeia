import { describe, expect, it } from 'vitest'
import { employee, ids, memoryPeople, peopleTeam, person } from '../testing.js'
import { defaultPhishingConfig, type PhishingConfig } from './config.js'
import { defaultPlan } from './plan.js'
import { InMemoryPhishingRepository } from './repository.js'
import type { OutboundEmail, SendProvider } from './send-provider.js'
import { PhishingError, PhishingService } from './service.js'

const start = new Date('2026-12-15T15:00:00.000Z')

function recorder(): SendProvider & { sent: OutboundEmail[] } {
  const sent: OutboundEmail[] = []
  return {
    id: 'cloudflare',
    sent,
    async send(email) {
      sent.push(email)
      return { delivered: true, dryRun: false }
    },
  }
}

function setup(config: Partial<PhishingConfig> = {}) {
  let clock = start
  let counter = 0
  const repository = new InMemoryPhishingRepository()
  const provider = recorder()
  const people = {
    ...memoryPeople([
      person(ids.peopleLead, 'Lia Fontes'),
      person(ids.ana, 'Ana Prado', { teamId: ids.sales }),
      person(ids.bruno, 'Bruno Tavares', { positionId: ids.sdr }),
      person(ids.caio, 'Caio Mendes', { status: 'offboarded', teamId: ids.sales }),
    ]),
    listTeams: async () => [
      { id: ids.sales, name: 'Vendas', parentId: null, leadId: null },
      { id: ids.support, name: 'Atendimento', parentId: null, leadId: null },
    ],
    listPositions: async () => [{ id: ids.sdr, title: 'SDR', level: null, track: 'individual' as const }],
  }
  const service = new PhishingService({
    repository,
    people,
    provider,
    config: {
      ...defaultPhishingConfig,
      sendingEnabled: true,
      provider: 'cloudflare',
      senderDomains: ['example-pagamentos.net', 'example-assinaturas.net'],
      publicUrl: 'https://public.example.com',
      appUrl: 'https://app.example.com',
      ...config,
    },
    orgDomain: 'example.com',
    securityTrackId: 'security',
    now: () => clock,
    newId: () => `id-${++counter}`,
    newToken: () => `token-${String(++counter).padStart(16, '0')}`,
    random: () => 0.5,
    completedTrack: async (trackId: string) => (trackId === 'security' ? [ids.bruno, ids.caio] : [ids.ana]),
  })
  return {
    service,
    repository,
    provider,
    later: (days: number) => {
      clock = new Date(start.getTime() + days * 24 * 60 * 60 * 1000)
    },
  }
}

const draft = {
  name: 'Dezembro',
  scenarioKeys: ['billing-overdue', 'document-to-sign'],
  audience: { kind: 'everyone' as const },
  plan: { windowDays: 10 },
}

const localOf = (iso: string) => new Date(new Date(iso).getTime() - 3 * 60 * 60 * 1000)
const days = (ms: number) => ms / (24 * 60 * 60 * 1000)

describe('phishing service', () => {
  it('lets only the people team see and run campaigns', async () => {
    const { service } = setup()
    await expect(service.board(employee)).rejects.toEqual(new PhishingError('forbidden'))
    await expect(service.createCampaign(employee, draft)).rejects.toEqual(new PhishingError('forbidden'))
    await expect(service.sendTest(employee, 'billing-overdue')).rejects.toEqual(
      new PhishingError('forbidden'),
    )
  })

  it('marks a scenario ready only when its look-alike domain is set up for sending', async () => {
    const { service } = setup()
    const board = await service.board(peopleTeam)
    const ready = Object.fromEntries(board.scenarios.map((item) => [item.key, item.ready]))
    expect(ready['billing-overdue']).toBe(true)
    expect(ready['meeting-invite']).toBe(false)
    expect(board.scenarios.find((item) => item.key === 'billing-overdue')?.fromAddress).toBe(
      'financeiro@example-pagamentos.net',
    )
    const dry = await setup({ sendingEnabled: false }).service.board(peopleTeam)
    expect(dry.scenarios.every((item) => item.ready)).toBe(true)
    expect(dry.sending.enabled).toBe(false)
  })

  it('creates a draft that sends nothing until a person starts it', async () => {
    const { service, repository, provider, later } = setup()
    const campaign = await service.createCampaign(peopleTeam, draft)
    expect(campaign.status).toBe('draft')
    later(30)
    await service.dispatchDue()
    expect(provider.sent).toHaveLength(0)
    expect(await repository.listSends()).toHaveLength(0)
  })

  it('plans one send per active person on a weekday in business hours when started', async () => {
    const { service, repository } = setup()
    const campaign = await service.createCampaign(peopleTeam, draft)
    const started = await service.startCampaign(peopleTeam, campaign.id)
    expect(started).toMatchObject({ status: 'running', startedBy: ids.peopleLead })
    const sends = await repository.listSends({ campaignId: campaign.id })
    expect(sends.map((send) => send.personId).sort()).toEqual([ids.peopleLead, ids.ana, ids.bruno].sort())
    for (const send of sends) {
      const local = new Date(new Date(send.scheduledFor).getTime() - 3 * 60 * 60 * 1000)
      expect(local.getUTCDay()).toBeGreaterThanOrEqual(1)
      expect(local.getUTCDay()).toBeLessThanOrEqual(5)
      expect(local.getUTCHours()).toBeGreaterThanOrEqual(9)
      expect(local.getUTCHours()).toBeLessThan(18)
      expect(new Date(send.scheduledFor).getTime()).toBeGreaterThan(start.getTime())
    }
    await expect(service.startCampaign(peopleTeam, campaign.id)).rejects.toEqual(
      new PhishingError('invalid_state'),
    )
  })

  it('refuses to start without a ready scenario or anyone to receive it', async () => {
    const { service } = setup()
    const notReady = await service.createCampaign(peopleTeam, { ...draft, scenarioKeys: ['meeting-invite'] })
    await expect(service.startCampaign(peopleTeam, notReady.id)).rejects.toEqual(
      new PhishingError('no_scenario'),
    )
    const gone = await service.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'people', personIds: [ids.caio] },
    })
    await expect(service.startCampaign(peopleTeam, gone.id)).rejects.toEqual(new PhishingError('no_audience'))
    await expect(service.createCampaign(peopleTeam, { ...draft, scenarioKeys: ['nope'] })).rejects.toEqual(
      new PhishingError('no_scenario'),
    )
  })

  it('keeps the test list as the only audience while it is set', async () => {
    const { service, repository } = setup({ allowlist: ['ana.prado@example.com'] })
    const campaign = await service.createCampaign(peopleTeam, draft)
    await service.startCampaign(peopleTeam, campaign.id)
    const sends = await repository.listSends({ campaignId: campaign.id })
    expect(sends.map((send) => send.personId)).toEqual([ids.ana])
  })

  it('sends what is due, links to the public page and finishes when nothing is left', async () => {
    const { service, provider, later, repository } = setup()
    const campaign = await service.createCampaign(peopleTeam, draft)
    await service.startCampaign(peopleTeam, campaign.id)
    later(20)
    expect(await service.dispatchDue()).toEqual({ sent: 3, failed: 0 })
    expect(provider.sent).toHaveLength(3)
    const email = provider.sent[0]
    expect(email?.fromAddress).toMatch(/@example-(pagamentos|assinaturas)\.net$/)
    expect(email?.html).toContain('https://public.example.com/public/phishing/token-')
    expect((await repository.findCampaign(campaign.id))?.status).toBe('finished')
    expect(await service.dispatchDue()).toEqual({ sent: 0, failed: 0 })
  })

  it('holds sends while paused and cancels the rest when finished by hand', async () => {
    const { service, provider, later, repository } = setup()
    const campaign = await service.createCampaign(peopleTeam, draft)
    await service.startCampaign(peopleTeam, campaign.id)
    await service.pauseCampaign(peopleTeam, campaign.id)
    later(20)
    await service.dispatchDue()
    expect(provider.sent).toHaveLength(0)
    await service.resumeCampaign(peopleTeam, campaign.id)
    await service.finishCampaign(peopleTeam, campaign.id)
    await service.dispatchDue()
    expect(provider.sent).toHaveLength(0)
    const states = (await repository.listSends({ campaignId: campaign.id })).map((send) => send.state)
    expect(new Set(states)).toEqual(new Set(['canceled']))
  })

  it('only logs while sending is off', async () => {
    const { service, provider, later } = setup({ sendingEnabled: false })
    const campaign = await service.createCampaign(peopleTeam, { ...draft, scenarioKeys: ['meeting-invite'] })
    await service.startCampaign(peopleTeam, campaign.id)
    later(20)
    expect((await service.dispatchDue()).sent).toBe(3)
    expect(provider.sent).toHaveLength(0)
  })

  it('marks a send failed when the provider refuses it', async () => {
    const { service, repository, later } = setup()
    const failing = new PhishingService({
      ...(service as unknown as { deps: ConstructorParameters<typeof PhishingService>[0] }).deps,
      provider: {
        id: 'cloudflare',
        send: async () => {
          throw new Error('refused')
        },
      },
    })
    const campaign = await failing.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'people', personIds: [ids.ana] },
    })
    await failing.startCampaign(peopleTeam, campaign.id)
    later(20)
    expect(await failing.dispatchDue()).toEqual({ sent: 0, failed: 1 })
    expect((await repository.listSends({ campaignId: campaign.id }))[0]?.state).toBe('failed')
  })

  it('sends a test only to the person who asked for it', async () => {
    const { service, provider } = setup()
    const result = await service.sendTest(peopleTeam, 'billing-overdue')
    expect(result).toEqual({ to: 'li********@example.com', delivered: true, dryRun: false })
    expect(provider.sent.map((email) => email.to)).toEqual(['lia.fontes@example.com'])
    expect(provider.sent[0]?.text).toContain('Olá, Lia,')
    await expect(service.sendTest(peopleTeam, 'meeting-invite')).rejects.toEqual(
      new PhishingError('no_scenario'),
    )
  })

  it('records the click, the report and the typed password without reading it, once each', async () => {
    const { service, repository, provider } = setup()
    await service.sendTest(peopleTeam, 'document-to-sign')
    const token = provider.sent[0]?.html.match(/phishing\/([\w-]+)/)?.[1] ?? ''
    const landing = await service.landing(token)
    expect(landing?.scenario?.label).toBe('Documento para assinar')
    expect(landing?.retrainUrl).toBe('https://app.example.com/me/tracks/security/lessons/email-link')
    expect(landing?.reported).toBe(false)
    await service.landing(token)
    expect(await service.report(token)).toBe(true)
    expect((await service.landing(token))?.reported).toBe(true)
    expect(await service.submit(token)).toBe('https://app.example.com/me/tracks/security/lessons/email-link')
    const kinds = (await repository.listOutcomes()).map((item) => item.kind)
    expect(kinds).toEqual(['clicked', 'reported', 'submitted'])
    expect(await service.landing('missing-token-000000')).toBeUndefined()
    expect(await service.report('missing-token-000000')).toBe(false)
  })

  it('counts each step once per send in the campaign funnel', async () => {
    const { service, provider, later } = setup()
    const campaign = await service.createCampaign(peopleTeam, draft)
    await service.startCampaign(peopleTeam, campaign.id)
    later(20)
    await service.dispatchDue()
    const tokens = provider.sent.map((email) => email.html.match(/phishing\/([\w-]+)/)?.[1] ?? '')
    await service.landing(tokens[0] ?? '')
    await service.landing(tokens[0] ?? '')
    await service.submit(tokens[0] ?? '')
    await service.report(tokens[1] ?? '')
    const view = (await service.board(peopleTeam)).campaigns[0]
    expect(view?.funnel).toEqual({ planned: 3, sent: 3, clicked: 1, submitted: 1, reported: 1 })
  })

  it('fills the plan with the default rules when the team leaves them out', async () => {
    const { service } = setup()
    const campaign = await service.createCampaign(peopleTeam, { ...draft, plan: undefined })
    expect(campaign.plan).toEqual(defaultPlan)
    expect(defaultPlan).toMatchObject({ emailsPerPerson: 1, sendDays: [1, 2, 3, 4, 5], repeatAfterDays: 30 })
  })

  it('refuses a plan whose hours are empty or whose rounds would overlap', async () => {
    const { service } = setup()
    await expect(
      service.createCampaign(peopleTeam, { ...draft, plan: { startHour: 14, endHour: 14 } }),
    ).rejects.toEqual(new PhishingError('invalid_plan'))
    await expect(
      service.createCampaign(peopleTeam, {
        ...draft,
        plan: { emailsPerPerson: 3, gapDays: 14, windowDays: 10, everyMonths: 1 },
      }),
    ).rejects.toEqual(new PhishingError('invalid_plan'))
  })

  it('plans a cadence of e-mails per person on the chosen days and hours, apart by the gap', async () => {
    const { service, repository } = setup()
    const campaign = await service.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'people', personIds: [ids.ana] },
      plan: { emailsPerPerson: 3, gapDays: 7, windowDays: 5, sendDays: [2, 4], startHour: 10, endHour: 12 },
    })
    await service.startCampaign(peopleTeam, campaign.id)
    const sends = (await repository.listSends({ campaignId: campaign.id })).sort((a, b) =>
      a.scheduledFor.localeCompare(b.scheduledFor),
    )
    expect(sends).toHaveLength(3)
    for (const send of sends) {
      expect([2, 4]).toContain(localOf(send.scheduledFor).getUTCDay())
      expect(localOf(send.scheduledFor).getUTCHours()).toBeGreaterThanOrEqual(10)
      expect(localOf(send.scheduledFor).getUTCHours()).toBeLessThan(12)
    }
    for (let index = 1; index < sends.length; index += 1) {
      const gap = days(
        new Date(sends[index]?.scheduledFor ?? '').getTime() -
          new Date(sends[index - 1]?.scheduledFor ?? '').getTime(),
      )
      expect(gap).toBeGreaterThanOrEqual(6)
      expect(gap).toBeLessThan(11)
    }
    expect(sends[0]?.scenarioKey).not.toBe(sends[1]?.scenarioKey)
  })

  it('does not repeat a scenario for the same person inside the repeat window', async () => {
    const { service, repository } = setup()
    const first = await service.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'people', personIds: [ids.ana] },
      scenarioKeys: ['billing-overdue', 'document-to-sign'],
      plan: { repeatAfterDays: 60 },
    })
    await service.startCampaign(peopleTeam, first.id)
    const second = await service.createCampaign(peopleTeam, {
      ...draft,
      audience: first.audience,
      scenarioKeys: first.scenarioKeys,
      plan: first.plan,
    })
    await service.startCampaign(peopleTeam, second.id)
    const keys = (await repository.listSends({ personId: ids.ana })).map((send) => send.scenarioKey)
    expect(new Set(keys).size).toBe(2)
  })

  it('reaches everyone in the chosen teams or positions', async () => {
    const { service, repository } = setup()
    const byTeam = await service.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'teams', teamIds: [ids.sales, ids.sales] },
    })
    expect(byTeam.audience).toEqual({ kind: 'teams', teamIds: [ids.sales] })
    await service.startCampaign(peopleTeam, byTeam.id)
    expect((await repository.listSends({ campaignId: byTeam.id })).map((send) => send.personId)).toEqual([
      ids.ana,
    ])
    const byPosition = await service.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'positions', positionIds: [ids.sdr] },
    })
    await service.startCampaign(peopleTeam, byPosition.id)
    expect((await repository.listSends({ campaignId: byPosition.id })).map((send) => send.personId)).toEqual([
      ids.bruno,
    ])
    await expect(
      service.createCampaign(peopleTeam, { ...draft, audience: { kind: 'teams', teamIds: [] } }),
    ).rejects.toEqual(new PhishingError('no_audience'))
  })

  it('lists teams and positions on the board for the audience picker', async () => {
    const board = await setup().service.board(peopleTeam)
    expect(board.teams.map((team) => team.name)).toEqual(['Atendimento', 'Vendas'])
    expect(board.positions).toEqual([{ id: ids.sdr, title: 'SDR' }])
  })

  it('edits only a draft', async () => {
    const { service } = setup()
    const campaign = await service.createCampaign(peopleTeam, draft)
    const edited = await service.updateCampaign(peopleTeam, campaign.id, {
      ...draft,
      name: 'Janeiro',
      plan: { emailsPerPerson: 2 },
    })
    expect(edited).toMatchObject({ id: campaign.id, name: 'Janeiro', status: 'draft' })
    expect(edited.plan.emailsPerPerson).toBe(2)
    await expect(service.updateCampaign(employee, campaign.id, draft)).rejects.toEqual(
      new PhishingError('forbidden'),
    )
    await service.startCampaign(peopleTeam, campaign.id)
    await expect(service.updateCampaign(peopleTeam, campaign.id, draft)).rejects.toEqual(
      new PhishingError('invalid_state'),
    )
  })

  it('opens a new round on the recurrence date and stops it when finished', async () => {
    const { service, repository, later } = setup()
    const campaign = await service.createCampaign(peopleTeam, { ...draft, plan: { everyMonths: 3 } })
    const started = await service.startCampaign(peopleTeam, campaign.id)
    expect(started.round).toBe(1)
    expect(started.nextRoundAt).toBe('2027-03-15T15:00:00.000Z')
    later(20)
    await service.dispatchDue()
    expect((await repository.findCampaign(campaign.id))?.status).toBe('running')
    later(91)
    await service.dispatchDue()
    const second = await repository.findCampaign(campaign.id)
    expect(second).toMatchObject({ status: 'running', round: 2, nextRoundAt: '2027-06-15T15:00:00.000Z' })
    const scheduled = (await repository.listSends({ campaignId: campaign.id })).filter(
      (send) => send.state === 'scheduled',
    )
    expect(scheduled).toHaveLength(3)
    expect(scheduled.every((send) => send.scheduledFor > '2027-03-15')).toBe(true)
    const finished = await service.finishCampaign(peopleTeam, campaign.id)
    expect(finished.nextRoundAt).toBeNull()
  })

  it('reaches only active people who completed the Security track', async () => {
    const { service, repository } = setup()
    expect((await service.board(peopleTeam)).securityTrained).toBe(1)
    const campaign = await service.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'security_trained' },
    })
    expect(campaign.audience).toEqual({ kind: 'security_trained' })
    await service.startCampaign(peopleTeam, campaign.id)
    expect((await repository.listSends({ campaignId: campaign.id })).map((send) => send.personId)).toEqual([
      ids.bruno,
    ])
  })

  it('has no one to reach in the trained audience before anyone completes the track', async () => {
    const { service } = setup()
    const empty = new PhishingService({
      ...(service as unknown as { deps: ConstructorParameters<typeof PhishingService>[0] }).deps,
      completedTrack: async () => [],
    })
    const campaign = await empty.createCampaign(peopleTeam, {
      ...draft,
      audience: { kind: 'security_trained' },
    })
    await expect(empty.startCampaign(peopleTeam, campaign.id)).rejects.toEqual(
      new PhishingError('no_audience'),
    )
    expect((await empty.board(peopleTeam)).securityTrained).toBe(0)
  })
})
