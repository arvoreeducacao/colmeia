import { plainName } from '../core/positions.js'
import type { Position, Seniority } from '../core/types.js'

const families: readonly (readonly string[])[] = [
  ['junior', 'jr'],
  ['pleno', 'pl'],
  ['senior', 'sr'],
]

const wordsOf = (text: string) => text.split(/[\s()[\]{}.,;:/|–—-]+/).filter(Boolean)

const familyOf = (word: string) => families.find((family) => family.includes(plainName(word)))

const isSeniority = (part: string) => {
  const words = wordsOf(part)
  return words.length > 0 && words.every((word) => familyOf(word))
}

const familiesIn = (text: string | null) => {
  const words = (text ?? '').split(/\s+/).filter(isSeniority).flatMap(wordsOf)
  return families.filter((family) => words.some((word) => familyOf(word) === family))
}

const inFamily = (family: readonly string[], seniorities: readonly Seniority[]) =>
  seniorities.find((item) => !item.archived && family.includes(plainName(item.name))) ?? null

export type SeniorityReading = { seniority: Seniority | null; marked: boolean; unclear: boolean }

export function readSeniority(
  position: Pick<Position, 'title' | 'level'>,
  seniorities: readonly Seniority[],
): SeniorityReading {
  const inTitle = familiesIn(position.title)
  const inLevel = familiesIn(position.level)
  const named = position.level
    ? (seniorities.find(
        (item) => !item.archived && plainName(item.name) === plainName(position.level as string),
      ) ?? null)
    : null
  const found = [...new Set([...inTitle, ...inLevel])]
  const marked = found.length > 0 || named !== null
  if (found.length > 1) return { seniority: null, marked, unclear: true }
  const seniority = found[0] ? inFamily(found[0], seniorities) : named
  return { seniority, marked, unclear: marked ? seniority === null : Boolean(position.level) }
}

export const suggestSeniority = (
  position: Pick<Position, 'title' | 'level'>,
  seniorities: readonly Seniority[],
): string | null => readSeniority(position, seniorities).seniority?.id ?? null

export function titleWithoutSeniority(title: string): string {
  const kept = title
    .split(/(\s+)/)
    .filter((part) => !isSeniority(part))
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/[\s\-–—,|/]+$/, '')
    .trim()
  return kept.length >= 2 ? kept : title
}
