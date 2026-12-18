import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { referralText } from '../../slack/referral-notice.js'
import { candidate, createHarness, type Harness } from '../test-harness.js'
import type { ReferralNews } from './service.js'

describe('the referral notice in Slack', () => {
  const base = { referrerId: people.analyst, candidateName: 'Renata Lima', openingTitle: 'SDR' }

  it('tells the step and never the reason the person stopped', () => {
    expect(referralText({ kind: 'moved', ...base, stage: 'Prova de IA' }, 'https://x/me/referrals')).toBe(
      [
        '*Renata Lima*, que você indicou para *SDR*, passou para a etapa prova de IA.',
        '<https://x/me/referrals|Ver as minhas indicações>',
      ].join('\n'),
    )
    const stopped = referralText(
      { kind: 'stopped', ...base, stage: 'Prova de IA', at: '2026-11-20T15:00:00Z', feedbackSent: true },
      'u',
    )
    expect(stopped).toBe(
      [
        '*Renata Lima*, que você indicou para *SDR*, parou na etapa prova de IA em 20/11. A pessoa recebeu um retorno da Colmeia.',
        'Obrigado pela indicação.',
      ].join('\n'),
    )
    expect(referralText({ kind: 'hired', ...base }, 'u')).toContain('A contratação de *Renata Lima*')
  })
})

describe.skipIf(!testDatabaseUrl)('a person of the company refers someone', () => {
  let h: Harness
  let clock = new Date('2026-12-16T13:00:00Z')
  const news: ReferralNews[] = []
  let opening = { id: '', slug: '' }
  let token = ''
  let referralId = ''

  beforeAll(async () => {
    h = await createHarness({}, { now: () => clock, baseUrl: 'https://people.example.com' })
    h.recruiting.onReferralNews(async (item) => {
      news.push(item)
      return true
    })
    opening = await h.openOpening()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  const stageKeys = async () => {
    const { rows } = await h.pool.query<{ stages: { key: string; name: string }[] }>(
      'SELECT stages FROM recruiting_openings WHERE id = $1',
      [opening.id],
    )
    return rows[0]?.stages ?? []
  }

  it('sends the opening link to the referred person and lists the referral', async () => {
    const created = await h.call(people.analyst, 'POST', '/referrals', {
      openingId: opening.id,
      name: 'Renata Lima',
      email: 'renata@example.com',
      note: 'Trabalhamos juntas numa editora.',
    })
    expect(created.status).toBe(201)
    referralId = created.body.referral.id
    expect(created.body.referral).toMatchObject({ name: 'Renata Lima', state: 'invited', stage: null })
    const mail = h.messenger.sent.at(-1)
    expect(mail).toMatchObject({ channel: 'email', to: 'renata@example.com', senderId: people.analyst })
    expect(mail?.subject).toMatch(/^Davi indicou você para a vaga de /)
    const link = mail?.body.match(/https:\/\/people\.example\.com\/careers\/([\w-]+)\?ref=([\w-]+)/)
    expect(link?.[1]).toBe(opening.slug)
    token = link?.[2] as string
    const mine = await h.call(people.analyst, 'GET', '/referrals')
    expect(mine.body.referrals).toEqual([expect.objectContaining({ id: referralId, state: 'invited' })])
    expect(mine.body.openings).toEqual([expect.objectContaining({ id: opening.id })])
    expect((await h.call(people.peer, 'GET', '/referrals')).body.referrals).toEqual([])
  })

  it('sends a new link only to the referrer and only before the person applies', async () => {
    expect((await h.call(people.peer, 'POST', `/referrals/${referralId}/resend`)).status).toBe(404)
    const resent = await h.call(people.analyst, 'POST', `/referrals/${referralId}/resend`)
    expect(resent.status).toBe(200)
    const link = h.messenger.sent.at(-1)?.body.match(/\?ref=([\w-]+)/)
    expect(link?.[1]).not.toBe(token)
    expect(
      (await h.app.request(`/public/recruiting/referrals/${token}?opening=${opening.slug}`)).status,
    ).toBe(404)
    token = link?.[1] as string
  })

  it('refuses the same person twice and a person referring themselves', async () => {
    const again = await h.call(people.peer, 'POST', '/referrals', {
      openingId: opening.id,
      name: 'Renata Lima',
      email: 'RENATA@example.com',
    })
    expect(again.status).toBe(409)
    const self = await h.call(people.peer, 'POST', '/referrals', {
      openingId: opening.id,
      name: 'Eva',
      email: 'eva@example.com',
    })
    expect(self.status).toBe(400)
  })

  it('shows who referred on the public page only with the right link', async () => {
    const shown = await h.app.request(`/public/recruiting/referrals/${token}?opening=${opening.slug}`)
    expect(shown.status).toBe(200)
    expect(await shown.json()).toEqual({ referrerName: 'Davi' })
    expect((await h.app.request(`/public/recruiting/referrals/${token}?opening=other`)).status).toBe(404)
  })

  it('ties the application to the referrer when the person applies by the link', async () => {
    const applied = await h.apply(
      opening.slug,
      candidate('Renata Lima', 'renata@example.com', { referral: token }),
    )
    expect(applied.ok).toBe(true)
    const applicationId = await h.applicationIdOf('renata@example.com')
    const { rows } = await h.pool.query<{ source: string }>(
      'SELECT source FROM recruiting_applications WHERE id = $1',
      [applicationId],
    )
    expect(rows[0]?.source).toBe('referral')
    const mine = await h.call(people.analyst, 'GET', '/referrals')
    expect(mine.body.referrals[0]).toMatchObject({ state: 'active', step: 1 })
    expect(
      (await h.app.request(`/public/recruiting/referrals/${token}?opening=${opening.slug}`)).status,
    ).toBe(404)
    expect(await h.recruiting.referrals.sweep()).toBe(0)
  })

  it('shows who referred and why only to the people team and the leader of the opening', async () => {
    const applicationId = await h.applicationIdOf('renata@example.com')
    const path = `/referrals/applications/${applicationId}`
    const expected = { referrerName: 'Davi', note: 'Trabalhamos juntas numa editora.', linkedinUrl: null }
    expect((await h.call(people.peopleTeam, 'GET', path)).body.referral).toEqual(expected)
    expect((await h.call(people.manager, 'GET', path)).body.referral).toEqual(expected)
    expect((await h.call(people.analyst, 'GET', path)).status).toBe(404)
  })

  it('tells the referrer each step, and only the step and the date when the person stops', async () => {
    const applicationId = await h.applicationIdOf('renata@example.com')
    const stages = await stageKeys()
    await h.pool.query('UPDATE recruiting_applications SET stage = $2 WHERE id = $1', [
      applicationId,
      stages[1]?.key,
    ])
    await h.recruiting.referrals.sweep()
    expect(news).toEqual([expect.objectContaining({ kind: 'moved', stage: stages[1]?.name })])
    news.length = 0
    await h.pool.query(
      `UPDATE recruiting_applications SET status = 'rejected', rejected_stage = stage,
         rejected_at = '2026-12-17T15:00:00Z', rejection_reason = 'Pouca prática com ligação', feedback_status = 'pending'
       WHERE id = $1`,
      [applicationId],
    )
    clock = new Date('2026-12-17T16:00:00Z')
    await h.recruiting.referrals.sweep()
    expect(news).toEqual([])
    await h.pool.query(`UPDATE recruiting_applications SET feedback_status = 'sent' WHERE id = $1`, [
      applicationId,
    ])
    await h.recruiting.referrals.sweep()
    expect(news).toEqual([
      expect.objectContaining({ kind: 'stopped', feedbackSent: true, at: '2026-12-17T15:00:00.000Z' }),
    ])
    await h.recruiting.referrals.sweep()
    expect(news).toHaveLength(1)
    const mine = await h.call(people.analyst, 'GET', '/referrals')
    expect(mine.body.referrals[0]).toMatchObject({ state: 'stopped', feedbackSent: true })
    expect(JSON.stringify([news, mine.body])).not.toContain('Pouca prática')
  })

  it('tells a stop without feedback after three days', async () => {
    const { referral } = (
      await h.call(people.peer, 'POST', '/referrals', {
        openingId: opening.id,
        name: 'Caio Prado',
        email: 'caio@example.com',
      })
    ).body
    const ref = h.messenger.sent.at(-1)?.body.match(/\?ref=([\w-]+)/)?.[1]
    await h.apply(opening.slug, candidate('Caio Prado', 'caio@example.com', { referral: ref }))
    const applicationId = await h.applicationIdOf('caio@example.com')
    await h.pool.query(
      `UPDATE recruiting_applications SET status = 'rejected', rejected_stage = stage, rejected_at = $2 WHERE id = $1`,
      [applicationId, clock.toISOString()],
    )
    news.length = 0
    await h.recruiting.referrals.sweep()
    expect(news).toEqual([])
    clock = new Date(clock.getTime() + 4 * 24 * 60 * 60 * 1000)
    await h.recruiting.referrals.sweep()
    expect(news).toEqual([
      expect.objectContaining({ kind: 'stopped', referrerId: people.peer, feedbackSent: false }),
    ])
    expect(referral.name).toBe('Caio Prado')
  })

  it('gives the people team the referrals of each open opening and how far they went', async () => {
    const funnel = await h.call(people.peopleTeam, 'GET', '/referrals/funnel')
    expect(funnel.status).toBe(200)
    expect(funnel.body.openings).toEqual([
      expect.objectContaining({
        openingId: opening.id,
        referrals: 2,
        applied: 2,
        passedScreening: 1,
        hired: 0,
      }),
    ])
    expect((await h.call(people.analyst, 'GET', '/referrals/funnel')).status).toBe(403)
  })
})
