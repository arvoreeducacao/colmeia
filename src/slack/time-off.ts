import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { SlackDirect } from './web-api.js'

export type TimeOffRequested = {
  id: string
  personId: string
  kind: 'vacation' | 'day_off'
  startDate: string
  endDate: string
}

export type TimeOffNoticeResult = 'sent' | 'no_leader' | 'unreachable'

const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

const nameOf = (person: Pick<Person, 'name' | 'preferredName'>) =>
  person.preferredName ?? person.name.trim().split(/\s+/)[0] ?? person.name

const periodOf = (request: TimeOffRequested) => {
  const what = request.kind === 'vacation' ? 'férias' : 'folga'
  if (request.startDate === request.endDate) {
    return `${request.kind === 'vacation' ? 'férias' : 'uma folga'} em ${shortDate(request.startDate)}`
  }
  return `${what} de ${shortDate(request.startDate)} a ${shortDate(request.endDate)}`
}

export const timeOffText = {
  requested: (person: string, request: TimeOffRequested, url: string) =>
    `${person} pediu ${periodOf(request)}. Aprove ou ajuste o pedido na Colmeia: <${url}|pedidos do seu time>.`,
}

export function createTimeOffNotice(deps: {
  core: Pick<CoreStore, 'getPerson'>
  direct: SlackDirect
  baseUrl: string
}) {
  return async (request: TimeOffRequested): Promise<TimeOffNoticeResult> => {
    const person = await deps.core.getPerson(request.personId)
    const leader = person?.leaderId ? await deps.core.getPerson(person.leaderId) : undefined
    if (!person || !leader || leader.status === 'offboarded') return 'no_leader'
    const userId = await deps.direct.userByEmail(leader.workEmail.toLowerCase())
    if (!userId) return 'unreachable'
    await deps.direct.direct(userId, {
      text: timeOffText.requested(nameOf(person), request, `${deps.baseUrl}/time-off`),
    })
    return 'sent'
  }
}
