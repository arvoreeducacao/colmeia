import { addDays, localDate, type Punch } from './clock.js'
import type { PontoTelClient } from './pontotel/client.js'
import type { PeopleDirectory, TimelineWriter } from './ports.js'
import type { Leave, TimeClockRepository } from './repository.js'
import { stableId } from './stable-id.js'

export type TimeClockSource = Pick<PontoTelClient, 'listEmployees' | 'listPunches' | 'listLeaves'>

export type ImportDeps = {
  source: TimeClockSource
  repository: TimeClockRepository
  people: PeopleDirectory
  timeline: TimelineWriter
  now: Date
  timeZone: string
  write: boolean
  lookbackDays?: number
  leaveLookbackDays?: number
  onActivePeople?: (personIds: ReadonlySet<string>) => void
}

export type ImportReport = {
  write: boolean
  peopleSeen: number
  punches: number
  punchesRemoved: number
  leaves: number
  eventsAppended: number
  unmatchedEmployees: number
  unmatchedPunches: number
  unmatchedLeaves: number
}

const sourceName = 'pontotel'
export const cursorName = 'pontotel.punches.modified'
const cursorOverlapMs = 5 * 60_000

export const leaveSummaries = {
  leave_started: 'Início de afastamento',
  leave_ended: 'Fim de afastamento',
} as const

const noonOf = (date: string) => `${date}T12:00:00.000Z`

export async function importTimeClock(deps: ImportDeps): Promise<ImportReport> {
  const startedAt = deps.now
  const today = localDate(startedAt, deps.timeZone)
  const report: ImportReport = {
    write: deps.write,
    peopleSeen: 0,
    punches: 0,
    punchesRemoved: 0,
    leaves: 0,
    eventsAppended: 0,
    unmatchedEmployees: 0,
    unmatchedPunches: 0,
    unmatchedLeaves: 0,
  }

  const people = await deps.people.listPeople()
  const personByEmail = new Map(people.map((person) => [person.workEmail.trim().toLowerCase(), person.id]))
  const personByEmployee = new Map<string, string>()
  const employees = await deps.source.listEmployees()
  report.peopleSeen = employees.length
  for (const employee of employees) {
    const personId = employee.email ? personByEmail.get(employee.email.trim().toLowerCase()) : undefined
    if (personId) personByEmployee.set(employee.id, personId)
    else report.unmatchedEmployees++
  }
  deps.onActivePeople?.(new Set(personByEmployee.values()))

  const cursor = await deps.repository.getCursor(cursorName)
  const modifiedSince = cursor ? new Date(Date.parse(cursor) - cursorOverlapMs).toISOString() : undefined
  const punches = await deps.source.listPunches({
    from: `${addDays(today, -(deps.lookbackDays ?? 40))}T00:00:00.000Z`,
    to: startedAt.toISOString(),
    modifiedSince,
  })
  const toSave: Punch[] = []
  const toRemove: string[] = []
  for (const punch of punches) {
    const personId = personByEmployee.get(punch.empregado.id)
    if (!personId) {
      report.unmatchedPunches++
      continue
    }
    if (punch.deletado) {
      toRemove.push(punch.id)
      continue
    }
    toSave.push({
      id: stableId(sourceName, 'punch', punch.id),
      personId,
      at: new Date(punch.dataHora).toISOString(),
      source: sourceName,
      externalId: punch.id,
    })
  }
  report.punches = toSave.length
  report.punchesRemoved = toRemove.length
  if (deps.write) {
    await deps.repository.savePunches(toSave)
    report.punchesRemoved = await deps.repository.removePunches(sourceName, toRemove)
  }

  for (const providerLeave of await deps.source.listLeaves(
    addDays(today, -(deps.leaveLookbackDays ?? 400)),
  )) {
    const personId = personByEmployee.get(providerLeave.empregado.id)
    if (providerLeave.deletado) continue
    if (!personId) {
      report.unmatchedLeaves++
      continue
    }
    const leave: Leave = {
      id: stableId(sourceName, 'leave', providerLeave.id),
      personId,
      startDate: providerLeave.inicio,
      endDate: providerLeave.fim ?? null,
      reason: providerLeave.motivo ?? null,
      source: sourceName,
      externalId: providerLeave.id,
    }
    report.leaves++
    if (!deps.write) continue
    await deps.repository.saveLeave(leave)
    report.eventsAppended += await appendLeaveEvents(deps.timeline, leave, today)
  }

  if (deps.write) await deps.repository.setCursor(cursorName, startedAt.toISOString())
  return report
}

async function appendLeaveEvents(timeline: TimelineWriter, leave: Leave, today: string): Promise<number> {
  const events: { type: 'leave_started' | 'leave_ended'; date: string }[] = []
  if (leave.startDate <= today) events.push({ type: 'leave_started', date: leave.startDate })
  if (leave.endDate && leave.endDate < today) events.push({ type: 'leave_ended', date: leave.endDate })
  for (const event of events) {
    await timeline.appendEvent({
      id: stableId('time', event.type, leave.id),
      personId: leave.personId,
      type: event.type,
      occurredAt: noonOf(event.date),
      source: 'time',
      tier: 'health',
      summary: leaveSummaries[event.type],
      ref: `time:leave:${leave.id}`,
    })
  }
  return events.length
}
