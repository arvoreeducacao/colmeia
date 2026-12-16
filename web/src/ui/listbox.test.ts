import { describe, expect, it } from 'vitest'
import { firstEnabled, type ListItem, lastEnabled, matches, stepIndex } from './listbox.js'

const items: ListItem[] = [
  { label: 'Atendimento', disabled: true },
  { label: 'Design' },
  { label: 'Dados' },
  { label: 'Engenharia' },
  { label: 'Ética', disabled: true },
  { label: 'Operações' },
]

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
})

describe('search', () => {
  it('filters the searchable list by any part of the label', () => {
    expect(matches('Novos Negócios', 'negoc')).toBe(true)
    expect(matches('Novos Negócios', 'vendas')).toBe(false)
    expect(matches('Novos Negócios', '  ')).toBe(true)
  })
})
