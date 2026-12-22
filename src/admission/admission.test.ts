import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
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
import { cpfScript, cpfScriptHash } from './page.js'
import type { DirectHire } from './service.js'
import type { Envelope, EnvelopeState, NewEnvelope, Signatree } from './signatree.js'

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
const envelopes: { input: NewEnvelope; keys: string[]; state: EnvelopeState }[] = []
const envelopeOf = (id: string): Envelope => {
  const envelope = envelopes[Number(id)]
  if (!envelope) throw new Error(`unknown envelope ${id}`)
  return {
    id,
    state: envelope.state,
    completedAt: envelope.state === 'completed' ? '2027-01-20T15:00:00Z' : null,
  }
}
const fakeSignatree: Signatree = {
  async create(input, key) {
    envelopes.push({ input, keys: [key], state: 'draft' })
    return envelopeOf(String(envelopes.length - 1))
  },
  async send(id, key) {
    const envelope = envelopes[Number(id)]
    if (!envelope) throw new Error(`unknown envelope ${id}`)
    envelope.keys.push(key)
    envelope.state = 'sent'
    return envelopeOf(id)
  },
  async get(id) {
    return envelopeOf(id)
  },
  panelUrl: (id) => `https://sign.example.com/documentos/${id}`,
}
const directApplicationId = '55555555-5555-4555-8555-555555555555'
const directHires: DirectHire[] = []
const sent: HireMessage[] = []
const fakeHires: RecruitingHires = {
  async hire(id) {
    if (id === directApplicationId) {
      const last = directHires.at(-1)
      return last
        ? {
            ...hire,
            applicationId: directApplicationId,
            candidateName: last.name,
            email: last.email,
            phone: last.phone,
            openingTitle: last.title,
            contract: last.contract,
            positionId: last.positionId,
            startDate: last.startDate,
            teamId: last.teamId,
            hiringManagerId: last.hiringManagerId,
            requestedBy: last.requestedBy,
          }
        : undefined
    }
    return id === applicationId ? hire : undefined
  },
  async message(_id, message) {
    sent.push(message)
    return { channel: 'email' }
  },
  receive: async () => true,
  conversation: async () => [],
  heldBy: async () => null,
  reply: async () => undefined,
  handTo: async () => undefined,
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
    address:
      call.prompt.includes('Comprovante de endereço') && call.prompt.includes('again')
        ? { street: 'Rua das Flores, 10, Centro', zipCode: '20000000', city: 'Rio de Janeiro', state: 'RJ' }
        : null,
    company: null,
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
  const journeyDms: { userId: string; text: string }[] = []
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
      directHire: async (input) => {
        directHires.push(input)
        return { applicationId: directApplicationId }
      },
      engine: flows.engine,
      core,
      hires: fakeHires,
      calendar,
      gateway,
      actions: new AgentActionLog(pool),
      linkSecret: config.sessionSecret as string,
      baseUrl: config.baseUrl,
      emailDomain: 'example.com',
      documentsWhatsApp: true,
      signatree: {
        client: fakeSignatree,
        templates: { clt: 'template-clt', pj: 'template-pj' },
        areaId: 'area-people',
        companySigners: { Leitura: 'ana@example.com', Escrita: 'marcos@example.com' },
        witnesses: ['luana@example.com', 'paula@example.com'],
      },
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    admission.listen(core.events)
    admission.journey.connectSlack({
      userByEmail: async (email) => `U-${email}`,
      direct: async (userId, message) => {
        journeyDms.push({ userId, text: message.text })
        return { channel: `D-${userId}`, ts: `${journeyDms.length}.0` }
      },
    })
    flows.engine.addActions(
      'admission',
      createHandoffActions(
        {
          core,
          steps: (requestId) => flows.engine.stepsOf(requestId),
          roles: sessions,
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
      record: { startDate: '2027-02-01', preferredName: 'Rafa', workEmail: 'rafa.couto@example.com' },
    })

    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/record/approve`)).status,
    ).toBe(200)
    const request = await flows.engine.requestOf(id)
    expect(request).toMatchObject({ anchorDate: '2027-02-01' })
    const personId = request?.personId as string
    expect(await admission.journey.onJourney(personId)).toBe(false)
    expect(await core.getPerson(personId)).toMatchObject({
      name: 'Rafael Couto',
      preferredName: 'Rafa',
      workEmail: 'rafa.couto@example.com',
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
    expect(steps.contract).toMatchObject({ status: 'waiting', approval: 'people_team', output: null })
    expect(steps.contract?.note).toContain('O contrato sai quando a Colmeia tiver o CPF, o endereço com CEP')
    expect(envelopes).toHaveLength(0)
    expect(steps.proposal_email).toMatchObject({
      status: 'awaiting_approval',
      approval: 'payroll',
      output: { needsText: true, sentAt: null },
    })
    const proposalDraft = (steps.proposal_email?.output as { draft?: string } | undefined)?.draft ?? ''
    expect(proposalDraft).toContain('Contratação: CLT')
    expect(proposalDraft).toContain('Salário: {remuneracao}')
    expect(proposalDraft).toContain('Início: 01/02/2027')
    await core.writeField(personId, 'salary', '7500')
    const beforeProposal = sent.length
    const completed = proposalDraft
      .replace('[cole aqui o link dos benefícios CLT]', 'https://benefits.example.com/clt')
      .replace('[cole aqui o link do formulário de boas-vindas]', 'https://forms.example.com/welcome')
    await expect(
      admission.journey.approve({ personId: people.manager, roles: ['employee'] }, id, 'proposal_email', {
        text: completed,
      }),
    ).rejects.toThrow('only the people team approves the journey')
    expect(steps.documents?.status).toBe('waiting')
    await admission.journey.approve(
      { personId: people.payroll, roles: ['employee', 'payroll'] },
      id,
      'proposal_email',
      { text: completed },
    )
    expect(sent.slice(beforeProposal).map((message) => message.subject)).toEqual(['A sua proposta'])
    expect(sent.at(-1)?.body).toContain('Salário: R$ 7.500,00')
    steps = await stepsOf(id)
    expect(steps.proposal_email?.status).toBe('done')
    expect(JSON.stringify(steps.proposal_email?.output)).not.toContain('7.500')
    expect(JSON.stringify(steps.proposal_email?.output)).toContain('{remuneracao}')
    expect(steps.first_week).toMatchObject({ status: 'awaiting_approval', approval: 'people_team' })
    expect(steps.first_week?.note).toContain('Reuniões prontas para marcar depois da aprovação de Gente')
    expect(steps.first_week?.note).toContain('- segunda-feira, 1 de fevereiro, 10:00: Boas-vindas com Gente')
    expect(calendar.events).toEqual([])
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

    const first = sent.find((message) => message.subject === 'Documentos da sua admissão')
    expect(first?.subject).toBe('Documentos da sua admissão')
    expect(first?.body).toContain('Oi, Rafa!')
    expect(first?.body).toContain('- Número do PIS (se tiver)')
    expect(first?.body).toContain('- Número do CPF')
    expect(first?.body).toContain('- CPF (só se o RG ou a CNH não mostram o número)')
    const link = /\/public\/admission\/(\S+)/.exec(first?.body ?? '')?.[1] as string
    expect(first?.whatsapp).toMatchObject({ template: null })
    expect(first?.whatsapp?.text).toContain(`/public/admission/${link}`)
    const page = await app.request(`/public/admission/${link}`)
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(page.headers.get('content-security-policy')).toContain(`script-src '${cpfScriptHash}'`)
    expect(html).toContain(`<script>${cpfScript}</script>`)
    expect(html).toContain('0 de 8 enviados')
    expect(html).toContain('Número do CPF')
    expect(html).toContain('Se o RG ou a CNH mostram o número do CPF, não precisa.')
    const typeCpf = (value: string) => {
      const form = new FormData()
      form.set('cpf', value)
      return app.request(`/public/admission/${link}/cpf`, { method: 'POST', body: form })
    }
    expect((await typeCpf('111.111.111-11')).headers.get('location')).toContain('error=cpf')
    expect((await typeCpf('529.982.247-25')).headers.get('location')).toContain('sent=cpf_number')
    expect(await core.readField(asPeopleTeam, personId, 'cpf', 'test')).toBe('52998224725')
    const typed = await app.request(`/public/admission/${link}`)
    const typedHtml = await typed.text()
    expect(typedHtml).toContain('1 de 8 enviados')
    expect(typedHtml).toContain('•••.•••.•••-25 · enviado')
    expect(typedHtml).not.toContain('name="cpf"')
    expect(typedHtml).not.toContain('52998224725')
    const tampered = `${link.slice(0, -1)}${link.endsWith('x') ? 'y' : 'x'}`
    expect((await app.request(`/public/admission/${tampered}`)).status).toBe(404)

    const refusedFile = await upload(link, 'id_document', Buffer.from('not a document'))
    expect(refusedFile.headers.get('location')).toContain('error=file')
    const idSent = await upload(link, 'id_document', png)
    expect(idSent.status).toBe(303)
    expect(idSent.headers.get('location')).toContain('sent=id_document')
    expect(await (await app.request(`/public/admission/${link}`)).text()).toContain(
      'Não precisa: o número já está no RG ou na CNH.',
    )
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
    expect(await core.readField(asPeopleTeam, personId, 'address', 'test')).toBe(
      'Rua das Flores, 10, Centro, Rio de Janeiro/RJ, CEP 20000-000',
    )
    const drafted = await stepsOf(id)
    expect(drafted.contract).toMatchObject({
      status: 'awaiting_approval',
      output: { manual: false, templateId: 'template-clt', envelopeId: '0' },
    })
    expect(drafted.contract?.note).toContain('Contrato CLT pronto no Signatree: Analista de Dados')
    expect(drafted.contract?.note).toContain('depois Ana pela Árvore')
    expect(drafted.contract?.note).toContain('https://sign.example.com/documentos/0')
    expect(JSON.stringify(drafted.contract)).not.toMatch(/52998224725|7500|Rua das Flores/)
    expect(envelopes).toHaveLength(1)
    expect(envelopes[0]?.state).toBe('draft')
    await upload(link, 'medical_exam', pdf)
    steps = await stepsOf(id)
    expect(steps.documents).toMatchObject({ status: 'awaiting_approval' })
    expect(steps.documents?.note).toBe('5 de 7 documentos.')
    expect((await upload(link, 'pis', png)).headers.get('location')).toContain('error=locked')
    expect((await typeCpf('529.982.247-25')).headers.get('location')).toContain('error=locked')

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
    expect(steps.first_day_email?.status).toBe('pending')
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
    await vi.waitFor(
      async () => expect((await stepsOf(id)).access?.note).toBe('1 acesso liberado até agora.'),
      {
        timeout: 5000,
        interval: 20,
      },
    )

    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/contract/approve`)).status,
    ).toBe(200)
    expect(envelopes).toHaveLength(1)
    expect(envelopes[0]?.keys[0]).toMatch(new RegExp(`^admission:${id}:draft:[0-9a-f]{24}$`))
    expect(envelopes[0]?.keys[1]).toBe(`admission:${id}:send`)
    expect(envelopes[0]?.input).toMatchObject({
      templateId: 'template-clt',
      areaId: 'area-people',
      recipients: [
        {
          name: 'Rafael Couto',
          email: 'rafael.pessoal@example.org',
          templateRole: 'employee',
          routingOrder: 1,
        },
        { name: 'Ana', email: 'ana@example.com', templateRole: 'company', routingOrder: 2 },
      ],
      variables: {
        employee_name: 'Rafael Couto',
        employee_cpf: '52998224725',
        employee_address: 'Rua das Flores, 10, Centro, Rio de Janeiro/RJ',
        employee_zip_code: '20000-000',
        position: 'Analista de Dados',
        salary: 750000,
        salary_in_words: 'sete mil e quinhentos reais',
        start_date: '2027-02-01',
        end_date: '2027-03-17',
        equipment: 'a definir pelo DP',
      },
    })
    steps = await stepsOf(id)
    expect(steps.contract).toMatchObject({ status: 'waiting', output: { envelopeId: '0' } })
    expect(JSON.stringify(steps.contract)).not.toContain('7500')
    const contractAudit = await new ReadAudit(pool).listForSubject({ kind: 'person', id: personId })
    expect(contractAudit.some((entry) => entry.purpose === 'admission_contract')).toBe(true)
    await flows.engine.tick()
    expect((await stepsOf(id)).contract?.status).toBe('waiting')
    if (envelopes[0]) envelopes[0].state = 'completed'
    await flows.engine.wake(id, 'contract')
    steps = await stepsOf(id)
    expect(steps.contract?.status).toBe('done')
    expect(steps.contract?.note).toContain('Contrato assinado no Signatree')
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
    const asPayroll = { personId: people.payroll, roles: ['employee', 'payroll'] as const }
    const inList = async () =>
      (await flows.engine.list(asPayroll, { kind: 'admission' })).find((request) => request.id === id)
    expect((await inList())?.waitingOn).toEqual(expect.arrayContaining(['people_team', 'payroll']))
    const single = await flows.engine.view(asPayroll, id)
    const open = (await flows.engine.openWithSteps(asPayroll)).find((request) => request.id === id)
    expect(open?.steps).toEqual(single.steps)
    expect(open?.canDecidePlan).toBe(single.canDecidePlan)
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
      signature: 'Rafa\nAnalista de Dados\nTime Dados\nrafa.couto@example.com',
    })
    for (const key of ['accounts', 'equipment', 'signature', 'leader_brief']) {
      await flows.engine.approveStep(asPeopleTeam, id, key)
    }
    steps = await stepsOf(id)
    expect(board.cards).toHaveLength(0)
    expect(steps.accounts).toMatchObject({ status: 'done', note: 'Aprovado.' })
    expect(steps.equipment).toMatchObject({ status: 'waiting', approval: null })
    expect(steps.signature?.status).toBe('done')
    expect(leaderDms.map((dm) => dm.userId)).toEqual(['U-paula@example.com', 'U-marcos@example.com'])
    expect(leaderDms[0]?.text).toContain('Rafael Couto')
    expect(leaderDms[1]?.text).toContain('Primeira semana:')
    expect(leaderDms[1]?.text).toContain(
      'Para preparar: mesa, acessos do time e a primeira tarefa da pessoa.',
    )

    clock = new Date('2027-01-25T12:00:00Z')
    await flows.engine.tick()
    const firstDay = (await stepsOf(id)).first_day_email
    expect(firstDay).toMatchObject({ status: 'awaiting_approval', dueDate: '2027-01-29' })
    const firstDayDraft = (firstDay?.output as { draft?: string } | undefined)?.draft ?? ''
    expect(firstDayDraft).toContain('O seu primeiro dia é segunda-feira, 1 de fevereiro')
    expect(firstDayDraft).toContain(
      '10h: Boas-vindas com Gente\n11h: DP e benefícios\n11h: Café com a liderança',
    )
    expect(firstDayDraft).not.toContain('Onboarding com o CEO')
    expect(firstDayDraft).toContain('dependentes no plano de saúde')
    const beforeEmails = sent.length
    await admission.journey.approve(asPeopleTeam, id, 'first_day_email', { text: null })
    expect(sent).toHaveLength(beforeEmails)
    expect((await stepsOf(id)).first_day_email).toMatchObject({
      status: 'waiting',
      note: 'Aprovado. Sai em sexta-feira, 29 de janeiro, às 9h.',
      wakeAt: '2027-01-29T12:00:00.000Z',
    })
    await admission.journey.approve(asPeopleTeam, id, 'first_day_email', {
      text: `${firstDayDraft}\n\nTime de Gente`,
    })
    clock = new Date('2027-01-28T12:00:00Z')
    await flows.engine.tick()
    await flows.engine.wake(id, 'first_day_email')
    expect(sent).toHaveLength(beforeEmails)
    const coffee = calendar.events.find((event) => event.title.startsWith('Café com a liderança'))
    calendar.move(coffee?.eventId as string, '2027-02-01T18:30:00.000Z', '2027-02-01T19:00:00.000Z')
    clock = new Date('2027-01-29T12:00:00Z')
    await flows.engine.tick()
    expect(sent.slice(beforeEmails).map((message) => message.subject)).toEqual([
      'Como será o seu primeiro dia',
    ])
    expect(sent.at(-1)?.body).toContain('11h: DP e benefícios\n15h30: Café com a liderança')
    expect(sent.at(-1)?.body).toContain('Time de Gente')
    expect((await stepsOf(id)).first_day_email?.status).toBe('done')
    await flows.engine.tick()
    expect(sent).toHaveLength(beforeEmails + 1)
    await expect(
      admission.journey.approve(asPeopleTeam, id, 'first_day_email', { text: 'Oi de novo' }),
    ).rejects.toThrow('the step is not waiting')

    clock = new Date('2027-01-31T12:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).access).toMatchObject({ status: 'done', note: '1 acesso liberado.' })
    expect((await stepsOf(id)).first_day?.status).toBe('pending')

    expect((await stepsOf(id)).accounts?.status).toBe('done')
    expect(board.cards).toHaveLength(0)

    clock = new Date('2027-02-01T11:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).kit?.status).toBe('awaiting_approval')
    await flows.engine.approveStep(asPeopleTeam, id, 'kit')
    expect((await stepsOf(id)).kit?.status).toBe('done')
    expect((await stepsOf(id)).journey_day_one).toMatchObject({ status: 'awaiting_approval' })
    expect(await admission.journey.onJourney(personId)).toBe(true)
    expect(await admission.journey.onJourney(people.manager)).toBe(false)
    expect(journeyDms).toHaveLength(0)
    await flows.engine.approveStep(asPeopleTeam, id, 'journey_day_one')
    expect(journeyDms.map((dm) => dm.userId)).toEqual(['U-rafa.couto@example.com'])
    expect(journeyDms[0]?.text).toContain('Bom dia, Rafa! Hoje você chega na Árvore.')
    expect(journeyDms[0]?.text).toContain('o café com Marcos')
    expect(await core.getPerson(personId)).toMatchObject({ status: 'onboarding' })
    const events = await core.listEvents({ personId, roles: [] }, personId)
    expect(events.filter((event) => event.type === 'admission_completed')).toHaveLength(1)
    expect((await app.request(`/public/admission/${link}`)).status).toBe(410)

    clock = new Date('2027-02-02T11:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).journey_videos).toMatchObject({
      status: 'awaiting_approval',
      output: { needsText: true, sentAt: null },
    })
    await expect(flows.engine.approveStep(asPeopleTeam, id, 'journey_videos')).rejects.toThrow(
      'the message still has a part to complete',
    )
    await expect(
      admission.journey.approve({ personId: people.manager, roles: ['employee'] }, id, 'journey_videos', {
        text: 'Oi, Rafa! Os vídeos: https://videos.example.com/onboarding',
      }),
    ).rejects.toThrow('only the people team approves the journey')
    const beforeVideos = journeyDms.length
    await admission.journey.approve(asPeopleTeam, id, 'journey_videos', {
      text: 'Oi, Rafa! Os vídeos: https://videos.example.com/onboarding',
    })
    expect(journeyDms.slice(beforeVideos)).toEqual([
      {
        userId: 'U-rafa.couto@example.com',
        text: 'Oi, Rafa! Os vídeos: https://videos.example.com/onboarding',
      },
    ])
    expect((await stepsOf(id)).journey_videos?.status).toBe('done')

    clock = new Date('2027-02-05T11:00:00Z')
    await flows.engine.tick()
    expect((await stepsOf(id)).journey_racial_literacy?.status).toBe('awaiting_approval')
    expect((await stepsOf(id)).journey_week_checkin?.status).toBe('awaiting_approval')
    await admission.journey.approve(asPeopleTeam, id, 'journey_week_checkin', {
      text: 'Oi, Rafa! Como foi a primeira semana? Responde aqui:',
    })
    expect((await stepsOf(id)).journey_week_checkin).toMatchObject({ status: 'waiting', approval: null })
    expect(journeyDms.at(-1)?.text).toContain('Como foi a primeira semana? Responde aqui:')
    expect(journeyDms.at(-1)?.text).toContain('https://people.example.com/me/journey')

    const viewer = { personId, roles: [] }
    const mine = await admission.journey.mine(viewer)
    expect(mine.checkins).toEqual([
      { requestId: id, key: 'journey_week_checkin', name: 'Check-in da primeira semana' },
    ])
    expect(mine.messages.map((message) => message.name)).toEqual([
      'Boas-vindas no dia da chegada',
      'Vídeos de onboarding',
    ])
    await expect(
      admission.journey.answer(
        { personId: people.manager, roles: [] },
        id,
        'journey_week_checkin',
        {
          values: { feeling: 2, clarity: 4, welcome: 4 },
          text: null,
        },
        clock,
      ),
    ).rejects.toThrow('not your check-in')
    await admission.journey.answer(
      viewer,
      id,
      'journey_week_checkin',
      { values: { feeling: 2, clarity: 4, welcome: 4 }, text: 'Ainda estou perdido nas ferramentas.' },
      clock,
    )
    expect((await stepsOf(id)).journey_week_checkin?.status).toBe('done')
    expect((await admission.journey.mine(viewer)).checkins).toEqual([])

    clock = new Date('2027-02-06T13:00:00Z')
    await flows.engine.tick()
    const reading = (await stepsOf(id)).journey_week_reading
    expect(reading?.status).toBe('awaiting_approval')
    expect(reading?.note).toContain('Alerta: Nota baixa em: Como você está se sentindo neste começo?')
    const leaderBefore = leaderDms.length
    const journeyBefore = journeyDms.length
    await flows.engine.approveStep(asPeopleTeam, id, 'journey_week_reading')
    expect(journeyDms.slice(journeyBefore).map((dm) => dm.userId)).toEqual(['U-marcos@example.com'])
    expect(journeyDms.at(-1)?.text).toContain('Rafa respondeu o check-in da integração')
    expect(leaderDms).toHaveLength(leaderBefore)
    expect(await flows.engine.requestOf(id)).toMatchObject({ status: 'running' })
  }, 20_000)
  it('sends the arrival notice to the leader Gente picks when the imported admission has no person', async () => {
    const asPeopleTeam = { personId: people.peopleTeam, roles: ['employee', 'people_team'] as const }
    const clt = (await flows.templates.publishedOfKind('admission')).find(
      ({ template }) => template.name === 'CLT',
    )
    if (!clt) throw new Error('no CLT template')
    const imported = await flows.engine.importRequest(asPeopleTeam, {
      kind: 'admission',
      templateId: clt.template.id,
      ref: 'slack-list:onboarding:aurora-lins',
      title: 'Admissão · Aurora Lins',
      text: 'Importado da lista de onboarding do Slack.',
      anchorDate: '2027-02-15',
      personId: null,
      steps: [{ key: 'leader_brief', done: [], open: ['Avisar a liderança'] }],
    })
    const brief = async () => (await stepsOf(imported.id)).leader_brief
    expect(await brief()).toMatchObject({ status: 'waiting', output: { missing: 'leader' } })
    expect(
      (
        await call(people.peopleTeam, 'PUT', `/api/admission/${imported.id}/gap`, {
          positionId: people.manager,
        })
      ).status,
    ).toBe(422)
    const picked = await call(people.peopleTeam, 'PUT', `/api/admission/${imported.id}/gap`, {
      leaderId: people.manager,
    })
    expect(picked.status).toBe(200)
    expect(await brief()).toMatchObject({ status: 'awaiting_approval', output: { leaderId: people.manager } })
    const before = leaderDms.length
    await flows.engine.approveStep(asPeopleTeam, imported.id, 'leader_brief')
    expect(leaderDms.slice(before).map((dm) => dm.userId)).toEqual(['U-marcos@example.com'])
    expect(leaderDms.at(-1)?.text).toContain('Chegada de Aurora Lins')
  })

  it('starts an admission with only a name, a personal e-mail and a leader', async () => {
    const body = {
      name: 'Bianca Prado',
      email: 'Bianca.Prado@example.org',
      phone: '+55 11 98888-7777',
      title: 'Analista de Dados',
      positionId,
      contract: 'pj',
      startDate: '2027-04-05',
      leaderId: people.manager,
    }
    expect((await call(people.manager, 'POST', '/api/admission/direct', body)).status).toBe(403)
    expect(
      (
        await call(people.peopleTeam, 'POST', '/api/admission/direct', {
          ...body,
          positionId: '66666666-6666-4666-8666-666666666666',
        })
      ).status,
    ).toBe(422)
    expect(
      (await call(people.peopleTeam, 'POST', '/api/admission/direct', { ...body, leaderId: null })).status,
    ).toBe(422)
    const started = await call(people.peopleTeam, 'POST', '/api/admission/direct', body)
    expect(started.status).toBe(201)
    expect(directHires.at(-1)).toEqual({
      name: 'Bianca Prado',
      email: 'bianca.prado@example.org',
      phone: '+55 11 98888-7777',
      title: 'Analista de Dados',
      contract: 'pj',
      positionId,
      seniorityId: null,
      startDate: '2027-04-05',
      teamId: null,
      teamName: null,
      hiringManagerId: people.manager,
      requestedBy: people.peopleTeam,
    })
    const request = await flows.engine.requestOf(started.body.requestId)
    expect(request).toMatchObject({
      kind: 'admission',
      subjectRef: `application:${directApplicationId}`,
      title: 'Admissão · Bianca Prado',
    })
  })

  it('drafts the PJ contract of a SuperAutor person with the Árvore signer and the two witnesses', async () => {
    const started = await call(people.peopleTeam, 'POST', '/api/admission/direct', {
      name: 'Bianca Prado',
      email: 'bianca.prado@example.org',
      phone: '+55 11 98888-7777',
      title: 'Analista de Dados',
      positionId,
      contract: 'pj',
      startDate: '2027-04-05',
      leaderId: people.manager,
    })
    const id = started.body.requestId as string
    const edited = await call(people.peopleTeam, 'PUT', `/api/admission/${id}/record`, {
      workEmail: 'bianca.prado@superautor.com.br',
      teamId,
      startDate: '2027-04-05',
    })
    expect(edited.body).toMatchObject({ missing: [] })
    expect(
      (await call(people.peopleTeam, 'POST', `/api/flows/requests/${id}/steps/record/approve`)).status,
    ).toBe(200)
    const personId = (await flows.engine.requestOf(id))?.personId as string
    expect(await core.getPerson(personId)).toMatchObject({ workEmail: 'bianca.prado@superautor.com.br' })
    await core.writeField(personId, 'cpf', '52998224725')
    await core.writeField(personId, 'salary', '9000')
    await flows.engine.patchStep(id, 'documents', (current) => ({
      output: {
        linkVersion: 1,
        sentAt: null,
        remindedAt: null,
        answered: null,
        documents: {},
        ...(current.output as object | null),
        company: {
          legalName: 'Bianca Prado Consultoria Ltda.',
          cnpj: '11222333000181',
          street: 'Rua das Acácias, 120',
          zipCode: '04101-000',
          city: 'São Paulo',
          state: 'SP',
        },
      },
    }))
    const before = envelopes.length
    await flows.engine.wake(id, 'contract')
    const contract = (await stepsOf(id)).contract
    expect(contract).toMatchObject({ status: 'awaiting_approval', output: { manual: false } })
    expect(contract?.note).toContain('depois Ana pela Árvore, com Luana e Paula de testemunhas')
    expect(envelopes).toHaveLength(before + 1)
    expect(envelopes.at(-1)).toMatchObject({ state: 'draft', input: { templateId: 'template-pj' } })
    expect(
      envelopes.at(-1)?.input.recipients.map(({ email, templateRole }) => [templateRole, email]),
    ).toEqual([
      ['contractor', 'bianca.prado@example.org'],
      ['company', 'ana@example.com'],
      ['first_witness', 'luana@example.com'],
      ['second_witness', 'paula@example.com'],
    ])
  })
})
