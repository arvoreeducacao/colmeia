import type { Person, Position } from './types.js'

export const plainName = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export const isSelectable = (position: Position) => position.archived !== true

export function positionLabel(position: Pick<Position, 'title' | 'level'>): string {
  if (!position.level || plainName(position.title).includes(plainName(position.level))) return position.title
  return `${position.title} (${position.level})`
}

export const seniorityOf = (
  person: Pick<Person, 'seniorityName'>,
  position: Pick<Position, 'level'> | undefined,
): string | null => person.seniorityName ?? position?.level ?? null

export const positionWithSeniority = (
  person: Pick<Person, 'seniorityName'>,
  position: Pick<Position, 'title' | 'level'>,
): string => [position.title, seniorityOf(person, position)].filter(Boolean).join(' ')
