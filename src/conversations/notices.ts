import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { Launches } from '../launches/store.js'
import type { SlackDirect } from '../slack/web-api.js'
import type { AgendaSource } from './agenda.js'
import {
  CALENDAR_LOOKBACK_DAYS,
  CALENDAR_RECHECK_HOURS,
  type CalendarMeetings,
  type MeetingCalendar,
} from './calendar.js'
import { DEFAULT_NO_CONVERSATION_DAYS } from './rubric.js'
import type { ConversationsService, LateContact } from './service.js'
import type { ConversationStore, Notice } from './store.js'

export type NoticeRoles = { holders(role: 'listening_recipient'): Promise<string[]> }

export type ConversationNoticesDeps = {
  store: Pick<
    ConversationStore,
    'alertsToNotify' | 'markAlertsNotified' | 'noticesOf' | 'recordNotices' | 'firstReceivedAt'
  >
  service: Pick<ConversationsService, 'lateContacts'>
  core: Pick<CoreStore, 'listPeople'>
  roles: NoticeRoles
  direct: SlackDirect
  baseUrl: string
  timeZone: string
  launches?: Launches
  calendar?: { source: MeetingCalendar; meetings: CalendarMeetings } | null
  agenda?: AgendaSource
  now?: () => Date
  log?: (message: string) => void
}

export type NoticeRun = { late: number; calendar: number; conduct: number; unreachable: number }

const DAY = 24 * 60 * 60 * 1000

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
  calendarToLeader: (
    items: readonly { person: string; lastMet: string | null; agenda: readonly string[] }[],
    limit: number,
    url: string,
  ) => {
    const when = (lastMet: string | null) =>
      lastMet ? `o último foi em ${shortDate(lastMet.slice(0, 10))}` : 'não achei nenhum nos últimos meses'
    const bullets = (agenda: readonly string[]) => agenda.map((line) => `• ${line}`)
    if (items.length === 1) {
      const item = items[0] as (typeof items)[number]
      return [
        `Não encontrei na sua agenda um 1:1 com ${item.person} nos últimos ${limit} dias (${when(item.lastMet)}). Que tal marcar um nesta semana? Uma pauta para começar:`,
        ...bullets(item.agenda),
        `<${url}|Ver suas conversas na Colmeia>`,
      ].join('\n')
    }
    return [
      `Não encontrei na sua agenda um 1:1 nos últimos ${limit} dias com estas pessoas do seu time. Que tal marcar com cada uma nesta semana? Uma pauta para começar:`,
      ...items.flatMap((item) => [`*${item.person}* (${when(item.lastMet)})`, ...bullets(item.agenda)]),
      `<${url}|Ver suas conversas na Colmeia>`,
    ].join('\n')
  },
  agenda: (items: readonly { person: string; agenda: readonly string[] }[]) =>
    [
      'Uma pauta para começar:',
      ...items.flatMap((item) => [
        ...(items.length > 1 ? [`*${item.person}*`] : []),
        ...item.agenda.map((line) => `• ${line}`),
      ]),
    ].join('\n'),
  conduct: (heldOn: string, url: string) =>
    `Novo alerta de conduta grave numa conversa gravada em ${shortDate(heldOn)}. O conteúdo não vem para o Slack; quem participou e o ponto da gravação estão na Colmeia: <${url}|abrir os alertas>.`,
}

type Outgoing = { recipient: Person; text: string; notices: Notice[] }

export class ConversationNotices {
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false
  private readonly now: () => Date

  constructor(private readonly deps: ConversationNoticesDeps) {
    this.now = deps.now ?? (() => new Date())
  }

  async runOnce(): Promise<NoticeRun> {
    const people = await this.deps.core.listPeople()
    const byId = new Map(people.map((person) => [person.id, person]))
    const nudges = await this.nudgesOn()
    const late = await this.lateNotices(byId, nudges)
    const calendar = nudges ? await this.calendarNotices(byId) : { sent: 0, unreachable: 0 }
    const conduct = await this.conductNotices(byId)
    return {
      late: late.sent,
      calendar: calendar.sent,
      conduct: conduct.sent,
      unreachable: late.unreachable + calendar.unreachable + conduct.unreachable,
    }
  }

  private async nudgesOn(): Promise<string | null> {
    const launch = await this.deps.launches?.get('one_on_one_nudges')
    return launch?.enabled ? (launch.changedAt ?? this.now().toISOString()) : null
  }

  private async agendaOf(personId: string): Promise<string[]> {
    if (!this.deps.agenda) return []
    try {
      return await this.deps.agenda.agendaOf(personId)
    } catch (error) {
      this.log(`one-on-one agenda failed: ${error instanceof Error ? error.message : 'unknown error'}`)
      return []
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

  private async lateNotices(byId: Map<string, Person>, nudges: string | null) {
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
      const base = noticeText.lateToLeader(
        items.map((item) => ({ person: nameOf(byId.get(item.personId) as Person), days: item.days })),
        limit,
        `${this.deps.baseUrl}/me/conversations`,
      )
      const agenda = nudges
        ? await Promise.all(
            items.map(async (item) => ({
              person: nameOf(byId.get(item.personId) as Person),
              agenda: await this.agendaOf(item.personId),
            })),
          )
        : []
      outgoing.push({
        recipient,
        text: agenda.some((item) => item.agenda.length > 0)
          ? `${base}\n\n${noticeText.agenda(agenda)}`
          : base,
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

  private async calendarNotices(byId: Map<string, Person>) {
    const calendar = this.deps.calendar
    const launchedAt = await this.nudgesOn()
    if (!calendar || !launchedAt || (await this.deps.store.firstReceivedAt()))
      return { sent: 0, unreachable: 0 }
    const now = this.now()
    const limit = DEFAULT_NO_CONVERSATION_DAYS
    const settled = new Date(now.getTime() - limit * DAY).toISOString().slice(0, 10)
    const reportsOf = new Map<string, Person[]>()
    for (const person of byId.values()) {
      const leader = person.leaderId ? byId.get(person.leaderId) : undefined
      if (!leader || !this.reachable(leader) || !this.reachable(person)) continue
      if (person.startDate && person.startDate > settled) continue
      reportsOf.set(leader.id, [...(reportsOf.get(leader.id) ?? []), person])
    }
    const known = await calendar.meetings.ofLeaders([...reportsOf.keys()])
    const recheckBefore = new Date(now.getTime() - CALENDAR_RECHECK_HOURS * 60 * 60 * 1000).toISOString()
    const late: (LateContact & { lastMet: string | null })[] = []
    for (const [leaderId, reports] of reportsOf) {
      const leader = byId.get(leaderId) as Person
      let rows = known.filter((row) => row.leaderId === leaderId)
      const stale = reports.some((report) => {
        const row = rows.find((item) => item.personId === report.id)
        return !row || row.checkedAt < recheckBefore
      })
      if (stale) {
        try {
          const found = await calendar.source.lastMeetings(
            leader.workEmail,
            reports.map((report) => report.workEmail),
            new Date(now.getTime() - CALENDAR_LOOKBACK_DAYS * DAY).toISOString(),
            now.toISOString(),
          )
          const fresh = reports.map((report) => ({
            leaderId,
            personId: report.id,
            metAt: found.get(report.workEmail.toLowerCase()) ?? null,
            checkedAt: now.toISOString(),
          }))
          await calendar.meetings.save(fresh)
          rows = await calendar.meetings.ofLeaders([leaderId])
        } catch (error) {
          this.log(
            `calendar of a leader not read: ${error instanceof Error ? error.message : 'unknown error'}`,
          )
          continue
        }
      }
      for (const report of reports) {
        const metAt = rows.find((row) => row.personId === report.id)?.metAt ?? null
        const days = metAt ? Math.floor((now.getTime() - new Date(metAt).getTime()) / DAY) : null
        if (days !== null && days <= limit) continue
        late.push({
          leaderId,
          personId: report.id,
          since: metAt ?? launchedAt,
          days: days ?? limit + 1,
          limit,
          lastMet: metAt,
        })
      }
    }
    const sent = new Set(
      (await this.deps.store.noticesOf(late)).map(
        (notice) => `${notice.recipientId}:${notice.leaderId}:${notice.personId}:${notice.since}`,
      ),
    )
    const toLeader = new Map<string, typeof late>()
    for (const item of late) {
      if (sent.has(`${item.leaderId}:${item.leaderId}:${item.personId}:${item.since}`)) continue
      toLeader.set(item.leaderId, [...(toLeader.get(item.leaderId) ?? []), item])
    }
    let delivered = 0
    let unreachable = 0
    for (const [leaderId, items] of toLeader) {
      const text = noticeText.calendarToLeader(
        await Promise.all(
          items.map(async (item) => ({
            person: nameOf(byId.get(item.personId) as Person),
            lastMet: item.lastMet ? localDate(new Date(item.lastMet), this.deps.timeZone) : null,
            agenda: await this.agendaOf(item.personId),
          })),
        ),
        limit,
        `${this.deps.baseUrl}/me/conversations`,
      )
      const result = await this.send(byId.get(leaderId) as Person, text)
      if (result === 'failed') continue
      if (result === 'sent') delivered++
      else unreachable++
      await this.deps.store.recordNotices(
        items.map((item) => ({
          recipientId: leaderId,
          leaderId,
          personId: item.personId,
          since: item.since,
          reached: result === 'sent',
        })),
      )
    }
    return { sent: delivered, unreachable }
  }

  private async conductNotices(byId: Map<string, Person>) {
    const alerts = await this.deps.store.alertsToNotify()
    if (alerts.length === 0) return { sent: 0, unreachable: 0 }
    const recipients = (await this.deps.roles.holders('listening_recipient'))
      .map((id) => byId.get(id))
      .filter((person): person is Person => this.reachable(person))
    let sent = 0
    let unreachable = 0
    for (const alert of alerts) {
      const text = noticeText.conduct(
        localDate(new Date(alert.heldAt), this.deps.timeZone),
        `${this.deps.baseUrl}/listening`,
      )
      let reachedAnyone = false
      for (const person of recipients) {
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
