import { normalize } from '../../i18n/format.js'
import type { AccessBoard, Reading } from './api.js'

export const systemsFilters = ['all', 'strays', 'problem'] as const
export type SystemsFilter = (typeof systemsFilters)[number]

export type SystemRow = {
  id: string
  name: string
  icon: string
  state: Reading['state']
  read: boolean
  readAt: string | null
  reason: string | null
  accounts: number
  withPerson: number
  withoutPerson: number
}

export const hasProblem = (row: Pick<SystemRow, 'state' | 'read'>) => row.state !== 'ok' || !row.read

const holdersOf = (board: AccessBoard, systemId: string) =>
  board.people.filter((row) => {
    const cell = row.cells[systemId] ?? 'none'
    return cell === 'has' || cell === 'remove'
  }).length

export function systemRows(board: AccessBoard): SystemRow[] {
  return board.reading
    .map((reading): SystemRow => {
      const read = reading.state === 'ok' && reading.readAt !== null
      const withoutPerson = read ? reading.strays.length : 0
      return {
        id: reading.id,
        name: reading.name,
        icon: reading.icon,
        state: reading.state,
        read,
        readAt: reading.readAt,
        reason: reading.reason,
        accounts: read ? reading.accounts : 0,
        withPerson: read ? holdersOf(board, reading.id) : 0,
        withoutPerson,
      }
    })
    .sort(
      (a, b) =>
        Number(hasProblem(a)) - Number(hasProblem(b)) ||
        b.accounts - a.accounts ||
        a.name.localeCompare(b.name, 'pt-BR'),
    )
}

export function filterCounts(rows: readonly SystemRow[]): Record<SystemsFilter, number> {
  return {
    all: rows.length,
    strays: rows.filter((row) => row.withoutPerson > 0).length,
    problem: rows.filter(hasProblem).length,
  }
}

export function filterSystems(rows: readonly SystemRow[], filter: SystemsFilter, query: string): SystemRow[] {
  const wanted = normalize(query)
  return rows.filter(
    (row) =>
      (wanted === '' || normalize(row.name).includes(wanted)) &&
      (filter === 'all' || (filter === 'strays' ? row.withoutPerson > 0 : hasProblem(row))),
  )
}

export type ReadingSummary = { read: number; total: number; problems: number; latest: string | null }

export function readingSummary(board: AccessBoard): ReadingSummary {
  const rows = systemRows(board)
  const latest = rows
    .map((row) => row.readAt)
    .filter((value): value is string => value !== null)
    .sort()
    .at(-1)
  const problems = rows.filter(hasProblem).length
  return { read: rows.length - problems, total: rows.length, problems, latest: latest ?? null }
}

export type AccountsTab = 'all' | 'person' | 'stray'
export type StrayKind = Reading['strays'][number]['kind']
export type KindFilter = 'any' | StrayKind

export type SystemAccount = {
  key: string
  title: string
  detail: string | null
  stray: boolean
  kind: StrayKind | null
}

export function systemAccounts(board: AccessBoard, systemId: string): SystemAccount[] {
  const reading = board.reading.find((item) => item.id === systemId)
  if (!reading) return []
  const people = board.people
    .filter((row) => {
      const cell = row.cells[systemId] ?? 'none'
      return cell === 'has' || cell === 'remove'
    })
    .map(
      (row): SystemAccount => ({
        key: `person ${row.id}`,
        title: row.name,
        detail: null,
        stray: false,
        kind: null,
      }),
    )
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
  const strays = reading.strays
    .map(
      (stray, index): SystemAccount => ({
        key: `stray ${index} ${stray.label}`,
        title: stray.name ?? stray.label,
        detail: stray.name ? stray.label : null,
        stray: true,
        kind: stray.kind,
      }),
    )
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
  return [...people, ...strays]
}

export function filterAccounts(
  accounts: readonly SystemAccount[],
  tab: AccountsTab,
  kind: KindFilter,
  query: string,
): SystemAccount[] {
  const wanted = normalize(query)
  return accounts.filter(
    (account) =>
      (tab === 'all' || (tab === 'stray') === account.stray) &&
      (tab !== 'stray' || kind === 'any' || account.kind === kind) &&
      (wanted === '' || normalize(`${account.title} ${account.detail ?? ''}`).includes(wanted)),
  )
}

export function kindCounts(accounts: readonly SystemAccount[]): Record<StrayKind, number> {
  const counts: Record<StrayKind, number> = { company: 0, outside: 0, service: 0 }
  for (const account of accounts) if (account.kind) counts[account.kind] += 1
  return counts
}
