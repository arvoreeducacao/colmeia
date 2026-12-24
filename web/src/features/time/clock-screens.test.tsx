import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { checkDraft } from './adjustment-dialog.js'
import { adjustmentDetail, PendingList } from './adjustments-page.js'
import type { CompanyMonth, Me, PersonMonth } from './clock-api.js'
import {
  companyExample,
  meExample,
  pendingExample,
  personMonthExample,
  settingsExample,
} from './clock-examples.js'
import { draftOf, ExternalConnection, settingsOf } from './clock-settings-page.js'
import { balanceSentence, canAskOn, dayStatus, leadLine, punchActions, punchLabel } from './clock-view.js'
import { CompanyView, closeIsPrimary, filterRows } from './company-clock-page.js'
import { feature } from './feature.js'
import { formatDuration, formatSignedDuration, lastWorkingDay } from './format.js'
import { lookDays, MirrorView, monthSummary } from './month-mirror.js'
import { ReceiptBody } from './receipt-dialog.js'
import { TimeClockPanel } from './time-clock-panel.js'

const employee: Session = { ...fixtureSession, roles: ['employee'] }
const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const inRouter = (node: ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const noop = () => undefined

const ownReceipt = {
  recordNumber: 184,
  date: '2026-12-18',
  time: '09:02',
  channel: 'web' as const,
  code: '9F3A 1C2B 77D0 E415',
}
const ownMe: Me = {
  ...meExample,
  source: 'colmeia',
  punchUrl: null,
  balance: true,
  today: meExample.today
    ? {
        ...meExample.today,
        punches: meExample.today.punches.map((item) => ({
          ...item,
          recordNumber: 184,
          channel: 'web' as const,
          receipt: ownReceipt,
        })),
      }
    : null,
}
const ownMonth: PersonMonth = {
  ...personMonthExample,
  source: 'colmeia',
  punchUrl: null,
  balance: true,
  canRequest: true,
  adjustments: [
    {
      id: 'adj-1',
      personId: 'person-1',
      date: '2026-12-10',
      kind: 'missing_punch',
      time: '09:00',
      reason: 'Esqueci de bater ao chegar, o crachá ficou em casa.',
      status: 'pending',
      requestedAt: '2026-12-10T15:00:00.000Z',
      decidedBy: null,
      decidedAt: null,
      punchId: null,
    },
  ],
}
const ownCompany: CompanyMonth = {
  ...companyExample,
  source: 'colmeia',
  punchUrl: null,
  balance: true,
  canClose: true,
  totals: { ...companyExample.totals, pendingAdjustments: 1 },
  rows: companyExample.rows.map((row) =>
    row.name === 'Lúcia Ferraz'
      ? {
          ...row,
          pendingAdjustments: 1,
          pending: { kind: 'adjustment_pending' as const, date: '2026-12-10' },
        }
      : row,
  ),
}

describe('own time clock for the person', () => {
  it('offers the next punch for each moment of the day', () => {
    expect(punchActions('not_started', 0)).toEqual({ primary: 'start', secondary: null })
    expect(punchActions('working', 1)).toEqual({ primary: 'break', secondary: 'end' })
    expect(punchActions('working', 3)).toEqual({ primary: 'end', secondary: null })
    expect(punchActions('on_break', 2)).toEqual({ primary: 'back', secondary: null })
    expect(punchActions('done', 4)).toEqual({ primary: null, secondary: 'again' })
  })

  it('names each punch by its place in the day', () => {
    expect([0, 1, 2, 3].map((index) => punchLabel(index, 4, 'done'))).toEqual(['in', 'break', 'back', 'out'])
    expect(punchLabel(1, 2, 'on_break')).toBe('break')
    expect(punchLabel(1, 2, 'done')).toBe('out')
    expect(leadLine('working', ['09:02'])).toBe('Você está trabalhando desde 09:02.')
    expect(leadLine('on_break', ['09:02', '12:43'])).toBe('Você saiu às 12:43.')
  })

  it('writes the balance as one sentence with what is left to fix', () => {
    expect(balanceSentence(meExample)).toBe(
      'Nesta semana você está 31 min acima do previsto. No mês, 5 h 48 min abaixo, com 1 falta e 2 dias incompletos para acertar.',
    )
    expect(
      balanceSentence({
        weekBalanceMinutes: 0,
        monthBalanceMinutes: -45,
        monthAbsences: 0,
        monthIncomplete: 0,
      }),
    ).toBe('Nesta semana você está em dia com o previsto. No mês, 45 min abaixo.')
  })

  it('shows the worked time, the punch buttons, the receipts and the balance', () => {
    const html = inRouter(<TimeClockPanel me={ownMe} worker="Lúcia Ferraz" onChanged={noop} />)
    expect(html).toContain('Sexta, 18 de dezembro')
    expect(html).toContain('3 h 41')
    expect(html).toContain('Sair para o intervalo')
    expect(html).toContain('Encerrar o dia')
    expect(html).toContain('Comprovante 000184')
    expect(html).toContain('Trabalhando')
    expect(html).toContain('href="/me/time-clock/month"')
    expect(html).not.toContain('target="_blank"')
  })

  it('says when the clock starts, and says it to whom the contract does not ask', () => {
    const off = inRouter(
      <TimeClockPanel
        me={{ ...meExample, enabled: false, startsOn: '2027-01-04', today: null }}
        worker=""
        onChanged={noop}
      />,
    )
    expect(off).toContain('O ponto começa em 4 de janeiro')
    expect(off).not.toContain('Registrar entrada')
    const elsewhere = inRouter(
      <TimeClockPanel
        me={{ ...meExample, enabled: false, startsOn: null, today: null }}
        worker=""
        onChanged={noop}
      />,
    )
    expect(elsewhere).toContain('Continue registrando no sistema de ponto da empresa.')
    expect(elsewhere).not.toContain('O ponto ainda não começou')
    const none = inRouter(
      <TimeClockPanel me={{ ...meExample, required: false, today: null }} worker="" onChanged={noop} />,
    )
    expect(none).toContain('Você não bate ponto')
    expect(none).toContain('Você não está ativo no sistema de ponto')
    const unread = inRouter(
      <TimeClockPanel
        me={{ ...meExample, required: false, sourceRead: false, today: null }}
        worker=""
        onChanged={noop}
      />,
    )
    expect(unread).toContain('Suas batidas ainda não chegaram')
    expect(unread).not.toContain('Você não bate ponto')
  })

  it('prints the receipt with the employer, the record number and the check code', () => {
    const receipt = ownMe.today?.punches[0]?.receipt
    if (!receipt) throw new Error('example receipt missing')
    const html = renderToStaticMarkup(
      <ReceiptBody receipt={receipt} employer={meExample.employer} worker="Lúcia Ferraz" />,
    )
    expect(html).toContain('Empresa Exemplo Ltda')
    expect(html).toContain('18/12/2026 às 09:02')
    expect(html).toContain('000184')
    expect(html).toContain('Colmeia na web')
    expect(html).toContain('9F3A 1C2B 77D0 E415')
  })
})

describe('month mirror and adjustments', () => {
  it('marks each day with one status and offers the adjustment only where something is missing', () => {
    const pending = new Set(['2026-12-10'])
    const day = (date: string) => personMonthExample.days.find((item) => item.date === date)
    const absent = day('2026-12-04')
    const adjusted = day('2026-12-10')
    const shortBreak = day('2026-12-03')
    if (!absent || !adjusted || !shortBreak) throw new Error('example days missing')
    expect(dayStatus(absent, pending)).toEqual({ status: 'risk', text: 'Falta' })
    expect(dayStatus(adjusted, pending)).toEqual({ status: 'person', text: 'Ajuste esperando' })
    expect(dayStatus(shortBreak, pending)?.text).toBe('Intervalo de 35 min')
    expect(canAskOn(absent, pending)).toBe(true)
    expect(canAskOn(adjusted, pending)).toBe(false)
    expect(canAskOn(shortBreak, pending)).toBe(false)
  })

  it('keeps a negative balance in ink and asks for an adjustment with a tertiary button', () => {
    const html = inRouter(<MirrorView data={ownMonth} self onChanged={noop} />)
    expect(monthSummary(ownMonth, true)).toBe('Você trabalhou 98 h 12 min de 104 h previstas até hoje.')
    expect(html).toContain('−8 h')
    expect(html).not.toContain('class="e-num ck-r neg"')
    expect(html).toContain('e-btn e-btn-tertiary e-btn-sm">Pedir ajuste')
    expect(html).toContain('1 ajuste esperando decisão')
    expect(html).toContain('Cancelar pedido')
    expect(html).not.toContain('>Aprovar<')
  })

  it('lets whoever decides approve from the mirror of someone else, never a request to themself', () => {
    const html = inRouter(
      <MirrorView data={{ ...ownMonth, canRequest: false, canDecide: true }} self={false} onChanged={noop} />,
    )
    expect(html).toContain('>Aprovar<')
    expect(html).not.toContain('Pedir ajuste')
    expect(monthSummary(ownMonth, false)).toContain('Trabalhou 98 h 12 min')
    expect(html.indexOf('>Aprovar<')).toBeLessThan(html.indexOf('ck-mirror'))
    expect(html).toContain('Dias para olhar')
  })

  it('keeps in the days to look at only past days with something to solve', () => {
    const days = lookDays(ownMonth)
    expect(days.length).toBeGreaterThan(0)
    expect(days.every((day) => !day.future && day.flags.length > 0)).toBe(true)
    const external = lookDays({ ...ownMonth, balance: false })
    expect(external.every((day) => day.flags.includes('incomplete'))).toBe(true)
  })

  it('checks the adjustment before sending: hour, repeated punch, future and reason', () => {
    const day = {
      date: '2026-12-18',
      punches: [{ id: 'a', time: '09:02', kind: 'in' as const, recordNumber: 1, channel: 'web' as const }],
    }
    const now = { date: '2026-12-18', time: '13:00' }
    expect(checkDraft({ kind: 'missing_punch', times: ['12:00'], reason: 'Esqueci' }, day, now)).toBeNull()
    expect(
      checkDraft({ kind: 'missing_punch', times: [null, '09:02', '15:00'], reason: ' ' }, day, now),
    ).toEqual({
      times: ['Escreva a hora no formato 09:00.', 'Esta hora já está no dia.', 'Esta hora ainda não chegou.'],
      reason: 'Conte o motivo em até 500 caracteres.',
    })
    expect(checkDraft({ kind: 'excused_day', times: [null], reason: 'Atestado' }, day, now)).toBeNull()
  })

  it('lists the pending adjustments for the leader with approve and decline', () => {
    const first = pendingExample.items[0]
    if (!first) throw new Error('example adjustment missing')
    expect(adjustmentDetail(first)).toBe('Quinta, 10 de dezembro · batida às 09:00')
    const html = inRouter(<PendingList items={pendingExample.items} onChanged={noop} />)
    expect(html).toContain('2 ajustes esperando você.')
    expect(html).toContain('Lúcia Ferraz pediu ajuste no ponto')
    expect(html).toContain('Batidas do dia: 12:01 · 13:02 · 18:00')
    expect(inRouter(<PendingList items={[]} onChanged={noop} />)).toContain('Nenhum ajuste para decidir')
  })
})

describe('time clock of the company', () => {
  it('filters people by what needs a look and by name', () => {
    expect(filterRows(companyExample.rows, 'absence', '').map((row) => row.name)).toEqual([
      'Helena Duarte',
      'Lúcia Ferraz',
      'Marina Souza',
    ])
    expect(filterRows(companyExample.rows, 'all', 'lucia').map((row) => row.name)).toEqual(['Lúcia Ferraz'])
    expect(filterRows(ownCompany.rows, 'adjustment', '')).toHaveLength(1)
  })

  it('makes closing the month the main action only from the last working day on', () => {
    expect(lastWorkingDay('2026-12')).toBe('2026-12-31')
    expect(lastWorkingDay('2027-01')).toBe('2027-01-29')
    expect(closeIsPrimary('2026-12', '2026-12-18')).toBe(false)
    expect(closeIsPrimary('2026-12', '2026-12-31')).toBe(true)
    expect(closeIsPrimary('2026-11', '2026-12-02')).toBe(true)
  })

  it('shows the month with the close button, the filters and no overtime as a pending item', () => {
    const html = inRouter(<CompanyView data={ownCompany} canConfigure onChanged={noop} today="2026-12-18" />)
    expect(html).toContain('Aberto até 31 de dezembro')
    expect(html).toContain('10 pessoas batem ponto.')
    expect(html).toContain('e-btn e-btn-default">')
    expect(html).toContain('Fechar dezembro')
    expect(html).toContain('Ajuste esperando')
    expect(html).toContain('Falta sem ajuste')
    expect(html).toContain('aria-label="Abrir o mês de Lúcia Ferraz"')
    expect(html).toMatch(/href="\/time-clock\/people\/[^"]+\?month=2026-12"/)
    expect(html).not.toContain('>Horas a mais</span></span>')
  })

  it('offers the payroll file and the reopen once the month is closed', () => {
    const closed = {
      ...ownCompany,
      closing: {
        month: '2026-12',
        status: 'closed' as const,
        closedBy: 'p',
        closedAt: '2027-01-02T12:00:00.000Z',
        reopenedBy: null,
        reopenedAt: null,
      },
    }
    const html = inRouter(<CompanyView data={closed} canConfigure onChanged={noop} />)
    expect(html).toContain('Fechado em 2 de janeiro')
    expect(html).toContain('href="/api/time/clock/company/months/2026-12/payroll.csv"')
    expect(html).toContain('Reabrir o mês')
    expect(html).not.toContain('Fechar dezembro')
  })

  it('sends the people team to the settings before the clock starts', () => {
    const html = inRouter(
      <CompanyView
        data={{ ...companyExample, enabled: false, startsOn: null, rows: [] }}
        canConfigure
        onChanged={noop}
      />,
    )
    expect(html).toContain('O ponto ainda não começou')
    expect(html).toContain('href="/settings/time-clock"')
  })

  it('says the punches have not arrived when the external clock is on but sent nobody', () => {
    const html = inRouter(
      <CompanyView data={{ ...companyExample, enabled: true, rows: [] }} canConfigure onChanged={noop} />,
    )
    expect(html).toContain('Nenhuma batida chegou ainda')
    expect(html).not.toContain('Ninguém bate ponto ainda')
  })

  it('formats hours the same way across the screens', () => {
    expect(formatDuration(221)).toBe('3 h 41')
    expect(formatDuration(480)).toBe('8 h')
    expect(formatDuration(35)).toBe('35 min')
    expect(formatSignedDuration(-480)).toBe('−8 h')
    expect(formatSignedDuration(27)).toBe('+27 min')
    expect(formatSignedDuration(0)).toBe('0')
  })
})

describe('external time clock', () => {
  it('shows the day read from the provider with a link to punch there and no punch buttons', () => {
    const html = inRouter(<TimeClockPanel me={meExample} worker="Lúcia Ferraz" onChanged={noop} />)
    expect(html).toContain('3 h 41')
    expect(html).toContain('href="https://ponto.example.com"')
    expect(html).toContain('Abrir o sistema de ponto')
    expect(html).toContain('As batidas aparecem aqui alguns minutos depois.')
    expect(html).not.toContain('Sair para o intervalo')
    expect(html).not.toContain('Comprovante')
  })

  it('reads the mirror without asking adjustments in the Colmeia', () => {
    const html = inRouter(<MirrorView data={personMonthExample} self onChanged={noop} />)
    expect(html).toContain('Para corrigir uma batida, peça o ajuste no sistema de ponto.')
    const summary = monthSummary(personMonthExample, true)
    expect(summary).toContain('Você trabalhou')
    expect(summary).not.toContain('previstas')
    expect(html).not.toContain('>Saldo<')
    expect(html).not.toContain('Pedir ajuste')
  })

  it('shows the month of everyone without closing it in the Colmeia', () => {
    const html = inRouter(
      <CompanyView data={companyExample} canConfigure onChanged={noop} today="2026-12-31" />,
    )
    expect(html).toContain('10 pessoas no ponto. Até hoje, 1 dia com batida faltando.')
    expect(html).not.toContain('Faltas')
    expect(html).not.toContain('Horas a mais')
    expect(html).toContain('Ajustes e o fechamento da folha são feitos lá.')
    expect(html).not.toContain('Fechar dezembro')
    expect(html).not.toContain('Aberto até')
    expect(html).not.toContain('Ajuste esperando')
  })
})

describe('time clock settings', () => {
  it('shows only the connection to the external time clock', () => {
    const html = renderToStaticMarkup(<ExternalConnection view={settingsExample} />)
    expect(html).toContain('Conectado')
    expect(html).toContain('18 de dezembro às 11:55')
    expect(html).not.toContain('Começo')
    expect(html).not.toContain('Jornada')
    const off = renderToStaticMarkup(
      <ExternalConnection
        view={{ ...settingsExample, connection: { configured: true, lastReadAt: null, error: 'boom' } }}
      />,
    )
    expect(off).toContain('A última leitura falhou')
    expect(off).toContain('boom')
    expect(off).toContain('Ainda não leu')
    const first = renderToStaticMarkup(
      <ExternalConnection
        view={{ ...settingsExample, connection: { configured: true, lastReadAt: null, error: null } }}
      />,
    )
    expect(first).toContain('Esperando a primeira leitura')
    expect(first).not.toContain('Conectado')
  })

  it('turns the form back into settings and refuses minutes out of range', () => {
    const draft = draftOf(settingsExample.settings)
    expect(draft.weekday).toEqual(['', '8 h', '8 h', '8 h', '8 h', '8 h', ''])
    const ok = settingsOf(draft)
    expect('settings' in ok && ok.settings.weekdayMinutes).toEqual([0, 480, 480, 480, 480, 480, 0])
    const bad = settingsOf({
      ...draft,
      tolerance: '90',
      weekday: ['oito', '7,5', ...draft.weekday.slice(2)],
      employers: [{ name: '', taxId: '1' }],
    })
    expect('errors' in bad && bad.errors).toEqual({
      weekday: 'Escreva as horas como 8, 7,5 ou 7:30.',
      tolerance: 'Use um número de 0 a 60.',
      employers: 'Preencha o nome e o CNPJ.',
    })
  })
})

describe('time clock routes and menu', () => {
  it('puts the company clock in the Gente e DP menu and no adjustments item under the team', () => {
    const html = renderSignedIn('/time-clock', peopleTeam, [feature])
    expect(html).toContain('<h1 class="e-visually-hidden">Ponto</h1>')
    expect(html).toContain('href="/time-clock"')
    const leader = renderSignedIn('/me/time-clock', { ...employee, leads: true }, [feature])
    expect(leader).not.toContain('href="/time-clock/adjustments"')
  })

  it('keeps the company clock to the people team and payroll', () => {
    const html = renderSignedIn('/time-clock', employee, [feature])
    expect(html).toContain('Só Gente e DP veem o ponto da empresa')
    expect(html).not.toContain('href="/time-clock"')
  })

  it('opens the month mirror with month navigation', () => {
    const mirror = renderSignedIn('/me/time-clock/month?month=2026-11', employee, [feature])
    expect(mirror).toContain('Novembro de 2026')
    expect(mirror).toContain('href="/me/time-clock/month?month=2026-10"')
    expect(mirror).toContain('href="/me/time-clock/month?month=2026-12"')
  })
})
