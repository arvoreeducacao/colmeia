import { describe, expect, it } from 'vitest'
import type { EmailStep, Track } from './content.js'
import type { OwnBait } from './ports.js'
import { InMemoryLearningRepository } from './repository.js'
import { LearningError, LearningService } from './service.js'
import {
  employee,
  ids,
  memoryPeople,
  memoryTimeline,
  notRisky,
  peopleTeam,
  person,
  risky,
  sampleTrack,
} from './testing.js'

function setup(tracks: Track[] = [sampleTrack()]) {
  let now = new Date('2026-12-15T15:00:00.000Z')
  const people = memoryPeople([
    person(ids.peopleLead, 'Lia Fontes'),
    person(ids.ana, 'Ana Lima', { positionId: ids.sdr }),
    person(ids.bruno, 'Bruno Tavares', { leaderId: ids.ana }),
  ])
  const timeline = memoryTimeline()
  const repository = new InMemoryLearningRepository(tracks)
  let next = 0
  let locked = false
  let baits: OwnBait[] = []
  const service = new LearningService({
    repository,
    people,
    timeline,
    timeZone: 'America/Sao_Paulo',
    securityTrackId: 'security',
    emails: {
      summary: async () => ({
        status: locked ? ('running' as const) : ('idle' as const),
        round: locked ? 1 : 0,
        startedAt: null,
        nextSendAt: null,
        nextRoundAt: null,
        funnel: { planned: 0, sent: 0, clicked: 0, submitted: 0, reported: 0 },
      }),
      locked: async () => locked,
      ownBaits: async (personId) => (personId === ids.ana ? baits : []),
    },
    now: () => now,
    newId: () => `00000000-0000-4000-8000-00000000f00${next++}`,
  })
  const at = (iso: string) => {
    now = new Date(iso)
  }
  return {
    service,
    timeline,
    repository,
    people,
    at,
    lock: (value: boolean) => {
      locked = value
    },
    baits: (value: OwnBait[]) => {
      baits = value
    },
  }
}

const bait: EmailStep = {
  id: 'bait',
  kind: 'email',
  title: 'Isca',
  email: { type: 'bait', scenarioKeys: ['billing-overdue'] },
}

const reason = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: unknown) => (error instanceof LearningError ? error.code : 'other'),
  )

const right = { a: risky, b: risky }

describe('track types', () => {
  it('starts with the built-in types and adds the ones the people team creates once', async () => {
    const { service } = setup()
    expect((await service.trackTypes(peopleTeam)).map((type) => type.name)).toEqual([
      'Onboarding',
      'Desenvolvimento',
      'Abertura do ano',
      'Reuniões de R3',
    ])
    const created = await service.createTrackType(peopleTeam, { name: 'Ação  de Março' })
    expect(created).toEqual({ id: 'acao-de-marco', name: 'Ação de Março' })
    expect(await service.createTrackType(peopleTeam, { name: 'ação de março' })).toEqual(created)
    expect(await service.createTrackType(peopleTeam, { name: 'onboarding' })).toMatchObject({
      id: 'onboarding',
    })
    expect((await service.trackTypes(peopleTeam)).at(-1)).toEqual(created)
    expect(await reason(service.trackTypes(employee))).toBe('forbidden')
    expect(await reason(service.createTrackType(employee, { name: 'Outro' }))).toBe('forbidden')
  })

  it('keeps an optional due date that the person and the people team see, and clears it', async () => {
    const { service } = setup()
    const { units, ...rest } = await service.settings(peopleTeam, 'basics')
    expect(rest.dueOn).toBeNull()
    const input = {
      ...rest,
      units: units.map((unit) => ({
        id: unit.id,
        steps: unit.steps.map((step) =>
          step.kind === 'lesson' ? { kind: 'lesson' as const, id: step.id } : step,
        ),
      })),
    }
    await service.saveSettings(peopleTeam, 'basics', { ...input, dueOn: '2027-01-08' })
    await service.saveSettings(peopleTeam, 'basics', { ...input, dueOn: undefined })
    expect((await service.settings(peopleTeam, 'basics')).dueOn).toBe('2027-01-08')
    expect((await service.mine(employee)).tracks[0]?.dueOn).toBe('2027-01-08')
    expect((await service.overview(peopleTeam))[0]?.dueOn).toBe('2027-01-08')
    expect((await service.people(peopleTeam, 'basics')).track.dueOn).toBe('2027-01-08')
    await service.saveSettings(peopleTeam, 'basics', { ...input, dueOn: null })
    expect((await service.mine(employee)).tracks[0]?.dueOn).toBeNull()
  })

  it('moves a track to another type, even while its e-mails run, and refuses an unknown type', async () => {
    const { service, lock } = setup()
    const settings = await service.settings(peopleTeam, 'basics')
    expect(settings.type).toBe('development')
    const input = {
      ...settings,
      units: settings.units.map((unit) => ({
        id: unit.id,
        steps: unit.steps.map((step) =>
          step.kind === 'lesson' ? { kind: 'lesson' as const, id: step.id } : step,
        ),
      })),
    }
    lock(true)
    await service.saveSettings(peopleTeam, 'basics', { ...input, type: 'onboarding' })
    expect((await service.overview(peopleTeam))[0]?.type).toBe('onboarding')
    await service.saveSettings(peopleTeam, 'basics', { ...input, type: undefined })
    const mine = await service.mine(employee)
    expect(mine.tracks[0]).toMatchObject({ type: 'onboarding', completedOn: null })
    expect(mine.types).toHaveLength(4)
    expect(await reason(service.saveSettings(peopleTeam, 'basics', { ...input, type: 'nope' }))).toBe(
      'unknown_type',
    )
  })
})

describe('security numbers', () => {
  it('counts the best first tries and the reported baits, only on the security track', async () => {
    const { service, baits } = setup([sampleTrack({ id: 'security' }), sampleTrack({ id: 'other' })])
    const ana = { personId: ids.ana, roles: ['employee' as const] }
    baits([
      { theme: 'Boleto', result: 'reported', at: '2026-12-14T12:00:00.000Z' },
      { theme: 'Contrato', result: 'clicked', at: '2026-12-13T12:00:00.000Z' },
    ])
    expect((await service.lesson(ana, 'security', 'one')).lives).toBe(5)
    expect((await service.lesson(ana, 'other', 'one')).lives).toBeNull()
    expect((await service.complete(ana, 'security', 'one', right, [], {}, 1)).points).toEqual({
      gained: 10,
      total: 60,
    })
    expect((await service.complete(ana, 'security', 'one', right, [], {}, 90)).points).toEqual({
      gained: 20,
      total: 70,
    })
    expect((await service.complete(ana, 'security', 'one', right)).points).toEqual({ gained: 0, total: 70 })
    expect((await service.complete(ana, 'other', 'one', right, [], {}, 2)).points).toBeNull()
    expect((await service.mine(ana)).security).toMatchObject({
      trackId: 'security',
      points: 70,
      reported: 1,
      bitten: 1,
      baits: [{ theme: 'Boleto' }, { theme: 'Contrato' }],
    })
    expect((await service.mine(employee)).security).toEqual({
      trackId: 'security',
      points: 0,
      reported: 0,
      bitten: 0,
      baits: [],
    })
  })

  it('has no security numbers for who does not have the security track', async () => {
    expect((await setup().service.mine(employee)).security).toBeNull()
  })
})

describe('learning service', () => {
  it('shows each person only the tracks meant for them, required ones first', async () => {
    const { service } = setup([
      sampleTrack({ id: 'leading', title: 'Liderar', audience: { kind: 'leaders' } }),
      sampleTrack({ id: 'sales', title: 'Vendas', audience: { kind: 'positions', positionIds: [ids.sdr] } }),
      sampleTrack({ id: 'security', title: 'Segurança', required: true }),
    ])
    const ana = await service.mine({ personId: ids.ana, roles: ['employee'] })
    expect(ana.tracks.map((track) => track.id)).toEqual(['leading', 'sales', 'security'])
    expect(ana.current).toEqual({ trackId: 'security', unitId: 'first', lessonId: 'one' })
    expect(ana.waiting).toBe(1)
    expect(ana.streakDays).toBe(0)
    const bruno = await service.mine(employee)
    expect(bruno.tracks.map((track) => track.id)).toEqual(['security'])
    expect(await service.mine({ personId: ids.caio, roles: ['employee'] })).toMatchObject({
      streakDays: 0,
      waiting: 0,
      current: null,
      tracks: [],
    })
  })

  it('opens only unlocked lessons of assigned tracks, without the answers', async () => {
    const { service } = setup()
    const view = await service.lesson(employee, 'basics', 'one')
    expect(view.track).toEqual({ id: 'basics', title: 'Básico' })
    expect(view.unit).toEqual({ id: 'first', title: 'Primeira', number: 1, framing: 'scam' })
    expect(view.contacts).toEqual({ report: null, privacy: null })
    expect(JSON.stringify(view)).not.toContain('"answer"')
    expect(JSON.stringify(view)).not.toContain('Prazo curto')
    expect(await reason(service.lesson(employee, 'basics', 'two'))).toBe('locked')
    expect(await reason(service.lesson(employee, 'basics', 'missing'))).toBe('not_found')
    expect(await reason(service.lesson(employee, 'other', 'one'))).toBe('not_found')
  })

  it('checks one answer at a time and reveals the clues', async () => {
    const { service } = setup()
    const wrong = await service.check(employee, 'basics', 'one', { questionId: 'a', answer: notRisky })
    expect(wrong.correct).toBe(false)
    expect(wrong.question).toMatchObject({ id: 'a', answer: 'risky', clues: [{ n: 1 }] })
    expect((await service.check(employee, 'basics', 'one', { questionId: 'a', answer: risky })).correct).toBe(
      true,
    )
    expect(await reason(service.check(employee, 'basics', 'one', { questionId: 'z', answer: risky }))).toBe(
      'unknown_question',
    )
    expect(await reason(service.check(employee, 'basics', 'two', { questionId: 'a', answer: risky }))).toBe(
      'locked',
    )
  })

  it('completes lessons in order and writes the finished track to the timeline once', async () => {
    const { service, timeline, at } = setup()
    expect(await reason(service.complete(employee, 'basics', 'one', { a: risky, b: notRisky }))).toBe(
      'wrong_answers',
    )
    const first = await service.complete(employee, 'basics', 'one', right)
    expect(first).toMatchObject({
      trackCompleted: false,
      streakDays: 1,
      next: { trackId: 'basics', unitId: 'first', lessonId: 'two' },
    })
    at('2026-12-16T15:00:00.000Z')
    await service.complete(employee, 'basics', 'two', { a: risky })
    expect(timeline.events).toEqual([])
    at('2026-12-17T15:00:00.000Z')
    const last = await service.complete(employee, 'basics', 'three', { a: risky })
    expect(last).toMatchObject({ trackCompleted: true, streakDays: 3, next: null })
    expect(timeline.events).toEqual([
      {
        id: '00000000-0000-4000-8000-00000000f000',
        personId: ids.bruno,
        type: 'track_completed',
        occurredAt: '2026-12-17T15:00:00.000Z',
        source: 'learning',
        tier: 'general',
        summary: 'Concluiu a trilha Básico',
        ref: 'learning:track:basics',
      },
    ])
    const again = await service.complete(employee, 'basics', 'one', right)
    expect(again.trackCompleted).toBe(false)
    expect(timeline.events).toHaveLength(1)
    expect((await service.mine(employee)).current).toBeNull()
  })

  it('keeps one completion per person when two requests finish the track together', async () => {
    const { service, timeline } = setup([sampleTrack({ units: [sampleTrack().units[1]] })])
    const results = await Promise.all([
      service.complete(employee, 'basics', 'three', { a: risky }),
      service.complete(employee, 'basics', 'three', { a: risky }),
    ])
    expect(results.map((result) => result.trackCompleted)).toEqual([true, false])
    expect(timeline.events).toHaveLength(1)
  })

  it('counts the streak in the company time zone', async () => {
    const { service, at } = setup()
    at('2026-12-15T02:30:00.000Z')
    await service.complete(employee, 'basics', 'one', right)
    at('2026-12-15T14:00:00.000Z')
    expect((await service.mine(employee)).streakDays).toBe(1)
    await service.complete(employee, 'basics', 'two', { a: risky })
    expect((await service.mine(employee)).streakDays).toBe(2)
    at('2026-12-17T14:00:00.000Z')
    expect((await service.mine(employee)).streakDays).toBe(0)
  })

  it('gives the people team the overview and the content to edit', async () => {
    const { service } = setup([sampleTrack(), sampleTrack({ id: 'leading', audience: { kind: 'leaders' } })])
    await service.complete(employee, 'basics', 'one', right)
    const overview = await service.overview(peopleTeam)
    expect(overview.map((track) => [track.id, track.people, track.progress])).toEqual([
      ['basics', 3, 11],
      ['leading', 1, 0],
    ])
    expect(overview[0].units.map((unit) => unit.progress)).toEqual([17, 0])
    expect(overview[0].stages).toEqual({ done: 0, in_progress: 1, not_started: 2 })
    expect(await reason(service.overview(employee))).toBe('forbidden')
    expect((await service.track(peopleTeam, 'basics')).units).toHaveLength(2)
    expect(await reason(service.track(peopleTeam, 'missing'))).toBe('not_found')
    expect(await reason(service.track(employee, 'basics'))).toBe('forbidden')
    const renamed = { ...sampleTrack(), title: 'Básico novo' }
    expect(await service.saveTrack(peopleTeam, renamed)).toEqual(renamed)
    expect((await service.track(peopleTeam, 'basics')).title).toBe('Básico novo')
    expect(await reason(service.saveTrack(employee, renamed))).toBe('forbidden')
  })

  it('lists who finished a track, with the dates, for the people team only', async () => {
    const { service, at } = setup()
    const ana = { personId: ids.ana, roles: ['employee' as const] }
    at('2026-12-15T02:30:00.000Z')
    await service.complete(ana, 'basics', 'one', right)
    await service.complete(ana, 'basics', 'two', { a: risky })
    at('2026-12-16T15:00:00.000Z')
    await service.complete(ana, 'basics', 'three', { a: risky })
    at('2026-12-18T15:00:00.000Z')
    await service.complete(ana, 'basics', 'three', { a: risky })
    await service.complete(employee, 'basics', 'one', right)
    const list = await service.people(peopleTeam, 'basics')
    expect(list.track).toEqual({
      id: 'basics',
      title: 'Básico',
      required: false,
      dueOn: null,
      hasPrivacy: true,
    })
    expect(list.people).toEqual([
      {
        personId: ids.ana,
        name: 'Ana Lima',
        email: 'ana.lima@example.com',
        done: 3,
        total: 3,
        stage: 'done',
        privacyDoneOn: '2026-12-16',
        completedOn: '2026-12-16',
      },
      expect.objectContaining({ personId: ids.bruno, done: 1, stage: 'in_progress', completedOn: null }),
      expect.objectContaining({ personId: ids.peopleLead, done: 0, stage: 'not_started' }),
    ])
    expect(await reason(service.people(employee, 'basics'))).toBe('forbidden')
    expect(await reason(service.people(peopleTeam, 'missing'))).toBe('not_found')
  })

  it('shows leaders only the people who answer to them, directly or through another leader', async () => {
    const { service, people } = setup([
      sampleTrack({ units: [sampleTrack().units[1]] }),
      sampleTrack({ id: 'leading', title: 'Liderar', audience: { kind: 'leaders' } }),
    ])
    const lead = { personId: ids.peopleLead, roles: ['employee' as const] }
    const ana = { personId: ids.ana, roles: ['employee' as const] }
    expect(await service.team(lead)).toEqual([])
    people.people.splice(1, 1, person(ids.ana, 'Ana Lima', { leaderId: ids.peopleLead }))
    people.people.push(person(ids.caio, 'Caio Reis'))
    await service.complete(employee, 'basics', sampleTrack().units[1].steps[0].id, right)
    expect(await service.team(lead)).toEqual([
      { id: 'basics', title: 'Básico', done: 1, total: 2 },
      { id: 'leading', title: 'Liderar', done: 0, total: 1 },
    ])
    expect(await service.team(ana)).toEqual([{ id: 'basics', title: 'Básico', done: 1, total: 1 }])
    const seen = await service.people(lead, 'basics', 'team')
    expect(seen.scope).toBe('team')
    expect(seen.people.map((item) => item.name)).toEqual(['Bruno Tavares', 'Ana Lima'])
    expect((await service.people(ana, 'basics', 'team')).people.map((item) => item.name)).toEqual([
      'Bruno Tavares',
    ])
    expect(await reason(service.people(lead, 'basics'))).toBe('forbidden')
    expect(await reason(service.people(employee, 'basics', 'team'))).toBe('forbidden')
    expect((await service.people(peopleTeam, 'basics')).scope).toBe('everyone')
    expect((await service.certificate(lead, 'basics', ids.bruno)).person.name).toBe('Bruno Tavares')
    expect(await reason(service.certificate(ana, 'basics', ids.caio))).toBe('forbidden')
    expect(await reason(service.certificate(employee, 'basics', ids.ana))).toBe('forbidden')
    expect(await service.team(employee)).toEqual([])
  })

  it('gives the certificate to the person who finished, and to the people team', async () => {
    const { service, people } = setup([sampleTrack({ units: [sampleTrack().units[1]] })])
    expect(await reason(service.certificate(employee, 'basics'))).toBe('not_completed')
    await service.complete(employee, 'basics', 'three', { a: risky })
    const mine = await service.certificate(employee, 'basics')
    expect(mine).toEqual({
      person: { id: ids.bruno, name: 'Bruno Tavares', email: 'bruno.tavares@example.com' },
      track: { id: 'basics', title: 'Básico' },
      units: [{ title: 'Segunda', framing: 'privacy' }],
      completedOn: '2026-12-15',
      organization: null,
    })
    expect(await service.certificate(peopleTeam, 'basics', ids.bruno)).toEqual(mine)
    expect(
      await reason(service.certificate({ personId: ids.caio, roles: ['employee'] }, 'basics', ids.bruno)),
    ).toBe('forbidden')
    expect(await reason(service.certificate(peopleTeam, 'basics', ids.caio))).toBe('not_found')
    expect(await reason(service.certificate(employee, 'missing'))).toBe('not_found')
    people.people.splice(2, 1, person(ids.bruno, 'Bruno Tavares', { status: 'offboarded' }))
    expect((await service.certificate(peopleTeam, 'basics', ids.bruno)).completedOn).toBe('2026-12-15')
  })

  it('keeps e-mail steps out of the path of the person and out of the lesson count', async () => {
    const track = sampleTrack()
    track.units[0].steps.splice(1, 0, bait)
    const { service } = setup([
      track,
      {
        ...sampleTrack({ id: 'pilot', title: 'Piloto' }),
        units: [{ id: 'emails', title: 'E-mails', icon: null, framing: 'scam', steps: [bait] }],
      },
    ])
    const mine = await service.mine(employee)
    expect(mine.tracks.map((item) => item.id)).toEqual(['basics'])
    expect(mine.tracks[0]?.total).toBe(3)
    expect(JSON.stringify(mine)).not.toContain('bait')
    await service.complete(employee, 'basics', 'one', right)
    expect((await service.complete(employee, 'basics', 'two', { a: risky })).next?.lessonId).toBe('three')
    const overview = await service.overview(peopleTeam)
    expect(overview.map((item) => [item.id, item.hasLessons, item.emails?.steps ?? 0])).toEqual([
      ['basics', true, 1],
      ['pilot', false, 1],
    ])
    expect(overview[0]?.units[0]?.steps.map((step) => step.kind)).toEqual(['judge', 'email', 'choice'])
    expect(overview[0]?.units[0]?.lessons.map((lesson) => lesson.id)).toEqual(['one', 'two'])
  })

  it('changes the settings and the e-mail steps of a track, keeping its lessons as they are', async () => {
    const { service, repository, lock } = setup()
    const settings = await service.settings(peopleTeam, 'basics')
    expect(settings.units[0]?.steps[0]).toEqual({
      kind: 'lesson',
      id: 'one',
      title: 'Um',
      lessonKind: 'judge',
      cases: 2,
    })
    const lessonsOnly = settings.units.map((unit) => ({
      id: unit.id,
      steps: unit.steps.map((step) => ({ kind: 'lesson' as const, id: step.id })),
    }))
    const input = {
      title: 'Básico com isca',
      required: true,
      audience: { kind: 'teams' as const, teamIds: [ids.sales] },
      emailPlan: settings.emailPlan,
      units: [lessonsOnly[0], { ...lessonsOnly[1], steps: [...lessonsOnly[1].steps, bait] }],
    }
    const saved = await service.saveSettings(peopleTeam, 'basics', input)
    expect(saved.units[1]?.steps.map((step) => step.id)).toEqual(['three', 'bait'])
    expect((await repository.listTracks())[0]).toMatchObject({ title: 'Básico com isca', required: true })
    const reorder = {
      ...input,
      units: [{ ...lessonsOnly[0], steps: [...lessonsOnly[0].steps].reverse() }, input.units[1]],
    }
    expect(await reason(service.saveSettings(peopleTeam, 'basics', reorder))).toBe('invalid_steps')
    expect(
      await reason(service.saveSettings(peopleTeam, 'basics', { ...input, units: [input.units[0]] })),
    ).toBe('invalid_steps')
    const unknown = { ...bait, email: { type: 'bait' as const, scenarioKeys: ['nope'] } }
    expect(
      await reason(
        service.saveSettings(peopleTeam, 'basics', {
          ...input,
          units: [input.units[0], { ...input.units[1], steps: [lessonsOnly[1].steps[0], unknown] }],
        }),
      ),
    ).toBe('unknown_scenario')
    lock(true)
    expect((await service.settings(peopleTeam, 'basics')).locked).toBe(true)
    expect(
      await reason(service.saveSettings(peopleTeam, 'basics', { ...input, audience: { kind: 'everyone' } })),
    ).toBe('emails_running')
    expect(await reason(service.saveSettings(peopleTeam, 'basics', { ...input, title: 'Outro nome' }))).toBe(
      'ok',
    )
    expect(await reason(service.saveSettings(employee, 'basics', input))).toBe('forbidden')
  })

  it('creates a track of e-mails with a free id from its title', async () => {
    const { service } = setup()
    const input = {
      title: 'Ação de Março',
      audience: { kind: 'everyone' as const },
      emailPlan: sampleTrack().emailPlan,
      steps: [bait],
    }
    const first = await service.createTrack(peopleTeam, input)
    expect(first).toMatchObject({
      id: 'acao-de-marco',
      required: false,
      units: [{ id: 'emails', title: 'E-mails' }],
    })
    const second = await service.createTrack(peopleTeam, input)
    expect(second.id).toMatch(/^acao-de-marco-[a-z0-9]+$/)
    expect(await reason(service.createTrack(employee, input))).toBe('forbidden')
    expect((await service.mine(employee)).tracks.map((track) => track.id)).toEqual(['basics'])
  })
})
