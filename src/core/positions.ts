import type { Person, Position } from './types.js'

export const plainName = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export const isSelectable = (position: Position) => position.archived !== true && !position.mergedInto

export function showMerges(positions: readonly Position[]): Position[] {
  const byId = new Map(positions.map((position) => [position.id, position]))
  const survivorOf = (position: Position): Position => {
    let current = position
    for (let step = 0; step < positions.length && current.mergedInto; step += 1)
      current = byId.get(current.mergedInto) ?? current
    return current
  }
  return positions.map((position) => {
    if (!position.mergedInto) return position
    const survivor = survivorOf(position)
    return {
      ...position,
      title: survivor.title,
      level: survivor.level,
      track: survivor.track,
      mergedInto: survivor.id,
      formerNames: [...(position.formerNames ?? []), { title: position.title, level: position.level }],
    }
  })
}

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
