import { formatCalendarDate, interpolate, normalize, type PluralForms, plural } from '../../i18n/format.js'
import type { AccessBoard, AccessRow, Cell, Reading } from './api.js'
import { messages } from './messages.js'

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

const namedUpTo = 3

function reasonLine<Reason extends string>(
  items: readonly { reason: Reason; named: string }[],
  counts: Record<Reason, PluralForms>,
): string {
  if (items.length <= namedUpTo) return items.map((item) => item.named).join(', ')
  const tally = new Map<Reason, number>()
  for (const item of items) tally.set(item.reason, (tally.get(item.reason) ?? 0) + 1)
  return [...tally]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => plural(count, counts[reason]))
    .join(', ')
}

export function leftoversReasons(board: AccessBoard): string {
  return reasonLine(
    board.leftovers.people.map((person) => ({
      reason: person.reason,
      named: interpolate(messages.leftovers.reasons[person.reason], { name: firstName(person.name) }),
    })),
    messages.leftovers.counts,
  )
}

export function positionTitle(board: AccessBoard, positionId: string | null): string | null {
  if (!positionId) return null
  return board.positions.find((position) => position.id === positionId)?.title ?? null
}

export type Subtitle = { text: string; warn: boolean }

export function subtitle(board: AccessBoard, row: AccessRow): Subtitle {
  const title = positionTitle(board, row.positionId) ?? messages.note.noPosition
  const note = row.note
  if (!note) return { text: title, warn: false }
  if (note.kind === 'left') {
    return {
      text: note.date
        ? interpolate(messages.note.left, { date: formatCalendarDate(note.date) })
        : messages.note.leftUndated,
      warn: true,
    }
  }
  if (note.kind === 'joining') {
    return {
      text: `${title} · ${interpolate(messages.note.joining, { date: formatCalendarDate(note.date) })}`,
      warn: false,
    }
  }
  return {
    text: interpolate(messages.note.moved, {
      from: positionTitle(board, note.fromPositionId) ?? messages.note.noPosition,
      to: positionTitle(board, note.toPositionId) ?? messages.note.noPosition,
    }),
    warn: false,
  }
}

export type SystemSummary = {
  id: string
  name: string
  icon: string | null
  holders: number
  adding: string[]
  removing: string[]
}

export function systemSummaries(board: AccessBoard): SystemSummary[] {
  return board.systems.map((system) => {
    const states = board.people.map((row) => ({ name: row.name, state: row.cells[system.id] ?? 'none' }))
    return {
      ...system,
      holders: states.filter((item) => item.state === 'has' || item.state === 'remove').length,
      adding: states.filter((item) => item.state === 'add').map((item) => item.name),
      removing: states.filter((item) => item.state === 'remove').map((item) => item.name),
    }
  })
}

export function packagePositions(board: AccessBoard): { id: string; title: string }[] {
  const withPackage = new Set(
    board.packages.filter((item) => item.items.length > 0).map((item) => item.positionId),
  )
  const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title, 'pt-BR')
  return [
    ...board.positions.filter((position) => withPackage.has(position.id)).sort(byTitle),
    ...board.positions
      .filter((position) => !withPackage.has(position.id) && !position.archived)
      .sort(byTitle),
  ]
}

export function systemIdFor(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

const knownIcons: [RegExp, string][] = [
  [/google|gmail|workspace/, 'google-logo'],
  [/slack/, 'slack-logo'],
  [/github|git/, 'github-logo'],
  [/figma/, 'figma-logo'],
  [/cloudflare/, 'shield-check'],
  [/aws|amazon|cloud/, 'cloud'],
  [/posthog/, 'chart-line-up'],
  [/sentry|glitchtip/, 'bug'],
  [/metabase|dados|analytics|bi$/, 'chart-bar'],
  [/crm|hubspot/, 'handshake'],
  [/chip|telefone|phone|whatsapp/, 'phone'],
  [/backoffice|admin/, 'sliders'],
  [/polen/, 'flower'],
  [/propolis|pedidos/, 'kanban'],
  [/superautor/, 'pencil'],
]

export function iconFor(name: string): string | null {
  const id = systemIdFor(name)
  return knownIcons.find(([pattern]) => pattern.test(id))?.[1] ?? null
}

export type PackageDraft = Record<string, { checked: boolean; scope: string }>

export function packageDraft(board: AccessBoard, positionId: string): PackageDraft {
  const items = board.packages.find((item) => item.positionId === positionId)?.items ?? []
  return Object.fromEntries(
    board.systems.map((system) => {
      const item = items.find((entry) => entry.systemId === system.id)
      return [system.id, { checked: Boolean(item), scope: item?.scope ?? '' }]
    }),
  )
}

export function packageItems(
  board: AccessBoard,
  draft: PackageDraft,
): { systemId: string; scope: string | null }[] {
  return board.systems
    .filter((system) => draft[system.id]?.checked)
    .map((system) => ({ systemId: system.id, scope: draft[system.id]?.scope.trim() || null }))
}

export type Lane = 'todo' | 'add' | 'remove' | 'all'

export type PeopleFilter = {
  query: string
  positionId: string | null
  systemId: string | null
  lane: Lane | null
}

export const noFilter: PeopleFilter = { query: '', positionId: null, systemId: null, lane: null }

export function isFiltering(filter: PeopleFilter): boolean {
  return filter.query.trim() !== '' || filter.positionId !== null || filter.systemId !== null
}

type System = AccessBoard['systems'][number]

export function systemsIn(board: AccessBoard, row: AccessRow, state: Cell): System[] {
  return board.systems.filter((system) => (row.cells[system.id] ?? 'none') === state)
}

export function systemsHeld(board: AccessBoard, row: AccessRow): System[] {
  return board.systems.filter((system) => {
    const cell = row.cells[system.id] ?? 'none'
    return cell === 'has' || cell === 'remove'
  })
}

const hasState = (row: AccessRow, state: Cell, systemId: string | null = null) =>
  systemId
    ? (row.cells[systemId] ?? 'none') === state
    : Object.values(row.cells).some((cell) => cell === state)

export function inLane(row: AccessRow, lane: Lane, systemId: string | null = null): boolean {
  if (lane === 'add') return hasState(row, 'add', systemId)
  if (lane === 'remove') return hasState(row, 'remove', systemId)
  if (lane === 'todo') return hasState(row, 'add', systemId) || hasState(row, 'remove', systemId)
  return true
}

export function isChanging(row: AccessRow): boolean {
  return inLane(row, 'todo')
}

const lanes: Lane[] = ['todo', 'add', 'remove', 'all']

function matches(row: AccessRow, filter: PeopleFilter): boolean {
  const wanted = normalize(filter.query)
  return (
    (wanted === '' || normalize(row.name).includes(wanted)) &&
    (!filter.positionId || row.positionId === filter.positionId) &&
    (!filter.systemId || (row.cells[filter.systemId] ?? 'none') !== 'none')
  )
}

export function laneCounts(board: AccessBoard, filter: PeopleFilter = noFilter): Record<Lane, number> {
  const rows = board.people.filter((row) => matches(row, filter))
  return Object.fromEntries(
    lanes.map((lane) => [lane, rows.filter((row) => inLane(row, lane, filter.systemId)).length]),
  ) as Record<Lane, number>
}

export function laneOf(board: AccessBoard, filter: PeopleFilter): Lane {
  if (filter.lane) return filter.lane
  return board.people.some(isChanging) ? 'todo' : 'all'
}

export function filterPeople(board: AccessBoard, filter: PeopleFilter): AccessRow[] {
  const lane = laneOf(board, filter)
  return board.people.filter((row) => matches(row, filter) && inLane(row, lane, filter.systemId))
}

export function staffedPositions(board: AccessBoard): { value: string; label: string }[] {
  const staffed = new Set(board.people.map((row) => row.positionId))
  return board.positions
    .filter((position) => staffed.has(position.id))
    .map((position) => ({ value: position.id, label: position.title }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
}

export type PositionGap = { id: string; title: string; people: number }

export function positionsWithoutPackage(board: AccessBoard): PositionGap[] {
  const withPackage = new Set(
    board.packages.filter((item) => item.items.length > 0).map((item) => item.positionId),
  )
  return board.positions
    .filter((position) => !withPackage.has(position.id))
    .map((position) => ({
      ...position,
      people: board.people.filter((row) => row.positionId === position.id && row.status !== 'offboarded')
        .length,
    }))
    .filter((position) => position.people > 0)
    .sort((a, b) => b.people - a.people || a.title.localeCompare(b.title, 'pt-BR'))
}

export type PersonSystems = { id: string; name: string; systems: string[] }

const firstAndLast = (name: string) => {
  const words = name.trim().split(/\s+/)
  return words.length > 1 ? `${words[0]} ${words[words.length - 1]}` : name.trim()
}

function bySystems(
  board: AccessBoard,
  picked: { row: AccessRow; system: System; unsure?: boolean }[],
): PersonSystems[] {
  const first = new Map<string, Set<string>>()
  for (const { row } of picked)
    first.set(firstName(row.name), (first.get(firstName(row.name)) ?? new Set()).add(row.id))
  const people = new Map<string, PersonSystems>()
  for (const { row, system, unsure } of picked) {
    const shared = (first.get(firstName(row.name))?.size ?? 0) > 1
    const entry = people.get(row.id) ?? {
      id: row.id,
      name: shared ? firstAndLast(row.name) : firstName(row.name),
      systems: [],
    }
    entry.systems.push(
      unsure ? interpolate(messages.todo.leftovers.byName, { system: system.name }) : system.name,
    )
    people.set(row.id, entry)
  }
  return board.people.flatMap((row) => people.get(row.id) ?? [])
}

const looseMatch = new Set(['name', 'login'])

const onlyLoose = (held: readonly { by: string }[]) =>
  held.length > 0 && held.every((item) => looseMatch.has(item.by))

export function unsureLeftovers(board: AccessBoard): number {
  return board.leftovers.accounts.filter((item) => onlyLoose(item.held)).length
}

export function leftoverPeople(board: AccessBoard): PersonSystems[] {
  const wanted = new Set(board.leftovers.taskIds)
  const read = new Map(board.leftovers.accounts.map((item) => [`${item.personId} ${item.systemId}`, item]))
  return bySystems(
    board,
    board.people.flatMap((row) =>
      board.systems
        .filter((system) => {
          const task = row.tasks[system.id]
          return (task !== undefined && wanted.has(task)) || read.has(`${row.id} ${system.id}`)
        })
        .map((system) => ({
          row,
          system,
          unsure: onlyLoose(read.get(`${row.id} ${system.id}`)?.held ?? []),
        })),
    ),
  )
}

export function grantPeople(board: AccessBoard): PersonSystems[] {
  return bySystems(
    board,
    board.people.flatMap((row) => systemsIn(board, row, 'add').map((system) => ({ row, system }))),
  )
}

type GrantReason = 'joining' | 'moved' | 'asked'

export function grantReasons(board: AccessBoard): string {
  const t = messages.todo.grants
  return reasonLine(
    board.people
      .filter((row) => hasState(row, 'add'))
      .map((row): { reason: GrantReason; named: string } => {
        const name = firstName(row.name)
        if (row.note?.kind === 'joining')
          return {
            reason: 'joining',
            named: interpolate(t.joining, { name, date: formatCalendarDate(row.note.date) }),
          }
        if (row.note?.kind === 'moved') return { reason: 'moved', named: interpolate(t.moved, { name }) }
        return { reason: 'asked', named: interpolate(t.asked, { name }) }
      }),
    t.counts,
  )
}

export type Todo =
  | {
      kind: 'leftovers'
      count: number
      marked: number
      reasons: string
      people: PersonSystems[]
      unsure: number
    }
  | { kind: 'grants'; count: number; reasons: string; people: PersonSystems[] }
  | { kind: 'unregistered'; count: number }
  | { kind: 'systems'; people: number }
  | { kind: 'packages'; positions: PositionGap[] }

export function todos(board: AccessBoard): Todo[] {
  const list: Todo[] = []
  const leftovers = board.leftovers.taskIds.length + board.leftovers.accounts.length
  if (leftovers > 0)
    list.push({
      kind: 'leftovers',
      count: leftovers,
      marked: board.leftovers.taskIds.length,
      reasons: leftoversReasons(board),
      people: leftoverPeople(board),
      unsure: unsureLeftovers(board),
    })
  const grants = grantPeople(board)
  if (grants.length > 0)
    list.push({
      kind: 'grants',
      count: grants.reduce((sum, person) => sum + person.systems.length, 0),
      reasons: grantReasons(board),
      people: grants,
    })
  const unregistered = board.unregistered.filter((item) => !item.outside).length
  if (unregistered > 0) list.push({ kind: 'unregistered', count: unregistered })
  if (board.systems.length === 0)
    list.push({ kind: 'systems', people: board.people.filter((row) => row.status !== 'offboarded').length })
  else {
    const positions = positionsWithoutPackage(board)
    if (positions.length > 0) list.push({ kind: 'packages', positions })
  }
  return list
}

export const isRead = (reading: Reading) => reading.readAt !== null

export function readLabel(reading: Reading, now: Date = new Date()): string {
  const t = messages.reading
  if (reading.state === 'off' || !reading.readAt) return reading.state === 'failed' ? t.failed : t.off
  if (reading.state === 'failed') return t.failed
  const at = new Date(reading.readAt)
  const sameDay = at.toDateString() === now.toDateString()
  const when = sameDay
    ? interpolate(t.readToday, {
        time: at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      })
    : interpolate(t.readBefore, {
        date: at.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      })
  return `${plural(reading.accounts, t.accounts)} · ${when}`
}
