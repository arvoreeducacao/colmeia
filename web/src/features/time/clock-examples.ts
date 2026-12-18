import type {
  CompanyMonth,
  Me,
  MirrorDay,
  PendingAdjustment,
  PersonMonth,
  SettingsView,
} from './clock-api.js'

const punchOf = (id: string, time: string, index: number, recordNumber: number | null = null) => ({
  id,
  time,
  kind: index % 2 === 0 ? ('in' as const) : ('out' as const),
  recordNumber,
  channel: recordNumber === null ? null : ('web' as const),
})

export const meExample: Me = {
  date: '2026-12-18',
  enabled: true,
  required: true,
  startsOn: '2026-12-01',
  overtime: 'payroll',
  employer: { name: 'Empresa Exemplo Ltda', taxId: '00.000.000/0001-00' },
  today: {
    status: 'working',
    workedMinutes: 221,
    expectedMinutes: 480,
    punches: [
      {
        ...punchOf('p-1', '09:02', 0, 184),
        receipt: {
          recordNumber: 184,
          date: '2026-12-18',
          time: '09:02',
          channel: 'web',
          code: '9F3A 1C2B 77D0 E415',
        },
      },
    ],
  },
  weekBalanceMinutes: 31,
  monthBalanceMinutes: -348,
  monthAbsences: 1,
  monthIncomplete: 1,
}

const fullDay = ['09:00', '12:00', '13:00', '18:02']

const dayOverrides: Record<string, { punches: string[]; extra?: Partial<MirrorDay> }> = {
  '2026-12-01': { punches: ['09:01', '12:02', '13:00', '18:05'] },
  '2026-12-02': { punches: ['08:57', '12:00', '13:01', '18:02'] },
  '2026-12-03': {
    punches: ['08:58', '12:00', '12:35', '18:00'],
    extra: { flags: ['short_break', 'overtime'], balanceMinutes: 27, workedMinutes: 507, breakMinutes: 35 },
  },
  '2026-12-04': { punches: [], extra: { flags: ['absent'], balanceMinutes: -480, workedMinutes: 0 } },
  '2026-12-07': { punches: ['09:03', '12:10', '13:10', '18:01'] },
  '2026-12-08': {
    punches: ['09:00', '12:00', '13:00'],
    extra: { flags: ['incomplete'], balanceMinutes: -300, workedMinutes: 180 },
  },
  '2026-12-09': {
    punches: ['09:05', '12:00', '13:00', '19:15'],
    extra: { flags: ['overtime'], balanceMinutes: 70, workedMinutes: 550 },
  },
  '2026-12-10': {
    punches: ['12:01', '13:02', '18:00'],
    extra: { flags: ['incomplete'], workedMinutes: 238, balanceMinutes: -242 },
  },
  '2026-12-11': { punches: [], extra: { dayOff: 'day_off', expectedMinutes: 0, workedMinutes: 0 } },
  '2026-12-16': {
    punches: ['09:02', '12:05', '13:02', '18:30'],
    extra: { flags: ['overtime'], balanceMinutes: 31, workedMinutes: 511 },
  },
  '2026-12-18': {
    punches: ['09:02'],
    extra: { today: true, workedMinutes: 221, balanceMinutes: 0, breakMinutes: null },
  },
}

function exampleDays(): MirrorDay[] {
  const days: MirrorDay[] = []
  for (let day = 1; day <= 31; day += 1) {
    const date = `2026-12-${String(day).padStart(2, '0')}`
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
    const rest = weekday === 0 || weekday === 6
    const future = date > '2026-12-18'
    const override = dayOverrides[date]
    const punches = rest || future ? [] : (override?.punches ?? fullDay)
    days.push({
      date,
      punches: punches.map((time, index) => punchOf(`${date}-${index}`, time, index)),
      workedMinutes: punches.length >= 4 ? 482 : 0,
      expectedMinutes: rest || day === 25 ? 0 : 480,
      balanceMinutes: 0,
      breakMinutes: punches.length >= 3 ? 60 : null,
      dayOff: rest ? 'rest' : day === 25 ? 'holiday' : null,
      flags: [],
      today: false,
      future,
      ...(rest || future ? {} : override?.extra),
    })
  }
  return days
}

export const personMonthExample: PersonMonth = {
  personId: 'person-1',
  month: '2026-12',
  required: true,
  contractType: 'CLT',
  days: exampleDays(),
  totals: {
    expectedMinutes: 6240,
    workedMinutes: 5892,
    overtimeMinutes: 128,
    shortMinutes: 300,
    absenceMinutes: 480,
    absences: 1,
    incompleteDays: 1,
    shortBreakDays: 1,
  },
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
  closing: null,
  canRequest: true,
  canDecide: false,
}

export const pendingExample: { items: PendingAdjustment[] } = {
  items: [
    {
      id: 'adj-1',
      personId: 'person-1',
      personName: 'Lúcia Ferraz',
      date: '2026-12-10',
      kind: 'missing_punch',
      time: '09:00',
      reason: 'Esqueci de bater ao chegar, o crachá ficou em casa.',
      status: 'pending',
      requestedAt: '2026-12-10T15:00:00.000Z',
      decidedBy: null,
      decidedAt: null,
      punchId: null,
      dayPunches: ['12:01', '13:02', '18:00'],
    },
    {
      id: 'adj-2',
      personId: 'person-4',
      personName: 'Otávio Reis',
      date: '2026-12-08',
      kind: 'missing_punch',
      time: '18:10',
      reason: 'Saí direto para a reunião com a rede e esqueci.',
      status: 'pending',
      requestedAt: '2026-12-09T12:00:00.000Z',
      decidedBy: null,
      decidedAt: null,
      punchId: null,
      dayPunches: ['09:00', '12:00', '13:00'],
    },
  ],
}

type RowInput = [
  name: string,
  worked: number,
  overtime: number,
  short: number,
  absences: number,
  pending: CompanyMonth['rows'][number]['pending'],
]

const rowInputs: RowInput[] = [
  ['Beatriz Nogueira', 6260, 20, 0, 0, null],
  ['Caio Prado', 6602, 362, 0, 0, null],
  ['Helena Duarte', 5280, 0, 65, 2, { kind: 'absence', date: '2026-12-04' }],
  ['Joana Martins', 6220, 0, 40, 0, null],
  ['Lúcia Ferraz', 5892, 101, 0, 1, { kind: 'adjustment_pending', date: '2026-12-10' }],
  ['Marina Souza', 5760, 0, 0, 1, { kind: 'absence', date: '2026-12-11' }],
  ['Otávio Reis', 6065, 0, 175, 0, { kind: 'adjustment_pending', date: '2026-12-08' }],
  ['Pedro Antunes', 4815, 15, 0, 0, { kind: 'time_off', date: '2026-12-22' }],
  ['Rafael Lima', 6510, 270, 0, 0, null],
  ['Tiago Moreira', 5970, 0, 270, 0, { kind: 'short_break', date: '2026-12-03' }],
]

export const companyExample: CompanyMonth = {
  month: '2026-12',
  enabled: true,
  startsOn: '2026-12-01',
  overtime: 'payroll',
  closing: null,
  canClose: true,
  totals: {
    people: rowInputs.length,
    absences: 4,
    overtimeMinutes: 768,
    shortMinutes: 550,
    incompleteDays: 1,
    shortBreakDays: 1,
    pendingAdjustments: 2,
  },
  rows: rowInputs.map(([name, worked, overtime, short, absences, pending], index) => ({
    personId: `person-${index + 1}`,
    name,
    teamId: null,
    expectedMinutes: name === 'Pedro Antunes' ? 4800 : 6240,
    workedMinutes: worked,
    overtimeMinutes: overtime,
    shortMinutes: short,
    absences,
    incompleteDays: name === 'Otávio Reis' ? 1 : 0,
    shortBreakDays: pending?.kind === 'short_break' ? 1 : 0,
    pendingAdjustments: pending?.kind === 'adjustment_pending' ? 1 : 0,
    pending,
  })),
}

export const settingsExample: SettingsView = {
  settings: {
    startsOn: '2027-01-04',
    contractTypes: ['CLT', 'Estágio'],
    withoutContract: false,
    weekdayMinutes: [0, 480, 480, 480, 480, 480, 0],
    toleranceMinutes: 10,
    minimumBreakMinutes: 60,
    overtime: 'payroll',
    employers: [{ name: 'Empresa Exemplo Ltda', taxId: '00.000.000/0001-00' }],
    softwareRegistration: null,
  },
  contractTypes: [
    { name: 'CLT', count: 31 },
    { name: 'PJ', count: 22 },
    { name: 'Estágio', count: 7 },
  ],
  withoutContractCount: 115,
  punchingCount: 38,
  exceptions: [
    { personId: 'person-2', name: 'Caio Prado', contractType: 'CLT', punches: false, weekdayMinutes: null },
    { personId: 'person-9', name: 'Joana Martins', contractType: null, punches: true, weekdayMinutes: null },
  ],
}
