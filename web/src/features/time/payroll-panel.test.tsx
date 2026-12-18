import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PayrollPanel } from './payroll-panel.js'

const items = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    person: { id: 'p1', name: 'Davi Teste' },
    kind: 'vacation' as const,
    startDate: '2026-12-21',
    endDate: '2026-12-30',
    days: 10,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    person: { id: 'p2', name: 'Eva Teste' },
    kind: 'day_off' as const,
    startDate: '2026-12-31',
    endDate: '2026-12-31',
    days: 1,
  },
]

describe('payroll panel', () => {
  it('lists what was approved and not yet sent, with the sheet and the mark as sent', () => {
    const html = renderToStaticMarkup(<PayrollPanel list={{ items }} onMarked={() => {}} />)
    expect(html).toContain('2 pedidos aprovados ainda não foram para a folha')
    expect(html).toContain('Davi Teste')
    expect(html).toContain('férias · ')
    expect(html).toContain('10 dias')
    expect(html).toContain('href="/api/time/time-off/payroll.csv"')
    expect(html).toMatch(/class="e-btn e-btn-primary e-btn-sm"[^>]*>Marcar 2 como enviados</)
  })

  it('shows nothing when nothing waits for the payroll', () => {
    expect(renderToStaticMarkup(<PayrollPanel list={{ items: [] }} onMarked={() => {}} />)).toBe('')
  })
})
