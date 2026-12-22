import type { DecidedBy, ExitReason } from './api.js'

const names: Record<DecidedBy, string[]> = {
  person: [
    'Carga de trabalho',
    'Crescimento na carreira',
    'Estudos',
    'Motivos pessoais',
    'Outra oportunidade de trabalho',
  ],
  company: ['Desempenho', 'Fim do projeto ou do contrato', 'Reestruturação do time'],
}

export const exampleReasons = (): ExitReason[] => [
  ...(['person', 'company'] as const).flatMap((decidedBy) =>
    names[decidedBy].map((name) => ({ id: `${decidedBy}:${name}`, decidedBy, name, archived: false })),
  ),
  { id: 'person:old', decidedBy: 'person', name: 'Mudança de cidade', archived: true },
]
