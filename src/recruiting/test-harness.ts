import { createFakeGateway, type FakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import type { FieldVault } from '../security/vault.js'
import { createApp } from '../server/app.js'
import { recruitingAnswers } from './fixtures.js'
import { createRecruitingModule, type RecruitingModule, type RecruitingModuleDeps } from './index.js'
import { createMessageApprovalStore } from './message-approval.js'
import { type BusyInterval, createFakeCalendar, createFakeMessenger } from './ports.js'

export const NOW = new Date('2026-12-16T13:00:00Z')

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

export type Harness = {
  pool: Pool
  vault: FieldVault
  gateway: FakeGateway
  messenger: ReturnType<typeof createFakeMessenger>
  calendar: ReturnType<typeof createFakeCalendar>
  recruiting: RecruitingModule
  app: ReturnType<typeof createApp>
  call(
    as: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: Awaited<ReturnType<Response['json']>> }>
  cookie(as: string): string
  apply(slug: string, body: Record<string, unknown>): Promise<Response>
  applicationIdOf(email: string): Promise<string>
  openOpening(): Promise<{ id: string; slug: string }>
  close(): Promise<void>
}

export async function createHarness(
  busy: Record<string, BusyInterval[]> = {},
  extra: Partial<RecruitingModuleDeps> = {},
): Promise<Harness> {
  const db = await openTestDatabase()
  const vault = await createTestVault(db.pool)
  const core = new CoreStore(db.pool, vault)
  const sessions = new SessionStore(db.pool, () => NOW.getTime())
  await core.upsertPerson(person(people.ceo, 'Ana', null))
  await core.upsertPerson(person(people.director, 'Bruno', people.ceo))
  await core.upsertPerson(person(people.manager, 'Otavio', people.director))
  await core.upsertPerson(person(people.analyst, 'Davi', people.manager))
  await core.upsertPerson(person(people.peer, 'Eva', people.ceo))
  await core.upsertPerson(person(people.peopleTeam, 'Thaliny', people.ceo))
  await sessions.grantRole(people.peopleTeam, 'people_team')
  const cookies = new Map<string, string>()
  for (const id of [people.director, people.manager, people.analyst, people.peer, people.peopleTeam]) {
    cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
  }
  await createMessageApprovalStore(db.pool).save({ outreach: true, conversation: false, feedback: true })
  const gateway = createFakeGateway(recruitingAnswers)
  const messenger = createFakeMessenger()
  const calendar = createFakeCalendar(busy)
  const recruiting = createRecruitingModule({
    pool: db.pool,
    core,
    vault,
    gateway,
    messenger,
    calendar,
    now: () => NOW,
    screenOnApply: false,
    ...extra,
  })
  const app = createApp({ config, core, sessions, recruiting })

  const call: Harness['call'] = async (as, method, path, body) => {
    const response = await app.request(`/api/recruiting${path}`, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  return {
    pool: db.pool,
    vault,
    gateway,
    messenger,
    calendar,
    recruiting,
    app,
    call,
    cookie: (as) => cookies.get(as) ?? '',
    apply: (slug, body) =>
      app.request(`/public/recruiting/openings/${slug}/applications`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    async applicationIdOf(email) {
      const { rows } = await db.pool.query<{ id: string }>(
        `SELECT a.id FROM recruiting_applications a JOIN recruiting_candidates c ON c.id = a.candidate_id
         WHERE c.email_index = $1`,
        [vault.index('email', email.toLowerCase())],
      )
      return rows[0]?.id as string
    },
    async openOpening() {
      const requested = await call(people.manager, 'POST', '/requests', { text: 'Preciso de um SDR júnior.' })
      const id = requested.body.opening.id as string
      await call(people.manager, 'POST', `/openings/${id}/answers`, {
        answers: [{ questionId: 'onsite', answer: '3' }],
      })
      const approved = await call(people.peopleTeam, 'POST', `/openings/${id}/decision`, {
        decision: 'approve',
      })
      return { id, slug: approved.body.opening.slug as string }
    },
    close: db.close,
  }
}

export const candidate = (name: string, email: string, extra: Record<string, unknown> = {}) => ({
  name,
  email,
  phone: '+55 21 99999-0000',
  resumeText: 'Atendimento por WhatsApp numa loja por dois anos.',
  assessmentAnswer: 'Entendo! Posso ligar na terça?',
  ...extra,
})
