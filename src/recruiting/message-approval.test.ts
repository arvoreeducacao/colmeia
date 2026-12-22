import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applicationSchema,
  conversationsSchema,
  openingDetailSchema,
  openingSetupSchema,
} from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { approvalOf, defaultMessageApproval } from './message-approval.js'
import type { CandidateMessenger, OutboundMessage } from './ports.js'
import { RecruitingStore } from './store.js'
import { candidate, createHarness, type Harness, NOW } from './test-harness.js'

describe('which messages wait for a person', () => {
  it('follows the company choice until the opening changes one of them', () => {
    expect(approvalOf({ messageApproval: {} }, defaultMessageApproval)).toEqual({
      outreach: true,
      conversation: true,
      feedback: true,
    })
    expect(approvalOf({ messageApproval: { conversation: false } }, defaultMessageApproval)).toEqual({
      outreach: true,
      conversation: false,
      feedback: true,
    })
    expect(
      approvalOf({ messageApproval: { feedback: false } }, { ...defaultMessageApproval, feedback: true }),
    ).toMatchObject({ feedback: false })
  })
})

describe.skipIf(!testDatabaseUrl)('messages to candidates that wait for a person', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  let clock = NOW
  let emailDown = false
  let applicants = 0
  const sent: OutboundMessage[] = []
  const notices: { personId: string; text: string }[] = []
  const messenger: CandidateMessenger = {
    async send(message) {
      if (emailDown && message.channel === 'email') throw new Error('mailbox is down')
      sent.push(message)
      return { externalId: `message-${sent.length}` }
    },
  }

  const choose = (as: string, kind: string, required: boolean | null) =>
    h.call(as, 'PUT', `/openings/${opening.id}/setup/message-approval`, { kind, required })
  const post = (path: string, body: unknown = {}) => h.call(people.peopleTeam, 'POST', path, body)
  const page = async (id: string, as = people.peopleTeam) =>
    applicationSchema.parse((await h.call(as, 'GET', `/applications/${id}`)).body)
  const record = async (id: string) =>
    (await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)).body
  const eventsOf = async (id: string): Promise<string[]> =>
    (await record(id)).events.map((event: { type: string }) => event.type)
  const waiting = async () =>
    (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/feedback`)).body
  const later = (ms: number) => {
    clock = new Date(clock.getTime() + ms)
  }

  const applicant = async (extra: Record<string, unknown> = {}) => {
    applicants += 1
    const email = `pessoa${applicants}@example.org`
    await h.apply(
      opening.slug,
      candidate(`Pessoa ${applicants}`, email, {
        phone: `+55 21 98888-00${String(applicants).padStart(2, '0')}`,
        ...extra,
      }),
    )
    return h.applicationIdOf(email)
  }
  const talking = async (body = 'Oi! Qual é o horário?') => {
    const id = await applicant()
    await h.recruiting.screening.screenPending()
    await h.recruiting.conversation.receiveMessage(id, { channel: 'whatsapp', body })
    return id
  }
  const rejected = async () => {
    const id = await applicant()
    await post(`/applications/${id}/reject`, { reason: 'Prefere vaga só remota' })
    return id
  }

  beforeAll(async () => {
    h = await createHarness({}, { messenger, now: () => clock, baseUrl: 'https://people.example.com' })
    h.recruiting.conversation.onCandidateNotice(async (personId, text) => {
      notices.push({ personId, text })
    })
    opening = await h.openOpening()
  }, 30_000)

  beforeEach(async () => {
    emailDown = false
    clock = NOW
    await h.pool.query("UPDATE recruiting_openings SET message_approval = '{}'")
    await h.pool.query('DELETE FROM recruiting_settings')
    await h.pool.query(
      "UPDATE recruiting_applications SET feedback_status = 'sent', feedback_due_at = NULL WHERE feedback_status = 'pending'",
    )
  })

  afterAll(async () => {
    await h.close()
  })

  it('lets only the people team set the company default, and openings follow it', async () => {
    const path = '/settings/message-approval'
    expect((await h.call(people.manager, 'GET', path)).status).toBe(403)
    expect((await h.call(people.manager, 'PUT', path, defaultMessageApproval)).status).toBe(403)
    expect((await h.call(people.peopleTeam, 'GET', path)).body).toEqual({ approval: defaultMessageApproval })
    expect((await h.call(people.peopleTeam, 'PUT', path, { feedback: false })).status).toBe(400)
    const approval = { outreach: true, conversation: false, feedback: true }
    expect((await h.call(people.peopleTeam, 'PUT', path, approval)).body).toEqual({ approval })
    const setup = await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/setup`)
    expect(openingSetupSchema.parse(setup.body).messageApproval).toEqual({
      now: approval,
      standard: approval,
    })
  })

  it('changes one kind on one opening and goes back to the company default', async () => {
    expect((await choose(people.peer, 'conversation', true)).status).toBe(404)
    expect((await choose(people.manager, 'conversation', false)).status).toBe(403)
    expect((await choose(people.manager, 'outreach', true)).status).toBe(200)
    await choose(people.manager, 'outreach', null)
    expect((await choose(people.peopleTeam, 'interview', true)).status).toBe(400)
    const changed = await choose(people.peopleTeam, 'conversation', false)
    expect(openingSetupSchema.parse(changed.body).messageApproval).toEqual({
      now: { outreach: true, conversation: false, feedback: true },
      standard: defaultMessageApproval,
    })
    await choose(people.peopleTeam, 'feedback', false)
    const back = await choose(people.peopleTeam, 'conversation', null)
    expect(openingSetupSchema.parse(back.body)).toMatchObject({
      messageApproval: { now: { conversation: true, feedback: false } },
    })
    expect(back.body.approvals.map((point: { id: string }) => point.id)).not.toContain('send_feedback')
  })

  it('answers the candidate by itself while the conversation needs nobody', async () => {
    await choose(people.peopleTeam, 'conversation', false)
    const before = sent.length
    const id = await talking()
    expect(sent.length).toBeGreaterThan(before)
    expect((await page(id)).waitingReply).toBeNull()
  })

  it('holds the reply, tells the people partner once and sends what the person approved', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await applicant()
    await h.recruiting.screening.screenPending()
    const before = sent.length
    const told = notices.length
    await h.recruiting.conversation.receiveMessage(id, { channel: 'whatsapp', body: 'Oi! Qual é o horário?' })
    expect(sent.length).toBe(before)
    const first = (await page(id)).waitingReply
    expect(first).toMatchObject({ channel: 'whatsapp', windowClosed: false })
    expect(first?.body).toBeTruthy()
    expect(notices.slice(told)).toEqual([
      {
        personId: people.peopleTeam,
        text: expect.stringContaining(`https://people.example.com/conversations?c=${id}`),
      },
    ])
    expect(notices.at(-1)?.text).not.toContain(first?.body)
    expect((await h.call(people.manager, 'GET', `/applications/${id}`)).body.waitingReply).toBeNull()

    await h.recruiting.conversation.receiveMessage(id, { channel: 'whatsapp', body: 'E o salário?' })
    const second = (await page(id)).waitingReply
    expect(second?.id).not.toBe(first?.id)
    expect(notices.length).toBe(told + 1)
    const inbox = conversationsSchema.parse((await h.call(people.peopleTeam, 'GET', '/conversations')).body)
    expect(inbox.conversations.find((row) => row.applicationId === id)?.replyWaiting).toBe(true)

    const stale = await post(`/applications/${id}/reply/approve`, { draftId: first?.id, text: 'Oi!' })
    expect(stale.status).toBe(409)
    const asManager = await h.call(people.manager, 'POST', `/applications/${id}/reply/approve`, {
      draftId: second?.id,
      text: 'Oi!',
    })
    expect(asManager.status).toBe(403)
    const approved = await post(`/applications/${id}/reply/approve`, {
      draftId: second?.id,
      text: 'O horário é das 9h às 18h.',
    })
    expect(approved.status).toBe(201)
    expect(sent.at(-1)).toMatchObject({ channel: 'whatsapp', body: 'O horário é das 9h às 18h.' })
    const after = await page(id)
    expect(after.waitingReply).toBeNull()
    expect(after.evidence.messages.at(-1)).toMatchObject({
      from: 'agent',
      text: 'O horário é das 9h às 18h.',
    })
    expect((await record(id)).application.takenOverBy).toBeNull()
    expect(await eventsOf(id)).toEqual(expect.arrayContaining(['reply_waiting', 'reply_approved']))
    const again = await post(`/applications/${id}/reply/approve`, { draftId: second?.id, text: 'Oi!' })
    expect(again.status).toBe(409)
  })

  it('moves the application only after the reply goes out', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await talking('Topo a faixa e o horário.')
    const stage = (await record(id)).application.stage
    expect(stage).toBe('conversation')
    const reply = (await page(id)).waitingReply
    await post(`/applications/${id}/reply/approve`, { draftId: reply?.id, text: reply?.body })
    expect((await record(id)).application.stage).not.toBe('conversation')
  })

  it('forgets the reply when a person moves or rejects the application', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const moved = await talking('Topo a faixa e o horário.')
    const reply = (await page(moved)).waitingReply
    await post(`/applications/${moved}/move`, { stage: 'assessment' })
    expect((await page(moved)).waitingReply).toBeNull()
    const before = sent.length
    const late = await post(`/applications/${moved}/reply/approve`, { draftId: reply?.id, text: 'Oi!' })
    expect(late.status).toBe(409)
    expect((await record(moved)).application.stage).toBe('assessment')

    const out = await talking()
    const other = (await page(out)).waitingReply
    await post(`/applications/${out}/reject`, { reason: 'Prefere vaga só remota' })
    const refused = await post(`/applications/${out}/reply/approve`, { draftId: other?.id, text: 'Oi!' })
    expect(refused.status).toBe(409)
    expect(sent.slice(before).some((message) => message.body === 'Oi!')).toBe(false)
  })

  it('waits for a person when someone with a phone writes by e-mail', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await applicant()
    await h.recruiting.screening.screenPending()
    const before = sent.length
    const stage = (await record(id)).application.stage
    await h.recruiting.conversation.receiveMessage(id, {
      channel: 'email',
      body: 'Topo a faixa e o horário.',
    })
    expect(sent.length).toBe(before)
    expect((await record(id)).application.stage).toBe(stage)
    expect((await page(id)).waitingReply).toMatchObject({ channel: 'email', windowClosed: true })
  })

  it('lists who waits for the first message by e-mail, and since when each person waits', async () => {
    const first = await applicant({ phone: null })
    await h.recruiting.screening.screenPending()
    const before = sent.length
    const answered = await talking()
    const inbox = conversationsSchema.parse((await h.call(people.peopleTeam, 'GET', '/conversations')).body)
    const rowOf = (id: string) => inbox.conversations.find((row) => row.applicationId === id)
    expect(rowOf(first)).toMatchObject({
      replyWaiting: true,
      unanswered: 0,
      last: { body: '', channel: 'email' },
    })
    expect(rowOf(first)?.waitingSince).toBe((await page(first)).waitingReply?.at)
    expect(rowOf(answered)).toMatchObject({ replyWaiting: true, unanswered: 1 })
    expect(rowOf(answered)?.waitingSince).toBe(rowOf(answered)?.last.at)
    expect(sent.slice(before).some((message) => message.channel === 'email')).toBe(false)
  })

  it('never sends an approved reply twice when it goes out and the record fails', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await talking()
    const reply = (await page(id)).waitingReply
    const before = sent.length
    const broken = vi.spyOn(RecruitingStore.prototype, 'addMessage').mockRejectedValueOnce(new Error('down'))
    await expect(
      post(`/applications/${id}/reply/approve`, { draftId: reply?.id, text: 'Oi!' }),
    ).rejects.toThrow()
    broken.mockRestore()
    expect(sent.length).toBe(before + 1)
    const again = await post(`/applications/${id}/reply/approve`, { draftId: reply?.id, text: 'Oi!' })
    expect(again.status).toBe(409)
    expect(sent.length).toBe(before + 1)
  })

  it('keeps the waiting reply when the agent cannot write the next one', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await talking()
    const reply = (await page(id)).waitingReply
    const broken = vi.spyOn(RecruitingStore.prototype, 'listEvents').mockRejectedValueOnce(new Error('down'))
    await expect(
      h.recruiting.conversation.receiveMessage(id, { channel: 'whatsapp', body: 'E o salário?' }),
    ).rejects.toThrow()
    broken.mockRestore()
    expect((await page(id)).waitingReply?.id).toBe(reply?.id)
  })

  it('goes by e-mail when WhatsApp closed while the reply waited', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await talking()
    await h.pool.query(
      "UPDATE recruiting_messages SET sent_at = now() - interval '25 hours' WHERE application_id = $1",
      [id],
    )
    const reply = (await page(id)).waitingReply
    expect(reply).toMatchObject({ channel: 'email', windowClosed: true })
    await post(`/applications/${id}/reply/approve`, { draftId: reply?.id, text: reply?.body })
    expect(sent.at(-1)).toMatchObject({ channel: 'email', body: reply?.body })
  })

  it('keeps the reply waiting when the message does not go out', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await talking()
    await h.pool.query(
      "UPDATE recruiting_messages SET sent_at = now() - interval '25 hours' WHERE application_id = $1",
      [id],
    )
    const reply = (await page(id)).waitingReply
    emailDown = true
    await expect(
      post(`/applications/${id}/reply/approve`, { draftId: reply?.id, text: 'Oi!' }),
    ).rejects.toThrow()
    emailDown = false
    expect((await page(id)).waitingReply?.id).toBe(reply?.id)
    const retried = await post(`/applications/${id}/reply/approve`, { draftId: reply?.id, text: 'Oi!' })
    expect(retried.status).toBe(201)
  })

  it('forgets the reply when the person discards it or takes over the conversation', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const discarded = await talking()
    const reply = (await page(discarded)).waitingReply
    const before = sent.length
    expect((await post(`/applications/${discarded}/reply/discard`, { draftId: reply?.id })).status).toBe(200)
    expect((await post(`/applications/${discarded}/reply/discard`, { draftId: reply?.id })).status).toBe(409)
    expect((await page(discarded)).waitingReply).toBeNull()
    const held = await talking()
    expect((await page(held)).waitingReply).not.toBeNull()
    await post(`/applications/${held}/takeover`)
    expect((await page(held)).waitingReply).toBeNull()
    expect(sent.length).toBeGreaterThanOrEqual(before)
  })

  it('keeps the waiting reply sealed in the database', async () => {
    await choose(people.peopleTeam, 'conversation', true)
    const id = await talking()
    const reply = (await page(id)).waitingReply
    const { rows } = await h.pool.query<{ body: string }>(
      'SELECT body FROM recruiting_reply_drafts WHERE application_id = $1',
      [id],
    )
    expect(rows[0]?.body).not.toContain(reply?.body as string)
  })

  it('sends a rejection only after a person reads it, with ten seconds to undo', async () => {
    const id = await rejected()
    const item = (await waiting()).items.find((entry: { id: string }) => entry.id === id)
    expect(item).toMatchObject({ approved: false, sendsAt: null, failed: false, byAgent: false })
    later(48 * 60 * 60 * 1000)
    await h.recruiting.funnel.sendDueFeedback()
    expect(await eventsOf(id)).not.toContain('feedback_sent')
    expect((await h.call(people.manager, 'GET', `/openings/${opening.id}/feedback`)).status).toBe(403)

    const text = 'Obrigado pela conversa. Seguimos com outra pessoa.'
    const approved = await post(`/applications/${id}/feedback/approve`, { text })
    expect(Date.parse(approved.body.sendsAt) - clock.getTime()).toBe(10_000)
    later(5_000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(0)
    await post(`/applications/${id}/feedback/hold`)
    later(60_000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(0)

    await post(`/applications/${id}/feedback/approve`, { text })
    later(10_000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(1)
    expect(sent.at(-1)).toMatchObject({ channel: 'email', body: text })
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(0)
    const event = (await record(id)).events.findLast((e: { type: string }) => e.type === 'feedback_sent')
    expect(event).toMatchObject({ actor: { id: people.peopleTeam }, byAgent: false })
    expect((await post(`/applications/${id}/feedback/approve`, { text })).status).toBe(409)
  })

  it('sends the rejection by itself one hour later when the opening asks for that', async () => {
    await choose(people.peopleTeam, 'feedback', false)
    const id = await rejected()
    const detail = openingDetailSchema.parse(
      (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}`)).body,
    )
    expect(detail.decisions.some((decision) => decision.title.includes('devolutiva'))).toBe(false)
    later(59 * 60 * 1000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(0)
    later(60 * 1000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(1)
    const event = (await record(id)).events.findLast((e: { type: string }) => e.type === 'feedback_sent')
    expect(event).toMatchObject({ byAgent: true })
  })

  it('stops a rejection that was going by itself when the opening starts to ask for approval', async () => {
    await choose(people.peopleTeam, 'feedback', false)
    const id = await rejected()
    await choose(people.peopleTeam, 'feedback', true)
    later(2 * 60 * 60 * 1000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(0)
    const item = (await waiting()).items.find((entry: { id: string }) => entry.id === id)
    expect(item).toMatchObject({ sendsAt: null, approved: false })
  })

  it('brings the rejection back to the list when it does not go out', async () => {
    const id = await rejected()
    await post(`/applications/${id}/feedback/approve`, { text: 'Obrigado pela conversa.' })
    emailDown = true
    later(10_000)
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(0)
    const item = (await waiting()).items.find((entry: { id: string }) => entry.id === id)
    expect(item).toMatchObject({ failed: true, approved: false, text: 'Obrigado pela conversa.' })
  })

  it('marks a rejection as sent when only the record of the message fails', async () => {
    const id = await rejected()
    await post(`/applications/${id}/feedback/approve`, { text: 'Obrigado pela conversa.' })
    later(10_000)
    const before = sent.length
    const broken = vi.spyOn(RecruitingStore.prototype, 'addMessage').mockRejectedValueOnce(new Error('down'))
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(1)
    broken.mockRestore()
    expect(sent.length).toBe(before + 1)
    expect(await eventsOf(id)).toContain('feedback_sent')
    expect((await waiting()).items.some((entry: { id: string }) => entry.id === id)).toBe(false)
  })

  it('refuses to undo a rejection that is leaving, and brings it back when nobody knows if it left', async () => {
    const id = await rejected()
    await h.pool.query('UPDATE recruiting_applications SET feedback_claimed_at = $2 WHERE id = $1', [
      id,
      clock.toISOString(),
    ])
    const listed = async () => (await waiting()).items.find((entry: { id: string }) => entry.id === id)
    expect(await listed()).toBeUndefined()
    const text = 'Obrigado pela conversa.'
    expect((await post(`/applications/${id}/feedback/keep`)).status).toBe(409)
    expect((await post(`/applications/${id}/feedback/hold`)).status).toBe(409)
    expect((await post(`/applications/${id}/feedback/approve`, { text })).status).toBe(409)
    expect((await record(id)).application.status).toBe('rejected')
    later(5 * 60 * 1000)
    await h.recruiting.funnel.sendDueFeedback()
    expect(await listed()).toBeUndefined()
    later(6 * 60 * 1000)
    await h.recruiting.funnel.sendDueFeedback()
    expect(await listed()).toMatchObject({ failed: true, approved: false })
  })

  it('goes back to leaving by itself when the person undoes an early send', async () => {
    await choose(people.peopleTeam, 'feedback', false)
    const id = await rejected()
    await post(`/applications/${id}/feedback/approve`, { text: 'Obrigado pela conversa.' })
    const held = await post(`/applications/${id}/feedback/hold`)
    expect(Date.parse(held.body.sendsAt) - clock.getTime()).toBe(60 * 60 * 1000)
  })

  it('keeps the person in the process instead of rejecting', async () => {
    const id = await rejected()
    await post(`/applications/${id}/feedback/approve`, { text: 'Obrigado pela conversa.' })
    const kept = await post(`/applications/${id}/feedback/keep`)
    expect(kept.body.application.status).toBe('active')
    later(60_000)
    await h.recruiting.funnel.sendDueFeedback()
    expect(await eventsOf(id)).not.toContain('feedback_sent')
    expect((await post(`/applications/${id}/feedback/keep`)).status).toBe(409)
  })
})
