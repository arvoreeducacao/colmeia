import { normalize } from '../i18n/format.js'

export type ListItem = { label: string; disabled?: boolean }

export function firstEnabled(items: readonly ListItem[]): number {
  return items.findIndex((item) => !item.disabled)
}

export function lastEnabled(items: readonly ListItem[]): number {
  return items.findLastIndex((item) => !item.disabled)
}

export function stepIndex(items: readonly ListItem[], from: number, step: 1 | -1, wrap: boolean): number {
  const count = items.length
  for (let offset = 1; offset <= count; offset++) {
    const raw = from + step * offset
    if (!wrap && (raw < 0 || raw >= count)) break
    const index = ((raw % count) + count) % count
    if (!items[index]?.disabled) return index
  }
  if (from >= 0 && from < count && !items[from]?.disabled) return from
  return step === 1 ? firstEnabled(items) : lastEnabled(items)
}

export function matches(label: string, query: string): boolean {
  const needle = normalize(query)
  return !needle || normalize(label).includes(needle)
}
