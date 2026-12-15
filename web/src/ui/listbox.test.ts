import { describe, expect, it } from 'vitest'
import {
  comboboxKey,
  firstEnabled,
  jumpIndex,
  type ListContext,
  type ListItem,
  lastEnabled,
  matches,
  selectKey,
  startIndex,
  stepIndex,
  typeaheadIndex,
} from './listbox.js'

const items: ListItem[] = [
  { label: 'Atendimento', disabled: true },
  { label: 'Design' },
  { label: 'Dados' },
  { label: 'Engenharia' },
  { label: 'Ética', disabled: true },
  { label: 'Operações' },
]

const closed: ListContext = { open: false, active: -1, selected: 3, typing: false, items }
const opened: ListContext = { open: true, active: 3, selected: 3, typing: false, items }

describe('list navigation', () => {
  it('skips disabled options at both ends', () => {
    expect(firstEnabled(items)).toBe(1)
    expect(lastEnabled(items)).toBe(5)
  })

  it('moves one step and stops at the ends unless it wraps', () => {
    expect(stepIndex(items, 3, 1, false)).toBe(5)
    expect(stepIndex(items, 5, 1, false)).toBe(5)
    expect(stepIndex(items, 1, -1, false)).toBe(1)
    expect(stepIndex(items, 5, 1, true)).toBe(1)
    expect(stepIndex(items, 1, -1, true)).toBe(5)
    expect(stepIndex(items, -1, 1, false)).toBe(1)
  })

  it('jumps a page and lands on the last enabled option', () => {
    expect(jumpIndex(items, 1, 1)).toBe(5)
    expect(jumpIndex(items, 5, -1)).toBe(1)
    expect(jumpIndex(items, 1, 1, 2)).toBe(3)
  })

  it('starts at the chosen option, or the first one when nothing is chosen', () => {
    expect(startIndex(items, 3)).toBe(3)
    expect(startIndex(items, -1)).toBe(1)
    expect(startIndex(items, 0)).toBe(1)
  })
})

describe('type-ahead', () => {
  it('finds the next option that starts with the typed letter and cycles on repeats', () => {
    expect(typeaheadIndex(items, 'd', -1)).toBe(1)
    expect(typeaheadIndex(items, 'd', 1)).toBe(2)
    expect(typeaheadIndex(items, 'dd', 2)).toBe(1)
  })

  it('matches a longer prefix from the current option, without accents or case', () => {
    expect(typeaheadIndex(items, 'da', 1)).toBe(2)
    expect(typeaheadIndex(items, 'OPE', -1)).toBe(5)
    expect(typeaheadIndex(items, 'operacoes', -1)).toBe(5)
  })

  it('never lands on a disabled option and answers -1 without a match', () => {
    expect(typeaheadIndex(items, 'e', 3)).toBe(3)
    expect(typeaheadIndex(items, 'z', 1)).toBe(-1)
    expect(typeaheadIndex(items, '', 1)).toBe(-1)
  })

  it('filters the searchable list by any part of the label', () => {
    expect(matches('Novos Negócios', 'negoc')).toBe(true)
    expect(matches('Novos Negócios', 'vendas')).toBe(false)
    expect(matches('Novos Negócios', '  ')).toBe(true)
  })
})

describe('select-only combobox keys', () => {
  it('opens at the chosen option with the arrows, Enter and Space', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter', ' ']) {
      expect(selectKey({ key }, closed)).toEqual({ type: 'open', active: 3 })
    }
  })

  it('opens at the first or last option with Home and End', () => {
    expect(selectKey({ key: 'Home' }, closed)).toEqual({ type: 'open', active: 1 })
    expect(selectKey({ key: 'End' }, closed)).toEqual({ type: 'open', active: 5 })
  })

  it('sends letters to type-ahead and leaves other keys to the page', () => {
    expect(selectKey({ key: 'e' }, closed)).toEqual({ type: 'type', char: 'e' })
    expect(selectKey({ key: 'Escape' }, closed)).toEqual({ type: 'ignore' })
    expect(selectKey({ key: 'Tab' }, closed)).toEqual({ type: 'ignore' })
    expect(selectKey({ key: 'c', ctrlKey: true }, closed)).toEqual({ type: 'ignore' })
  })

  it('moves through the open list with arrows, Home, End and pages', () => {
    expect(selectKey({ key: 'ArrowDown' }, opened)).toEqual({ type: 'move', active: 5 })
    expect(selectKey({ key: 'ArrowUp' }, opened)).toEqual({ type: 'move', active: 2 })
    expect(selectKey({ key: 'Home' }, opened)).toEqual({ type: 'move', active: 1 })
    expect(selectKey({ key: 'End' }, opened)).toEqual({ type: 'move', active: 5 })
    expect(selectKey({ key: 'PageUp' }, opened)).toEqual({ type: 'move', active: 1 })
    expect(selectKey({ key: 'PageDown' }, opened)).toEqual({ type: 'move', active: 5 })
  })

  it('chooses with Enter, Space, Alt+Up and Tab, and closes without a change on Escape', () => {
    expect(selectKey({ key: 'Enter' }, opened)).toEqual({ type: 'commit', active: 3, preventDefault: true })
    expect(selectKey({ key: ' ' }, opened)).toEqual({ type: 'commit', active: 3, preventDefault: true })
    expect(selectKey({ key: 'ArrowUp', altKey: true }, opened)).toEqual({
      type: 'commit',
      active: 3,
      preventDefault: true,
    })
    expect(selectKey({ key: 'Tab' }, opened)).toEqual({ type: 'commit', active: 3, preventDefault: false })
    expect(selectKey({ key: 'Escape' }, opened)).toEqual({ type: 'close' })
  })

  it('keeps Space in the type-ahead while a search is being typed', () => {
    expect(selectKey({ key: ' ' }, { ...opened, typing: true })).toEqual({ type: 'type', char: ' ' })
    expect(selectKey({ key: ' ' }, { ...closed, typing: true })).toEqual({ type: 'type', char: ' ' })
  })
})

describe('searchable combobox keys', () => {
  const list = { open: true, active: 2, selected: 3, items }

  it('opens with the arrows and leaves typing, Home and End to the text box', () => {
    expect(comboboxKey({ key: 'ArrowDown' }, { ...list, open: false })).toEqual({ type: 'open', active: 3 })
    expect(comboboxKey({ key: 'Home' }, list)).toEqual({ type: 'ignore' })
    expect(comboboxKey({ key: 'a' }, list)).toEqual({ type: 'ignore' })
  })

  it('moves, chooses and closes like the list', () => {
    expect(comboboxKey({ key: 'ArrowDown' }, list)).toEqual({ type: 'move', active: 3 })
    expect(comboboxKey({ key: 'Enter' }, list)).toEqual({ type: 'commit', active: 2, preventDefault: true })
    expect(comboboxKey({ key: 'Escape' }, list)).toEqual({ type: 'close' })
    expect(comboboxKey({ key: 'Escape' }, { ...list, open: false })).toEqual({ type: 'ignore' })
    expect(comboboxKey({ key: 'Enter' }, { ...list, open: false })).toEqual({ type: 'ignore' })
  })
})
