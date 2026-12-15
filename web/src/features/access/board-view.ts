import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import type { AccessBoard, AccessRow } from './api.js'
import { messages } from './messages.js'

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

export function leftoversReasons(board: AccessBoard): string {
  return board.leftovers.people
    .map((person) => interpolate(messages.leftovers.reasons[person.reason], { name: firstName(person.name) }))
    .join(', ')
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
    warn: true,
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
    ...board.positions.filter((position) => !withPackage.has(position.id)).sort(byTitle),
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
  [/aws|amazon|cloud/, 'cloud'],
  [/metabase|dados|analytics|bi$/, 'chart-bar'],
  [/crm|hubspot/, 'handshake'],
  [/chip|telefone|phone|whatsapp/, 'phone'],
  [/backoffice|admin/, 'sliders'],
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
