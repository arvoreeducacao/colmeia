import { describe, expect, it } from 'vitest'
import { formerSide, suggestReason } from './old-reasons-model.js'

const list = [
  { decidedBy: 'person', name: 'Proposta de fora', formerNames: ['Outra oportunidade de trabalho'] },
  { decidedBy: 'person', name: 'Salário e benefícios', formerNames: [] },
  { decidedBy: 'company', name: 'Desempenho', formerNames: [] },
] as const

describe('the suggestion for an old reason', () => {
  it('follows the words, under the current name of the reason', () => {
    expect(suggestReason('person', 'NOVA OPORTUNIDADE', list)).toBe('Proposta de fora')
    expect(suggestReason('person', 'Remuneração', list)).toBe('Salário e benefícios')
    expect(suggestReason('company', 'Baixa performance', list)).toBe('Desempenho')
  })

  it('leaves the choice to the people team when the words say nothing or point to two reasons', () => {
    expect(suggestReason('person', 'Não informado', list)).toBeNull()
    expect(suggestReason('person', 'Salário e outra proposta', list)).toBeNull()
    expect(suggestReason('person', 'Mestrado', list)).toBeNull()
    expect(suggestReason('company', 'Nova oportunidade', list)).toBeNull()
  })

  it('counts an exit without a type with who asked to leave, as the numbers do', () => {
    expect([null, 'Pedido de demissão', 'Demissão pela empresa'].map(formerSide)).toEqual([
      'person',
      'person',
      'company',
    ])
  })
})
