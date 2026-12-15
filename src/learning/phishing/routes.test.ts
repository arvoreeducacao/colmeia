import { describe, expect, it } from 'vitest'
import { securityTrackId } from '../curriculum/index.js'
import { createLearningModule } from '../index.js'
import { InMemoryLearningRepository } from '../repository.js'
import { asViewer, employee, ids, memoryPeople, memoryTimeline, peopleTeam, person } from '../testing.js'
import type { OutboundEmail } from './send-provider.js'

function setup() {
  const sent: OutboundEmail[] = []
  const learning = createLearningModule({
    people: memoryPeople([person(ids.peopleLead, 'Lia Fontes'), person(ids.bruno, 'Bruno Tavares')]),
    timeline: memoryTimeline(),
    config: { orgDomain: 'example.com' },
    phishing: {
      sendingEnabled: true,
      provider: 'cloudflare',
      senderDomains: ['example-pagamentos.net'],
      publicUrl: 'https://public.example.com',
      appUrl: 'https://app.example.com',
    },
    sendProvider: {
      id: 'cloudflare',
      async send(email) {
        sent.push(email)
        return { delivered: true, dryRun: false }
      },
    },
    now: () => new Date('2026-12-15T15:00:00.000Z'),
  })
  const json = (body: unknown) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { learning, sent, json, as: (viewer = peopleTeam) => asViewer(learning.routes, viewer) }
}

describe('phishing routes', () => {
  it('serves the board to the people team and 403 to everyone else', async () => {
    const { as } = setup()
    expect((await as(employee).request('/phishing')).status).toBe(403)
    const board = await (await as().request('/phishing')).json()
    expect(board.sending).toEqual({ enabled: true, provider: 'cloudflare', testOnly: false })
    expect(board.scenarios).toHaveLength(5)
  })

  it('creates, starts, pauses, resumes and finishes a campaign', async () => {
    const { as, json } = setup()
    const created = await as().request(
      '/phishing/campaigns',
      json({
        name: 'Piloto',
        scenarioKeys: ['billing-overdue'],
        audience: { kind: 'everyone' },
        plan: { windowDays: 5 },
      }),
    )
    expect(created.status).toBe(201)
    const { id } = await created.json()
    for (const [step, status] of [
      ['start', 'running'],
      ['pause', 'paused'],
      ['resume', 'running'],
      ['finish', 'finished'],
    ] as const) {
      const response = await as().request(`/phishing/campaigns/${id}/${step}`, { method: 'POST' })
      expect((await response.json()).status).toBe(status)
    }
    expect((await as().request(`/phishing/campaigns/${id}/start`, { method: 'POST' })).status).toBe(409)
    const edit = await as().request(`/phishing/campaigns/${id}`, {
      ...json({ name: 'Piloto', scenarioKeys: ['billing-overdue'], audience: { kind: 'everyone' } }),
      method: 'PUT',
    })
    expect(edit.status).toBe(409)
    expect((await as().request('/phishing/campaigns/missing/start', { method: 'POST' })).status).toBe(404)
  })

  it('rejects a bad body and a campaign without a known scenario', async () => {
    const { as, json } = setup()
    expect((await as().request('/phishing/campaigns', json({ name: '' }))).status).toBe(400)
    const unknown = await as().request(
      '/phishing/campaigns',
      json({ name: 'X', scenarioKeys: ['nope'], audience: { kind: 'everyone' } }),
    )
    expect(unknown.status).toBe(422)
    const base = { name: 'X', scenarioKeys: ['billing-overdue'], audience: { kind: 'everyone' } }
    for (const plan of [{ emailsPerPerson: 0 }, { sendDays: [] }, { endHour: 30 }, { everyMonths: 2 }]) {
      expect((await as().request('/phishing/campaigns', json({ ...base, plan }))).status).toBe(400)
    }
    const empty = await as().request(
      '/phishing/campaigns',
      json({ ...base, plan: { startHour: 18, endHour: 9 } }),
    )
    expect(await empty.json()).toEqual({ error: 'invalid_plan' })
    const edited = await as().request('/phishing/campaigns/missing', { ...json(base), method: 'PUT' })
    expect(edited.status).toBe(404)
    expect((await as().request('/phishing/test', json({}))).status).toBe(400)
  })

  it('sends a test to me and serves the public page without a session', async () => {
    const { as, json, learning, sent } = setup()
    const test = await as().request('/phishing/test', json({ scenarioKey: 'billing-overdue' }))
    expect(await test.json()).toMatchObject({ delivered: true })
    const token = sent[0]?.html.match(/phishing\/([\w-]+)/)?.[1] ?? ''
    const page = await learning.publicRoutes.request(`/${token}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    const html = await page.text()
    expect(html).toContain('Essa era uma isca de treino')
    expect(html).toContain(`action="./${token}/report"`)
    expect(html).not.toContain('name="password"')
    expect(html).toContain('href="https://app.example.com/me/tracks/security/lessons/email-attachment"')

    const reported = await learning.publicRoutes.request(`/${token}/report`, { method: 'POST' })
    expect(reported.status).toBe(303)
    expect(reported.headers.get('location')).toBe(`../${token}`)
    expect(await (await learning.publicRoutes.request(`/${token}`)).text()).toContain(
      'Você reportou esta isca',
    )

    const submitted = await learning.publicRoutes.request(`/${token}/submit`, { method: 'POST' })
    expect(submitted.headers.get('location')).toBe(
      'https://app.example.com/me/tracks/security/lessons/email-attachment',
    )
  })

  it('answers an unknown or malformed token with the invalid page', async () => {
    const { learning } = setup()
    expect((await learning.publicRoutes.request('/short')).status).toBe(404)
    expect((await learning.publicRoutes.request('/aaaaaaaaaaaaaaaaaaaa')).status).toBe(404)
    expect(
      (await learning.publicRoutes.request('/aaaaaaaaaaaaaaaaaaaa/report', { method: 'POST' })).status,
    ).toBe(404)
    expect(
      (await learning.publicRoutes.request('/aaaaaaaaaaaaaaaaaaaa/submit', { method: 'POST' })).status,
    ).toBe(404)
  })

  it('reads the Security track completions the learning module records', async () => {
    const repository = new InMemoryLearningRepository()
    await repository.addTrackCompletion({
      id: 'done-1',
      personId: ids.bruno,
      trackId: securityTrackId,
      completedAt: '2026-12-01T12:00:00.000Z',
    })
    await repository.addTrackCompletion({
      id: 'done-2',
      personId: ids.peopleLead,
      trackId: 'welcome',
      completedAt: '2026-12-01T12:00:00.000Z',
    })
    const learning = createLearningModule({
      people: memoryPeople([person(ids.peopleLead, 'Lia Fontes'), person(ids.bruno, 'Bruno Tavares')]),
      timeline: memoryTimeline(),
      repository,
    })
    const board = await (await asViewer(learning.routes, peopleTeam).request('/phishing')).json()
    expect(board.securityTrained).toBe(1)
    expect(await repository.listTrackCompletions(securityTrackId)).toHaveLength(1)
    expect(await repository.listTrackCompletions()).toHaveLength(2)
  })
})
