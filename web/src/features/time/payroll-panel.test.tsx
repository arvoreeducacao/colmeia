import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PayrollHistoryList } from './payroll-history.js'
import { PayrollPanel } from './payroll-panel.js'

const items = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    person: { id: 'p1', name: 'Davi Teste' },
    kind: 'vacation' as const,
    startDate: '2026-12-21',
    endDate: '2026-12-30',
    days: 10,
    sellDays: true,
    thirteenthAdvance: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    person: { id: 'p2', name: 'Eva Teste' },
    kind: 'day_off' as const,
    startDate: '2026-12-31',
    endDate: '2026-12-31',
    days: 1,
    sellDays: null,
    thirteenthAdvance: null,
  },
]

describe('payroll panel', () => {
  it('lists what was approved and not yet sent, with the sheet and the mark as sent', () => {
    const html = renderToStaticMarkup(<PayrollPanel list={{ items }} onMarked={() => {}} />)
    expect(html).toContain('2 pedidos aprovados ainda não foram para a folha')
    expect(html).toContain('Davi Teste')
    expect(html).toContain('férias · ')
    expect(html).toContain('10 dias · vende dias · adiantamento do 13º')
    expect(html).toContain('href="/api/time/time-off/payroll.csv"')
    expect(html).toMatch(/class="e-btn e-btn-primary e-btn-sm"[^>]*>Marcar 2 como enviados</)
  })

  it('says the hint in the singular for one request', () => {
    const html = renderToStaticMarkup(
      <PayrollPanel list={{ items: items.slice(0, 1) }} onMarked={() => {}} />,
    )
    expect(html).toContain('marque como enviado. Ele sai desta lista.')
    expect(html).toContain('Marcar 1 como enviado')
  })

  it('asks before it records the requests as sent, inside the block', () => {
    const html = renderToStaticMarkup(
      <PayrollPanel list={{ items: items.slice(0, 1) }} onMarked={() => {}} confirmingAtStart />,
    )
    expect(html).toContain('Marcar 1 pedido como enviado à folha?')
    expect(html).toMatch(/class="e-btn e-btn-primary e-btn-sm"[^>]*>Confirmar</)
    expect(html).toContain('>Cancelar</button>')
    expect(html).not.toContain('Baixar a planilha')
    expect(html).not.toContain('role="dialog"')
  })

  it('says when the person keeps the vacation days', () => {
    const keeps = { ...items[0], sellDays: false, thirteenthAdvance: false }
    const html = renderToStaticMarkup(<PayrollPanel list={{ items: [keeps] }} onMarked={() => {}} />)
    expect(html).toContain('10 dias · não vende dias<')
  })

  it('shows nothing when nothing waits for the payroll', () => {
    expect(renderToStaticMarkup(<PayrollPanel list={{ items: [] }} onMarked={() => {}} />)).toBe('')
  })
})

describe('payroll history', () => {
  const batch = {
    sentAt: '2026-12-18T17:20:00.000Z',
    sentBy: { id: 'p9', name: 'Joana Prates' },
    items,
  }

  it('says when each batch was sent, by whom and with whom, and gives the sheet again', () => {
    const html = renderToStaticMarkup(<PayrollHistoryList batches={[batch]} />)
    expect(html).toContain('de dezembro de 2026')
    expect(html).toContain('2 pedidos, por Joana Prates')
    expect(html).toContain('Davi Teste')
    expect(html).toContain('/api/time/time-off/payroll/sent.csv?at=2026-12-18T17%3A20%3A00.000Z')
  })

  it('still lists a batch whose sender left', () => {
    const html = renderToStaticMarkup(<PayrollHistoryList batches={[{ ...batch, sentBy: null }]} />)
    expect(html).toContain('2 pedidos</p>')
  })

  it('explains the empty history', () => {
    expect(renderToStaticMarkup(<PayrollHistoryList batches={[]} />)).toContain('Nada enviado ainda')
  })
})
