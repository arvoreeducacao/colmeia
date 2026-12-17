import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import type { ModelCall } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createFakeRequestBoard } from '../flows/board.js'
import { createHandoffActions } from '../flows/handoff.js'
import { createFlowsModule, type FlowsModule } from '../flows/index.js'
import type { Hire, HireMessage, RecruitingHires } from '../recruiting/hires.js'
import { createFakeCalendar } from '../recruiting/ports.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { type AdmissionModule, createAdmissionModule } from './index.js'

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

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: null,
  endDate: null,
})

const applicationId = '11111111-1111-4111-8111-111111111111'
const teamId = '22222222-2222-4222-8222-222222222222'
const positionId = '33333333-3333-4333-8333-333333333333'
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('image'),
])
const pdf = Buffer.from('%PDF-1.4 exam')

const hire: Hire = {
  applicationId,
  candidateName: 'Rafael Couto',
  email: 'rafael.pessoal@example.org',
  phone: '+55 21 99999-0000',
  openingId: '44444444-4444-4444-8444-444444444444',
  openingTitle: 'Analista de Dados',
  contract: 'clt',
  teamId,
  hiringManagerId: people.manager,
  requestedBy: people.manager,
  peoplePartnerId: null,
}

let clock = new Date('2027-01-11T12:00:00Z')
const sent: HireMessage[] = []
const fakeHires: RecruitingHires = {
  async hire(id) {
    return id === applicationId ? hire : undefined
  },
  async message(_id, message) {
    sent.push(message)
    return { channel: 'email' }
  },
}

const documentCheck = (call: ModelCall<unknown>) => {
  const expired = call.prompt.includes('Comprovante de endereço') && !call.prompt.includes('again')
  return {
    readable: true,
    isRequestedDocument: true,
    nameOnDocument: 'matches',
    expired,
    numbers: {
      cpf: call.prompt.includes('RG ou CNH') ? '529.982.247-25' : null,
      nationalId: call.prompt.includes('RG ou CNH') ? '12.345.678-9' : null,
      pis: null,
    },
  }
}

describe.skipIf(!testDatabaseUrl)('admission agent', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let gateway: FakeGateway
  let flows: FlowsModule
  const board = createFakeRequestBoard()
  const leaderDms: { userId: string; text: string }[] = []
  let admission: AdmissionModule
  let app: ReturnType<typeof createApp>
  let calendar: ReturnType<typeof createFakeCalendar>
  const cookies = new Map<string, string>()

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const type = response.headers.get('content-type') ?? ''
    return {
      status: response.status,
      body: type.includes('json') ? await response.json() : null,
      bytes: type.includes('json') ? null : Buffer.from(await response.arrayBuffer()),
    }
  }

  const upload = async (link: string, key: string, bytes: Buffer) => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array(bytes)], 'file.bin'))
    return app.request(`/public/admission/${link}/documents/${key}`, { method: 'POST', body: form })
  }

  const stepsOf = async (id: string) =>
    Object.fromEntries((await flows.engine.stepsOf(id)).map((step) => [step.key, step]))

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    core = new CoreStore(pool, await createTestVault(pool))
    const sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo))
    await core.upsertPerson(person(people.peopleTeam, 'Luana', people.ceo))
    await core.upsertPerson(person(people.payroll, 'Paula', people.ceo))
    await core.upsertTeam({ id: teamId, name: 'Dados', parentId: null, leadId: people.manager })
    await core.upsertPosition({
      id: positionId,
      title: 'Analista de Dados',
      level: null,
      track: 'individual',
    })
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.payroll, 'payroll')
    for (const id of [people.manager, people.peopleTeam, people.payroll]) {
      cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    }
    gateway = createFakeGateway({
      admission_document_check: documentCheck,
      admission_documents_feedback: { keys: ['address_proof', 'unknown'] },
    })
    flows = createFlowsModule({ pool, core, gateway, now: () => clock, timeZone: 'America/Sao_Paulo' })
    calendar = createFakeCalendar({
      [people.peopleTeam]: [{ start: '2027-02-01T12:00:00.000Z', end: '2027-02-01T13:00:00.000Z' }],
    })
    admission = createAdmissionModule({
      engine: flows.engine,
      core,
      hires: fakeHires,
      calendar,
      gateway,
      actions: new AgentActionLog(pool),
      linkSecret: config.sessionSecret as string,
      baseUrl: config.baseUrl,
      emailDomain: 'example.com',
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    admission.listen(core.events)
    flows.engine.addActions(
      'admission',
      createHandoffActions(
        {
          core,
          steps: (requestId) => flows.engine.stepsOf(requestId),
          roles: { holders: async () => [] },
          board,
          itBoard: 'it',
          direct: {
            userByEmail: async (email) => `U-${email}`,
            direct: async (userId, message) => {
              leaderDms.push({ userId, text: message.text })
              return { channel: `D-${userId}`, ts: `${leaderDms.length}.0` }
            },
          },
          timeZone: 'America/Sao_Paulo',
        },
        'admission',
      ),
    )
    app = createApp({ config, core, sessions, flows, admission })
    expect(await flows.engine.seedStarters()).toBe(2)
    gateway.answer('flow_plan', (planCall: ModelCall<unknown>) => ({
      templateId: /Template (\S+) "CLT"/.exec(planCall.prompt)?.[1] ?? '',
      templateReason: 'O contrato é CLT.',
      summary: 'Admissão CLT do Rafael.',
      skip: [],
      missing: [],
    }))
  })

  afterAll(async () => {
    await close()
  })

  it('runs an admission from the hire to the first day', async () => {
    const started = await admission.service.startFromHire(applicationId, people.peopleTeam)
    expect(started).toMatchObject({ status: 'running', title: 'Admissão · Rafael Couto' })
    const id = started?.id as string
    expect(await admission.service.startFromHire(applicationId, people.peopleTeam)).toMatchObject({ id })

    const proposed = await call(people.peopleTeam, 'GET', `/api/admission/${id}/record`)
    expect(proposed.body).toMatchObject({
      status: 'awaiting_approval',
      editable: true,
      record: {
        name: 'Rafael Couto',
        teamId,
        leaderId: people.manager,
        positionId,
        workEmail: 'rafael.couto@example.com',
        startDate: null,
      },
      missing: ['a data de início'],
    })
    expect((await call(people.manager, 'GET', `/api/admission/${id}/record`)).status).toBe(403)
    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/record/approve`)).status,
    ).toBe(400)
    expect(
      (await call(people.peopleTeam, 'PUT', `/api/admission/${id}/record`, { positionId: teamId })).status,
    ).toBe(422)
    const edited = await call(people.peopleTeam, 'PUT', `/api/admission/${id}/record`, {
      startDate: '2027-02-01',
      preferredName: 'Rafa',
    })
    expect(edited.body).toMatchObject({
      missing: [],
      record: { startDate: '2027-02-01', preferredName: 'Rafa' },
    })

    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/record/approve`)).status,
    ).toBe(200)
    const request = await flows.engine.requestOf(id)
    expect(request).toMatchObject({ anchorDate: '2027-02-01' })
    const personId = request?.personId as string
    expect(await core.getPerson(personId)).toMatchObject({
      name: 'Rafael Couto',
      preferredName: 'Rafa',
      workEmail: 'rafael.couto@example.com',
      positionId,
      teamId,
      leaderId: people.manager,
      status: 'candidate_hired',
      startDate: '2027-02-01',
    })
    const asPeopleTeam = { personId: people.peopleTeam, roles: ['employee', 'people_team'] as const }
    expect(await core.readField(asPeopleTeam, personId, 'personal_email', 'test')).toBe(
      'rafael.pessoal@example.org',
    )

    let steps = await stepsOf(id)
    expect(steps.contract?.status).toBe('waiting')
    expect(steps.first_week).toMatchObject({ status: 'awaiting_approval', approval: 'people_team' })
    expect(steps.first_week?.note).toContain('Reuniões prontas para marcar depois da aprovação de Gente')
    expect(steps.first_week?.note).toContain('- segunda-feira, 1 de fevereiro, 10:00: Boas-vindas com Gente')
    expect(calendar.events).toEqual([])
    expect(steps.documents?.status).toBe('pending')
    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/first_week/approve`)).status,
    ).toBe(200)
    steps = await stepsOf(id)
    expect(steps.first_week).toMatchObject({ status: 'done' })
    expect(steps.first_week?.note).toContain('8 reuniões marcadas')
    expect(steps.first_week?.note).toContain(
      'Boas-vindas com Gente passou para 10:00 porque Luana tinha outra reunião',
    )
    expect(calendar.events.map((event) => [event.title, event.startsAt, event.organizerPersonId])).toEqual([
      ['Boas-vindas com Gente · Rafa', '2027-02-01T13:00:00.000Z', people.peopleTeam],
      ['DP e benefícios · Rafa', '2027-02-01T14:00:00.000Z', people.peopleTeam],
      ['Café com a liderança · Rafa', '2027-02-01T14:00:00.000Z', people.manager],
      ['Onboarding com o CEO · Rafa', '2027-02-02T13:00:00.000Z', people.ceo],
      ['Vídeos de onboarding · Rafa', '2027-02-02T17:00:00.000Z', people.peopleTeam],
      ['Treinamento antiassédio · Rafa', '2027-02-03T13:00:00.000Z', people.peopleTeam],
      ['Letramento racial · Rafa', '2027-02-04T13:00:00.000Z', people.peopleTeam],
      ['Como foi a primeira semana · Rafa', '2027-02-05T19:00:00.000Z', people.manager],
    ])
    expect(calendar.events[0]?.guestEmails).toEqual(['rafael.pessoal@example.org'])
    expect(steps.documents).toMatchObject({ status: 'waiting' })
    expect(steps.welcome?.status).toBe('pending')

    const first = sent.at(-1)
    expect(first?.subject).toBe('Documentos da sua admissão')
    expect(first?.body).toContain('Oi, Rafa!')
    expect(first?.body).toContain('- Número do PIS (se tiver)')
    const link = /\/public\/admission\/(\S+)/.exec(first?.body ?? '')?.[1] as string
    const page = await app.request(`/public/admission/${link}`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('0 de 7 recebidos')
    expect((await app.request(`/public/admission/${link.slice(0, -1)}x`)).status).toBe(404)

    const refusedFile = await upload(link, 'id_document', Buffer.from('not a document'))
    expect(refusedFile.headers.get('location')).toContain('error=file')
    const idSent = await upload(link, 'id_document', png)
    expect(idSent.status).toBe(303)
    expect(idSent.headers.get('location')).toContain('sent=id_document')
    expect(await core.readField(asPeopleTeam, personId, 'cpf', 'test')).toBe('52998224725')
    expect(await core.readField(asPeopleTeam, personId, 'national_id', 'test')).toBe('123456789')
    const expired = await upload(link, 'address_proof', pdf)
    expect(expired.headers.get('location')).toContain('refused=1')
    expect(await core.readField(asPeopleTeam, personId, 'document:address_proof', 'test')).toBeNull()
    const checkCalls = gateway.calls.filter((c) => c.feature === 'admission_document_check')
    expect(checkCalls.at(-1)?.files?.[0]?.mediaType).toBe('application/pdf')
    const { rows: logged } = await pool.query<{ input: unknown; output: unknown }>(
      `SELECT input, output FROM agent_actions WHERE action = 'check_document' ORDER BY occurred_at`,
    )
    expect(JSON.stringify(logged)).not.toMatch(/52998224725|base64/)

    gateway.answer('admission_document_check', (c: ModelCall<unknown>) =>
      documentCheck({ ...c, prompt: `${c.prompt} again` }),
    )
    for (const key of ['address_proof', 'work_card', 'bank_account']) await upload(link, key, png)
    expect((await stepsOf(id)).documents?.status).toBe('waiting')
    await upload(link, 'medical_exam', pdf)
    steps = await stepsOf(id)
    expect(steps.documents).toMatchObject({ status: 'awaiting_approval' })
    expect(steps.documents?.note).toBe('Documentos, 5 de 7')
    expect((await upload(link, 'pis', png)).headers.get('location')).toContain('error=locked')

    const listed = await call(people.peopleTeam, 'GET', `/api/admission/${id}/documents`)
    expect(
      (listed.body.documents as { key: string; status: string }[]).map((d) => [d.key, d.status]),
    ).toEqual([
      ['id_document', 'received'],
      ['cpf', 'requested'],
      ['address_proof', 'received'],
      ['work_card', 'received'],
      ['pis', 'requested'],
      ['bank_account', 'received'],
      ['medical_exam', 'received'],
    ])
    const file = await call(people.peopleTeam, 'GET', `/api/admission/${id}/documents/id_document`)
    expect(file.status).toBe(200)
    expect(file.bytes?.equals(png)).toBe(true)
    expect((await call(people.peopleTeam, 'GET', `/api/admission/${id}/documents/medical_exam`)).status).toBe(
      403,
    )
    const audit = await new ReadAudit(pool).listForSubject({ kind: 'person', id: personId })
    expect(audit.find((row) => row.field === 'health_document:medical_exam')).toMatchObject({
      viewerId: people.peopleTeam,
      allowed: false,
    })
    expect(audit.find((row) => row.purpose === 'admission_documents' && row.allowed)).toMatchObject({
      field: 'document:id_document',
    })

    const rejected = await call(
      people.peopleTeam,
      'POST',
      `/api/flows/requests/${id}/steps/documents/reject`,
      {
        reason: 'O comprovante de endereço está no nome de outra pessoa.',
      },
    )
    expect(rejected.status).toBe(200)
    expect(sent.at(-1)?.body).toContain('Mande de novo: Comprovante de endereço dos últimos 3 meses.')
    expect((await stepsOf(id)).documents?.status).toBe('waiting')
    await upload(link, 'address_proof', png)
    expect((await stepsOf(id)).documents?.status).toBe('awaiting_approval')
    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/documents/approve`)).status,
    ).toBe(200)

    steps = await stepsOf(id)
    expect(steps.welcome?.status).toBe('awaiting_approval')
    expect(steps.welcome?.note).toContain('Boas-vindas pronta para Gente aprovar')
    expect(steps.welcome?.note).toContain('- segunda-feira, 1 de fevereiro, 10:00: Boas-vindas com Gente')
    expect(sent.at(-1)?.subject).not.toBe('Seu primeiro dia')
    expect(steps.access?.status).toBe('pending')
    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/welcome/approve`)).status,
    ).toBe(200)
    steps = await stepsOf(id)
    expect(steps.welcome?.status).toBe('done')
    expect(steps.welcome?.note).toBe('Boas-vindas mandada por e-mail.')
    const welcome = sent.at(-1)
    expect(welcome?.subject).toBe('Seu primeiro dia')
    expect(welcome?.body).toContain('segunda-feira, 1 de fevereiro')
    expect(welcome?.body).toContain('- segunda-feira, 1 de fevereiro, 10:00: Boas-vindas com Gente')
    expect(steps.access).toMatchObject({
      status: 'waiting',
      note: 'Pedidos abertos em Acessos para o pacote do cargo.',
    })

    await core.appendEvent({
      personId,
      type: 'access_granted',
      occurredAt: clock.toISOString(),
      source: 'access',
      tier: 'general',
      summary: 'Acesso ao Slack liberado',
      ref: null,
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect((await stepsOf(id)).access?.note).toBe('1 acesso liberado até agora.')

    await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/contract/complete`, { note: null })
    steps = await stepsOf(id)
    for (const key of [
      'accounts',
      'equipment',
      'signature',
      'leader_brief',
      'medical_exam',
      'health_plan',
      'accountant',
    ]) {
      expect(steps[key]?.status).toBe('awaiting_approval')
    }
    expect(steps.medical_exam?.note).toBe(
      'O ASO chegou pelo link de documentos. O DP confere o resultado e aprova.',
    )
    expect(steps.medical_exam?.approval).toBe('payroll')
    const accountantDraft = JSON.stringify(steps.accountant?.output)
    expect(accountantDraft).toContain('Documentos na Colmeia: RG ou CNH, Comprovante de endereço')
    expect(accountantDraft).not.toContain('Exame admissional')
    expect(accountantDraft).toContain('Dados a confirmar com DP.')
    expect(welcome?.body).toContain('Se quiser incluir dependentes no plano de saúde')
    const asPayroll = { personId: people.payroll, roles: ['employee', 'payroll'] as const }
    for (const key of ['medical_exam', 'health_plan', 'accountant']) {
      await flows.engine.approveStep(asPayroll, id, key)
    }
    expect((await stepsOf(id)).medical_exam?.status).toBe('done')
    expect((await stepsOf(id)).health_plan).toMatchObject({
      status: 'waiting',
      note: 'Aprovado. Lembro em 6/2.',
    })
    expect(board.cards).toHaveLength(0)
    expect(leaderDms).toHaveLength(0)
    expect(steps.signature?.output).toEqual({
      signature: 'Rafa\nAnalista de Dados\nTime Dados\nrafael.couto@example.com',
    })
    expect(welcome?.body).toContain('Responda esta mensagem com uma foto sua')
    for (const key of ['accounts', 'equipment', 'signature', 'leader_brief']) {
      await flows.engine.approveStep(asPeopleTeam, id, key)
    }
    steps = await stepsOf(id)
    expect(board.cards.map((card) => [card.board, card.title])).toEqual([
      ['it', 'Contas para Rafael Couto, início em 1/2'],
      ['it', 'Equipamento para Rafael Couto, início em 1/2'],
    ])
    expect(board.cards[0]?.description).toContain(
      'Criar: e-mail da Árvore, grupos de e-mail, Slack, app da Árvore e alias da Super.',
    )
    expect(steps.accounts).toMatchObject({ status: 'waiting', approval: null })
    expect(steps.accounts?.note).toBe('Mandado para o TI, no quadro de pedidos. Lembro em 30/1.')
    expect(steps.signature?.status).toBe('done')
    expect(leaderDms.map((dm) => dm.userId)).toEqual(['U-marcos@example.com'])
    expect(leaderDms[0]?.text).toContain('Primeira semana:')
    expect(leaderDms[0]?.text).toContain(
      'Para preparar: mesa, acessos do time e a primeira tarefa da pessoa.',
    )

    clock = new Date('2027-01-31T12:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).access).toMatchObject({ status: 'done', note: '1 acesso liberado.' })
    expect((await stepsOf(id)).first_day?.status).toBe('pending')

    expect((await stepsOf(id)).accounts?.status).toBe('done')
    expect(board.cards[0]?.notes).toEqual([
      'Lembrete: Rafael Couto começa em 1/2. As contas já estão prontas?',
    ])

    clock = new Date('2027-02-01T11:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).kit?.status).toBe('awaiting_approval')
    await flows.engine.approveStep(asPeopleTeam, id, 'kit')
    expect((await stepsOf(id)).kit?.status).toBe('waiting')
    clock = new Date('2027-02-06T13:00:00Z')
    await flows.engine.tick()
    expect(await flows.engine.requestOf(id)).toMatchObject({ status: 'done' })
    expect(await core.getPerson(personId)).toMatchObject({ status: 'onboarding' })
    const events = await core.listEvents({ personId, roles: [] }, personId)
    expect(events.filter((event) => event.type === 'admission_completed')).toHaveLength(1)
    expect((await app.request(`/public/admission/${link}`)).status).toBe(410)
  })
})
