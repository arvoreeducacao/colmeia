import { describe, expect, it } from 'vitest'
import { assignTabs, mapColumns, requestsSpec } from './layout.js'
import { parseVacationSheet } from './parse.js'
import { sampleTabs } from './testing.js'
import { calendarDate, decimal, email, emails, flag, instant, periodHint, requestStatus } from './values.js'

const zone = 'America/Sao_Paulo'

describe('sheet values', () => {
  it('reads calendar dates written by people, by Sheets and by Excel', () => {
    expect(calendarDate('24/12/2026')).toBe('2026-12-24')
    expect(calendarDate('4/1/27')).toBe('2027-01-04')
    expect(calendarDate('2026-12-24')).toBe('2026-12-24')
    expect(calendarDate(46380)).toBe('2026-12-24')
    expect(calendarDate('46380')).toBe('2026-12-24')
    expect(calendarDate(46380.75)).toBe('2026-12-24')
    expect(calendarDate('31/02/2026')).toBeNull()
    expect(calendarDate('amanhã')).toBeNull()
    expect(calendarDate(null)).toBeNull()
  })

  it('reads moments in the company time zone unless they carry their own', () => {
    expect(instant('01/12/2026 09:30:00', zone)).toBe('2026-12-01T12:30:00.000Z')
    expect(instant('01/12/2026 9:30', zone)).toBe('2026-12-01T12:30:00.000Z')
    expect(instant('01/12/2026', zone)).toBe('2026-12-01T03:00:00.000Z')
    expect(instant(46357.5, zone)).toBe('2026-12-01T15:00:00.000Z')
    expect(instant('2026-12-01T09:30:00Z', zone)).toBe('2026-12-01T09:30:00.000Z')
    expect(instant('2026-12-01 09:30', 'UTC')).toBe('2026-12-01T09:30:00.000Z')
    expect(instant('01/12/2026 25:00', zone)).toBeNull()
  })

  it('reads numbers, yes or no and e-mails in the shapes people type them', () => {
    expect(decimal('10,5')).toBe(10.5)
    expect(decimal('30 dias')).toBe(30)
    expect(decimal(12)).toBe(12)
    expect(decimal('')).toBeNull()
    expect([flag('Sim'), flag('NÃO'), flag(true), flag(0), flag('talvez')]).toEqual([
      true,
      false,
      true,
      false,
      null,
    ])
    expect(email(' Davi Teste <Davi.Teste@Example.com> ')).toBe('davi.teste@example.com')
    expect(emails('a.teste@example.com; b.teste@example.com\nc.teste@example.com')).toEqual([
      'a.teste@example.com',
      'b.teste@example.com',
      'c.teste@example.com',
    ])
    expect(email('sem e-mail')).toBeNull()
  })

  it('reads the four statuses of the tool and refuses anything else', () => {
    expect(
      ['Pendente', 'Aguardando aprovação', 'Aprovada', 'APROVADO', 'Reprovado', 'Recusada', 'Cancelado'].map(
        requestStatus,
      ),
    ).toEqual(['pending', 'pending', 'approved', 'approved', 'declined', 'declined', 'cancelled'])
    expect(requestStatus('Em espera')).toBeNull()
  })

  it('reads the period of a request as its first date or its first year', () => {
    expect(periodHint('10/02/2025 a 09/02/2026')).toEqual({ date: '2025-02-10' })
    expect(periodHint('2025/2026')).toEqual({ year: 2025 })
    expect(periodHint(45698)).toEqual({ date: '2025-02-10' })
    expect(periodHint('atual')).toBeNull()
  })
})

describe('sheet layout', () => {
  it('finds each table by tab name first and by its columns when the name is unknown', () => {
    const tabs = sampleTabs().map((tab) =>
      tab.name === 'Colaboradores' ? { ...tab, name: 'Base 2026' } : tab,
    )
    tabs.push({
      name: 'Cópia de Solicitações',
      rows: tabs.find((tab) => tab.name === 'Solicitações')?.rows ?? [],
    })
    const assigned = assignTabs(tabs)
    expect(assigned.people?.name).toBe('Base 2026')
    expect(assigned.requests?.name).toBe('Solicitações')
    expect(assigned.accrualPeriods?.name).toBe('Períodos aquisitivos')
    expect(assigned.holidays?.name).toBe('Feriados')
    expect(assigned.settings?.name).toBe('Configurações')

    const renamed = sampleTabs().map((tab) => (tab.name === 'Solicitações' ? { ...tab, name: 'Aba 3' } : tab))
    expect(assignTabs(renamed).requests?.name).toBe('Aba 3')
  })

  it('maps headers exactly first, then by their longest known start', () => {
    const { columns, unknown } = mapColumns(requestsSpec, [
      'Início das férias (data)',
      'Início',
      'E-MAIL',
      'Status',
      'Data de envio ao contador',
      'Qualquer',
    ])
    expect(columns).toEqual({ startDate: 1, email: 2, status: 3, sentToAccountantAt: 4 })
    expect(unknown).toEqual(['Início das férias (data)', 'Qualquer'])
  })

  it('reads settings laid out as columns as well as label and value rows', () => {
    const tabs = sampleTabs().map((tab) =>
      tab.name === 'Configurações'
        ? {
            ...tab,
            rows: [
              ['Admins da folha', 'Aprovador padrão', 'Antecedência mínima'],
              ['folha.teste@example.com', 'ana.teste@example.com', 45],
              ['gente.teste@example.com', null, null],
            ],
          }
        : tab,
    )
    expect(parseVacationSheet(tabs, zone).settings).toEqual({
      payrollAdminEmails: ['folha.teste@example.com', 'gente.teste@example.com'],
      defaultApproverEmail: 'ana.teste@example.com',
      minimumNoticeDays: 45,
    })
  })

  it('reads holidays from a tab without a header', () => {
    const tabs = [{ name: 'Feriados', rows: [['24/12/2026', 'Véspera de Natal'], [46387]] }]
    expect(parseVacationSheet(tabs, zone).holidays).toEqual([
      { date: '2026-12-24', name: 'Véspera de Natal' },
      { date: '2026-12-31', name: null },
    ])
  })
  it('reads the layout of the current vacation tool, with the leader e-mail, the vacation dates and the ignored holidays', () => {
    const tabs = [
      {
        name: 'Colaboradores',
        rows: [
          [
            'E-mail',
            'Nome',
            'Empresa',
            'Tipo de contrato',
            'Time',
            'Cargo',
            'Admissão',
            'Código folha',
            'Líder',
            'E-mail do líder',
            'Ativo',
          ],
          [
            'ana.teste@example.com',
            'Ana Teste',
            'Empresa A',
            'CLT',
            'Produto',
            'Designer',
            '01/03/2024',
            '123',
            'Bia Teste',
            'bia.teste@example.com',
            'SIM',
          ],
        ],
      },
      {
        name: 'Periodos',
        rows: [
          [
            'ID',
            'E-mail',
            'Nome',
            'Empresa',
            'Início aquisitivo',
            'Fim aquisitivo',
            'Dias de direito',
            'Dias gozados (folha)',
            'Limite concessivo',
            'Origem',
            'Data base',
          ],
          [
            'P1',
            'ana.teste@example.com',
            'Ana Teste',
            'Empresa A',
            '01/03/2024',
            '28/02/2025',
            30,
            0,
            '28/01/2026',
            'Folha',
            '01/12/2026',
          ],
        ],
      },
      {
        name: 'Solicitacoes',
        rows: [
          [
            'ID',
            'Criado em',
            'E-mail',
            'Nome',
            'Empresa',
            'Tipo de contrato',
            'Período ID',
            'Início aquisitivo',
            'Fim aquisitivo',
            'Início gozo',
            'Fim gozo',
            'Dias gozo',
            'Dias abono',
            'Pagamento',
            'Observação',
            'Status',
            'E-mail do líder',
            'Aprovado por',
            'Decidido em',
            'Comentário gestor',
            'Enviado contador',
            'Enviado em',
          ],
          [
            'S1',
            '01/12/2026 10:00',
            'ana.teste@example.com',
            'Ana Teste',
            'Empresa A',
            'CLT',
            'P1',
            '01/03/2024',
            '28/02/2025',
            '05/01/2027',
            '14/01/2027',
            10,
            5,
            '02/01/2027',
            'Viagem',
            'Aprovada',
            'bia.teste@example.com',
            'bia.teste@example.com',
            '02/12/2026 09:00',
            'Boa viagem',
            'NÃO',
            null,
          ],
        ],
      },
      {
        name: 'Feriados',
        rows: [
          ['Data', 'Descrição', 'Considerar'],
          ['25/12/2026', 'Natal', 'SIM'],
          ['20/11/2026', 'Feriado que não vale', 'NÃO'],
        ],
      },
      {
        name: 'Config',
        rows: [
          ['Chave', 'Valor', 'Descrição'],
          ['ADMINS_DP', 'folha.teste@example.com', 'Quem administra'],
          ['APROVADOR_PADRAO', 'gente.teste@example.com', 'Quem aprova sem líder'],
          ['ANTECEDENCIA_MIN_DIAS', 30, 'Dias de antecedência'],
        ],
      },
    ]
    const parsed = parseVacationSheet(tabs, zone)
    expect(parsed.layout.people.missingColumns).toEqual([])
    expect(parsed.people[0]?.leaderEmail).toBe('bia.teste@example.com')
    expect(parsed.requests[0]).toMatchObject({
      startDate: '2027-01-05',
      endDate: '2027-01-14',
      days: 10,
      soldDays: 5,
      period: { date: '2024-03-01' },
      leaderComment: 'Boa viagem',
    })
    expect(parsed.holidays).toEqual([{ date: '2026-12-25', name: 'Natal' }])
    expect(parsed.rejected.holidays).toEqual({ not_considered: 1 })
    expect(parsed.settings).toEqual({
      payrollAdminEmails: ['folha.teste@example.com'],
      defaultApproverEmail: 'gente.teste@example.com',
      minimumNoticeDays: 30,
    })
  })
})
