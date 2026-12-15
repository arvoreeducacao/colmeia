import { normalize } from '../i18n/format.js'

export type ListItem = { label: string; disabled?: boolean }

export type KeyInput = { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }

export type ListContext = {
  open: boolean
  active: number
  selected: number
  typing: boolean
  items: readonly ListItem[]
}

export type ListKeyResult =
  | { type: 'ignore' }
  | { type: 'open'; active: number }
  | { type: 'move'; active: number }
  | { type: 'commit'; active: number; preventDefault: boolean }
  | { type: 'close' }
  | { type: 'type'; char: string }

export const pageSize = 10

export const typeaheadTimeout = 500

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

export function jumpIndex(items: readonly ListItem[], from: number, step: 1 | -1, size = pageSize): number {
  let index = from
  for (let moved = 0; moved < size; moved++) {
    const next = stepIndex(items, index, step, false)
    if (next === index) break
    index = next
  }
  return index
}

export function startIndex(items: readonly ListItem[], selected: number): number {
  return selected >= 0 && !items[selected]?.disabled ? selected : firstEnabled(items)
}

export function typeaheadIndex(items: readonly ListItem[], buffer: string, from: number): number {
  const query = normalize(buffer)
  if (!query) return -1
  const repeated = query.length > 1 && [...query].every((char) => char === query[0])
  const search = repeated ? query.slice(0, 1) : query
  const count = items.length
  const start = search.length === 1 ? Math.max(from, -1) + 1 : Math.max(from, 0)
  for (let offset = 0; offset < count; offset++) {
    const index = (((start + offset) % count) + count) % count
    const item = items[index]
    if (item && !item.disabled && normalize(item.label).startsWith(search)) return index
  }
  return -1
}

export function matches(label: string, query: string): boolean {
  const needle = normalize(query)
  return !needle || normalize(label).includes(needle)
}

const printable = (input: KeyInput) => input.key.length === 1 && !input.ctrlKey && !input.metaKey

export function selectKey(input: KeyInput, context: ListContext): ListKeyResult {
  const { open, active, selected, typing, items } = context
  const { key } = input
  if (!open) {
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter') {
      return { type: 'open', active: startIndex(items, selected) }
    }
    if (key === ' ')
      return typing ? { type: 'type', char: key } : { type: 'open', active: startIndex(items, selected) }
    if (key === 'Home') return { type: 'open', active: firstEnabled(items) }
    if (key === 'End') return { type: 'open', active: lastEnabled(items) }
    return printable(input) ? { type: 'type', char: key } : { type: 'ignore' }
  }
  switch (key) {
    case 'ArrowDown':
      return input.altKey ? { type: 'ignore' } : { type: 'move', active: stepIndex(items, active, 1, false) }
    case 'ArrowUp':
      return input.altKey
        ? { type: 'commit', active, preventDefault: true }
        : { type: 'move', active: stepIndex(items, active, -1, false) }
    case 'Home':
      return { type: 'move', active: firstEnabled(items) }
    case 'End':
      return { type: 'move', active: lastEnabled(items) }
    case 'PageDown':
      return { type: 'move', active: jumpIndex(items, active, 1) }
    case 'PageUp':
      return { type: 'move', active: jumpIndex(items, active, -1) }
    case 'Enter':
      return { type: 'commit', active, preventDefault: true }
    case ' ':
      return typing ? { type: 'type', char: key } : { type: 'commit', active, preventDefault: true }
    case 'Escape':
      return { type: 'close' }
    case 'Tab':
      return { type: 'commit', active, preventDefault: false }
    default:
      return printable(input) ? { type: 'type', char: key } : { type: 'ignore' }
  }
}

export function comboboxKey(input: KeyInput, context: Omit<ListContext, 'typing'>): ListKeyResult {
  const { open, active, selected, items } = context
  switch (input.key) {
    case 'ArrowDown':
      if (!open) return { type: 'open', active: startIndex(items, selected) }
      return input.altKey ? { type: 'ignore' } : { type: 'move', active: stepIndex(items, active, 1, false) }
    case 'ArrowUp':
      if (!open) return { type: 'open', active: startIndex(items, selected) }
      return input.altKey
        ? { type: 'commit', active, preventDefault: true }
        : { type: 'move', active: stepIndex(items, active, -1, false) }
    case 'PageDown':
      return open ? { type: 'move', active: jumpIndex(items, active, 1) } : { type: 'ignore' }
    case 'PageUp':
      return open ? { type: 'move', active: jumpIndex(items, active, -1) } : { type: 'ignore' }
    case 'Enter':
      return open ? { type: 'commit', active, preventDefault: true } : { type: 'ignore' }
    case 'Escape':
      return open ? { type: 'close' } : { type: 'ignore' }
    case 'Tab':
      return open ? { type: 'commit', active, preventDefault: false } : { type: 'ignore' }
    default:
      return { type: 'ignore' }
  }
}
