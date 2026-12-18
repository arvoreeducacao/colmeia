import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createFakeSlackDirect, type FakeSlackDirect } from '../slack/testing.js'
import { type ConversationsModule, createConversationsModule } from './index.js'

const onLeave = '00000000-0000-4000-8000-0000000000e1'

const person = (
  id: string,
  name: string,
  leaderId: string | null,
  status: Person['status'] = 'active',
): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status,
  startDate: '2026-01-05',
  endDate: null,
})

describe.skipIf(!testDatabaseUrl)('conversation notices in Slack', () => {
  let pool: Pool
  let close: () => Promise<void>
  let conversations: ConversationsModule
  let slack: FakeSlackDirect
  let clock = new Date('2027-03-01T12:00:00Z')

  const gateway = createFakeGateway({
    conversations_read_meeting: { resultsMeeting: false, criteria: [], feedbacks: [], agreements: [] },
    conversations_read_climate: { sentiment: 3, themes: [] },
    conversations_judge_conduct: { findings: [] },
  })

  const meeting = (externalId: string, startedAt: string, participants: string[], conduct: number[] = []) => {
    const [speaker = '', target = ''] = participants
    gateway.answer('conversations_judge_conduct', {
      findings: conduct.map((at) => ({
        at,
        speaker,
        target,
        category: 'threat',
        quote: 'vou acabar com você',
        reason: 'Ameaça direta a um colega.',
      })),
    })
    return conversations.service.ingest({
      source: 'recorder',
      externalId,
      channel: 'meeting',
      startedAt,
      minutes: 30,
      participants,
      transcript: [5, ...conduct]
        .map(
          (at) =>
            `[${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}] ${speaker}: vou acabar com você`,
        )
        .join('\n'),
    })
  }

  const run = () => (conversations.notices as NonNullable<ConversationsModule['notices']>).runOnce()

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    const sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Diana', people.ceo))
    await core.upsertPerson(person(people.manager, 'Marcos', people.director))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager))
    await core.upsertPerson(person(onLeave, 'Davi', people.manager, 'on_leave'))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await core.upsertPerson(person(people.payroll, 'Rui', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'listening_recipient')
    await sessions.grantRole(people.payroll, 'listening_recipient')
    slack = createFakeSlackDirect()
    conversations = createConversationsModule({
      pool,
      core,
      vault,
      gateway,
      slack: { direct: slack },
      roles: sessions,
      baseUrl: 'https://people.example.com',
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
  })

  afterAll(async () => {
    await close()
  })

  it('stays quiet before any conversation reaches Colmeia', async () => {
    expect(await run()).toEqual({ late: 0, calendar: 0, conduct: 0, unreachable: 0 })
    expect(slack.sent).toEqual([])
  })

  it('tells only who receives the listening channel about severe conduct once, with the pointer and never the text', async () => {
    await meeting('m-1', '2027-03-01T14:00:00Z', ['marcos@example.com', 'bruna@example.com'], [300])
    slack.unknown.add('rui@example.com')
    const first = await run()
    expect(first).toMatchObject({ conduct: 1, unreachable: 1 })
    expect(slack.sent).toEqual([
      {
        userId: 'U-lia@example.com',
        email: 'lia@example.com',
        text: 'Novo alerta de conduta grave numa conversa gravada em 01/03. O conteúdo não vem para o Slack; quem participou e o ponto da gravação estão na Colmeia: <https://people.example.com/listening|abrir os alertas>.',
      },
    ])
    expect(slack.sent[0]?.text).not.toMatch(/Marcos|Bruna/)
    expect(await run()).toMatchObject({ conduct: 0 })
    expect(slack.sent).toHaveLength(1)
  })

  it('keeps a conduct alert pending while Slack fails, and sends it on the next run', async () => {
    slack.sent.length = 0
    slack.failing.add('lia@example.com')
    await meeting('m-2', '2027-03-01T16:00:00Z', ['marcos@example.com', 'caio@example.com'], [60])
    expect(await run()).toMatchObject({ conduct: 0 })
    slack.failing.delete('lia@example.com')
    expect(await run()).toMatchObject({ conduct: 1 })
    expect(slack.sent.map((item) => item.email)).toEqual(['lia@example.com'])
  })

  const staff = [
    'ana@example.com',
    'diana@example.com',
    'lia@example.com',
    'rui@example.com',
    'marcos@example.com',
  ]

  it('tells the leader and the leader above once when someone passes 30 days without a conversation', async () => {
    slack.sent.length = 0
    await meeting('staff-1', '2027-03-20T14:00:00Z', staff)
    clock = new Date('2027-04-01T12:00:00Z')
    expect(await run()).toMatchObject({ late: 0 })
    clock = new Date('2027-04-01T15:00:00Z')
    expect(await run()).toMatchObject({ late: 2 })
    expect(slack.sent.map((item) => item.email).sort()).toEqual(['diana@example.com', 'marcos@example.com'])
    const toLeader = slack.sent.find((item) => item.email === 'marcos@example.com')?.text
    expect(toLeader).toBe(
      'Faz 31 dias que você não tem uma conversa de desenvolvimento com Bruna. Marque um 1:1 nesta semana: <https://people.example.com/me/conversations|ver suas conversas na Colmeia>.',
    )
    const toAbove = slack.sent.find((item) => item.email === 'diana@example.com')?.text
    expect(toAbove).toBe(
      `Bruna está há 31 dias sem conversa de desenvolvimento com Marcos. Vale puxar o assunto no seu próximo 1:1 com Marcos: <https://people.example.com/leadership/${people.manager}|ver na Colmeia>.`,
    )
    expect(slack.sent.some((item) => item.text.includes('Davi'))).toBe(false)
    clock = new Date('2027-04-01T17:00:00Z')
    expect(await run()).toMatchObject({ late: 2 })
    expect(slack.sent.filter((item) => item.email === 'marcos@example.com')).toHaveLength(2)
    expect(slack.sent.at(-1)?.text).toContain('Caio')
    clock = new Date('2027-04-02T12:00:00Z')
    expect(await run()).toMatchObject({ late: 0 })
  })

  it('counts again after the next conversation and groups several people in one message', async () => {
    slack.sent.length = 0
    await meeting('staff-2', '2027-04-20T14:00:00Z', staff)
    const r3 = await meeting('m-3', '2027-04-04T14:00:00Z', ['marcos@example.com', 'bruna@example.com'])
    await meeting('m-4', '2027-04-04T15:00:00Z', ['marcos@example.com', 'caio@example.com'])
    clock = new Date('2027-05-05T16:00:00Z')
    expect(await run()).toMatchObject({ late: 2 })
    expect(slack.sent.find((item) => item.email === 'marcos@example.com')?.text).toBe(
      'Faz mais de 30 dias que você não tem uma conversa de desenvolvimento com Bruna (31 dias) e Caio (31 dias). Marque um 1:1 com cada um nesta semana: <https://people.example.com/me/conversations|ver suas conversas na Colmeia>.',
    )
    expect(slack.sent.find((item) => item.email === 'diana@example.com')?.text).toContain(
      'Estas pessoas do seu time estão há mais de 30 dias sem conversa de desenvolvimento com a liderança:',
    )
  })

  it('tells once about a conversation with several moments of conduct', async () => {
    slack.sent.length = 0
    await meeting(
      'm-moments',
      '2027-03-01T18:00:00Z',
      ['marcos@example.com', 'caio@example.com'],
      [60, 120, 180],
    )
    expect(await run()).toMatchObject({ conduct: 1 })
    expect(slack.sent).toHaveLength(1)
    expect(await run()).toMatchObject({ conduct: 0 })
  })
})
