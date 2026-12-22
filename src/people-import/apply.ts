import type { CoreStore } from '../core/store.js'
import type { Team } from '../core/types.js'
import { type CurrentCore, type ImportPlan, sameEntity } from './plan.js'

export type CoreWriter = Pick<
  CoreStore,
  | 'upsertTeam'
  | 'upsertPosition'
  | 'upsertPerson'
  | 'writeField'
  | 'fieldsChangedByPerson'
  | 'appendEvent'
  | 'events'
>

export type WriteReport = {
  teams: number
  positions: number
  people: number
  fields: number
  eventsAppended: number
}

export async function applyImportPlan(
  plan: ImportPlan,
  current: CurrentCore,
  core: CoreWriter,
): Promise<WriteReport> {
  const report: WriteReport = { teams: 0, positions: 0, people: 0, fields: 0, eventsAppended: 0 }
  const stored = {
    teams: new Map(current.teams.map((team) => [team.id, team])),
    positions: new Map(current.positions.map((position) => [position.id, position])),
    people: new Map(current.people.map((person) => [person.id, person])),
  }
  const saveTeam = async (team: Team) => {
    const before = stored.teams.get(team.id)
    if (before && sameEntity(before, team)) return
    stored.teams.set(team.id, await core.upsertTeam(team))
    report.teams++
  }

  for (const team of plan.teams) {
    const before = stored.teams.get(team.id)
    const leadId = team.leadId && stored.people.has(team.leadId) ? team.leadId : (before?.leadId ?? null)
    await saveTeam({ ...team, leadId: leadId && stored.people.has(leadId) ? leadId : null })
  }
  for (const position of plan.positions) {
    const before = stored.positions.get(position.id)
    if (before && sameEntity(before, position)) continue
    stored.positions.set(position.id, await core.upsertPosition(position))
    report.positions++
  }
  for (const person of plan.people) {
    const before = stored.people.get(person.id)
    if (before && sameEntity(before, person)) continue
    stored.people.set(person.id, await core.upsertPerson(person))
    report.people++
  }
  for (const team of plan.teams) await saveTeam(team)
  const ownChanges = await core.fieldsChangedByPerson()
  for (const { personId, field, value } of plan.fields) {
    if (ownChanges.has(`${personId}:${field}`)) continue
    await core.writeField(personId, field, value)
    report.fields++
  }
  const countAppended = () => {
    report.eventsAppended++
  }
  core.events.on('timeline.appended', countAppended)
  try {
    for (const event of plan.events) await core.appendEvent(event)
  } finally {
    core.events.off('timeline.appended', countAppended)
  }
  return report
}
