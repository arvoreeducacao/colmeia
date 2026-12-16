import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { SlackDirect } from '../slack/web-api.js'
import type { ConversationsService, LateContact } from './service.js'
import type { ConversationStore, Notice } from './store.js'

export type NoticeRoles = { holders(role: 'people_team'): Promise<string[]> }

export type ConversationNoticesDeps = {
  store: Pick<ConversationStore, 'alertsToNotify' | 'markAlertsNotified' | 'noticesOf' | 'recordNotices'>
  service: Pick<ConversationsService, 'lateContacts'>
  core: Pick<CoreStore, 'listPeople'>
  roles: NoticeRoles
  direct: SlackDirect
  baseUrl: string
  timeZone: string
  log?: (message: string) => void
}

export type NoticeRun = { late: number; conduct: number; unreachable: number }

const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

const nameOf = (person: Pick<Person, 'name' | 'preferredName'>) =>
  person.preferredName ?? person.name.trim().split(/\s+/)[0] ?? person.name

const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const noticeText = {
  lateToLeader: (items: readonly { person: string; days: number }[], limit: number, url: string) =>
    items.length === 1
      ? `Faz ${items[0]?.days} dias que você não tem uma conversa de desenvolvimento com ${items[0]?.person}. Marque um 1:1 nesta semana: <${url}|ver suas conversas na Colmeia>.`
      : `Faz mais de ${limit} dias que você não tem uma conversa de desenvolvimento com ${joinNames(items.map((item) => `${item.person} (${item.days} dias)`))}. Marque um 1:1 com cada um nesta semana: <${url}|ver suas conversas na Colmeia>.`,
  lateToLeaderAbove: (
    items: readonly { person: string; leader: string; days: number; url: string }[],
    limit: number,
  ) =>
    items.length === 1
      ? `${items[0]?.person} está há ${items[0]?.days} dias sem conversa de desenvolvimento com ${items[0]?.leader}. Vale puxar o assunto no seu próximo 1:1 com ${items[0]?.leader}: <${items[0]?.url}|ver na Colmeia>.`
      : [
          `Estas pessoas do seu time estão há mais de ${limit} dias sem conversa de desenvolvimento com a liderança:`,
          ...items.map(
            (item) =>
              `• ${item.person}, com ${item.leader}, há ${item.days} dias: <${item.url}|ver na Colmeia>`,
          ),
        ].join('\n'),
  conduct: (heldOn: string, url: string) =>
    `Novo alerta de conduta grave numa conversa gravada em ${shortDate(heldOn)}. O conteúdo não vem para o Slack; quem participou e o ponto da gravação estão na Colmeia: <${url}|abrir os alertas>.`,
}

type Outgoing = { recipient: Person; text: string; notices: Notice[] }

export class ConversationNotices {
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(private readonly deps: ConversationNoticesDeps) {}

  async runOnce(): Promise<NoticeRun> {
    const people = await this.deps.core.listPeople()
    const byId = new Map(people.map((person) => [person.id, person]))
    const late = await this.lateNotices(byId)
    const conduct = await this.conductNotices(byId)
    return {
      late: late.sent,
      conduct: conduct.sent,
      unreachable: late.unreachable + conduct.unreachable,
    }
  }

  start(intervalMs = 10 * 60_000): () => void {
    if (!this.timer) {
      const tick = () => {
        if (this.running) return
        this.running = true
        this.runOnce()
          .catch((error: unknown) =>
            this.log(
              `conversation notices failed: ${error instanceof Error ? error.message : 'unknown error'}`,
            ),
          )
          .finally(() => {
            this.running = false
          })
      }
      this.timer = setInterval(tick, intervalMs)
      this.timer.unref()
      tick()
    }
    return () => {
      if (this.timer) clearInterval(this.timer)
      this.timer = null
    }
  }

  private log(message: string) {
    const write = this.deps.log ?? console.error
    write(message)
  }

  private reachable(person: Person | undefined): person is Person {
    return person !== undefined && (person.status === 'active' || person.status === 'onboarding')
  }

  private async lateNotices(byId: Map<string, Person>) {
    const late = (await this.deps.service.lateContacts()).filter((item) => {
      const person = byId.get(item.personId)
      return person !== undefined && person.status !== 'on_leave'
    })
    const sent = new Set(
      (await this.deps.store.noticesOf(late)).map(
        (notice) => `${notice.recipientId}:${notice.leaderId}:${notice.personId}:${notice.since}`,
      ),
    )
    const pending = (recipientId: string, item: LateContact) =>
      !sent.has(`${recipientId}:${item.leaderId}:${item.personId}:${item.since}`)
    const toLeader = new Map<string, LateContact[]>()
    const toAbove = new Map<string, LateContact[]>()
    for (const item of late) {
      const leader = byId.get(item.leaderId)
      if (this.reachable(leader) && pending(leader.id, item)) {
        toLeader.set(leader.id, [...(toLeader.get(leader.id) ?? []), item])
      }
      const above = leader?.leaderId ? byId.get(leader.leaderId) : undefined
      if (this.reachable(above) && pending(above.id, item)) {
        toAbove.set(above.id, [...(toAbove.get(above.id) ?? []), item])
      }
    }
    const limit = late[0]?.limit ?? 30
    const outgoing: Outgoing[] = []
    for (const [leaderId, items] of toLeader) {
      const recipient = byId.get(leaderId) as Person
      outgoing.push({
        recipient,
        text: noticeText.lateToLeader(
          items.map((item) => ({ person: nameOf(byId.get(item.personId) as Person), days: item.days })),
          limit,
          `${this.deps.baseUrl}/me/conversations`,
        ),
        notices: items.map((item) => ({ ...item, recipientId: leaderId })),
      })
    }
    for (const [aboveId, items] of toAbove) {
      const recipient = byId.get(aboveId) as Person
      outgoing.push({
        recipient,
        text: noticeText.lateToLeaderAbove(
          items.map((item) => ({
            person: nameOf(byId.get(item.personId) as Person),
            leader: nameOf(byId.get(item.leaderId) as Person),
            days: item.days,
            url: `${this.deps.baseUrl}/leadership/${item.leaderId}`,
          })),
          limit,
        ),
        notices: items.map((item) => ({ ...item, recipientId: aboveId })),
      })
    }
    let unreachable = 0
    let delivered = 0
    for (const message of outgoing) {
      const result = await this.send(message.recipient, message.text)
      if (result === 'failed') continue
      if (result === 'sent') delivered++
      else unreachable++
      await this.deps.store.recordNotices(
        message.notices.map((notice) => ({
          recipientId: notice.recipientId,
          leaderId: notice.leaderId,
          personId: notice.personId,
          since: notice.since,
          reached: result === 'sent',
        })),
      )
    }
    return { sent: delivered, unreachable }
  }

  private async conductNotices(byId: Map<string, Person>) {
    const alerts = await this.deps.store.alertsToNotify()
    if (alerts.length === 0) return { sent: 0, unreachable: 0 }
    const team = (await this.deps.roles.holders('people_team'))
      .map((id) => byId.get(id))
      .filter((person): person is Person => this.reachable(person))
    let sent = 0
    let unreachable = 0
    for (const alert of alerts) {
      const text = noticeText.conduct(
        localDate(new Date(alert.heldAt), this.deps.timeZone),
        `${this.deps.baseUrl}/leadership`,
      )
      let reachedAnyone = false
      for (const person of team) {
        const result = await this.send(person, text)
        if (result === 'sent') {
          reachedAnyone = true
          sent++
        } else if (result === 'unreachable') unreachable++
      }
      if (reachedAnyone) await this.deps.store.markAlertsNotified([alert.id])
    }
    return { sent, unreachable }
  }

  private async send(person: Person, text: string): Promise<'sent' | 'unreachable' | 'failed'> {
    try {
      const userId = await this.deps.direct.userByEmail(person.workEmail.toLowerCase())
      if (!userId) return 'unreachable'
      await this.deps.direct.direct(userId, { text })
      return 'sent'
    } catch (error) {
      this.log(`conversation notice not sent: ${error instanceof Error ? error.message : 'unknown error'}`)
      return 'failed'
    }
  }
}
