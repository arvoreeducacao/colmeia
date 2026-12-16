import { describe, expect, it } from 'vitest'
import { changes, describePlace, firstOfNextMonth, parseSalary, salaryText, withoutPay } from './model.js'

const names = {
  positions: [
    {
      id: '00000000-0000-4000-8000-0000000000b1',
      title: 'Analista',
      level: 'Pleno',
      track: 'individual' as const,
    },
    {
      id: '00000000-0000-4000-8000-0000000000b2',
      title: 'Coordenação',
      level: null,
      track: 'leadership' as const,
    },
  ],
  teams: [{ id: '00000000-0000-4000-8000-0000000000c1', name: 'Produto', parentId: null, leadId: null }],
  people: [
    {
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Marcos Lima',
      preferredName: 'Marcos',
      status: 'active' as const,
    },
  ],
}

describe('promotion rules', () => {
  it('reads a salary written in Brazilian notation and shows it back', () => {
    expect(parseSalary('R$ 9.500,00')).toBe('9500.00')
    expect(parseSalary('o novo é 12.345,6')).toBe('12345.60')
    expect(parseSalary('8200')).toBe('8200.00')
    expect(parseSalary('oito mil')).toBeNull()
    expect(parseSalary('50')).toBeNull()
    expect(salaryText('9500.00')).toBe('R$ 9.500,00')
    expect(salaryText('a combinar')).toBe('a combinar')
  })

  it('starts on the first day of the next month by default', () => {
    expect(firstOfNextMonth('2027-01-11')).toBe('2027-02-01')
    expect(firstOfNextMonth('2027-12-31')).toBe('2028-01-01')
  })

  it('describes only what changes, by name', () => {
    expect(
      changes(
        { positionId: '00000000-0000-4000-8000-0000000000b1', teamId: null, leaderId: null },
        {
          positionId: '00000000-0000-4000-8000-0000000000b2',
          teamId: '00000000-0000-4000-8000-0000000000c1',
          leaderId: '00000000-0000-4000-8000-000000000003',
        },
        names,
      ).map((line) => line.text),
    ).toEqual([
      'Cargo: Analista (Pleno) para Coordenação',
      'Time: sem time para Produto',
      'Liderança: sem liderança para Marcos',
    ])
  })

  it('keeps pay values out of a text and describes where a person is', () => {
    expect(withoutPay('Sobe de R$ 7.000 para 9.500,00, uns 2,5 mil a mais, há 3 anos no cargo')).toBe(
      'Sobe de [valor] para [valor], uns [valor] a mais, há 3 anos no cargo',
    )
    expect(
      describePlace(
        {
          positionId: '00000000-0000-4000-8000-0000000000b1',
          teamId: null,
          leaderId: '00000000-0000-4000-8000-000000000003',
        },
        names,
      ),
    ).toBe('Cargo: Analista (Pleno); Time: sem time; Liderança: Marcos')
  })
})
