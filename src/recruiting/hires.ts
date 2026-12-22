import type { Reader } from '../security/audit.js'
import { type EmailFacts, parseGmailId } from './mailboxes.js'
import type { CandidateMessenger, MessageTemplate } from './ports.js'
import { DIRECT_HIRE_TEMPLATE, type RecruitingStore } from './store.js'

export type Hire = {
  applicationId: string
  candidateName: string
  email: string | null
  phone: string | null
  openingId: string
  openingTitle: string
  contract: 'clt' | 'pj' | 'internship' | 'temporary' | null
  teamId: string | null
  hiringManagerId: string
  requestedBy: string
  peoplePartnerId: string | null
  positionId?: string | null
  seniorityId?: string | null
  startDate?: string | null
}

export type HireMessage = {
  subject: string
  body: string
  whatsapp?: { text: string; template: MessageTemplate | null }
}

export type HireDelivery = { channel: 'email' | 'whatsapp'; whatsapp?: boolean }

export type HireChannel = 'email' | 'whatsapp'

export type HireConversationLine = {
  externalId?: string | null
  channel: HireChannel
  direction: 'inbound' | 'outbound'
  body: string
  byPerson: boolean
  at: string
}

export type RecruitingHires = {
  hire(applicationId: string): Promise<Hire | undefined>
  message(applicationId: string, message: HireMessage): Promise<HireDelivery>
  receive(
    applicationId: string,
    message: { body: string; externalId: string; channel?: HireChannel },
  ): Promise<boolean>
  conversation(applicationId: string): Promise<HireConversationLine[]>
  heldBy(applicationId: string): Promise<string | null>
  reply(applicationId: string, text: string, channel?: HireChannel): Promise<void>
  emailFacts?(externalId: string): Promise<EmailFacts | null>
  handTo(applicationId: string, personId: string, summary: string): Promise<void>
}

export class HireUnreachableError extends Error {
  constructor(readonly applicationId: string) {
    super(`no channel reaches the hire of application ${applicationId}`)
    this.name = 'HireUnreachableError'
  }
}

const WHATSAPP_WINDOW = 24 * 60 * 60 * 1000
const reader = (purpose: string): Reader => ({ agent: 'admission', purpose })

export function createRecruitingHires(deps: {
  store: RecruitingStore
  messenger: CandidateMessenger
  now?: () => Date
  emailFacts?: (externalId: string) => Promise<EmailFacts | null>
}): RecruitingHires {
  const { store, messenger } = deps
  const now = deps.now ?? (() => new Date())
  const load = async (applicationId: string) => {
    const application = await store.getApplication(applicationId)
    if (application?.status !== 'hired') return undefined
    const [opening, candidate] = await Promise.all([
      store.getOpening(application.openingId),
      store.getApplicant(application.id),
    ])
    if (!opening || !candidate) return undefined
    return { application, opening, candidate }
  }
  return {
    emailFacts: deps.emailFacts,
    async receive(applicationId, message) {
      if (await store.hasMessage(message.externalId)) return false
      await store.addMessage({
        applicationId,
        channel: message.channel ?? 'whatsapp',
        direction: 'inbound',
        body: message.body,
        externalId: message.externalId,
      })
      return true
    },
    async conversation(applicationId) {
      const history = await store.listMessages(reader('admission_conversation'), applicationId)
      return history.map((m) => ({
        externalId: m.externalId,
        channel: m.channel,
        direction: m.direction,
        body: m.body,
        byPerson: m.sentBy !== null,
        at: m.sentAt,
      }))
    },
    async heldBy(applicationId) {
      return (await store.getApplication(applicationId))?.takenOverBy ?? null
    },
    async reply(applicationId, text, channel = 'whatsapp') {
      const loaded = await load(applicationId)
      if (!loaded) throw new HireUnreachableError(applicationId)
      if (channel === 'email') {
        const history = await store.listMessages(reader('admission_message'), applicationId)
        const thread = history.findLast((m) => m.channel === 'email' && m.externalId?.startsWith('gmail:'))
        const to = await store.readApplicantContact(
          reader('admission_message'),
          loaded.application.id,
          'email',
        )
        if (!thread || !to) throw new HireUnreachableError(applicationId)
        const { externalId } = await messenger.send({
          channel: 'email',
          to,
          body: text,
          senderId: parseGmailId(thread.externalId)?.personId ?? loaded.opening.requestedBy,
          thread: thread.externalId,
        })
        await store.addMessage({
          applicationId,
          channel: 'email',
          direction: 'outbound',
          body: text,
          externalId,
        })
        return
      }
      if (!loaded.candidate.hasPhone) throw new HireUnreachableError(applicationId)
      const to = await store.readApplicantContact(reader('admission_message'), loaded.application.id, 'phone')
      if (!to) throw new HireUnreachableError(applicationId)
      const { externalId } = await messenger.send({ channel: 'whatsapp', to, body: text })
      await store.addMessage({
        applicationId,
        channel: 'whatsapp',
        direction: 'outbound',
        body: text,
        externalId,
      })
    },
    async handTo(applicationId, personId, summary) {
      await store.updateApplication(applicationId, {
        takenOverBy: personId,
        takenOverAt: now().toISOString(),
      })
      await store.addEvent({
        applicationId,
        type: 'taken_over',
        actorId: null,
        summary,
        data: { personId, by: 'agent' },
      })
    },
    async hire(applicationId) {
      const loaded = await load(applicationId)
      if (!loaded) return undefined
      const { application, opening, candidate } = loaded
      const direct =
        opening.flowTemplate === DIRECT_HIRE_TEMPLATE ? await store.directHireFacts(opening.id) : null
      const [email, phone] = await Promise.all([
        store.readApplicantContact(reader('admission_record'), application.id, 'email'),
        candidate.hasPhone
          ? store.readApplicantContact(reader('admission_record'), application.id, 'phone')
          : Promise.resolve(null),
      ])
      return {
        applicationId: application.id,
        candidateName: candidate.name,
        email,
        phone,
        openingId: opening.id,
        openingTitle: opening.title,
        contract: opening.draft?.contract ?? direct?.contract ?? null,
        teamId: opening.teamId,
        hiringManagerId: opening.hiringManagerId,
        requestedBy: opening.requestedBy,
        peoplePartnerId: opening.peoplePartnerId,
        positionId: direct?.positionId ?? null,
        seniorityId: direct?.seniorityId ?? null,
        startDate: direct?.startDate ?? null,
      }
    },
    async message(applicationId, message) {
      const loaded = await load(applicationId)
      if (!loaded) throw new HireUnreachableError(applicationId)
      const { application, opening, candidate } = loaded
      const history = await store.listMessages(reader('admission_message'), application.id)
      const send = async (
        channel: 'email' | 'whatsapp',
        content: { body: string; template?: MessageTemplate } = { body: message.body },
      ) => {
        const to = await store.readApplicantContact(
          reader('admission_message'),
          application.id,
          channel === 'email' ? 'email' : 'phone',
        )
        if (!to) throw new HireUnreachableError(applicationId)
        const lastEmail = history.findLast((m) => m.channel === 'email' && m.direction === 'outbound')
        const { externalId } = await messenger.send({
          channel,
          to,
          subject: message.subject,
          body: content.body,
          template: content.template,
          senderId: opening.requestedBy,
          thread: channel === 'email' ? (lastEmail?.externalId ?? null) : null,
        })
        await store.addMessage({
          applicationId: application.id,
          channel,
          direction: 'outbound',
          body: content.body,
          externalId,
        })
        return { channel }
      }
      const windowOpen =
        candidate.hasPhone &&
        history.some(
          (m) =>
            m.channel === 'whatsapp' &&
            m.direction === 'inbound' &&
            now().getTime() - Date.parse(m.sentAt) < WHATSAPP_WINDOW,
        )
      const also = message.whatsapp
      if (also && candidate.hasPhone && (windowOpen || also.template)) {
        const emailed = await send('email').then(
          () => true,
          () => false,
        )
        const whatsapp = await send(
          'whatsapp',
          windowOpen ? { body: also.text } : { body: also.text, template: also.template ?? undefined },
        ).then(
          () => true,
          () => false,
        )
        if (!emailed && !whatsapp) throw new HireUnreachableError(applicationId)
        return { channel: emailed ? 'email' : 'whatsapp', whatsapp }
      }
      try {
        return await send('email')
      } catch (error) {
        if (!windowOpen) throw error
        return send('whatsapp')
      }
    },
  }
}
