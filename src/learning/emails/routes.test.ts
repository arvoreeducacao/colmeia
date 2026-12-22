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
    trackEmails: {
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

const bait = (id: string, scenarioKeys = ['billing-overdue']) => ({
  id,
  kind: 'email',
  title: `Isca ${id}`,
  email: { type: 'bait', scenarioKeys },
})

describe('track e-mail routes', () => {
  it('serves the board to the people team and 403 to everyone else', async () => {
    const { as } = setup()
    expect((await as(employee).request('/emails')).status).toBe(403)
    expect((await as().request('/phishing')).status).toBe(404)
    const board = await (await as().request('/emails')).json()
    expect(board.sending).toEqual({
      enabled: true,
      provider: 'cloudflare',
      testOnly: false,
      plainReady: false,
    })
    expect(board.scenarios).toHaveLength(5)
    expect(board.people.map((item: { name: string }) => item.name)).toEqual(['Bruno Tavares', 'Lia Fontes'])
  })

  it('creates a track of e-mails, then starts, pauses, resumes and finishes its e-mails', async () => {
    const { as, json } = setup()
    const created = await as().request(
      '/tracks',
      json({
        title: 'Piloto de janeiro',
        audience: { kind: 'everyone' },
        emailPlan: { windowDays: 5 },
        steps: [bait('first'), bait('second')],
      }),
    )
    expect(created.status).toBe(201)
    const track = await created.json()
    expect(track).toMatchObject({ id: 'piloto-de-janeiro', required: false })
    expect(track.units[0].steps.map((step: { id: string }) => step.id)).toEqual(['first', 'second'])
    for (const [step, status] of [
      ['start', 'running'],
      ['pause', 'paused'],
      ['resume', 'running'],
      ['finish', 'finished'],
    ] as const) {
      const response = await as().request(`/tracks/${track.id}/emails/${step}`, { method: 'POST' })
      expect((await response.json()).status).toBe(status)
    }
    expect((await as().request(`/tracks/${track.id}/emails/finish`, { method: 'POST' })).status).toBe(409)
    expect((await as().request(`/tracks/${track.id}/emails/jump`, { method: 'POST' })).status).toBe(404)
    expect((await as().request('/tracks/missing/emails/start', { method: 'POST' })).status).toBe(404)
    expect((await as(employee).request(`/tracks/${track.id}/emails/start`, { method: 'POST' })).status).toBe(
      403,
    )
    const overview = await (await as().request('/tracks')).json()
    const pilot = overview.find((item: { id: string }) => item.id === track.id)
    expect(pilot).toMatchObject({ hasLessons: false, emails: { steps: 2, status: 'finished', round: 1 } })
    expect(pilot.units[0].steps[0]).toEqual({
      id: 'first',
      title: 'Isca first',
      kind: 'email',
      email: { type: 'bait', scenarioKeys: ['billing-overdue'] },
    })
  })

  it('locks the e-mails, the plan and the audience of a track while its e-mails run', async () => {
    const { as, json } = setup()
    const settings = await (await as().request('/tracks/security/settings')).json()
    expect(settings).toMatchObject({ hasLessons: true, locked: false, audience: { kind: 'everyone' } })
    const units = settings.units.map((unit: { id: string; steps: { kind: string; id: string }[] }) => ({
      id: unit.id,
      steps: unit.steps.map((step) => ({ kind: 'lesson', id: step.id })),
    }))
    units.at(-1).steps.push(bait('after-training'))
    const put = (body: unknown) => as().request('/tracks/security/settings', { ...json(body), method: 'PUT' })
    const body = { ...settings, units }
    expect((await put(body)).status).toBe(200)
    expect((await as().request('/tracks/security/emails/start', { method: 'POST' })).status).toBe(200)
    expect((await as().request('/tracks/security/settings')).ok).toBe(true)
    expect((await (await as().request('/tracks/security/settings')).json()).locked).toBe(true)
    const wider = await put({ ...body, audience: { kind: 'leaders' } })
    expect(await wider.json()).toEqual({ error: 'emails_running' })
    expect((await put({ ...body, title: 'Segurança 2027' })).status).toBe(200)
    const mine = await (await asViewer(setup().learning.routes, employee).request('/me')).json()
    expect(JSON.stringify(mine)).not.toContain('after-training')
  })

  it('rejects a bad body, an unknown bait and a plan that does not close', async () => {
    const { as, json } = setup()
    const base = { title: 'X', audience: { kind: 'everyone' }, emailPlan: {}, steps: [bait('a')] }
    expect((await as().request('/tracks', json({ title: '' }))).status).toBe(400)
    expect((await as().request('/tracks', json({ ...base, steps: [] }))).status).toBe(400)
    const unknown = await as().request('/tracks', json({ ...base, steps: [bait('a', ['nope'])] }))
    expect(await unknown.json()).toEqual({ error: 'unknown_scenario' })
    for (const emailPlan of [
      { sendDays: [] },
      { endHour: 30 },
      { everyMonths: 2 },
      { startHour: 18, endHour: 9 },
    ]) {
      expect((await as().request('/tracks', json({ ...base, emailPlan }))).status).toBe(400)
    }
    const overlap = await as().request(
      '/tracks',
      json({ ...base, emailPlan: { gapDays: 30, everyMonths: 1 }, steps: [bait('a'), bait('b')] }),
    )
    expect(await overlap.json()).toEqual({ error: 'invalid_plan' })
    const plain = await as().request(
      '/tracks',
      json({
        ...base,
        steps: [
          {
            id: 'note',
            kind: 'email',
            title: 'Aviso',
            email: { type: 'plain', subject: 'Oi', body: ['Olá'] },
          },
        ],
      }),
    )
    const { id } = await plain.json()
    expect(await (await as().request(`/tracks/${id}/emails/start`, { method: 'POST' })).json()).toEqual({
      error: 'no_sender',
    })
    const trained = await as().request('/tracks/security/settings', {
      ...json({
        ...(await (await as().request('/tracks/security/settings')).json()),
        audience: { kind: 'security_trained' },
      }),
      method: 'PUT',
    })
    expect(await trained.json()).toEqual({ error: 'invalid_audience' })
    expect((await as().request('/emails/test', json({}))).status).toBe(400)
  })

  it('sends a test to me and serves the public page without a session', async () => {
    const { as, json, learning, sent } = setup()
    const test = await as().request('/emails/test', json({ scenarioKey: 'billing-overdue' }))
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
    const board = await (await asViewer(learning.routes, peopleTeam).request('/emails')).json()
    expect(board.securityTrained).toBe(1)
    expect(await repository.listTrackCompletions(securityTrackId)).toHaveLength(1)
    expect(await repository.listTrackCompletions()).toHaveLength(2)
  })

  it('serves the e-mail screen of a track, its switches and its questions only to the people team', async () => {
    const { as, json } = setup()
    const put = (body: unknown) => ({ ...json(body), method: 'PUT' })
    const emails = `/tracks/${securityTrackId}/emails`
    for (const path of [emails, `/tracks/${securityTrackId}/content`])
      expect((await as(employee).request(path)).status).toBe(403)
    expect((await as(employee).request(`${emails}/settings`, put({ allPaused: true }))).status).toBe(403)
    expect((await as().request(`${emails}/settings`, put({}))).status).toBe(400)
    const changed = await (await as().request(`${emails}/settings`, put({ review: true }))).json()
    expect(changed).toMatchObject({ emails: null, settings: { allPaused: false, review: true } })
    expect((await as().request('/tracks/missing/emails')).status).toBe(404)
    expect((await as().request(`${emails}/groups/nope/approve`, { method: 'POST' })).status).toBe(409)
    expect((await as().request(`${emails}/groups/nope/burn`, { method: 'POST' })).status).toBe(404)
    expect((await as().request('/baits')).status).toBe(404)
    const content = await (await as().request(`/tracks/${securityTrackId}/content`)).json()
    expect(content.lessons).toHaveLength(28)
    expect(Object.keys(content.lessons[0].questions[0])).toEqual(['id', 'kind', 'prompt'])
  })

  it('keeps the approval of a track when its settings are saved, and records an opened link', async () => {
    const { as, json } = setup()
    const emails = `/tracks/${securityTrackId}/emails`
    await as().request(`${emails}/settings`, { ...json({ review: true }), method: 'PUT' })
    const settings = await (await as().request(`/tracks/${securityTrackId}/settings`)).json()
    const units = settings.units.map((unit: { id: string; steps: { id: string }[] }) => ({
      id: unit.id,
      steps: unit.steps.map((step) => ({ kind: 'lesson', id: step.id })),
    }))
    const saved = await as().request(`/tracks/${securityTrackId}/settings`, {
      ...json({ ...settings, units }),
      method: 'PUT',
    })
    expect(saved.status).toBe(200)
    expect((await (await as().request(emails)).json()).settings.review).toBe(true)
    expect((await as(employee).request('/me/emails/opened', json({ token: 'x' }))).status).toBe(400)
    const unknown = await as(employee).request('/me/emails/opened', json({ token: 'a'.repeat(32) }))
    expect(await unknown.json()).toEqual({ ok: false })
  })
})
