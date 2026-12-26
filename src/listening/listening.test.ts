import { gunzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { AuditCopy } from '../security/audit-copy.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { SlackDoor } from '../slack/door.js'
import { SlackThreads } from '../slack/threads.js'
import type { SlackMessage, SlackWebApi } from '../slack/web-api.js'
import { createListeningModule, type ListeningModule } from './index.js'
import { findCodes, reportChannels } from './model.js'
import { pageText } from './page.js'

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

const renato = '00000000-0000-4000-8000-0000000000c1'

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2025-01-06',
  endDate: null,
})

const codesOf = (text: string) => {
  const protocol = /Protocolo[^A-Z0-9]*([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(text)?.[1]
  const key = /[Cc]have[^A-Z0-9]*([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})/.exec(text)?.[1]
  if (!protocol || !key) throw new Error(`no protocol in ${text}`)
  return { protocol, key }
}

describe('listening codes', () => {
  it('finds the key, the protocol and the rest of a message in any order and case', () => {
    const groups = ['WXYZ', '2345', '6789', 'KMNP']
    expect(findCodes(`abcd-efgh ${groups.join('-').toLowerCase()} e mais isto`)).toEqual({
      protocol: 'ABCD-EFGH',
      key: groups.join('-'),
      rest: 'e mais isto',
    })
    expect(findCodes('meu relato ABCD-EFGH')).toEqual({
      protocol: 'ABCD-EFGH',
      key: null,
      rest: 'meu relato',
    })
    expect(findCodes('nada aqui')).toEqual({ protocol: null, key: null, rest: 'nada aqui' })
  })
})

describe.skipIf(!testDatabaseUrl)('the listening channel', () => {
  let pool: Pool
  let close: () => Promise<void>
  let app: ReturnType<typeof createApp>
  let listening: ListeningModule
  let sessions: SessionStore
  let door: SlackDoor
  let clock = new Date('2027-03-01T12:00:00Z')
  const gateway = createFakeGateway()
  const notices: { userId: string; text: string }[] = []
  const posted: { channel: string; threadTs: string | null; message: SlackMessage }[] = []
  const updated: { ts: string; message: SlackMessage }[] = []
  let anonymous = { protocol: '', key: '' }
  let reportId = ''
  let auditCopy: AuditCopy
  const copied: { copyId: string; source: string; change: string; record: Record<string, unknown> }[] = []
  const copiedFiles: string[] = []

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        cookie: `colmeia_session=${(await sessions.create(as)).token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  const form = async (path: string, fields: [string, string][]) => {
    const response = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    })
    return { status: response.status, html: await response.text(), headers: response.headers }
  }

  const noticesTo = (name: string) => notices.filter((notice) => notice.userId === `U-${name}@example.com`)
  const dm = (user: string, ts: string, text: string, threadTs?: string) =>
    door.handleEvent({
      type: 'message',
      channel_type: 'im',
      channel: `D-${user}`,
      user,
      ts,
      text,
      ...(threadTs ? { thread_ts: threadTs } : {}),
    })
  const click = (user: string, ts: string, threadTs: string, value: unknown) =>
    door.handleInteraction({
      type: 'block_actions',
      user: { id: user },
      channel: { id: `D-${user}` },
      message: { ts, thread_ts: threadTs },
      actions: [{ value: JSON.stringify(value) }],
    })
  const lastPosted = () => posted.at(-1)?.message.text ?? ''

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    auditCopy = new AuditCopy({
      pool,
      log: () => undefined,
      storage: {
        async put(key, body) {
          copiedFiles.push(key)
          for (const line of gunzipSync(body).toString().trim().split('\n')) copied.push(JSON.parse(line))
        },
      },
    })
    await auditCopy.activate()
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await core.upsertPerson(person(people.recipient, 'Rita', people.ceo))
    await core.upsertPerson(person(renato, 'Renato', people.ceo))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    await sessions.grantRole(people.ceo, 'admin')
    const threads = new SlackThreads(pool)
    listening = createListeningModule({
      pool,
      core,
      vault,
      roles: sessions,
      slack: {
        direct: {
          userByEmail: async (email) => `U-${email}`,
          direct: async (userId, message) => {
            notices.push({ userId, text: message.text })
            return { channel: `D-${userId}`, ts: String(notices.length) }
          },
        },
        threads,
      },
      baseUrl: config.baseUrl,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    const api: SlackWebApi = {
      async post(channel, threadTs, message) {
        posted.push({ channel, threadTs, message })
        return { ts: `9${posted.length}.000` }
      },
      async update(_channel, ts, message) {
        updated.push({ ts, message })
      },
      async userEmail(userId) {
        return { U_BRUNA: 'bruna@example.com', U_MARCOS: 'marcos@example.com' }[userId] ?? null
      },
    }
    door = new SlackDoor({
      api,
      threads,
      gateway,
      actions: new AgentActionLog(pool),
      viewerByEmail: async (email) => {
        const id = { 'bruna@example.com': people.analyst, 'marcos@example.com': people.manager }[email]
        return id ? sessions.viewerOf(id) : undefined
      },
      handlers: [listening.slackHandler()],
      signInUrl: config.baseUrl,
    })
    app = createApp({ config, core, sessions, listening })
  })

  afterAll(async () => {
    listening.service.stopCleaner()
    await close()
  })

  it('takes no report while nobody receives them', async () => {
    const page = await app.request('/public/listening')
    expect(await page.text()).toContain('ainda não tem quem receba os relatos')
    await dm('U_BRUNA', '10.000', 'Quero fazer uma denúncia')
    expect(lastPosted()).toBe(
      'O canal de escuta ainda não tem quem receba os relatos. Procure o time de Gente.',
    )
    expect((await pool.query('SELECT * FROM flow_slack_threads')).rows).toEqual([])
  })

  const recipientsPath = '/api/listening/recipients'
  const listOf = async (as: string) => (await call(as, 'GET', recipientsPath)).body
  const requestFor = async (personId: string) =>
    (await listOf(people.peopleTeam)).requests.find(
      (r: { person: { id: string } }) => r.person.id === personId,
    )
  const answer = (as: string, id: string, method: 'approve' | 'close') =>
    method === 'approve'
      ? call(as, 'POST', `${recipientsPath}/requests/${id}/approve`)
      : call(as, 'DELETE', `${recipientsPath}/requests/${id}`)
  const names = (list: { recipients: { name: string }[] }) => list.recipients.map((r) => r.name)

  it('lets the first recipient in only with two administrators', async () => {
    expect((await call(people.analyst, 'GET', recipientsPath)).status).toBe(403)
    expect((await call(people.analyst, 'PUT', `${recipientsPath}/${people.recipient}`)).status).toBe(403)
    const asked = await call(people.peopleTeam, 'PUT', `${recipientsPath}/${people.recipient}`)
    expect(asked.body.recipients).toEqual([])
    expect(asked.body.requests).toMatchObject([
      { person: { name: 'Rita' }, requestedBy: { name: 'Lia' }, adminsFrom: null, canApprove: false },
    ])
    expect(noticesTo('otto').at(-1)?.text).toContain('precisa do sim de dois administradores')
    await call(people.admin, 'PUT', `${recipientsPath}/${people.recipient}`)
    const { id } = await requestFor(people.recipient)
    for (const as of [people.peopleTeam, people.recipient, people.analyst])
      expect((await answer(as, id, 'approve')).status).toBe(403)
    const first = await answer(people.admin, id, 'approve')
    expect(first.body).toMatchObject({ recipients: [], requests: [{ canApprove: false }] })
    expect((await answer(people.admin, id, 'approve')).status).toBe(403)
    expect(noticesTo('ana').at(-1)?.text).toContain('Falta o sim de outro administrador')
    const second = await answer(people.ceo, id, 'approve')
    expect(names(second.body)).toEqual(['Rita'])
    expect(second.body.requests).toEqual([])
    expect(second.body.changes[0]).toMatchObject({
      change: 'added',
      changedBy: { name: 'Lia' },
    })
    expect(second.body.changes[0].approvedBy.map((p: { name: string }) => p.name).sort()).toEqual([
      'Ana',
      'Otto',
    ])
    expect(noticesTo('rita').map((notice) => notice.text)).toEqual([
      `Você passou a receber os relatos do canal de escuta. Cada relato novo chega aqui como aviso, sem o conteúdo: <${config.baseUrl}/listening|abrir na Colmeia>.`,
    ])
  })

  it('needs the yes of who already receives, who may also refuse', async () => {
    await call(people.peopleTeam, 'PUT', `${recipientsPath}/${renato}`)
    const asked = await requestFor(renato)
    expect(noticesTo('rita').at(-1)?.text).toContain('Só entra com o seu sim')
    for (const as of [people.peopleTeam, people.admin, people.ceo, renato])
      expect((await answer(as, asked.id, 'approve')).status).toBe(403)
    expect((await answer(renato, asked.id, 'close')).status).toBe(403)
    expect((await answer(people.recipient, asked.id, 'close')).body.requests).toEqual([])
    expect(noticesTo('lia').at(-1)?.text).toContain('não foi aceito')
    expect((await answer(people.recipient, asked.id, 'approve')).status).toBe(404)

    await call(people.peopleTeam, 'PUT', `${recipientsPath}/${renato}`)
    const again = await requestFor(renato)
    const seen = await listOf(people.recipient)
    expect(seen).toMatchObject({ canManage: false, requests: [{ canApprove: true, canRefuse: true }] })
    const added = await answer(people.recipient, again.id, 'approve')
    expect(names(added.body)).toEqual(['Renato', 'Rita'])
    expect(added.body.changes[0]).toMatchObject({
      change: 'added',
      changedBy: { id: people.peopleTeam },
      approvedBy: [{ name: 'Rita' }],
    })
    expect(noticesTo('rita').at(-1)?.text).toBe(
      'Renato passou a receber os relatos do canal de escuta, com o sim de Rita.',
    )
  })

  it('opens the way of two administrators after a week without an answer, and never for themselves', async () => {
    const started = clock
    await call(people.peopleTeam, 'PUT', `${recipientsPath}/${people.manager}`)
    await call(people.peopleTeam, 'PUT', `${recipientsPath}/${people.ceo}`)
    const manager = await requestFor(people.manager)
    const ceo = await requestFor(people.ceo)
    expect((await answer(people.admin, manager.id, 'approve')).status).toBe(403)
    clock = new Date(started.getTime() + 7 * 24 * 60 * 60 * 1000)
    expect((await answer(people.ceo, ceo.id, 'approve')).status).toBe(403)
    expect((await answer(people.admin, ceo.id, 'approve')).body.recipients).toHaveLength(2)
    const both = await Promise.all([
      answer(people.admin, manager.id, 'approve'),
      answer(people.ceo, manager.id, 'approve'),
    ])
    expect(both.map((result) => result.status)).toEqual([200, 200])
    expect(names(await listOf(people.peopleTeam))).toEqual(['Marcos', 'Renato', 'Rita'])
    expect((await listOf(people.peopleTeam)).changes[0].approvedBy).toHaveLength(2)
    await call(people.peopleTeam, 'DELETE', `${recipientsPath}/${people.manager}`)
    expect((await answer(people.peopleTeam, ceo.id, 'close')).status).toBe(200)
    clock = started
  })

  it('agrees the verb of the page intro with how many people receive', () => {
    expect(pageText.intro('Lia', 1)).toContain('Só Lia lê os relatos')
    expect(pageText.intro('Lia e Rita', 2)).toContain('Só Lia e Rita leem os relatos')
  })

  it('takes an anonymous report on the page without sign-in and gives a protocol and a key once', async () => {
    const page = await app.request('/public/listening')
    const html = await page.text()
    expect(html).toContain('Só Renato e Rita leem os relatos')
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    const both = await form('/public/listening', [
      ['text', 'Algo aconteceu.'],
      ['exclude', renato],
      ['exclude', people.recipient],
    ])
    expect(both.status).toBe(400)
    expect(both.html).toContain('Deixe pelo menos uma pessoa para ler o relato.')
    const sent = await form('/public/listening', [
      ['text', 'Na reunião de segunda, <b>um comentário</b> constrangeu a equipe.'],
      ['exclude', renato],
    ])
    expect(sent.status).toBe(201)
    const codes = [...sent.html.matchAll(/class="code">([^<]+)</g)].map((match) => match[1])
    anonymous = { protocol: codes[0] ?? '', key: codes[1] ?? '' }
    expect(anonymous.protocol).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    expect(anonymous.key).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/)
    const { rows } = await pool.query('SELECT * FROM listening_reports')
    expect(rows).toHaveLength(1)
    reportId = rows[0]?.id
    expect(rows[0]).toMatchObject({ identified: false, reporter: null, channel: 'web', status: 'received' })
    expect(rows[0]?.content).toMatch(/^enx1\./)
    expect(rows[0]?.access_hash).not.toContain(anonymous.key)
    expect(rows[0]?.excluded).toHaveLength(1)
    expect(rows[0]?.excluded[0]).not.toBe(renato)
    expect(Object.keys(rows[0] ?? {})).not.toContain('created_at')
    expect(noticesTo('rita').at(-1)?.text).toBe(
      `Chegou um relato novo no canal de escuta, protocolo *${anonymous.protocol}*: <${config.baseUrl}/listening/reports/${reportId}|abrir na Colmeia>.`,
    )
    expect(noticesTo('renato').some((notice) => notice.text.includes(anonymous.protocol))).toBe(false)
  })

  it('shows the report only to recipients it was not hidden from, and audits every opening', async () => {
    expect((await call(people.recipient, 'GET', '/api/listening/reports')).body).toMatchObject([
      { id: reportId, protocol: anonymous.protocol, channel: 'web', identified: false, status: 'received' },
    ])
    expect((await call(renato, 'GET', '/api/listening/reports')).body).toEqual([])
    for (const id of [people.peopleTeam, people.admin, people.ceo])
      expect((await call(id, 'GET', '/api/listening/reports')).status).toBe(403)
    const opened = await call(people.recipient, 'GET', `/api/listening/reports/${reportId}`)
    expect(opened.body).toMatchObject({
      reporter: null,
      content: 'Na reunião de segunda, <b>um comentário</b> constrangeu a equipe.',
      messages: [],
    })
    expect(opened.body.openings).toContainEqual(
      expect.objectContaining({ person: { id: people.recipient, name: 'Rita' }, allowed: true }),
    )
    for (const id of [renato, people.admin, people.peopleTeam])
      expect((await call(id, 'GET', `/api/listening/reports/${reportId}`)).status).toBe(403)
    const { rows } = await pool.query(
      "SELECT viewer_id FROM read_audit WHERE subject_kind = 'report' AND allowed = false ORDER BY viewer_id",
    )
    expect(rows.map((row) => row.viewer_id)).toEqual([renato, people.admin, people.peopleTeam].sort())
  })

  it('lets a recipient answer and the reporter read it and write back with the protocol and the key', async () => {
    const answered = await call(people.recipient, 'POST', `/api/listening/reports/${reportId}/messages`, {
      text: 'Obrigada. Pode dizer em que horário foi?',
    })
    expect(answered.status).toBe(201)
    expect(answered.body.status).toBe('in_review')
    const wrong = await form('/public/listening/follow', [
      ['protocol', anonymous.protocol],
      ['key', 'AAAA-BBBB-CCCC-DDDD'],
    ])
    expect(wrong.status).toBe(404)
    const follow = await form('/public/listening/follow', [
      ['protocol', anonymous.protocol.toLowerCase()],
      ['key', anonymous.key],
    ])
    expect(follow.html).toContain('Pode dizer em que horário foi?')
    expect(follow.html).toContain('&lt;b&gt;um comentário&lt;/b&gt;')
    const more = await form('/public/listening/follow/messages', [
      ['protocol', anonymous.protocol],
      ['key', anonymous.key],
      ['text', 'Foi por volta das dez.'],
    ])
    expect(more.html).toContain('Mensagem enviada.')
    expect(more.html).toContain('Foi por volta das dez.')
    expect(noticesTo('rita').at(-1)?.text).toContain(
      `Chegou uma mensagem nova no relato *${anonymous.protocol}*`,
    )
    const closed = await call(people.recipient, 'POST', `/api/listening/reports/${reportId}/status`, {
      status: 'closed',
    })
    expect(closed.body.status).toBe('closed')
    expect(closed.body.messages.map((m: { author: string }) => m.author)).toEqual(['recipient', 'reporter'])
  })

  it('takes a report in a Slack direct message where the person wrote and forgets the conversation once it is sent anonymously', async () => {
    await dm('U_BRUNA', '20.000', 'Quero fazer uma denúncia sobre o que ouvi no almoço.')
    expect(gateway.calls).toHaveLength(0)
    const intro = posted.at(-1)
    expect(intro?.threadTs).toBeNull()
    expect(intro?.message.text).toContain('só Renato e Rita leem')
    expect(JSON.stringify(intro?.message.blocks)).toContain('Não mostrar para Renato')
    const { rows: linked } = await pool.query('SELECT subject_ref, person_id FROM flow_slack_threads')
    expect(linked).toHaveLength(1)
    const ref = linked[0]?.subject_ref as string
    await dm('U_BRUNA', '21.000', 'Foi na terça, perto do café.', '20.000')
    expect(lastPosted()).toBe('Anotei. Pode escrever mais ou escolher como enviar.')
    await dm('U_BRUNA', '22.000', 'E havia mais duas pessoas.')
    expect(lastPosted()).toBe('Anotei. Pode escrever mais ou escolher como enviar.')
    await click('U_BRUNA', '92.000', '20.000', { ref, choice: `exclude:${renato}` })
    expect(JSON.stringify(updated.at(-1)?.message.blocks)).toContain('Mostrar para Renato')
    await click('U_BRUNA', '92.000', '20.000', { ref, choice: 'anonymous' })
    expect(updated.at(-1)?.message.text).toBe('Relato enviado.')
    expect(lastPosted()).toContain('Relato enviado sem o seu nome.')
    const codes = codesOf(lastPosted())
    await click('U_BRUNA', '92.000', '20.000', { ref, choice: 'anonymous' })
    expect((await pool.query("SELECT * FROM listening_reports WHERE channel = 'slack'")).rows).toHaveLength(1)
    expect((await pool.query('SELECT * FROM flow_slack_threads')).rows).toEqual([])
    expect((await pool.query('SELECT * FROM listening_intakes')).rows).toEqual([])
    const report = (await call(people.recipient, 'GET', '/api/listening/reports')).body.find(
      (item: { protocol: string }) => item.protocol === codes.protocol,
    )
    expect(report).toMatchObject({ channel: 'slack', identified: false })
    const opened = await call(people.recipient, 'GET', `/api/listening/reports/${report.id}`)
    expect(opened.body.reporter).toBeNull()
    expect(opened.body.content).toBe(
      'Quero fazer uma denúncia sobre o que ouvi no almoço.\n\nFoi na terça, perto do café.\n\nE havia mais duas pessoas.',
    )
    expect((await call(renato, 'GET', `/api/listening/reports/${report.id}`)).status).toBe(403)
    await dm('U_MARCOS', '30.000', `${codes.protocol} ${codes.key} Quero acrescentar que foi às 13h.`)
    expect(lastPosted()).toContain('Acrescentei a sua mensagem ao relato.')
    expect((await pool.query('SELECT * FROM flow_slack_threads')).rows).toEqual([])
    const { rows: actions } = await pool.query('SELECT subject_ref FROM agent_actions')
    expect(actions).toEqual([])
  })

  it('keeps the name when the person chooses it and tells them when there is an answer', async () => {
    await dm('U_BRUNA', '40.000', 'Preciso de ajuda do canal de escuta: fui cobrada fora do horário.')
    const { rows } = await pool.query('SELECT subject_ref FROM flow_slack_threads')
    const ref = rows[0]?.subject_ref as string
    await click('U_BRUNA', '95.000', '40.000', { ref, choice: 'identified' })
    expect(lastPosted()).toContain('Relato enviado com o seu nome.')
    const { protocol, key } = codesOf(lastPosted())
    const report = (await call(people.recipient, 'GET', '/api/listening/reports')).body.find(
      (item: { protocol: string }) => item.protocol === protocol,
    )
    const opened = await call(renato, 'GET', `/api/listening/reports/${report.id}`)
    expect(opened.body).toMatchObject({ identified: true, reporter: { id: people.analyst, name: 'Bruna' } })
    await call(renato, 'POST', `/api/listening/reports/${report.id}/messages`, {
      text: 'Vamos conversar amanhã?',
    })
    expect(noticesTo('bruna').at(-1)?.text).toBe(
      `Há uma resposta no seu relato *${protocol}*. Para ler, me mande o protocolo e a chave.`,
    )
    await dm('U_BRUNA', '41.000', protocol)
    expect(lastPosted()).toBe('Não achei um relato com esse protocolo e essa chave.')
    await dm('U_BRUNA', '41.500', `${protocol} ${key}`)
    expect(lastPosted()).toContain('Vamos conversar amanhã?')
    await dm('U_MARCOS', '42.000', protocol)
    expect(lastPosted()).toBe('Não achei um relato com esse protocolo e essa chave.')
  })

  it('moves a report started in a channel to the direct message and says nothing in the channel', async () => {
    const mention = (ts: string, text: string) =>
      door.handleEvent({ type: 'app_mention', channel: 'C-TEAM', user: 'U_BRUNA', ts, text })
    const inChannel = () => posted.filter((message) => message.channel === 'C-TEAM')
    await mention('43.000', '<@UAPP> Quero fazer uma denúncia sobre o plantão.')
    expect(notices.at(-1)).toEqual({
      userId: 'U_BRUNA',
      text: 'Eu só recebo relatos por mensagem direta, por isso continuo por aqui. O que você escreveu no canal ainda aparece lá. Se quiser, apague.',
    })
    expect(posted.at(-1)).toMatchObject({ channel: 'D-U_BRUNA', threadTs: null })
    expect(lastPosted()).toContain('Este é o canal de escuta.')
    const { rows } = await pool.query('SELECT subject_ref, channel FROM flow_slack_threads')
    expect(rows).toEqual([{ subject_ref: expect.any(String), channel: 'D-U_BRUNA' }])
    await dm('U_BRUNA', '44.000', 'Foi no sábado.')
    expect(lastPosted()).toBe('Anotei. Pode escrever mais ou escolher como enviar.')
    await click('U_BRUNA', '96.000', '96.000', { ref: rows[0]?.subject_ref, choice: 'anonymous' })
    expect(posted.at(-1)?.channel).toBe('D-U_BRUNA')
    const { protocol, key } = codesOf(lastPosted())
    await mention('45.000', `<@UAPP> ${protocol} ${key}`)
    expect(posted.at(-1)?.channel).toBe('D-U_BRUNA')
    expect(lastPosted()).toContain(`Relato *${protocol}*`)
    expect(inChannel()).toEqual([])
    expect((await pool.query('SELECT * FROM flow_slack_threads')).rows).toEqual([])
  })

  it('lets only the person who started a draft answer it, and keeps the key out of a channel', async () => {
    await dm('U_BRUNA', '46.000', 'Quero fazer uma denúncia')
    const { rows } = await pool.query(
      "UPDATE flow_slack_threads SET channel = 'C-TEAM', thread_ts = '47.000' RETURNING subject_ref",
    )
    const ref = rows[0]?.subject_ref as string
    const reports = async () => (await pool.query('SELECT 1 FROM listening_reports')).rowCount
    const before = await reports()
    const clickInChannel = (user: string) =>
      door.handleInteraction({
        type: 'block_actions',
        user: { id: user },
        channel: { id: 'C-TEAM' },
        message: { ts: '98.000', thread_ts: '47.000' },
        actions: [{ value: JSON.stringify({ ref, choice: 'anonymous' }) }],
      })
    const messages = posted.length
    await door.handleEvent({
      type: 'message',
      channel: 'C-TEAM',
      user: 'U_MARCOS',
      ts: '48.000',
      thread_ts: '47.000',
      text: 'Eu estava lá',
    })
    await clickInChannel('U_MARCOS')
    expect(posted).toHaveLength(messages)
    expect(await reports()).toBe(before)
    await clickInChannel('U_BRUNA')
    expect(await reports()).toBe((before ?? 0) + 1)
    expect(posted.at(-1)?.channel).toBe('D-U_BRUNA')
    expect(lastPosted()).toContain('Relato enviado sem o seu nome.')
    expect(posted.filter((message) => message.channel === 'C-TEAM')).toEqual([])
    expect((await pool.query('SELECT * FROM flow_slack_threads')).rows).toEqual([])
  })

  it('logs a report the AI recognized without the person who wrote it', async () => {
    gateway.answer('slack.request_kind', { kind: 'report' })
    await dm('U_MARCOS', '50.000', 'Preciso contar uma situação que me incomodou com um colega')
    expect(lastPosted()).toContain('Este é o canal de escuta.')
    const { rows } = await pool.query(
      "SELECT subject_ref, output FROM agent_actions WHERE action = 'request_kind'",
    )
    expect(rows).toEqual([{ subject_ref: 'slack:listening', output: { kind: 'report' } }])
    const { rows: linked } = await pool.query('SELECT subject_ref FROM flow_slack_threads')
    await click('U_MARCOS', '97.000', '50.000', { ref: linked[0]?.subject_ref, choice: 'cancel' })
    expect(updated.at(-1)?.message.text).toBe('Cancelado. Nada foi enviado nem guardado.')
    expect((await pool.query('SELECT * FROM listening_intakes')).rows).toEqual([])
    expect((await pool.query('SELECT * FROM flow_slack_threads')).rows).toEqual([])
  })

  it('drops drafts left for a week', async () => {
    await dm('U_MARCOS', '60.000', 'Quero fazer uma denúncia')
    expect(await listening.service.dropStaleIntakes()).toBe(0)
    clock = new Date('2027-03-09T12:00:00Z')
    expect(await listening.service.dropStaleIntakes()).toBe(1)
    expect((await pool.query('SELECT * FROM flow_slack_threads')).rows).toEqual([])
  })

  it('stops sending reports to a recipient the people team removed', async () => {
    const removed = await call(people.peopleTeam, 'DELETE', `/api/listening/recipients/${renato}`)
    expect(removed.body.recipients.map((r: { name: string }) => r.name)).toEqual(['Rita'])
    expect(noticesTo('renato').at(-1)?.text).toBe('Você deixou de receber os relatos do canal de escuta.')
    expect((await call(renato, 'GET', '/api/listening/reports')).status).toBe(403)
  })

  it('keeps the numbers of the copy in one unbroken line, through every way a report comes in', async () => {
    const { rows: channels } = await pool.query('SELECT DISTINCT channel FROM listening_reports ORDER BY 1')
    expect(channels.map((row) => row.channel)).toEqual([...reportChannels].sort())
    const { rows: hidden } = await pool.query(
      `SELECT (SELECT count(*)::int FROM read_audit WHERE tier = 'listening' AND viewer_id IS NULL) AS followed,
              (SELECT count(*)::int FROM agent_actions WHERE action = 'request_kind') AS sorted`,
    )
    expect(hidden[0].followed).toBeGreaterThan(0)
    expect(hidden[0].sorted).toBeGreaterThan(0)
    await auditCopy.run()
    const numbers = copied.map((line) => Number(line.copyId))
    expect(numbers.length).toBeGreaterThan(0)
    expect(numbers).toEqual(numbers.map((_, index) => (numbers[0] ?? 0) + index))
    const ranges = copiedFiles.map((key) => (key.match(/-(\d+)-(\d+)-/) ?? []).slice(1).map(Number))
    expect(ranges.at(0)?.[0]).toBe(numbers.at(0))
    expect(ranges.at(-1)?.[1]).toBe(numbers.at(-1))
    for (const [index, range] of ranges.entries())
      if (index > 0) expect(range[0]).toBe((ranges[index - 1]?.[1] ?? 0) + 1)
    const { rows: next } = await pool.query(
      "SELECT nextval(pg_get_serial_sequence('audit_copy_queue', 'id'))::int AS value",
    )
    expect(next[0].value).toBe((numbers.at(-1) ?? 0) + 1)
  })

  it('leaves no trace of who made or followed a report in the copy of the audit', async () => {
    const reads = async () =>
      (await pool.query("SELECT 1 FROM read_audit WHERE tier = 'listening' AND viewer_id IS NULL")).rowCount
    expect(await reads()).toBeGreaterThan(0)
    await auditCopy.run()
    const listOf = (sources: RegExp) => copied.filter((line) => sources.test(line.source))
    const recipients = new Set(listOf(/^listening_recipient_changes$/).map((line) => line.record.person_id))
    const aboutReports = listOf(/^read_audit$/).filter((line) => line.record.subject_kind === 'report')
    expect(aboutReports.length).toBeGreaterThan(0)
    for (const line of aboutReports) expect(recipients).toContain(line.record.viewer_id)
    expect(listOf(/^agent_actions$/)).toEqual([])
    const elsewhere = JSON.stringify(copied.filter((line) => !/^(listening_|person_roles)/.test(line.source)))
    for (const trace of [
      'U_BRUNA',
      'U_MARCOS',
      people.analyst,
      people.manager,
      anonymous.protocol,
      'listening_intake',
    ])
      expect(elsewhere).not.toContain(trace)
  })

  it('leaves the same silence in the picture taken when the copy starts', async () => {
    copied.length = 0
    await pool.query('UPDATE audit_copy_state SET active = false')
    await auditCopy.activate()
    await auditCopy.run()
    expect(copied.some((line) => line.source === 'read_audit')).toBe(true)
    expect(JSON.stringify(copied)).not.toMatch(/listening_intake|request_kind|U_BRUNA|U_MARCOS/)
    expect(copied.filter((line) => line.source === 'read_audit' && line.record.viewer_id === null)).toEqual(
      [],
    )
  })
})
