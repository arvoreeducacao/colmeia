import type { HistoryFile, HistoryJob, HistoryJobDetail, HistoryPeople, ResultFilter } from './api.js'

const job = (
  id: number,
  name: string,
  area: string,
  startedAt: string,
  closedAt: string | null,
  applications: number,
  hired: number,
  topReason: string | null,
): HistoryJob => ({
  id,
  name,
  area,
  type: 'vacancy_type_effective',
  status: closedAt ? 'closed' : 'published',
  startedAt: `${startedAt}-10T12:00:00.000Z`,
  closedAt: closedAt ? `${closedAt}-10T12:00:00.000Z` : null,
  applications,
  hired,
  topReason,
})

export const exampleJobs: HistoryJob[] = [
  job(1, 'Analista de Implantação Pleno', 'Implementação', '2026-03', '2026-05', 312, 2, 'fulfilled_vacancy'),
  job(2, 'SDR Júnior', 'Vendas', '2026-02', '2026-04', 1204, 3, 'lack_of_professional_experience'),
  job(
    3,
    'Consultoria Pedagógica',
    'Pedagógico',
    '2025-11',
    '2026-02',
    486,
    1,
    'candidate_outside_required_location',
  ),
  job(
    4,
    'Engenharia de Software Pleno',
    'Tecnologia',
    '2025-10',
    '2025-12',
    932,
    2,
    'test_result_below_cutoff',
  ),
  job(5, 'Banco de Talentos: Atendimento', 'Atendimento', '2023-08', null, 4018, 0, null),
  job(6, 'Estágio em Marketing', 'Marketing', '2025-04', '2025-05', 1377, 2, 'incompatible_curriculum'),
]

export const exampleJob: HistoryJobDetail = {
  ...(exampleJobs[0] as HistoryJob),
  text: {
    description: 'Nesta vaga, você acompanha cada escola nova do contrato ao primeiro livro lido.',
    responsibilities:
      '- Planejar a chegada de cada escola, com datas combinadas com a coordenação\n- Treinar professores no uso da plataforma\n- Acompanhar os primeiros 60 dias e agir quando o uso cai',
    prerequisites:
      '- Experiência com implantação de produto ou com formação de professores\n- Disponibilidade para viajar uma vez por mês',
    additionalInformation: 'Trabalho híbrido, dois dias por semana no escritório.',
  },
  reasons: [
    { reason: 'fulfilled_vacancy', count: 118 },
    { reason: 'incompatible_curriculum', count: 71 },
    { reason: 'lack_of_professional_experience', count: 34 },
    { reason: 'test_result_below_cutoff', count: 22 },
    { reason: 'elevated_wage_expectation', count: 9 },
  ],
  steps: [
    { step: 'Cadastro', count: 176 },
    { step: 'Triagem', count: 84 },
    { step: 'Prova prática', count: 38 },
    { step: 'Entrevista com a liderança', count: 12 },
    { step: 'Contratação', count: 2 },
  ],
}

const people: [string, string, string, string | null, boolean][] = [
  ['Marina Couto', 'Contratação', 'hired', null, true],
  ['Davi Fontenele', 'Contratação', 'hired', null, true],
  ['Renata Lacerda', 'Entrevista com a liderança', 'reproved', 'fulfilled_vacancy', true],
  ['Otávio Brandão', 'Entrevista com a liderança', 'reproved', 'elevated_wage_expectation', true],
  ['Joana Siqueira', 'Prova prática', 'reproved', 'test_result_below_cutoff', true],
  ['Ícaro Menezes', 'Prova prática', 'give_up', null, true],
  ['Teresa Vilhena', 'Triagem', 'reproved', 'incompatible_curriculum', false],
]

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function examplePeople(query: string, result: ResultFilter | null): HistoryPeople {
  const found = people.flatMap(([name, step, status, reason, hasResume], index) =>
    fold(name).includes(fold(query)) && (!result || status === result)
      ? [
          {
            applicationId: index + 1,
            name,
            email: `${fold(name).replace(' ', '.')}@example.com`,
            jobId: 1,
            jobName: 'Analista de Implantação Pleno',
            step,
            status,
            reason,
            appliedAt: '2026-03-12T12:00:00.000Z',
            hasResume,
          },
        ]
      : [],
  )
  return { total: found.length, page: 1, pageSize: 50, people: found }
}

export function exampleFile(applicationId: number): HistoryFile {
  const person = examplePeople('', null).people.find((item) => item.applicationId === applicationId)
  const applications = [
    {
      applicationId,
      jobId: 1,
      jobName: 'Analista de Implantação Pleno',
      step: person?.step ?? null,
      status: person?.status ?? null,
      reason: person?.reason ?? null,
      appliedAt: '2026-03-12T12:00:00.000Z',
      notes: null,
    },
    {
      applicationId: applicationId + 100,
      jobId: 3,
      jobName: 'Consultoria Pedagógica',
      step: 'Entrevista com a liderança',
      status: 'reproved',
      reason: 'other_reason',
      appliedAt: '2025-11-20T12:00:00.000Z',
      notes: 'A vaga foi pausada antes da última conversa.',
    },
  ]
  if (!person?.hasResume)
    return {
      name: person?.name ?? null,
      email: person?.email ?? null,
      resume: null,
      missing: 'outside_window',
      applications,
    }
  return {
    name: person.name,
    email: person.email,
    missing: null,
    applications,
    resume: {
      linkedinUrl: 'https://www.linkedin.com/in/example',
      experience: [
        {
          role: 'Analista de Sucesso do Cliente',
          company: 'Editora Horizonte',
          activities:
            'Cuidou da chegada de 40 escolas à plataforma de leitura, do treinamento de professores ao acompanhamento do uso.',
          start: '2023-02',
          end: null,
        },
        {
          role: 'Docência em Língua Portuguesa',
          company: 'Colégio Monte Claro',
          activities: 'Aulas para o 6º e o 7º ano e coordenação do projeto de leitura da escola.',
          start: '2019-01',
          end: '2022-12',
        },
      ],
      education: [
        {
          course: 'Letras',
          institution: 'Universidade Estadual do Vale',
          level: 'graduation',
          status: 'complete',
          startYear: 2014,
          endYear: 2018,
        },
      ],
      languages: [{ language: 'english', level: 'intermediate' }],
    },
  }
}
