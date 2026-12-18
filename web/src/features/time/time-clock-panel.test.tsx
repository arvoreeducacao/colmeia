import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { clockExample } from './example-data.js'
import { nextActions, punchLabel, TimeClockPanel } from './time-clock-panel.js'

describe('time clock panel', () => {
  it('offers the next punch for each state of the day', () => {
    expect(nextActions({ status: 'not_started', punches: [] })).toEqual(['start'])
    expect(nextActions({ status: 'working', punches: [{ time: '09:00', kind: 'in' }] })).toEqual([
      'lunch',
      'end',
    ])
    expect(nextActions({ status: 'on_break', punches: [] })).toEqual(['back'])
    expect(nextActions(clockExample)).toEqual(['end'])
    expect(nextActions({ status: 'done', punches: [] })).toEqual([])
    expect([0, 1, 2, 3].map(punchLabel)).toEqual(['Entrada', 'Saída', 'Volta', 'Saída'])
  })

  it('shows the worked time, the punches and the week with a missing punch', () => {
    const html = renderToStaticMarkup(<TimeClockPanel clock={clockExample} />)
    expect(html).toContain('Trabalhando')
    expect(html).toContain('5:18')
    expect(html).toContain('desde 09:02')
    expect(html).toContain('<time class="e-num">13:30</time><span>Volta</span>')
    expect(html).toContain('href="https://clock.example.com/punch" target="_blank" rel="noopener noreferrer"')
    expect(html).toContain('Encerrar o dia')
    expect(html).toContain('abre o app do ponto em outra aba')
    expect(html).toContain('banco do mês +1h20')
    expect(html).toContain('<span class="tc-wh tc-warn">falta batida</span>')
    expect(html).toContain('8h02')
    expect(html).not.toContain('>sáb</b>')
  })

  it('hides the punch buttons without a provider link and greets a day not started', () => {
    const html = renderToStaticMarkup(
      <TimeClockPanel
        clock={{ ...clockExample, status: 'not_started', punches: [], workedMinutes: 0, punchUrl: null }}
      />,
    )
    expect(html).toContain('Ainda não começou')
    expect(html).toContain('trabalhadas hoje')
    expect(html).toContain('Nenhuma batida hoje.')
    expect(html).not.toContain('target="_blank"')
  })

  it('says the time clock is not connected instead of showing a balance it cannot know', () => {
    const html = renderToStaticMarkup(
      <TimeClockPanel clock={{ ...clockExample, connected: false, monthBalanceMinutes: -5280 }} />,
    )
    expect(html).toContain('O ponto ainda não está ligado')
    expect(html).toContain('Abrir o app do ponto')
    expect(html).toContain('href="https://clock.example.com/punch"')
    expect(html).not.toContain('banco do mês')
    expect(html).not.toContain('Nenhuma batida hoje')
    expect(html).not.toContain('Ainda não começou')
  })
})
