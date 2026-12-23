import type { CoreStore } from '../core/store.js'
import type { Person, Role } from '../core/types.js'
import { PENDING_PAGE, type PhoneNotifier, TEAM_TIME_OFF_PAGE } from '../phone/notices.js'
import type { SlackDirect } from './web-api.js'

export type TimeOffRequested = {
  id: string
  personId: string
  kind: 'vacation' | 'day_off'
  startDate: string
  endDate: string
  sellDays?: boolean | null
  thirteenthAdvance?: boolean | null
}

export type TimeOffDecided = TimeOffRequested & {
  status: 'approved' | 'declined'
  requestedStartDate: string
  requestedEndDate: string
  decidedBy: string
}

export type TimeOffNoticeResult = 'sent' | 'sent_to_people_team' | 'no_leader' | 'unreachable'

export type RoleHolders = { holders(role: Exclude<Role, 'employee'>): Promise<string[]> }

const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

const nameOf = (person: Pick<Person, 'name' | 'preferredName'>) =>
  person.preferredName ?? person.name.trim().split(/\s+/)[0] ?? person.name

const periodOf = (request: Pick<TimeOffRequested, 'kind' | 'startDate' | 'endDate'>) => {
  const what = request.kind === 'vacation' ? 'férias' : 'folga'
  if (request.startDate === request.endDate) {
    return `${request.kind === 'vacation' ? 'férias' : 'uma folga'} em ${shortDate(request.startDate)}`
  }
  return `${what} de ${shortDate(request.startDate)} a ${shortDate(request.endDate)}`
}

const answersOf = (request: Pick<TimeOffRequested, 'kind' | 'sellDays' | 'thirteenthAdvance'>) => {
  if (request.kind !== 'vacation' || request.sellDays == null) return ''
  const sell = request.sellDays ? 'Quer vender dias de férias' : 'Não vai vender dias de férias'
  const advance = request.thirteenthAdvance ? ' e quer o adiantamento do 13º' : ''
  return ` ${sell}${advance}.`
}

const datesOf = (range: { startDate: string; endDate: string }) =>
  range.startDate === range.endDate
    ? `em ${shortDate(range.startDate)}`
    : `de ${shortDate(range.startDate)} a ${shortDate(range.endDate)}`

const changed = (decision: TimeOffDecided) =>
  decision.startDate !== decision.requestedStartDate || decision.endDate !== decision.requestedEndDate

const requestedOf = (decision: TimeOffDecided) =>
  periodOf({
    kind: decision.kind,
    startDate: decision.requestedStartDate,
    endDate: decision.requestedEndDate,
  })

export const timeOffText = {
  requested: (person: string, request: TimeOffRequested, url: string) =>
    `${person} pediu ${periodOf(request)}. Aprove ou ajuste o pedido na Colmeia: <${url}|pedidos do seu time>.`,
  requestedWithoutLeader: (person: string, request: TimeOffRequested, url: string) =>
    `${person} pediu ${periodOf(request)} e não tem liderança que receba o pedido. Aprove ou ajuste na Colmeia: <${url}|férias e ausências>.`,
  approved: (decision: TimeOffDecided, url: string) =>
    changed(decision)
      ? `Seu pedido de ${requestedOf(decision)} foi aprovado com outras datas: ${datesOf(decision)}. Veja em <${url}|Férias e folgas>.`
      : `Seu pedido de ${periodOf(decision)} foi aprovado. Veja em <${url}|Férias e folgas>.`,
  declined: (decision: TimeOffDecided, url: string) =>
    `Seu pedido de ${requestedOf(decision)} não foi aprovado. Converse com a sua liderança e peça outras datas em <${url}|Férias e folgas>.`,
  payroll: (person: string, decision: TimeOffDecided, url: string) =>
    `Aprovado para ${person}: ${periodOf(decision)}.${answersOf(decision)} O pedido já está na fila da folha: <${url}|férias e ausências>.`,
}

async function sendTo(
  direct: SlackDirect,
  people: readonly Pick<Person, 'workEmail'>[],
  text: string,
  told?: (person: Pick<Person, 'workEmail'>) => void,
): Promise<number> {
  let sent = 0
  for (const person of people) {
    const userId = await direct.userByEmail(person.workEmail.toLowerCase())
    if (!userId) continue
    await direct.direct(userId, { text })
    told?.(person)
    sent += 1
  }
  return sent
}

async function holdersOf(
  core: Pick<CoreStore, 'getPerson'>,
  roles: RoleHolders | undefined,
  role: Exclude<Role, 'employee'>,
  skip: readonly string[],
): Promise<Person[]> {
  if (!roles) return []
  const ids = (await roles.holders(role)).filter((id) => !skip.includes(id))
  const people = await Promise.all(ids.map((id) => core.getPerson(id)))
  return people.filter((person): person is Person => Boolean(person) && person?.status !== 'offboarded')
}

export function createTimeOffNotice(deps: {
  core: Pick<CoreStore, 'getPerson'>
  direct: SlackDirect
  baseUrl: string
  roles?: RoleHolders
  phone?: PhoneNotifier
}) {
  return async (request: TimeOffRequested): Promise<TimeOffNoticeResult> => {
    const person = await deps.core.getPerson(request.personId)
    if (!person) return 'no_leader'
    const ref = `time-off:${request.id}`
    const leader = person.leaderId ? await deps.core.getPerson(person.leaderId) : undefined
    if (leader && leader.status !== 'offboarded') {
      const userId = await deps.direct.userByEmail(leader.workEmail.toLowerCase())
      if (userId) {
        await deps.direct.direct(userId, {
          text: timeOffText.requested(nameOf(person), request, `${deps.baseUrl}/time-off`),
        })
        void deps.phone?.({ ref, email: leader.workEmail, path: TEAM_TIME_OFF_PAGE })
        return 'sent'
      }
    }
    const team = await holdersOf(deps.core, deps.roles, 'people_team', [person.id])
    const text = timeOffText.requestedWithoutLeader(nameOf(person), request, `${deps.baseUrl}/time-off`)
    const sent = await sendTo(deps.direct, team, text, (to) => {
      void deps.phone?.({ ref, email: to.workEmail, path: PENDING_PAGE })
    })
    if (sent > 0) return 'sent_to_people_team'
    return leader && leader.status !== 'offboarded' ? 'unreachable' : 'no_leader'
  }
}

export function createTimeOffDecisionNotice(deps: {
  core: Pick<CoreStore, 'getPerson'>
  direct: SlackDirect
  baseUrl: string
  roles?: RoleHolders
  phone?: PhoneNotifier
}) {
  return async (decision: TimeOffDecided): Promise<{ person: boolean; payroll: number }> => {
    const person = await deps.core.getPerson(decision.personId)
    if (!person) return { person: false, payroll: 0 }
    const own = `${deps.baseUrl}/me/time-off`
    const text =
      decision.status === 'approved'
        ? timeOffText.approved(decision, own)
        : timeOffText.declined(decision, own)
    const told = (await sendTo(deps.direct, [person], text)) > 0
    if (decision.status !== 'approved') return { person: told, payroll: 0 }
    const payroll = await holdersOf(deps.core, deps.roles, 'payroll', [person.id, decision.decidedBy])
    const sent = await sendTo(
      deps.direct,
      payroll,
      timeOffText.payroll(nameOf(person), decision, `${deps.baseUrl}/time-off`),
      (to) => {
        void deps.phone?.({ ref: `time-off-payroll:${decision.id}`, email: to.workEmail, path: PENDING_PAGE })
      },
    )
    return { person: told, payroll: sent }
  }
}
