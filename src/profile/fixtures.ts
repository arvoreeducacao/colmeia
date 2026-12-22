import type { Tier, TimelineEvent, TimelineEventType } from '../core/types.js'
import { exampleOrg, examplePeopleIds } from '../org/fixtures.js'
import type { SalaryReason } from './pay.js'
import type { FieldValue, ProfileData } from './source.js'

type EventRow = [
  person: string,
  type: TimelineEventType,
  date: string,
  source: string,
  tier: Tier,
  summary: string,
]

const eventRows: EventRow[] = [
  ['marta', 'hired', '2024-01-10', 'recruiting', 'general', 'Contratação aceita para Head de Gente'],
  ['marta', 'admission_completed', '2024-02-01', 'admission', 'general', 'Admissão concluída'],
  ['marta', 'track_completed', '2024-03-15', 'learning', 'general', 'Concluiu a trilha de boas-vindas'],
  ['marta', 'salary_changed', '2025-03-01', 'core', 'pay', 'Reajuste anual aplicado'],
  [
    'marta',
    'one_on_one_held',
    '2026-12-10',
    'conversations',
    'development',
    '1:1 com a Teresa, com resultado e combinado',
  ],
  ['lara', 'hired', '2024-01-20', 'recruiting', 'general', 'Contratação aceita para Engenheira de Software'],
  ['lara', 'admission_completed', '2024-02-01', 'admission', 'general', 'Admissão concluída'],
  ['lara', 'access_granted', '2024-02-01', 'access', 'general', 'Acesso ao repositório de código liberado'],
  [
    'lara',
    'position_changed',
    '2025-08-01',
    'core',
    'general',
    'Cargo: Engenheira de Software Júnior para Engenheira de Software',
  ],
  ['lara', 'salary_changed', '2025-08-01', 'core', 'pay', 'Salário ajustado com a promoção'],
  ['lara', 'time_off_approved', '2026-09-14', 'time', 'general', 'Folga de 1 dia aprovada'],
  [
    'lara',
    'feedback_given',
    '2026-11-28',
    'conversations',
    'development',
    'Feedback do Igor sobre revisão de código, com exemplo e próximo passo',
  ],
  [
    'lara',
    'one_on_one_held',
    '2026-12-08',
    'conversations',
    'development',
    '1:1 com o Igor, com resultado e combinado',
  ],
  ['hugo', 'hired', '2024-01-12', 'recruiting', 'general', 'Contratação aceita para Especialista Pedagógico'],
  ['hugo', 'admission_completed', '2024-02-01', 'admission', 'general', 'Admissão concluída'],
  ['hugo', 'time_off_approved', '2026-07-01', 'time', 'general', 'Férias de 15 dias aprovadas'],
  [
    'hugo',
    'feedback_given',
    '2026-10-05',
    'conversations',
    'development',
    'Feedback da Cecília sobre o plano de aulas, com exemplo',
  ],
  ['hugo', 'leave_started', '2026-11-20', 'time', 'health', 'Afastamento iniciado'],
  ['diego', 'hired', '2024-01-15', 'recruiting', 'general', 'Contratação aceita para SDR'],
  ['diego', 'admission_completed', '2024-02-01', 'admission', 'general', 'Admissão concluída'],
  [
    'diego',
    'development_alert',
    '2026-12-12',
    'conversations',
    'development',
    'Mais de 15 dias sem conversa com a liderança',
  ],
  ['elisa', 'hired', '2026-11-30', 'recruiting', 'general', 'Contratação aceita para Analista de Dados'],
  ['fabio', 'offboarded', '2026-11-30', 'core', 'general', 'Desligamento concluído'],
  ['joana', 'hired', '2023-05-02', 'recruiting', 'general', 'Contratação aceita para Assistente de DP'],
  ['joana', 'admission_completed', '2023-05-15', 'admission', 'general', 'Admissão concluída'],
  [
    'joana',
    'position_changed',
    '2025-03-01',
    'core',
    'general',
    'Cargo: Assistente de DP para Analista de DP',
  ],
  ['joana', 'salary_changed', '2025-03-01', 'core', 'pay', 'Salário ajustado com a promoção'],
  ['joana', 'review_signed', '2025-12-12', 'reviews', 'development', 'Avaliação do ciclo 2025 assinada'],
  ['joana', 'time_off_approved', '2026-07-06', 'time', 'general', 'Férias de 15 dias aprovadas'],
  [
    'joana',
    'one_on_one_held',
    '2026-12-09',
    'conversations',
    'development',
    '1:1 com a Marta, com resultado e combinado',
  ],
  ['lara', 'review_signed', '2026-06-30', 'reviews', 'development', 'Avaliação de meio de ano assinada'],
]

const eventId = (n: number) => `00000000-0000-4000-8000-dddd${String(n).padStart(8, '0')}`

export const exampleEvents: TimelineEvent[] = eventRows.map(
  ([person, type, date, source, tier, summary], index) => ({
    id: eventId(index + 1),
    personId: examplePeopleIds[person] as string,
    type,
    occurredAt: `${date}T12:00:00.000Z`,
    source,
    tier,
    summary,
    ref: null,
  }),
)

const recordId = (key: string) => `00000000-0000-4000-8000-eeee0000${key}`
const salary = (key: string, effectiveDate: string, amount: string, reason: SalaryReason) => ({
  id: recordId(key),
  effectiveDate,
  amount,
  reason,
})

const fieldRows: [person: string, field: string, value: string][] = [
  ['marta', 'phone', '(11) 90000-0101'],
  ['marta', 'birth_date', '1986-04-12'],
  ['marta', 'address', 'Rua das Abelhas, 100, São Paulo'],
  ['marta', 'emergency_contact', 'Rosa, mãe, (11) 90000-0102'],
  ['marta', 'salary', '18000.00'],
  [
    'marta',
    'salary_history',
    JSON.stringify([
      salary('0001', '2024-02-01', '16500.00', 'hired'),
      salary('0002', '2025-03-01', '18000.00', 'adjustment'),
    ]),
  ],
  [
    'marta',
    'education',
    JSON.stringify([
      {
        id: recordId('0101'),
        level: 'undergraduate',
        course: 'Psicologia',
        institution: 'Universidade do Vale',
        status: 'completed',
        endYear: 2008,
      },
    ]),
  ],
  [
    'marta',
    'self_declaration',
    JSON.stringify({ raceColor: 'brown', genderIdentity: null, disability: 'prefer_not_to_say' }),
  ],
  ['lara', 'phone', '(11) 90000-0201'],
  ['lara', 'birth_date', '1997-09-03'],
  ['lara', 'address', 'Rua do Favo, 25, Campinas'],
  ['lara', 'salary', '11500.00'],
  [
    'lara',
    'salary_history',
    JSON.stringify([
      salary('0011', '2024-02-01', '9000.00', 'hired'),
      salary('0012', '2025-03-01', '9500.00', 'adjustment'),
      salary('0013', '2025-08-01', '11500.00', 'promotion'),
    ]),
  ],
  [
    'lara',
    'education',
    JSON.stringify([
      {
        id: recordId('0111'),
        level: 'undergraduate',
        course: 'Ciência da Computação',
        institution: 'Universidade do Vale',
        status: 'completed',
        endYear: 2019,
      },
      {
        id: recordId('0112'),
        level: 'specialization',
        course: 'Engenharia de Dados',
        institution: 'Instituto Serra Azul',
        status: 'in_progress',
        endYear: null,
      },
    ]),
  ],
  ['hugo', 'phone', '(11) 90000-0301'],
  ['hugo', 'birth_date', '1991-01-27'],
  ['hugo', 'emergency_contact', 'Paulo, irmão, (11) 90000-0302'],
  ['hugo', 'salary', '8200.00'],
  ['diego', 'phone', '(11) 90000-0401'],
]

export const exampleFieldValues: FieldValue[] = fieldRows.map(([person, field, value]) => ({
  personId: examplePeopleIds[person] as string,
  field,
  value,
}))

export const exampleProfileData: ProfileData = {
  ...exampleOrg,
  events: exampleEvents,
  fields: exampleFieldValues,
}
