import type { AccessBoard } from './api.js'

export type MatchedBy = 'email' | 'name'

export type LeftoverEntry = {
  personId: string
  name: string
  leftOn: string | null
  systemId: string
  system: string
  account: string
  by: MatchedBy
}

export type LeftoverPerson = {
  personId: string
  name: string
  leftOn: string | null
  systems: string[]
  by: MatchedBy
}

const byRecency = (a: { leftOn: string | null; name: string }, b: { leftOn: string | null; name: string }) =>
  (b.leftOn ?? '').localeCompare(a.leftOn ?? '') || a.name.localeCompare(b.name, 'pt-BR')

export function leftoverEntries(board: AccessBoard): LeftoverEntry[] {
  const rows = new Map(board.people.map((row) => [row.id, row]))
  const names = new Map(board.systems.map((system) => [system.id, system.name]))
  for (const reading of board.reading) if (!names.has(reading.id)) names.set(reading.id, reading.name)
  const entries = board.leftovers.accounts.flatMap((item): LeftoverEntry[] => {
    const row = rows.get(item.personId)
    if (!row) return []
    const byEmail = item.held.find((held) => held.by === 'email')
    const shown = byEmail ?? item.held[0]
    return [
      {
        personId: row.id,
        name: row.name,
        leftOn: row.note?.kind === 'left' ? row.note.date : null,
        systemId: item.systemId,
        system: names.get(item.systemId) ?? item.systemId,
        account: shown?.account ?? '',
        by: byEmail ? 'email' : 'name',
      },
    ]
  })
  return entries.sort(
    (a, b) =>
      Number(a.by === 'name') - Number(b.by === 'name') ||
      byRecency(a, b) ||
      a.system.localeCompare(b.system),
  )
}

export function leftoverPeopleRows(entries: readonly LeftoverEntry[]): LeftoverPerson[] {
  const people = new Map<string, LeftoverPerson>()
  for (const entry of entries) {
    const person = people.get(entry.personId) ?? {
      personId: entry.personId,
      name: entry.name,
      leftOn: entry.leftOn,
      systems: [],
      by: entry.by,
    }
    person.systems.push(entry.system)
    if (entry.by === 'email') person.by = 'email'
    people.set(entry.personId, person)
  }
  const list = [...people.values()]
  const exact = list.filter((person) => person.by === 'email').sort(byRecency)
  const loose = list.filter((person) => person.by === 'name').sort(byRecency)
  return [...exact, ...loose]
}

export function heroPeople(entries: readonly LeftoverEntry[], shown = 4): LeftoverPerson[] {
  const people = leftoverPeopleRows(entries)
  const loose = people.filter((person) => person.by === 'name').slice(0, 2)
  const exact = people.filter((person) => person.by === 'email').slice(0, shown - loose.length)
  return [...exact, ...loose]
}
