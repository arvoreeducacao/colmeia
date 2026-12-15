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
  return board.positions
    .filter((position) => withPackage.has(position.id))
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
}
