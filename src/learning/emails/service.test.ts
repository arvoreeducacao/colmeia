import { describe, expect, it } from 'vitest'
import { defaultEmailPlan, type EmailPlan, type EmailStep, type Track } from '../content.js'
import { InMemoryLearningRepository } from '../repository.js'
import { employee, ids, memoryPeople, peopleTeam, person, sampleTrack } from '../testing.js'
import { defaultTrackEmailConfig, type TrackEmailConfig } from './config.js'
import { InMemoryTrackEmailRepository } from './repository.js'
import type { OutboundEmail, SendProvider } from './send-provider.js'
import { campaignTrack, TrackEmailError, TrackEmailService } from './service.js'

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

function setup(config: Partial<TrackEmailConfig> = {}, trained: string[] = [ids.bruno, ids.caio]) {
  let clock = start
  let counter = 0
  const repository = new InMemoryTrackEmailRepository()
  const tracks = new InMemoryLearningRepository()
  for (const [index, personId] of trained.entries()) {
    void tracks.addTrackCompletion({
      id: `done-${index}`,
      personId,
      trackId: 'security',
      completedAt: '2026-12-01T12:00:00.000Z',
    })
  }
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
  const service = new TrackEmailService({
    repository,
    tracks,
    people,
    provider,
    config: {
      ...defaultTrackEmailConfig,
      sendingEnabled: true,
      provider: 'cloudflare',
      senderDomains: ['example-pagamentos.net', 'example-assinaturas.net'],
      publicUrl: 'https://public.example.com',
      appUrl: 'https://app.example.com',
      ...config,
    },
    orgDomain: 'example.com',
    orgName: 'Exemplo',
    securityTrackId: 'security',
    now: () => clock,
    newId: () => `id-${++counter}`,
    newToken: () => `token-${String(++counter).padStart(16, '0')}`,
    random: () => 0.5,
  })
  const begin = async (track: Track) => {
    await tracks.saveTrack(track)
    return service.run(peopleTeam, track.id, 'start')
  }
  const runOf = async (trackId: string) =>
    (await repository.listCampaigns()).find((campaign) => campaign.trackId === trackId)
  return {
    service,
    repository,
    tracks,
    begin,
    runOf,
    provider,
    later: (days: number) => {
      clock = new Date(start.getTime() + days * 24 * 60 * 60 * 1000)
    },
  }
}

const bait = (id: string, scenarioKeys = ['billing-overdue', 'document-to-sign']): EmailStep => ({
  id,
  kind: 'email',
  title: `Isca ${id}`,
  email: { type: 'bait', scenarioKeys },
})

const plain = (id: string): EmailStep => ({
  id,
  kind: 'email',
  title: 'Lembrete',
  email: { type: 'plain', subject: 'Falta pouco', body: ['Sua trilha está quase no fim.'] },
})

function emailTrack(
  steps: EmailStep[] = [bait('first')],
  overrides: Partial<Omit<Track, 'emailPlan'>> & { emailPlan?: Partial<EmailPlan> } = {},
): Track {
  const { emailPlan, ...rest } = overrides
  return {
    id: 'pilot',
    title: 'Piloto',
    type: 'development',
    required: false,
    audience: { kind: 'everyone' },
    units: [{ id: 'emails', title: 'E-mails', icon: null, framing: 'scam', steps }],
    ...rest,
    emailPlan: { ...defaultEmailPlan, ...emailPlan },
  }
}

const localOf = (iso: string) => new Date(new Date(iso).getTime() - 3 * 60 * 60 * 1000)
const days = (ms: number) => ms / (24 * 60 * 60 * 1000)

describe('track e-mails', () => {
  it('lets only the people team see and run the e-mails of a track', async () => {
    const { service, tracks } = setup()
    await tracks.saveTrack(emailTrack())
    await expect(service.board(employee)).rejects.toEqual(new TrackEmailError('forbidden'))
    await expect(service.run(employee, 'pilot', 'start')).rejects.toEqual(new TrackEmailError('forbidden'))
    await expect(service.sendTest(employee, 'billing-overdue')).rejects.toEqual(
      new TrackEmailError('forbidden'),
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
    expect(dry.sending).toMatchObject({ enabled: false, plainReady: false })
  })

  it('sends nothing until a person starts the e-mails of the track', async () => {
    const { service, repository, provider, later, tracks } = setup()
    await tracks.saveTrack(emailTrack())
    later(30)
    await service.dispatchDue()
    expect(provider.sent).toHaveLength(0)
    expect(await repository.listSends()).toHaveLength(0)
    expect((await service.summary('pilot')).status).toBe('idle')
  })

  it('plans one send per active person on a weekday in business hours when started', async () => {
    const { service, repository, begin, runOf } = setup()
    const summary = await begin(emailTrack())
    expect(summary).toMatchObject({ status: 'running', round: 1, funnel: { planned: 3 } })
    const run = await runOf('pilot')
    expect(run).toMatchObject({ startedBy: ids.peopleLead, plan: { emailsPerPerson: 1 } })
    const sends = await repository.listSends({ campaignId: run?.id })
    expect(sends.map((send) => send.personId).sort()).toEqual([ids.peopleLead, ids.ana, ids.bruno].sort())
    for (const send of sends) {
      const local = localOf(send.scheduledFor)
      expect(send).toMatchObject({ kind: 'bait', stepId: 'first', round: 1 })
      expect(local.getUTCDay()).toBeGreaterThanOrEqual(1)
      expect(local.getUTCDay()).toBeLessThanOrEqual(5)
      expect(local.getUTCHours()).toBeGreaterThanOrEqual(9)
      expect(local.getUTCHours()).toBeLessThan(18)
      expect(new Date(send.scheduledFor).getTime()).toBeGreaterThan(start.getTime())
    }
    expect(await service.locked('pilot')).toBe(true)
    await expect(service.run(peopleTeam, 'pilot', 'start')).rejects.toEqual(
      new TrackEmailError('invalid_state'),
    )
  })

  it('refuses to start without a ready step, a sender for plain e-mails or anyone to receive', async () => {
    const { begin } = setup()
    await expect(begin(emailTrack([bait('a', ['meeting-invite'])]))).rejects.toEqual(
      new TrackEmailError('no_scenario'),
    )
    await expect(begin(emailTrack([plain('a')]))).rejects.toEqual(new TrackEmailError('no_sender'))
    await expect(
      begin(emailTrack([bait('a')], { audience: { kind: 'people', personIds: [ids.caio] } })),
    ).rejects.toEqual(new TrackEmailError('no_audience'))
    await expect(
      begin(emailTrack([bait('a')], { emailPlan: { gapDays: 30, everyMonths: 1 } })),
    ).resolves.toBeTruthy()
  })

  it('keeps the test list as the only audience while it is set', async () => {
    const { repository, begin } = setup({ allowlist: ['ana.prado@example.com'] })
    await begin(emailTrack())
    expect((await repository.listSends()).map((send) => send.personId)).toEqual([ids.ana])
  })

  it('sends what is due, links to the public page and finishes when nothing is left', async () => {
    const { service, provider, later, begin, runOf } = setup()
    await begin(emailTrack())
    later(20)
    expect(await service.dispatchDue()).toEqual({ sent: 3, failed: 0 })
    expect(provider.sent).toHaveLength(3)
    const email = provider.sent[0]
    expect(email?.fromAddress).toMatch(/@example-(pagamentos|assinaturas)\.net$/)
    expect(email?.html).toContain('https://public.example.com/public/phishing/token-')
    expect((await runOf('pilot'))?.status).toBe('finished')
    expect(await service.locked('pilot')).toBe(false)
    expect(await service.dispatchDue()).toEqual({ sent: 0, failed: 0 })
  })

  it('holds sends while paused and cancels the rest when finished by hand', async () => {
    const { service, provider, later, repository, begin } = setup()
    await begin(emailTrack())
    await service.run(peopleTeam, 'pilot', 'pause')
    later(20)
    await service.dispatchDue()
    expect(provider.sent).toHaveLength(0)
    await service.run(peopleTeam, 'pilot', 'resume')
    expect((await service.run(peopleTeam, 'pilot', 'finish')).status).toBe('finished')
    await service.dispatchDue()
    expect(provider.sent).toHaveLength(0)
    expect(new Set((await repository.listSends()).map((send) => send.state))).toEqual(new Set(['canceled']))
    await expect(service.run(peopleTeam, 'pilot', 'pause')).rejects.toEqual(
      new TrackEmailError('invalid_state'),
    )
  })

  it('only logs while sending is off', async () => {
    const { service, provider, later, begin } = setup({ sendingEnabled: false })
    await begin(emailTrack([bait('a', ['meeting-invite'])]))
    later(20)
    expect((await service.dispatchDue()).sent).toBe(3)
    expect(provider.sent).toHaveLength(0)
  })

  it('marks a send failed when the provider refuses it', async () => {
    const { service, repository, later, tracks } = setup()
    const failing = new TrackEmailService({
      ...(service as unknown as { deps: ConstructorParameters<typeof TrackEmailService>[0] }).deps,
      provider: {
        id: 'cloudflare',
        send: async () => {
          throw new Error('refused')
        },
      },
    })
    await tracks.saveTrack(emailTrack([bait('a')], { audience: { kind: 'people', personIds: [ids.ana] } }))
    await failing.run(peopleTeam, 'pilot', 'start')
    later(20)
    expect(await failing.dispatchDue()).toEqual({ sent: 0, failed: 1 })
    expect((await repository.listSends())[0]?.state).toBe('failed')
  })

  it('sends a test only to the person who asked for it', async () => {
    const { service, provider } = setup()
    const result = await service.sendTest(peopleTeam, 'billing-overdue')
    expect(result).toEqual({ to: 'li********@example.com', delivered: true, dryRun: false })
    expect(provider.sent.map((email) => email.to)).toEqual(['lia.fontes@example.com'])
    expect(provider.sent[0]?.text).toContain('Olá, Lia,')
    await expect(service.sendTest(peopleTeam, 'meeting-invite')).rejects.toEqual(
      new TrackEmailError('no_scenario'),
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

  it('shows a person only the baits sent to that person, without the test ones', async () => {
    const { service, repository, begin, later, provider } = setup()
    await service.sendTest(peopleTeam, 'document-to-sign')
    await service.landing(provider.sent[0]?.html.match(/phishing\/([\w-]+)/)?.[1] ?? '')
    expect(await service.ownBaits(ids.peopleLead)).toEqual([])
    await begin(emailTrack())
    later(60)
    await service.dispatchDue()
    const sent = (await repository.listSends()).filter((send) => send.state === 'sent' && !send.test)
    const own = sent.find((send) => send.personId === ids.ana)
    const other = sent.find((send) => send.personId === ids.bruno)
    await service.landing(own?.token ?? '')
    await service.report(own?.token ?? '')
    await service.submit(own?.token ?? '')
    await service.landing(other?.token ?? '')
    expect((await service.ownBaits(ids.ana)).map((bait) => bait.result).sort()).toEqual([
      'reported',
      'submitted',
    ])
    expect(await service.ownBaits(ids.bruno)).toMatchObject([
      { result: 'clicked', theme: expect.any(String) },
    ])
    expect(await service.ownBaits(ids.caio)).toEqual([])
  })

  it('gives no outcome with the status of the track, so a hidden group cannot be worked out', async () => {
    const { service, provider, later, begin } = setup()
    await begin(emailTrack())
    later(20)
    await service.dispatchDue()
    const tokens = provider.sent.map((email) => email.html.match(/phishing\/([\w-]+)/)?.[1] ?? '')
    await service.landing(tokens[0] ?? '')
    await service.landing(tokens[0] ?? '')
    await service.submit(tokens[0] ?? '')
    await service.report(tokens[1] ?? '')
    expect((await service.summary('pilot')).funnel).toEqual({
      planned: 3,
      sent: 3,
    })
  })

  it('sends each e-mail step in order on the chosen days and hours, apart by the gap', async () => {
    const { repository, begin } = setup()
    await begin(
      emailTrack([bait('one'), bait('two'), bait('three')], {
        audience: { kind: 'people', personIds: [ids.ana] },
        emailPlan: { gapDays: 7, windowDays: 5, sendDays: [2, 4], startHour: 10, endHour: 12 },
      }),
    )
    const sends = (await repository.listSends()).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
    expect(sends.map((send) => send.stepId)).toEqual(['one', 'two', 'three'])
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
    const { repository, begin } = setup()
    const audience = { kind: 'people' as const, personIds: [ids.ana] }
    await begin(emailTrack([bait('a')], { audience, emailPlan: { repeatAfterDays: 60 } }))
    await begin(emailTrack([bait('a')], { id: 'second', audience, emailPlan: { repeatAfterDays: 60 } }))
    const keys = (await repository.listSends({ personId: ids.ana })).map((send) => send.scenarioKey)
    expect(new Set(keys).size).toBe(2)
  })

  it('reaches everyone in the chosen teams, positions or leadership', async () => {
    const { repository, begin, runOf } = setup()
    const who = async (id: string) =>
      (await repository.listSends({ campaignId: (await runOf(id))?.id })).map((send) => send.personId)
    await begin(emailTrack([bait('a')], { id: 'team', audience: { kind: 'teams', teamIds: [ids.sales] } }))
    expect(await who('team')).toEqual([ids.ana])
    await begin(
      emailTrack([bait('a')], { id: 'sdr', audience: { kind: 'positions', positionIds: [ids.sdr] } }),
    )
    expect(await who('sdr')).toEqual([ids.bruno])
  })

  it('lists teams, positions and people on the board for the audience picker', async () => {
    const board = await setup().service.board(peopleTeam)
    expect(board.teams.map((team) => team.name)).toEqual(['Atendimento', 'Vendas'])
    expect(board.positions).toEqual([{ id: ids.sdr, title: 'SDR', archived: false }])
    expect(board.people.map((item) => item.name)).toEqual(['Ana Prado', 'Bruno Tavares', 'Lia Fontes'])
  })

  it('opens a new round on the recurrence date and stops it when finished', async () => {
    const { service, repository, later, begin, runOf } = setup()
    await begin(emailTrack([bait('a')], { emailPlan: { everyMonths: 3 } }))
    expect(await runOf('pilot')).toMatchObject({ round: 1, nextRoundAt: '2027-03-15T15:00:00.000Z' })
    later(20)
    await service.dispatchDue()
    expect((await runOf('pilot'))?.status).toBe('running')
    later(91)
    await service.dispatchDue()
    expect(await runOf('pilot')).toMatchObject({
      status: 'running',
      round: 2,
      nextRoundAt: '2027-06-15T15:00:00.000Z',
    })
    const scheduled = (await repository.listSends()).filter((send) => send.state === 'scheduled')
    expect(scheduled).toHaveLength(3)
    expect(scheduled.every((send) => send.round === 2 && send.scheduledFor > '2027-03-15')).toBe(true)
    expect((await service.run(peopleTeam, 'pilot', 'finish')).nextRoundAt).toBeNull()
  })

  it('reaches only active people who completed the Security track', async () => {
    const { service, repository, begin } = setup()
    expect((await service.board(peopleTeam)).securityTrained).toBe(1)
    await begin(emailTrack([bait('a')], { audience: { kind: 'security_trained' } }))
    expect((await repository.listSends()).map((send) => send.personId)).toEqual([ids.bruno])
    const empty = setup({}, [])
    expect((await empty.service.board(peopleTeam)).securityTrained).toBe(0)
    await expect(
      empty.begin(emailTrack([bait('a')], { audience: { kind: 'security_trained' } })),
    ).rejects.toEqual(new TrackEmailError('no_audience'))
  })

  it('sends an e-mail step only after the person finishes the lessons before it', async () => {
    const { begin } = setup()
    const track = sampleTrack({ id: 'basics' })
    track.units[0].steps.push(bait('after-first'))
    track.units[1].steps.push(plain('after-all'))
    const withSender = setup({ plainFrom: 'trilhas@example.com' })
    await expect(begin(track)).rejects.toEqual(new TrackEmailError('no_sender'))
    await withSender.begin(track)
    expect(await withSender.repository.listSends()).toHaveLength(0)
    for (const lessonId of ['one', 'two'])
      await withSender.tracks.addLessonCompletion({
        personId: ids.ana,
        trackId: 'basics',
        lessonId,
        completedAt: start.toISOString(),
      })
    await withSender.service.dispatchDue()
    expect((await withSender.repository.listSends()).map((send) => [send.personId, send.stepId])).toEqual([
      [ids.ana, 'after-first'],
    ])
    await withSender.tracks.addLessonCompletion({
      personId: ids.ana,
      trackId: 'basics',
      lessonId: 'three',
      completedAt: start.toISOString(),
    })
    withSender.later(20)
    await withSender.service.dispatchDue()
    withSender.later(40)
    await withSender.service.dispatchDue()
    const plainEmail = withSender.provider.sent.find((email) => email.subject === 'Falta pouco')
    expect(plainEmail).toMatchObject({ fromAddress: 'trilhas@example.com', fromName: 'Exemplo' })
    expect(plainEmail?.text).toContain('Olá, Ana,')
    expect(plainEmail?.html).toContain('https://app.example.com/me/tracks?track=basics&amp;email=token-')
    expect(plainEmail?.html).not.toContain('/public/phishing/')
    expect((await withSender.service.summary('basics')).funnel).toMatchObject({ planned: 2, sent: 2 })
    expect(await withSender.service.locked('basics')).toBe(true)
  })

  it('turns an old campaign into a track of e-mails and keeps its sends on the steps', async () => {
    const { service, repository, tracks, later, provider } = setup()
    await repository.saveCampaign({
      id: '00000000-0000-4000-9600-0000000000aa',
      trackId: null,
      name: 'Dezembro',
      scenarioKeys: ['billing-overdue'],
      audience: { kind: 'people', personIds: [ids.ana] },
      plan: { ...defaultEmailPlan, emailsPerPerson: 2 },
      status: 'running',
      createdBy: ids.peopleLead,
      createdAt: start.toISOString(),
      startedBy: ids.peopleLead,
      startedAt: start.toISOString(),
      round: 1,
      nextRoundAt: null,
    })
    for (const day of [1, 15])
      await repository.saveSend({
        id: `legacy-${day}`,
        campaignId: '00000000-0000-4000-9600-0000000000aa',
        personId: ids.ana,
        kind: 'bait',
        stepId: null,
        round: null,
        scenarioKey: 'billing-overdue',
        token: `legacy-token-${String(day).padStart(8, '0')}`,
        scheduledFor: new Date(start.getTime() + day * 24 * 60 * 60 * 1000).toISOString(),
        state: 'scheduled',
        sentAt: null,
        test: false,
      })
    expect(await service.convertCampaigns()).toBe(1)
    const track = (await tracks.listTracks()).find((item) => item.id === 'isca-00000000')
    expect(track).toEqual(campaignTrack((await repository.listCampaigns())[0] as never, 'isca-00000000'))
    expect(track?.units[0].steps.map((step) => step.id)).toEqual(['email-1', 'email-2'])
    expect((await repository.listSends()).map((send) => [send.stepId, send.round])).toEqual([
      ['email-1', 1],
      ['email-2', 1],
    ])
    expect(await service.convertCampaigns()).toBe(0)
    later(30)
    expect(await service.dispatchDue()).toEqual({ sent: 2, failed: 0 })
    expect(provider.sent).toHaveLength(2)
    expect((await service.summary('isca-00000000')).status).toBe('finished')
  })

  it('pauses every track at once, plans and sends nothing meanwhile, and says who did it', async () => {
    const { service, repository, begin, provider, later } = setup()
    await begin(emailTrack())
    await expect(service.changeSettings(employee, 'pilot', { allPaused: true })).rejects.toEqual(
      new TrackEmailError('forbidden'),
    )
    const paused = await service.changeSettings(peopleTeam, 'pilot', { allPaused: true })
    expect(paused.settings).toEqual({ allPaused: true, review: false })
    later(40)
    expect(await service.dispatchDue()).toEqual({ sent: 0, failed: 0 })
    expect(provider.sent).toHaveLength(0)
    await begin(emailTrack([bait('other')], { id: 'other', title: 'Outra' }))
    expect(await repository.listSends()).toHaveLength(3)
    await service.changeSettings(peopleTeam, 'other', { allPaused: false })
    expect((await service.dispatchDue()).sent).toBe(3)
    const { history } = await service.trackBoard(peopleTeam, 'pilot')
    expect(history.map((event) => event.kind)).toEqual([
      'sent',
      'all_resumed',
      'all_paused',
      'scheduled',
      'started',
    ])
    expect(history.at(-1)).toMatchObject({ actor: 'Lia Fontes', count: null, email: null })
  })

  it('asks for approval on one track only and holds plain e-mails too', async () => {
    const { service, repository, begin, tracks } = setup({ plainFrom: 'trilhas@example.com' })
    await tracks.saveTrack(emailTrack([plain('hello')]))
    const board = await service.changeSettings(peopleTeam, 'pilot', { review: true })
    expect(board.settings.review).toBe(true)
    await service.run(peopleTeam, 'pilot', 'start')
    await begin(emailTrack([bait('a')], { id: 'other' }))
    expect((await service.trackBoard(peopleTeam, 'other')).settings.review).toBe(false)
    const reviews = (await repository.listSends()).map((send) => [send.kind, send.review])
    expect(reviews.filter(([kind]) => kind === 'plain').every(([, review]) => review === 'pending')).toBe(
      true,
    )
    expect(reviews.filter(([kind]) => kind === 'bait').every(([, review]) => review === null)).toBe(true)
    expect((await service.trackBoard(peopleTeam, 'pilot')).upcoming).toMatchObject({
      pending: 1,
      groups: [
        {
          type: 'plain',
          title: 'Lembrete',
          count: 3,
          review: 'pending',
          preview: { from: 'Exemplo <trilhas@example.com>', subject: 'Falta pouco' },
        },
      ],
    })
  })

  it('approves a group at once and keeps who joins later waiting for another approval', async () => {
    const { service, repository, begin, provider, later, tracks } = setup({
      plainFrom: 'trilhas@example.com',
    })
    await begin({
      ...emailTrack([plain('hello')], { audience: { kind: 'people', personIds: [ids.ana, ids.bruno] } }),
      emailReview: true,
    })
    const waiting = async () => (await service.trackBoard(peopleTeam, 'pilot')).upcoming
    const [group] = (await waiting()).groups
    expect(JSON.stringify(await waiting())).not.toMatch(/Bruno|Ana|token-/)
    later(40)
    expect((await service.dispatchDue()).sent).toBe(0)
    await expect(service.review(employee, 'pilot', group?.id ?? '', 'approve')).rejects.toEqual(
      new TrackEmailError('forbidden'),
    )
    const approved = await service.review(peopleTeam, 'pilot', group?.id ?? '', 'approve')
    expect(approved.upcoming).toMatchObject({ pending: 0, groups: [{ count: 2, review: 'approved' }] })
    expect(approved.history[0]).toMatchObject({ kind: 'approved', email: 'Lembrete', count: 2 })
    for (const send of await repository.listSends()) {
      const moment = localOf(send.scheduledFor)
      expect(moment.getUTCDay() % 6).not.toBe(0)
      expect(moment.getUTCHours()).toBeGreaterThanOrEqual(9)
      expect(moment.getUTCHours()).toBeLessThan(18)
    }
    const [track] = await tracks.listTracks()
    await tracks.saveTrack({ ...(track as Track), audience: { kind: 'everyone' } })
    await service.dispatchDue()
    expect((await waiting()).groups.map((item) => [item.review, item.count])).toEqual([
      ['pending', 1],
      ['approved', 2],
    ])
    later(60)
    expect((await service.dispatchDue()).sent).toBe(2)
    expect(provider.sent.map((email) => email.to).sort()).toEqual([
      'ana.prado@example.com',
      'bruno.tavares@example.com',
    ])
  })

  it('refuses to approve a group that changed since the screen opened, and drops a refused one', async () => {
    const { service, repository, begin, provider, later } = setup()
    await begin({ ...emailTrack(), emailReview: true })
    const before = (await service.trackBoard(peopleTeam, 'pilot')).upcoming.groups[0]
    const [one] = await repository.listSends()
    if (one) await repository.saveSend({ ...one, state: 'canceled' })
    await expect(service.review(peopleTeam, 'pilot', before?.id ?? '', 'approve')).rejects.toEqual(
      new TrackEmailError('invalid_state'),
    )
    const { groups } = (await service.trackBoard(peopleTeam, 'pilot')).upcoming
    for (const group of groups) {
      expect(group).toMatchObject({ type: 'bait', scenario: expect.any(String) })
      await service.review(peopleTeam, 'pilot', group.id, 'reject')
    }
    later(40)
    expect((await service.dispatchDue()).sent).toBe(0)
    expect(provider.sent).toHaveLength(0)
    expect((await service.trackBoard(peopleTeam, 'pilot')).upcoming.groups).toHaveLength(0)
  })

  it('counts who opened the link of a plain e-mail, once and only for its own reader', async () => {
    const { service, repository, begin, later } = setup({ plainFrom: 'trilhas@example.com' })
    const track = sampleTrack({ id: 'basics' })
    track.units[0].steps.unshift(plain('hello'))
    await begin(track)
    const own = (await repository.listSends()).find((send) => send.personId === ids.ana)
    expect(await service.openOwn(ids.ana, own?.token ?? '')).toBe(false)
    later(20)
    await service.dispatchDue()
    expect(await service.openOwn(ids.bruno, own?.token ?? '')).toBe(false)
    expect(await service.openOwn(ids.ana, own?.token ?? '')).toBe(true)
    await service.openOwn(ids.ana, own?.token ?? '')
    const board = await service.trackBoard(peopleTeam, 'basics')
    expect(board.steps).toMatchObject([
      { id: 'hello', type: 'plain', detail: 'Falta pouco', timing: 'first', received: 3, opened: 1 },
    ])
    expect(board.totals).toEqual({ plain: { received: 3, opened: 1 }, bait: null, baitFew: false })
    expect(board.baits).toEqual([])
    expect(await service.landing(own?.token ?? '')).toBeUndefined()
    expect(await service.ownBaits(ids.ana)).toEqual([])
  })

  it('says there is no link to count when the track has no lessons', async () => {
    const { service, begin, later } = setup({ plainFrom: 'trilhas@example.com' })
    await begin(emailTrack([plain('hello')]))
    later(20)
    await service.dispatchDue()
    const board = await service.trackBoard(peopleTeam, 'pilot')
    expect(board.totals.plain).toEqual({ received: 3, opened: null })
    expect(board.steps[0]).toMatchObject({ received: 3, opened: null })
  })

  it('counts people, not e-mails, and leaves a bait that reached fewer than 5 out of every total', async () => {
    const { service, repository, tracks } = setup()
    await tracks.saveTrack(sampleTrack({ id: 'security' }))
    await tracks.saveTrack(emailTrack())
    const add = async (id: string, personId: string, scenarioKey: string, test = false) =>
      repository.saveSend({
        id,
        campaignId: null,
        personId,
        kind: 'bait',
        stepId: null,
        round: null,
        scenarioKey,
        token: id,
        scheduledFor: start.toISOString(),
        state: 'sent',
        sentAt: start.toISOString(),
        test,
      })
    await add('a', ids.ana, 'billing-overdue')
    await add('b', ids.ana, 'billing-overdue')
    await add('c', ids.bruno, 'billing-overdue')
    for (const extra of ['x1', 'x2', 'x3']) await add(extra, extra, 'billing-overdue')
    await add('d', ids.caio, 'document-to-sign')
    await add('t', ids.peopleLead, 'document-to-sign', true)
    for (const [sendId, kind] of [
      ['a', 'clicked'],
      ['b', 'submitted'],
      ['c', 'reported'],
      ['d', 'clicked'],
      ['t', 'clicked'],
    ] as const)
      await repository.addOutcome({ sendId, kind, at: start.toISOString() })
    const board = await service.trackBoard(peopleTeam, 'security')
    expect(board.emails).toBeNull()
    expect(board.totals).toEqual({
      plain: null,
      bait: { received: 5, fell: 1, reported: 1 },
      baitFew: false,
    })
    const row = (key: string) => board.baits.find((item) => item.key === key)
    expect(row('billing-overdue')).toMatchObject({ received: 5, opened: 1, submitted: 1, reported: 1 })
    expect(row('document-to-sign')).toMatchObject({ few: true, received: null, opened: null })
    expect(board.baits).toHaveLength(2)
    const answer = JSON.stringify(board)
    for (const hidden of [ids.ana, ids.bruno, ids.caio, 'x1', 'x2', 'x3'])
      expect(answer).not.toContain(hidden)
    const other = await service.trackBoard(peopleTeam, 'pilot')
    expect(other.totals.bait).toEqual({ received: 0, fell: 0, reported: 0 })
  })

  it('gives harder baits to whoever reports them', async () => {
    const { service, repository, begin } = setup({ sendingEnabled: false })
    for (const id of ['r1', 'r2']) {
      await repository.saveSend({
        id,
        campaignId: null,
        personId: ids.bruno,
        kind: 'bait',
        stepId: null,
        round: null,
        scenarioKey: 'billing-overdue',
        token: id,
        scheduledFor: '2026-10-01T13:00:00.000Z',
        state: 'sent',
        sentAt: '2026-10-01T13:00:00.000Z',
        test: false,
      })
      await repository.addOutcome({ sendId: id, kind: 'reported', at: start.toISOString() })
    }
    await begin(emailTrack([bait('first', ['billing-overdue', 'meeting-invite'])]))
    const chosen = async (personId: string) =>
      (await repository.listSends({ personId })).find((send) => send.campaignId)?.scenarioKey
    expect(await chosen(ids.bruno)).toBe('meeting-invite')
    expect(await chosen(ids.ana)).toBe('billing-overdue')
  })

  it('tells once a day that a bait could not be planned', async () => {
    const stuck = setup({ senderDomains: [] })
    await stuck.tracks.saveTrack(emailTrack())
    await stuck.repository.saveCampaign({
      id: 'run',
      trackId: 'pilot',
      name: 'Piloto',
      scenarioKeys: ['billing-overdue'],
      audience: { kind: 'everyone' },
      plan: { ...defaultEmailPlan, emailsPerPerson: 1 },
      status: 'running',
      createdBy: ids.peopleLead,
      createdAt: start.toISOString(),
      startedBy: ids.peopleLead,
      startedAt: start.toISOString(),
      round: 1,
      nextRoundAt: null,
    })
    await stuck.service.dispatchDue()
    await stuck.service.dispatchDue()
    expect((await stuck.service.trackBoard(peopleTeam, 'pilot')).history).toMatchObject([
      { kind: 'skipped', count: 3 },
    ])
    stuck.later(2)
    await stuck.service.dispatchDue()
    expect((await stuck.service.trackBoard(peopleTeam, 'pilot')).history).toHaveLength(2)
  })
})
