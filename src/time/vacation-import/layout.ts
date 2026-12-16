import type { Cell, RawTab } from './source.js'
import { normalize, text } from './values.js'

export type TableName = 'people' | 'accrualPeriods' | 'requests' | 'holidays' | 'settings'

export type ColumnSpec = { aliases: readonly string[]; required?: boolean }

export type TableSpec<F extends string> = {
  tabAliases: readonly string[]
  columns: Record<F, ColumnSpec>
}

const emailAliases = [
  'email',
  'e mail',
  'email corporativo',
  'e mail corporativo',
  'email do colaborador',
  'e mail do colaborador',
  'email colaborador',
  'e mail colaborador',
  'work email',
]

export const peopleSpec = {
  tabAliases: ['pessoas', 'colaboradores', 'funcionarios', 'base', 'cadastro', 'people'],
  columns: {
    email: { aliases: emailAliases, required: true },
    employer: { aliases: ['empresa', 'empregador', 'razao social', 'employer'] },
    contractType: { aliases: ['tipo de contrato', 'contrato', 'vinculo', 'regime', 'contract type'] },
    team: { aliases: ['time', 'equipe', 'area', 'departamento', 'team'] },
    position: { aliases: ['cargo', 'funcao', 'position'] },
    startDate: { aliases: ['data de admissao', 'admissao', 'data admissao', 'start date'] },
    payrollCode: {
      aliases: [
        'matricula',
        'codigo folha',
        'codigo na folha',
        'cod folha',
        'codigo da folha',
        'payroll code',
      ],
    },
    leaderEmail: {
      aliases: ['email do lider', 'e mail do lider', 'email do gestor', 'e mail do gestor', 'leader email'],
    },
    active: { aliases: ['ativo', 'ativa', 'status', 'situacao', 'active'] },
  },
} as const satisfies TableSpec<string>

export const accrualPeriodsSpec = {
  tabAliases: [
    'periodos',
    'periodos aquisitivos',
    'periodo aquisitivo',
    'aquisitivos',
    'saldos',
    'accrual periods',
  ],
  columns: {
    email: { aliases: emailAliases, required: true },
    startDate: {
      aliases: [
        'inicio',
        'inicio do periodo',
        'data de inicio',
        'inicio periodo aquisitivo',
        'inicio aquisitivo',
        'start',
      ],
      required: true,
    },
    endDate: {
      aliases: ['fim', 'fim do periodo', 'data de fim', 'fim periodo aquisitivo', 'fim aquisitivo', 'end'],
      required: true,
    },
    entitledDays: {
      aliases: ['dias de direito', 'direito', 'dias direito', 'days of right'],
      required: true,
    },
    payrollTakenDays: {
      aliases: [
        'dias gozados',
        'gozados',
        'dias gozados folha',
        'dias gozados na folha',
        'dias gozados pela folha',
        'days taken',
      ],
    },
    concessionDeadline: {
      aliases: [
        'limite de concessao',
        'limite concessao',
        'data limite',
        'prazo de concessao',
        'limite',
        'concession limit',
      ],
    },
    origin: { aliases: ['origem', 'fonte', 'origin'] },
    baseDate: { aliases: ['data base', 'data de referencia', 'base date'] },
  },
} as const satisfies TableSpec<string>

export const requestsSpec = {
  tabAliases: [
    'solicitacoes',
    'pedidos',
    'ferias',
    'solicitacoes de ferias',
    'pedidos de ferias',
    'requests',
  ],
  columns: {
    id: { aliases: ['id', 'id da solicitacao', 'protocolo', 'codigo'] },
    createdAt: {
      aliases: [
        'data de criacao',
        'criado em',
        'data da solicitacao',
        'data do pedido',
        'solicitado em',
        'carimbo de data hora',
        'timestamp',
        'created at',
      ],
    },
    email: { aliases: [...emailAliases, 'colaborador', 'solicitante', 'pessoa'], required: true },
    period: {
      aliases: [
        'periodo',
        'periodo aquisitivo',
        'inicio aquisitivo',
        'inicio do periodo aquisitivo',
        'period',
      ],
    },
    startDate: {
      aliases: [
        'inicio',
        'data de inicio',
        'data inicio',
        'inicio das ferias',
        'inicio gozo',
        'inicio do gozo',
        'start date',
      ],
      required: true,
    },
    endDate: {
      aliases: [
        'fim',
        'data de fim',
        'data fim',
        'termino',
        'data de termino',
        'fim das ferias',
        'fim gozo',
        'fim do gozo',
        'end date',
      ],
      required: true,
    },
    days: {
      aliases: [
        'dias',
        'qtd dias',
        'quantidade de dias',
        'dias de ferias',
        'dias gozo',
        'dias de gozo',
        'days',
      ],
    },
    soldDays: {
      aliases: [
        'dias vendidos',
        'abono',
        'abono pecuniario',
        'dias de abono',
        'dias abono',
        'venda',
        'days sold',
      ],
    },
    paymentDate: { aliases: ['data de pagamento', 'pagamento', 'data pagamento', 'payment date'] },
    note: { aliases: ['observacao', 'observacoes', 'obs', 'comentario', 'nota', 'note'] },
    status: { aliases: ['status', 'situacao'], required: true },
    leaderEmail: {
      aliases: ['email do lider', 'e mail do lider', 'email do gestor', 'e mail do gestor', 'leader email'],
    },
    decidedBy: { aliases: ['decidido por', 'aprovado por', 'respondido por', 'avaliado por', 'decided by'] },
    decidedAt: {
      aliases: [
        'decidido em',
        'data da decisao',
        'aprovado em',
        'respondido em',
        'data de aprovacao',
        'decided at',
      ],
    },
    leaderComment: {
      aliases: [
        'comentario do lider',
        'comentario do gestor',
        'comentario lider',
        'comentario gestor',
        'resposta do lider',
        'justificativa',
        'leader comment',
      ],
    },
    sentToAccountant: {
      aliases: [
        'enviado ao contador',
        'enviado contador',
        'enviado a contabilidade',
        'enviado para contabilidade',
        'sent to accountant',
      ],
    },
    sentToAccountantAt: {
      aliases: [
        'enviado em',
        'data de envio',
        'data de envio ao contador',
        'enviado ao contador em',
        'sent at',
      ],
    },
  },
} as const satisfies TableSpec<string>

export const holidaysSpec = {
  tabAliases: ['feriados', 'datas bloqueadas', 'bloqueios', 'holidays'],
  columns: {
    date: { aliases: ['data', 'dia', 'data do feriado', 'date'], required: true },
    name: { aliases: ['nome', 'descricao', 'feriado', 'motivo', 'name'] },
    considered: { aliases: ['considerar', 'valido', 'vale', 'ativo', 'considered'] },
  },
} as const satisfies TableSpec<string>

export const settingsSpec = {
  tabAliases: ['configuracoes', 'configuracao', 'config', 'parametros', 'settings'],
  columns: {
    payrollAdmins: {
      aliases: [
        'admins da folha',
        'administradores da folha',
        'admin da folha',
        'admins folha',
        'admins dp',
        'administradores dp',
        'admins do dp',
        'responsaveis da folha',
        'folha',
        'dp',
        'payroll admins',
      ],
    },
    defaultApprover: { aliases: ['aprovador padrao', 'aprovador default', 'aprovador', 'default approver'] },
    minimumNotice: {
      aliases: [
        'antecedencia minima',
        'antecedencia',
        'antecedencia min dias',
        'dias de antecedencia',
        'aviso minimo',
        'prazo minimo',
        'minimum notice',
      ],
    },
  },
} as const satisfies TableSpec<string>

export const specs = {
  people: peopleSpec,
  accrualPeriods: accrualPeriodsSpec,
  requests: requestsSpec,
  holidays: holidaysSpec,
  settings: settingsSpec,
} as const

export type Columns<S extends TableSpec<string>> = Partial<Record<keyof S['columns'] & string, number>>

function matchAlias(header: string, aliases: readonly string[]): number {
  if (aliases.includes(header)) return Number.MAX_SAFE_INTEGER
  let best = 0
  for (const alias of aliases) if (header.startsWith(`${alias} `) && alias.length > best) best = alias.length
  return best
}

export function mapColumns<S extends TableSpec<string>>(
  spec: S,
  header: readonly Cell[],
): { columns: Columns<S>; unknown: string[] } {
  const columns: Partial<Record<string, number>> = {}
  const unknown: string[] = []
  const headers = header.map((cell) => normalize(text(cell) ?? ''))
  const taken = new Set<number>()
  for (const exact of [true, false]) {
    headers.forEach((name, index) => {
      if (!name || taken.has(index)) return
      let best: { field: string; score: number } | undefined
      for (const [field, column] of Object.entries(spec.columns)) {
        if (columns[field] !== undefined) continue
        const score = matchAlias(name, column.aliases)
        if (score === 0 || (exact && score !== Number.MAX_SAFE_INTEGER)) continue
        if (!best || score > best.score) best = { field, score }
      }
      if (best) {
        columns[best.field] = index
        taken.add(index)
      }
    })
  }
  headers.forEach((name, index) => {
    const label = text(header[index] ?? null)
    if (name && label && !taken.has(index)) unknown.push(label)
  })
  return { columns: columns as Columns<S>, unknown }
}

const headerScanRows = 10

export function findHeader<S extends TableSpec<string>>(
  spec: S,
  rows: readonly (readonly Cell[])[],
  minimum: number,
): { index: number; columns: Columns<S>; unknown: string[]; score: number } | undefined {
  let best: { index: number; columns: Columns<S>; unknown: string[]; score: number } | undefined
  rows.slice(0, headerScanRows).forEach((row, index) => {
    const mapped = mapColumns(spec, row)
    const score = Object.keys(mapped.columns).length
    if (score >= minimum && (!best || score > best.score)) best = { index, ...mapped, score }
  })
  return best
}

export function missingColumns<S extends TableSpec<string>>(spec: S, columns: Columns<S>): string[] {
  return Object.entries(spec.columns)
    .filter(
      ([field, column]) =>
        (column as ColumnSpec).required && columns[field as keyof Columns<S>] === undefined,
    )
    .map(([field]) => field)
}

const contentMinimum = 3

export function assignTabs(tabs: readonly RawTab[]): Partial<Record<TableName, RawTab>> {
  const assigned: Partial<Record<TableName, RawTab>> = {}
  const used = new Set<RawTab>()
  const tables = Object.keys(specs) as TableName[]
  for (const table of tables) {
    let best: { tab: RawTab; score: number } | undefined
    for (const tab of tabs) {
      if (used.has(tab)) continue
      const score = matchAlias(normalize(tab.name), specs[table].tabAliases)
      if (score > 0 && (!best || score > best.score)) best = { tab, score }
    }
    if (best) {
      assigned[table] = best.tab
      used.add(best.tab)
    }
  }
  const candidates: { table: TableName; tab: RawTab; score: number }[] = []
  for (const table of ['people', 'accrualPeriods', 'requests'] as const) {
    if (assigned[table]) continue
    for (const tab of tabs) {
      if (used.has(tab)) continue
      const score = findHeader(specs[table], tab.rows, contentMinimum)?.score ?? 0
      if (score >= contentMinimum) candidates.push({ table, tab, score })
    }
  }
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (assigned[candidate.table] || used.has(candidate.tab)) continue
    assigned[candidate.table] = candidate.tab
    used.add(candidate.tab)
  }
  return assigned
}
