import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoreStore } from '../../core/store.js'
import { openTestDatabase, testDatabaseUrl } from '../../db/test-database.js'
import { createTestVault } from '../../security/testing.js'
import { ids, person } from '../testing.js'
import type { Campaign, EmailSend } from './model.js'
import { defaultPlan } from './plan.js'
import { createPostgresTrackEmailRepository } from './postgres.js'
import type { TrackEmailRepository } from './repository.js'

const campaignId = '00000000-0000-4000-9600-000000000001'

const campaign = (overrides: Partial<Campaign> = {}): Campaign => ({
  id: campaignId,
  trackId: 'pilot',
  name: 'Campanha de dezembro',
  scenarioKeys: ['invoice', 'password'],
  audience: { kind: 'teams', teamIds: [ids.sales] },
  plan: { ...defaultPlan, sendDays: [1, 3] },
  status: 'draft',
  createdBy: ids.peopleLead,
  createdAt: '2026-12-10T12:00:00.000Z',
  startedBy: null,
  startedAt: null,
  round: 0,
  nextRoundAt: null,
  ...overrides,
})

const send = (id: string, overrides: Partial<EmailSend> = {}): EmailSend => ({
  id: `00000000-0000-4000-9700-${id.padStart(12, '0')}`,
  campaignId,
  personId: ids.ana,
  kind: 'bait',
  stepId: 'email-1',
  round: 1,
  scenarioKey: 'invoice',
  token: `token-${id}`,
  scheduledFor: `2026-12-1${id}T13:00:00.000Z`,
  state: 'scheduled',
  sentAt: null,
  test: false,
  review: null,
  ...overrides,
})

describe.skipIf(!testDatabaseUrl)('postgres track e-mail repository', () => {
  let close: () => Promise<void>
  let repository: TrackEmailRepository

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    const core = new CoreStore(db.pool, await createTestVault(db.pool))
    await core.upsertPerson(person(ids.peopleLead, 'Gente Teste'))
    await core.upsertPerson(person(ids.ana, 'Ana Teste'))
    await core.upsertPerson(person(ids.bruno, 'Bruno Teste'))
    repository = createPostgresTrackEmailRepository(db.pool)
  })

  afterAll(async () => {
    await close()
  })

  it('saves a campaign with its audience and plan, then its start', async () => {
    await repository.saveCampaign(campaign())
    expect(await repository.findCampaign(campaignId)).toEqual(campaign())
    const started = campaign({
      status: 'running',
      startedBy: ids.peopleLead,
      startedAt: '2026-12-11T12:00:00.000Z',
      round: 1,
      nextRoundAt: '2027-03-11T12:00:00.000Z',
      audience: { kind: 'security_trained' },
    })
    await repository.saveCampaign(started)
    expect(await repository.listCampaigns()).toEqual([started])
    expect(await repository.findCampaign('not-a-campaign')).toBeUndefined()
  })

  it('saves sends, finds them by token and filters by campaign and person', async () => {
    await repository.saveSend(send('1'))
    await repository.saveSend(send('2', { personId: ids.bruno }))
    await repository.saveSend(send('3', { campaignId: null, test: true }))
    const sent = send('1', { state: 'sent', sentAt: '2026-12-11T13:00:01.000Z' })
    await repository.saveSend(sent)
    expect(await repository.findSendByToken('token-1')).toEqual(sent)
    expect(await repository.findSendByToken('unknown')).toBeUndefined()
    expect((await repository.listSends({ campaignId })).map((item) => item.id)).toEqual([
      send('1').id,
      send('2').id,
    ])
    expect((await repository.listSends({ personId: ids.ana })).map((item) => item.id)).toEqual([
      send('1').id,
      send('3').id,
    ])
    expect(await repository.listSends()).toHaveLength(3)
    expect(await repository.listSends({ campaignId: 'not-a-campaign' })).toEqual([])
  })

  it('adds a step send once per person and round, and keeps plain e-mails without a scenario', async () => {
    const plain = send('4', { kind: 'plain', scenarioKey: null, stepId: 'email-2', token: 'token-4' })
    expect(await repository.addSend(plain)).toBe(true)
    expect(await repository.addSend({ ...plain, id: send('5').id, token: 'token-5' })).toBe(false)
    expect(await repository.addSend({ ...plain, id: send('6').id, token: 'token-6', round: 2 })).toBe(true)
    expect(await repository.findSendByToken('token-4')).toEqual(plain)
  })

  it('records each outcome kind once per send', async () => {
    const id = send('1').id
    expect(await repository.addOutcome({ sendId: id, kind: 'clicked', at: '2026-12-11T14:00:00.000Z' })).toBe(
      true,
    )
    expect(await repository.addOutcome({ sendId: id, kind: 'clicked', at: '2026-12-11T15:00:00.000Z' })).toBe(
      false,
    )
    expect(
      await repository.addOutcome({ sendId: id, kind: 'reported', at: '2026-12-11T16:00:00.000Z' }),
    ).toBe(true)
    expect(await repository.listOutcomes([id])).toEqual([
      { sendId: id, kind: 'clicked', at: '2026-12-11T14:00:00.000Z' },
      { sendId: id, kind: 'reported', at: '2026-12-11T16:00:00.000Z' },
    ])
    expect(await repository.listOutcomes([send('2').id])).toEqual([])
    expect(await repository.listOutcomes([])).toEqual([])
    expect(await repository.listOutcomes()).toHaveLength(2)
  })

  it('keeps the review of a send, the switches and the history, newest first', async () => {
    await repository.saveSend(send('7', { stepId: 'email-7', review: 'pending' }))
    const find = async () => (await repository.listSends()).find((item) => item.id === send('7').id)
    const kept = await find()
    expect(kept?.review).toBe('pending')
    await repository.saveSend({ ...send('7', { stepId: 'email-7' }), review: 'approved' })
    expect((await find())?.review).toBe('approved')

    expect(await repository.settings()).toEqual({ paused: false, review: false })
    await repository.saveSettings({ paused: true, review: false })
    await repository.saveSettings({ paused: true, review: true })
    expect(await repository.settings()).toEqual({ paused: true, review: true })

    const event = (n: number) => ({
      id: `00000000-0000-4000-9800-00000000000${n}`,
      at: `2026-12-1${n}T12:00:00.000Z`,
      kind: 'scheduled' as const,
      trackId: n === 2 ? null : 'pilot',
      stepId: n === 3 ? 'hello' : null,
      scenarioKey: null,
      actorId: n === 1 ? ids.peopleLead : null,
      count: n,
    })
    for (const n of [1, 2, 3]) await repository.addEvent(event(n))
    expect(await repository.listEvents(2, 'pilot')).toEqual([event(3), event(2)])
    expect(await repository.listEvents(5, 'other')).toEqual([event(2)])
  })
})
