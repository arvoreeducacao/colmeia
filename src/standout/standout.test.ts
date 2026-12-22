import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createPastReviewsModule } from '../past-reviews/index.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import type { FieldVault } from '../security/vault.js'
import { createApp } from '../server/app.js'
import { allowed, withoutName } from './guard.js'
import { createStandoutModule, type StandoutModule } from './index.js'
import { defaultSettings, type EvidenceItem } from './model.js'
import { judge, type ReadingOutput, recordOf } from './reader.js'
import { settingsInputSchema } from './settings.js'
import { pastReviewSource } from './sources.js'

const item = (name: string, text: string, extra: Partial<EvidenceItem> = {}): EvidenceItem => ({
  source: 'review',
  name,
  at: '2026-06-30T12:00:00.000Z',
  to: `/reviews/cycles/${name}`,
  text,
  ...extra,
})

const met = (key: string, evidence: string[], reason = 'Entregou mais do que o cargo pede.') => ({
  key,
  met: true,
  reason,
  evidence,
})

describe('what never enters the signal', () => {
  it('refuses protected attributes, health, pay and conduct', () => {
    for (const text of [
      'Voltou da licença-maternidade com energia',
      'Mesmo com atestado, entregou',
      'O salário está abaixo do mercado',
      'Houve uma denúncia no time',
      'É a única mulher da equipe',
      'Pessoa negra em posição de liderança',
      'Pessoa com deficiência',
      'Tem 58 anos de idade',
      'É jovem para o cargo',
      'Fez quimioterapia e voltou',
    ])
      expect(allowed(text), text).toBe(false)
  })

  it('keeps words that only look like them', () => {
    for (const text of [
      'Cuida da qualidade e da atividade do time',
      'Aumento de 30% nas entregas',
      'Trabalhou com graça e clareza',
      'Page de cadastro e trânsito de dados',
    ])
      expect(allowed(text), text).toBe(true)
  })

  it('drops only the sentence, so nobody loses the evidence of their work', () => {
    const [entry] = recordOf(
      [
        item(
          'a',
          'Resultado: above the role\nEntregou um mês antes. Voltou da licença médica em março. Assumiu outra frente!',
        ),
      ],
      [],
    )
    expect(entry?.text).toBe('Resultado: above the role\nEntregou um mês antes. Assumiu outra frente!')
  })

  it('hides a title about them and keeps the record', () => {
    const [entry] = recordOf([item('Ciclo de salário', 'Entregou o projeto')], [])
    expect(entry?.item.name).toBeNull()
  })

  it('drops an item with nothing left before the model and hides the name', () => {
    const record = recordOf(
      [item('a', 'Ana Souza entregou o projeto; Ana ensinou o time'), item('b', 'Esteve de atestado')],
      ['Ana Souza', 'Ana'],
    )
    expect(record.map(({ id, text }) => [id, text])).toEqual([
      ['e1', '[pessoa] entregou o projeto; [pessoa] ensinou o time'],
    ])
    expect(withoutName('Anabela ajudou', ['Ana'])).toBe('Anabela ajudou')
  })

  it('refuses a criterion about them', () => {
    const criteria = defaultSettings.criteria.map((criterion, index) =>
      index === 0 ? { ...criterion, detail: 'Pessoa jovem' } : criterion,
    )
    expect(settingsInputSchema.safeParse({ ...defaultSettings, criteria }).success).toBe(false)
    expect(settingsInputSchema.safeParse(defaultSettings).success).toBe(true)
  })
})

describe('judging a reading', () => {
  const record = recordOf([item('a', 'Superou'), item('b', 'Ensinou')], [])
  const output = (criteria: ReadingOutput['criteria'], summary = 'Entrega e ensina.'): ReadingOutput => ({
    summary,
    criteria,
  })

  it('stands with the minimum of criteria and two records, and cites them without their text', () => {
    const content = judge(
      output([met('delivery', ['e1', 'e9']), met('team', ['e2']), met('growth', ['e1'])]),
      record,
      defaultSettings,
    )
    expect(content?.criteria.map((criterion) => criterion.key)).toEqual(['delivery', 'team', 'growth'])
    expect(content?.criteria[0]?.evidence).toEqual([
      { source: 'review', name: 'a', at: '2026-06-30T12:00:00.000Z', to: '/reviews/cycles/a' },
    ])
  })

  it('does not stand on invented evidence, on one record or on a forbidden reason', () => {
    const stands = (criteria: ReadingOutput['criteria']) =>
      judge(output(criteria), record, defaultSettings) !== null
    expect(stands([met('delivery', ['e1']), met('team', ['e9']), met('growth', ['e2'])])).toBe(false)
    expect(stands([met('delivery', ['e1']), met('team', ['e1']), met('growth', ['e1'])])).toBe(false)
    expect(
      stands([met('delivery', ['e1']), met('team', ['e2']), met('growth', ['e2'], 'Mulher que cresce')]),
    ).toBe(false)
  })

  it('drops a summary that says something forbidden and keeps the reasons', () => {
    const content = judge(
      output(
        [met('delivery', ['e1']), met('team', ['e2']), met('growth', ['e1'])],
        'Jovem que entrega muito.',
      ),
      record,
      defaultSettings,
    )
    expect(content).toMatchObject({ summary: null, total: 4 })
  })
})

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

describe.skipIf(!testDatabaseUrl)('the standout signal on PostgreSQL', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let vault: FieldVault
  let standout: StandoutModule
  let app: ReturnType<typeof createApp>
  let now = new Date('2026-12-20T12:00:00.000Z')
  const cookies = new Map<string, string>()
  const gateway = createFakeGateway({
    standout_reading: {
      summary: 'Entrega acima do cargo e ensina quem chega.',
      criteria: [met('delivery', ['e1']), met('team', ['e3']), met('growth', ['e2'])],
    },
  })

  const call = async (who: string, path: string, method = 'GET', body?: unknown) =>
    app.request(`/api/standout${path}`, {
      method,
      headers: {
        cookie: cookies.get(who) ?? '',
        origin: config.baseUrl,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const save = (change: object) =>
    call(people.peopleTeam, '/settings', 'PUT', { ...defaultSettings, enabled: true, ...change })
  const viewOf = async (personId: string) =>
    (await (await call(people.peopleTeam, `/people/${personId}`)).json()) as {
      signal: { criteria: { evidence: { to: string }[] }[] } | null
    }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    const entries: [string, string, string | null][] = [
      [people.ceo, 'Celia', null],
      [people.manager, 'Marcos', people.ceo],
      [people.analyst, 'Ana', people.manager],
      [people.peer, 'Pedro', people.manager],
      [people.peopleTeam, 'Gabi', people.ceo],
      [people.payroll, 'Davi', people.ceo],
      [people.admin, 'Rita', people.ceo],
    ]
    for (const [id, name, leaderId] of entries)
      await core.upsertPerson({
        id,
        name,
        preferredName: null,
        workEmail: `${name.toLowerCase()}@example.com`,
        positionId: null,
        teamId: null,
        leaderId,
        status: 'active',
        startDate: '2024-02-01',
        endDate: null,
      })
    const sessions = new SessionStore(pool)
    for (const [id, role] of [
      [people.peopleTeam, 'people_team'],
      [people.payroll, 'payroll'],
      [people.admin, 'admin'],
    ])
      await pool.query('INSERT INTO person_roles (person_id, role) VALUES ($1, $2)', [id, role])
    for (const [id] of entries) cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    const pastReviews = createPastReviewsModule({ pool, core, vault })
    const source = (id: number, name: string) => ({ id, name, email: `${name.toLowerCase()}@example.com` })
    const review = (id: number) => ({
      id,
      cycleId: id,
      person: source(3, 'Ana'),
      released: true,
      result: {
        average: 4.6,
        zone: null,
        scaleMax: 5,
        criteria: [
          {
            name: 'Entrega',
            detail: null,
            average: 4.6,
            self: 3,
            leader: 5,
            comments: [{ text: 'Ana passa do combinado', author: source(2, 'Marcos') }],
          },
        ],
      },
    })
    await pastReviews.service.import(
      {
        source: 'teamguide',
        cycles: [
          { id: 1, name: 'Ciclo 2025', startsOn: '2025-01-01', endsOn: '2025-12-15' },
          { id: 2, name: 'Ciclo 2026', startsOn: '2026-01-01', endsOn: '2026-06-30' },
        ],
        reviews: [review(1), review(2)],
        feedbacks: [
          {
            id: 7,
            giver: source(4, 'Pedro'),
            receiver: source(3, 'Ana'),
            kind: 'positive',
            anonymous: false,
            hiddenFromReceiver: false,
            givenOn: '2026-05-10',
            text: 'Me ensinou a revisar',
          },
        ],
        surveys: [],
      },
      true,
    )
    standout = createStandoutModule({
      pool,
      core,
      vault,
      gateway,
      sources: [pastReviewSource(pastReviews.service)],
      daysWithoutConversation: async () => 41,
      now: () => now,
    })
    app = createApp({ config, core, sessions, standout })
  })

  afterAll(() => close?.())

  it('reads nobody until the people team starts it', async () => {
    expect(await standout.service.sweep()).toBe(0)
    expect(gateway.calls).toHaveLength(0)
    expect(await (await call(people.peopleTeam, '/settings')).json()).toMatchObject({
      enabled: false,
      minimum: 3,
      changedBy: null,
    })
    for (const who of [people.analyst, people.manager, people.payroll, people.admin])
      expect((await call(who, '/settings', 'PUT', { ...defaultSettings, enabled: true })).status).toBe(403)
    expect((await save({ minimum: 9 })).status).toBe(400)
    const young = defaultSettings.criteria.map((criterion) => ({ ...criterion, detail: 'Pessoa jovem' }))
    expect((await save({ criteria: young })).status).toBe(422)
    expect(await (await save({})).json()).toMatchObject({ enabled: true, changedBy: 'Gabi' })
  })

  it('reads only who has a record, without the name or who wrote', async () => {
    expect(await standout.service.sweep()).toBe(1)
    expect(gateway.calls).toHaveLength(1)
    const prompt = gateway.calls[0]?.prompt ?? ''
    expect(prompt).toContain('[pessoa] passa do combinado')
    expect(prompt).toContain('Me ensinou a revisar')
    expect(prompt).toContain('Written by colleague 1\nMe ensinou a revisar')
    expect(prompt).not.toMatch(/Ana|Marcos|Pedro/)
  })

  it('shows the signal only to the people team and records each refusal', async () => {
    for (const who of [people.analyst, people.manager, people.ceo, people.payroll, people.admin])
      expect((await call(who, `/people/${people.analyst}`)).status).toBe(403)
    expect((await call(people.peopleTeam, `/people/${people.peopleTeam}`)).status).toBe(403)
    const view = await viewOf(people.analyst)
    expect(view.signal?.criteria[0]?.evidence[0]?.to).toBe('/reviews/history/reviews/2')
    expect(view.signal).toMatchObject({ total: 4, unnoticed: { daysWithoutConversation: 41 } })
    const reads = (await new ReadAudit(pool).listForSubject({ kind: 'person', id: people.analyst })).filter(
      (row) => row.field === 'standout_signal',
    )
    expect(reads.filter((row) => !row.allowed)).toHaveLength(5)
    expect(reads.filter((row) => row.allowed).map((row) => row.viewerId)).toEqual([people.peopleTeam])
    const { rows } = await pool.query('SELECT content FROM standout_readings WHERE standing')
    expect(rows[0].content).toMatch(/^enx1\./)
  })

  it('waits for an answer, takes it and lets it be undone', async () => {
    const waiting = async () =>
      ((await (await call(people.peopleTeam, '/waiting')).json()) as { people: { name: string }[] }).people
    expect((await waiting()).map((person) => person.name)).toEqual(['Ana'])
    expect((await call(people.manager, '/waiting')).status).toBe(403)
    const answer = (value: string | null, who: string = people.peopleTeam) =>
      call(who, `/people/${people.analyst}/answer`, 'PUT', { answer: value })
    expect((await answer('makes_sense', people.manager)).status).toBe(403)
    expect(await (await answer('does_not_hold')).json()).toMatchObject({
      answer: { value: 'does_not_hold', by: 'Gabi' },
    })
    expect(await waiting()).toEqual([])
    expect(await (await answer(null)).json()).toMatchObject({ answer: null })
    expect(await waiting()).toHaveLength(1)
  })

  it('reads again only when the evidence or the criteria change', async () => {
    expect(await standout.service.sweep()).toBe(0)
    now = new Date('2027-01-25T12:00:00.000Z')
    expect(await standout.service.sweep()).toBe(0)
    expect(gateway.calls).toHaveLength(1)
    await save({ minimum: 4 })
    expect(await standout.service.sweep()).toBe(1)
    expect((await viewOf(people.analyst)).signal).toBeNull()
  })

  it('says there are too few records without asking the model', async () => {
    const calls = gateway.calls.length
    const { rows } = await pool.query('DELETE FROM past_reviews RETURNING *')
    await save({ minimum: 3 })
    expect(await standout.service.sweep()).toBe(0)
    expect(gateway.calls).toHaveLength(calls)
    expect(await viewOf(people.analyst)).toMatchObject({ tooFewRecords: true, signal: null })
    for (const row of rows)
      await pool.query(
        'INSERT INTO past_reviews SELECT * FROM json_populate_record(NULL::past_reviews, $1)',
        [JSON.stringify(row)],
      )
  })

  it('goes on after a failed reading and hides everything when it is off', async () => {
    await save({ minimum: 2 })
    gateway.answer('standout_reading', () => {
      throw new Error('model down')
    })
    expect(await standout.service.sweep()).toBe(0)
    expect(await standout.service.sweep()).toBe(0)
    expect(gateway.calls).toHaveLength(3)
    await save({ enabled: false, minimum: 2 })
    expect(await (await call(people.peopleTeam, '/waiting')).json()).toEqual({ people: [] })
  })

  it('forgets who left', async () => {
    await save({})
    const person = await core.getPerson(people.analyst)
    if (!person) throw new Error('missing person')
    await core.upsertPerson({ ...person, status: 'offboarded', endDate: '2027-01-20' })
    await standout.service.sweep()
    const { rows } = await pool.query('SELECT 1 FROM standout_readings WHERE person_id = $1', [person.id])
    expect(rows).toEqual([])
  })
})
