import { fixtureSession } from '../../../session/fixture-session.js'
import { formatRelativeTime } from '../format.js'
import { buildExampleChallenges, buildExampleCodingAttempts, exampleCodingIds } from './example-coding.js'
import { buildExampleLiveSessions, type ExampleLiveSession, exampleLiveIds } from './example-live.js'
import { buildExampleScenarios, buildExampleTrialCalls } from './example-sales-call.js'
import type {
  Application,
  AssessmentRow,
  Challenge,
  CodingAttempt,
  GuidanceEntry,
  MessageApproval,
  OpeningDetail,
  OpeningRow,
  OpeningSetup,
  PersonRef,
  Prospect,
  RejectionsReview,
  Scenario,
  TimelineItem,
  TrialCalls,
  WaitingFeedbackItem,
  WritingAssessment,
} from './schemas.js'

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

export const emptyMoment: Omit<TimelineItem, 'id' | 'kind' | 'at'> = {
  stage: null,
  passed: null,
  score: null,
  met: null,
  total: null,
  count: null,
  channel: null,
  durationSeconds: null,
  people: [],
  target: null,
}

export const exampleInterviewId = '00000000-0000-4000-8000-000000000801'

export const examplePeople = {
  recruiter: { id: uuid(0x101), name: 'Joana Ribeiro' },
  partner: { id: uuid(0x106), name: 'Lucas Prado' },
  salesLead: { id: uuid(0x102), name: 'Pedro Almeida' },
  engineeringLead: { id: uuid(0x103), name: 'Renato Costa' },
  designLead: { id: uuid(0x104), name: 'Beatriz Lopes' },
  supportLead: { id: uuid(0x105), name: 'Clara Souza' },
} satisfies Record<string, PersonRef>

export const exampleLeaders = [
  { ...examplePeople.designLead, teams: ['Design'] },
  { ...examplePeople.supportLead, teams: ['Suporte'] },
  { ...examplePeople.salesLead, teams: ['Novos Negócios'] },
  { ...examplePeople.engineeringLead, teams: ['Engenharia'] },
]

export const exampleStandardApproval: MessageApproval = {
  outreach: true,
  conversation: true,
  feedback: true,
}

export const exampleIds = {
  sdrOpening: uuid(0x201),
  engineeringOpening: uuid(0x202),
  designOpening: uuid(0x203),
  supportOpening: uuid(0x204),
  draftOpening: uuid(0x205),
  marinaApplication: uuid(0x301),
  igorApplication: uuid(0x302),
  liviaApplication: uuid(0x303),
  caioApplication: uuid(0x304),
  helenaApplication: uuid(0x305),
  brunoApplication: uuid(0x306),
  tomasApplication: uuid(0x307),
  ritaApplication: uuid(0x308),
}

function exampleOrigin(): string {
  return typeof window === 'undefined' ? 'https://colmeia.example' : window.location.origin
}

export const exampleAdmission = {
  applicationId: exampleIds.liviaApplication,
  requestId: '00000000-0000-4000-8000-000000000998',
  steps: [
    { key: 'record', name: 'Cadastro da pessoa', status: 'done' },
    { key: 'documents', name: 'Documentos', status: 'waiting' },
    { key: 'contract', name: 'Contrato assinado', status: 'pending' },
    { key: 'accounts', name: 'Pedido das contas ao TI', status: 'pending' },
    { key: 'equipment', name: 'Envio do equipamento', status: 'skipped' },
    { key: 'health_plan', name: 'Inclusão no plano de saúde', status: 'skipped' },
    { key: 'signature', name: 'Assinatura de e-mail', status: 'skipped' },
  ],
}

const minutesAgo = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()
const dayOffset = (now: Date, days: number) => {
  const date = new Date(now.getTime() + days * 86_400_000)
  return date.toISOString().slice(0, 10)
}

export type ExampleData = {
  rows: OpeningRow[]
  draftRows: OpeningRow[]
  closedCount: number
  metrics: { averageDaysToOffer: number; applicationsThisMonth: number; onTime: number }
  openings: OpeningDetail[]
  setups: OpeningSetup[]
  applications: Application[]
  assessments: AssessmentRow[]
  guidance: { company: GuidanceEntry; openings: Record<string, GuidanceEntry> }
  rejections: Record<string, RejectionsReview>
  waitingFeedback: Record<string, WaitingFeedbackItem[]>
  scenarios: Scenario[]
  writingAssessments: WritingAssessment[]
  trialCalls: Record<string, TrialCalls>
  challenges: Challenge[]
  codingAttempts: Record<string, CodingAttempt[]>
  liveSessions: ExampleLiveSession[]
}

export function buildExampleData(now: Date): ExampleData {
  const { recruiter, partner, salesLead, engineeringLead, designLead, supportLead } = examplePeople
  const sdrStages = [
    { stageId: 'screening', name: 'Triagem', count: 412 },
    { stageId: 'ai-test', name: 'Prova de IA', count: 58 },
    { stageId: 'whatsapp', name: 'WhatsApp', count: 21 },
    { stageId: 'ai-call', name: 'Ligação da IA', count: 12 },
    { stageId: 'group', name: 'Dinâmica', count: 6 },
    { stageId: 'leader', name: 'Conversa com líder', count: 3 },
  ]

  const rows: OpeningRow[] = [
    {
      id: exampleIds.sdrOpening,
      title: 'SDR Júnior',
      team: 'Novos Negócios',
      headcount: 1,
      badge: 'ligação com IA',
      manager: salesLead,
      peoplePartner: recruiter,
      sourcing: 'inbound',
      funnel: sdrStages,
      goal: { target: 3, reached: 3, stageName: 'Conversa com líder' },
      dueDate: dayOffset(now, 3),
      now: { kind: 'waiting_on_you', summary: '3 decisões esperam seu ok' },
    },
    {
      id: exampleIds.engineeringOpening,
      title: 'Engenheira de Software Pleno',
      team: 'Engenharia',
      headcount: 1,
      badge: 'desafio de código',
      manager: engineeringLead,
      peoplePartner: recruiter,
      sourcing: 'inbound',
      funnel: [
        { stageId: 'screening', name: 'Triagem', count: 96 },
        { stageId: 'code', name: 'Desafio de código', count: 24 },
        { stageId: 'tech', name: 'Entrevista técnica', count: 11 },
        { stageId: 'leader', name: 'Conversa com líder', count: 1 },
      ],
      goal: { target: 2, reached: 1, stageName: 'Conversa com líder' },
      dueDate: dayOffset(now, 10),
      now: { kind: 'agent', summary: 'Lívia está no desafio de código, 38 de 90 min' },
    },
    {
      id: exampleIds.designOpening,
      title: 'Product Designer',
      team: 'Design de Produto',
      headcount: 1,
      badge: 'busca ativa',
      manager: designLead,
      peoplePartner: partner,
      sourcing: 'outbound',
      funnel: [
        { stageId: 'outreach', name: 'Abordagem', count: 31 },
        { stageId: 'portfolio', name: 'Portfólio', count: 9 },
        { stageId: 'case', name: 'Case', count: 4 },
        { stageId: 'leader', name: 'Conversa com líder', count: 0 },
      ],
      goal: { target: 2, reached: 0, stageName: 'Conversa com líder' },
      dueDate: dayOffset(now, -4),
      now: { kind: 'waiting_on_you', summary: 'decidir faixa ou senioridade' },
    },
    {
      id: exampleIds.supportOpening,
      title: 'Atendimento N1',
      team: 'Atendimento',
      headcount: 3,
      badge: 'volume',
      manager: supportLead,
      peoplePartner: partner,
      sourcing: 'inbound',
      funnel: [
        { stageId: 'screening', name: 'Triagem', count: 642 },
        { stageId: 'ai-test', name: 'Prova de IA', count: 88 },
        { stageId: 'whatsapp', name: 'WhatsApp', count: 40 },
        { stageId: 'group', name: 'Dinâmica', count: 8 },
      ],
      goal: { target: 8, reached: 8, stageName: 'Dinâmica' },
      dueDate: dayOffset(now, 1),
      now: { kind: 'agent', summary: 'mandando devolutiva a 174 pessoas' },
    },
  ]

  const draftRows: OpeningRow[] = [
    {
      id: exampleIds.draftOpening,
      title: 'Analista de Dados',
      team: 'Tecnologia',
      headcount: 1,
      badge: null,
      manager: engineeringLead,
      peoplePartner: null,
      sourcing: 'inbound',
      funnel: [{ stageId: 'screening', name: 'Triagem', count: 0 }],
      goal: { target: 2, reached: 0, stageName: 'Conversa com líder' },
      dueDate: null,
      now: null,
    },
  ]

  const sdrOpening: OpeningDetail = {
    id: exampleIds.sdrOpening,
    title: 'SDR Júnior',
    team: 'Novos Negócios',
    status: 'open',
    manager: salesLead,
    openedBy: { id: fixtureSession.person.id, name: fixtureSession.person.name },
    pay: { currency: 'BRL', min: 2000, max: null, commission: true },
    openedAt: minutesAgo(now, 6 * 24 * 60),
    publicSlug: 'sdr-junior',
    goal: {
      target: 3,
      reached: 2,
      stageName: 'Conversa com líder',
      dueDate: dayOffset(now, 3),
      owner: salesLead,
      candidates: [
        { applicationId: exampleIds.marinaApplication, name: 'Marina Duarte' },
        { applicationId: exampleIds.igorApplication, name: 'Igor Ramos' },
      ],
    },
    stages: [
      {
        id: 'screening',
        name: 'Inscrição',
        count: 412,
        actor: { type: 'agent', action: 'screen' },
        now: { highlight: '18 hoje', detail: 'LinkedIn, Indeed, banco', active: 18 },
        passRule: 'dentro do perfil',
      },
      {
        id: 'ai-test',
        name: 'Prova de IA',
        count: 58,
        actor: { type: 'agent', action: 'grade' },
        now: { highlight: 'corrigindo 9', detail: null, active: 9 },
        passRule: 'nota 7 ou mais',
      },
      {
        id: 'whatsapp',
        name: 'WhatsApp',
        count: 21,
        actor: { type: 'agent', action: 'message' },
        now: { highlight: '4 conversas agora', detail: '3 sem resposta', active: 4 },
        passRule: 'faixa e horário batem',
      },
      {
        id: 'ai-call',
        name: 'Ligação da IA',
        count: 12,
        actor: { type: 'agent', action: 'call' },
        now: { highlight: '2 marcadas', detail: 'para hoje', active: 2 },
        passRule: 'nota 7 ou mais',
      },
      {
        id: 'group',
        name: 'Gente',
        count: 6,
        actor: { type: 'person', person: recruiter },
        now: { highlight: null, detail: 'dinâmica qui, 16h30', active: 0 },
        passRule: 'Joana aprova',
      },
      {
        id: 'leader',
        name: 'Líder',
        count: 3,
        actor: { type: 'person', person: salesLead },
        now: { highlight: null, detail: '2 na agenda', active: 0 },
        passRule: 'Pedro decide',
      },
    ],
    exits: { total: 312, withFeedback: 309, feedbackWaiting: 3 },
    decisions: [
      {
        id: uuid(0x401),
        title: '3 devolutivas de reprovação esperam seu ok',
        detail: 'A IA escreveu cada uma com o motivo da saída. Leia e mande uma por vez.',
        people: [],
        preview: {
          to: 'Bruno Teixeira',
          body: 'Oi, Bruno. Agradecemos por você ter feito a prova de IA para SDR Júnior. Desta vez você não segue no processo: a nota ficou em 5,8, e a vaga pede 7. O que mais pesou foi a resposta da pergunta 2, que repetiu o texto da IA sem adaptar ao cliente. Se quiser tentar outra vaga com a gente, seu cadastro fica guardado.',
          more: 2,
          channel: 'email',
          kind: 'feedback',
        },
        options: [{ id: 'review', label: 'Ler as 3', primary: true }],
      },
      {
        id: uuid(0x402),
        title: 'Ana Moreira, do Atendimento N1, tem o perfil. Chamo?',
        detail: 'Aviso a líder dela antes.',
        people: [{ name: 'Ana Moreira' }],
        preview: null,
        options: [
          { id: 'invite', label: 'Chamar e avisar', primary: true },
          { id: 'skip', label: 'Não nesta vaga', primary: false },
        ],
      },
      {
        id: uuid(0x403),
        title: '4 dos 12 melhores pedem acima da faixa',
        detail: 'Pedem entre R$ 2.600 e R$ 2.900 de fixo.',
        people: [],
        preview: null,
        options: [
          { id: 'ask-lead', label: 'Perguntar ao Pedro', primary: false },
          { id: 'keep', label: 'Manter a faixa', primary: false },
        ],
      },
    ],
    activity: [
      {
        id: uuid(0x501),
        kind: 'call',
        summary: 'Ligou para Igor Ramos · 8,0',
        at: minutesAgo(now, 12),
        undoable: false,
        applicationId: null,
        clipped: false,
      },
      {
        id: uuid(0x502),
        kind: 'schedule',
        summary: 'Marcou Marina com o Pedro, qua 10h',
        at: minutesAgo(now, 40),
        undoable: false,
        applicationId: null,
        clipped: false,
      },
      {
        id: uuid(0x503),
        kind: 'filter',
        summary: 'Tirou 4 que moram fora do Rio',
        at: minutesAgo(now, 65),
        undoable: true,
        applicationId: null,
        clipped: false,
      },
      {
        id: uuid(0x504),
        kind: 'search',
        summary: 'Achou 9 SDRs no LinkedIn e convidou 6',
        at: minutesAgo(now, 26 * 60),
        undoable: false,
        applicationId: null,
        clipped: false,
      },
    ],
    requests: [
      {
        id: uuid(0x511),
        text: 'Tira quem mora fora do Rio',
        author: salesLead,
        at: minutesAgo(now, 70),
        status: 'answered',
        answer: 'Anotou para a triagem: a partir da próxima inscrição, quem mora fora do Rio não passa.',
        answeredAt: minutesAgo(now, 70),
      },
    ],
  }

  const sdrSetup: OpeningSetup = {
    openingId: exampleIds.sdrOpening,
    title: 'SDR Júnior',
    template: 'SDR',
    draftChanges: 2,
    feedbackChannel: 'email',
    listed: true,
    messageApproval: {
      now: { outreach: true, conversation: true, feedback: true },
      standard: exampleStandardApproval,
    },
    writingAssessmentId: null,
    questions: [
      { id: 'school-sales', text: 'Você já vendeu para escolas?', options: ['Sim', 'Não'], required: true },
      { id: 'start', text: 'Quando você poderia começar?', options: [], required: false },
    ],
    stages: [
      {
        id: 'screening',
        name: 'Triagem',
        detail: 'LinkedIn, Indeed, banco',
        actor: { type: 'agent', action: 'screen' },
        uses: [
          { kind: 'profile', label: 'Perfil da vaga' },
          { kind: 'note', label: 'tira quem mora fora do Rio' },
        ],
        passRule: { current: 'dentro do perfil', options: ['dentro do perfil', 'todas'] },
      },
      {
        id: 'ai-test',
        name: 'Prova de IA',
        detail: 'na inscrição',
        actor: { type: 'agent', action: 'grade' },
        uses: [
          { kind: 'assessment', label: 'Mensagem para escola que sumiu' },
          { kind: 'note', label: '20 min · 3 pedidos à IA' },
        ],
        passRule: {
          current: 'nota 7 ou mais',
          options: ['nota 6 ou mais', 'nota 7 ou mais', 'nota 8 ou mais'],
        },
      },
      {
        id: 'whatsapp',
        name: 'WhatsApp',
        detail: 'faixa, horário, interesse',
        actor: { type: 'agent', action: 'message' },
        uses: [
          { kind: 'chat', label: 'em nome da Joana' },
          { kind: 'note', label: 'seg a sex, 9h às 19h' },
        ],
        passRule: { current: 'faixa e horário batem', options: ['faixa e horário batem', 'só horário'] },
      },
      {
        id: 'ai-call',
        name: 'Ligação da IA',
        detail: '2 ligações curtas',
        actor: { type: 'agent', action: 'call' },
        uses: [
          { kind: 'call', label: 'Diretora que pede desconto' },
          { kind: 'call', label: 'Coordenadora sem tempo' },
        ],
        passRule: {
          current: 'nota 7 ou mais',
          options: ['nota 6 ou mais', 'nota 7 ou mais', 'nota 8 ou mais'],
        },
      },
      {
        id: 'group',
        name: 'Dinâmica',
        detail: 'em grupo, por vídeo',
        actor: { type: 'person', person: recruiter },
        uses: [{ kind: 'note', label: 'IA marca e manda o resumo antes' }],
        passRule: { current: 'Joana aprova', options: ['Joana aprova'] },
      },
      {
        id: 'leader',
        name: 'Conversa com líder',
        detail: '30 min',
        actor: { type: 'person', person: salesLead },
        uses: [{ kind: 'note', label: 'IA marca na agenda e escreve o resumo' }],
        passRule: { current: 'Pedro decide', options: ['Pedro decide'] },
      },
    ],
    approvals: [
      { id: 'reject', kind: 'reject_with_feedback', label: 'Reprovar com devolutiva' },
      { id: 'internal', kind: 'internal_candidate', label: 'Chamar gente da casa' },
      { id: 'pay', kind: 'pay_outside_range', label: 'Falar de valor fora da faixa' },
      { id: 'offer', kind: 'offer', label: 'Proposta' },
    ],
    profile: {
      skills: [
        'Ligação fria',
        'CRM no dia a dia',
        'Escreve bem no WhatsApp, com mensagem curta e clara para diretores de escola',
        'Meta semanal',
      ],
      pay: { currency: 'BRL', min: 2000, max: null, commission: true },
      workplace: { mode: 'hybrid', city: 'Rio de Janeiro', days: 'ter a qui' },
    },
    test: {
      done: 25,
      total: 40,
      results: [{ label: 'Passariam da ligação', before: '12', after: '10' }],
      flipped: 3,
    },
    changes: [
      { label: 'Ligação 2 · coordenadora sem tempo', before: null, after: 'nova' },
      { label: 'Ligação · nota mínima', before: '6', after: '7' },
    ],
  }

  const marina: Application = {
    id: exampleIds.marinaApplication,
    opening: { id: exampleIds.sdrOpening, title: 'SDR Júnior' },
    candidate: { name: 'Marina Duarte', headline: 'SDR numa escola de idiomas, 2 anos', city: 'Niterói' },
    form: {
      linkedinUrl: 'https://www.linkedin.com/in/marina-duarte-exemplo',
      resumeUrl: '/api/recruiting/applications/example/resume',
      heardFrom: 'referral',
      referredBy: 'Joana Ribeiro',
      answers: [
        { question: 'Você já vendeu para escolas?', answer: 'Sim' },
        { question: 'Quando você poderia começar?', answer: 'Em janeiro, depois do aviso prévio.' },
      ],
    },
    steps: [
      {
        stageId: 'screening',
        name: 'Triagem',
        status: 'done',
        result: 'Indeed',
        detail: formatRelativeTime(minutesAgo(now, 13 * 24 * 60), now),
      },
      { stageId: 'ai-test', name: 'Prova de IA', status: 'done', result: '9,1', detail: '14 min' },
      { stageId: 'whatsapp', name: 'WhatsApp', status: 'done', result: 'faixa ok', detail: null },
      { stageId: 'ai-call', name: 'Ligação da IA', status: 'done', result: '8,6', detail: '2 ligações' },
      { stageId: 'group', name: 'Dinâmica', status: 'done', result: 'Joana aprovou', detail: null },
      {
        stageId: 'leader',
        name: 'Conversa com líder',
        status: 'current',
        result: 'Pedro',
        detail: 'qua 10h',
      },
    ],
    brief: {
      context: 'Para a conversa de quarta com o Pedro',
      headline: 'Boa de telefone e contorna preço sem desconto. Falta ver se pergunta quem decide.',
      interview: {
        stage: 'Conversa com Gente',
        summary: 'Confirmou a rotina de 60 ligações e virou um "vou pensar" com uma opção menor.',
      },
      facts: [
        { label: 'Meta no emprego atual', value: '9 de 12 meses' },
        { label: 'Pede', value: 'R$ 2.000 + comissão no 1º mês' },
        { label: 'Pode começar', value: '5/jan' },
      ],
      questions: [
        { text: 'Numa venda grande, como você descobre quem assina?', why: 'na ligação ela não perguntou' },
        { text: 'Conta um "vou pensar" que você virou.', why: 'contornou bem com a diretora fictícia' },
        { text: 'Como foi bater 60 ligações por dia?', why: 'rotina do time' },
      ],
    },
    evidence: {
      calls: [
        {
          id: uuid(0x601),
          scenario: 'Diretora que pede desconto',
          score: 8.6,
          durationSeconds: 400,
          recordingUrl: null,
          checks: [
            { text: 'Abriu com o motivo em 20 segundos', passed: true },
            { text: 'Contornou preço sem dar desconto', passed: true },
            { text: 'Marcou o próximo passo', passed: true },
            { text: 'Não perguntou quem decide', passed: false },
          ],
          criteria: [],
        },
        {
          id: uuid(0x602),
          scenario: 'Coordenadora sem tempo',
          score: 8.4,
          durationSeconds: 215,
          recordingUrl: null,
          checks: [],
          criteria: [
            { label: 'Foi direto ao ponto', score: 9 },
            { label: 'Marcou retorno', score: 8 },
          ],
        },
      ],
      assessment: {
        name: 'Mensagem para escola que sumiu',
        score: 9.1,
        durationMinutes: 14,
        answer:
          'Oi, Sônia! Sei que o orçamento de 2027 ainda está fechando. Separei duas coisas para te ajudar a decidir: o resultado de uma escola parecida com a de vocês e uma opção para começar só com o 5º ano. Posso te mandar em 3 minutos de áudio?',
        conversation: [
          {
            role: 'candidate',
            text: 'Escreve uma mensagem de WhatsApp para uma diretora que sumiu depois da proposta. Tom leve.',
          },
          { role: 'ai', text: 'Oi, Sônia! Tudo bem? Passando para saber se conseguiu avaliar a proposta.' },
          {
            role: 'candidate',
            text: 'Está genérica. Me dá 3 jeitos de oferecer algo que caiba no orçamento.',
          },
          {
            role: 'ai',
            text: '1. Começar com uma série só. 2. Mostrar resultado de escola parecida. 3. Áudio curto.',
          },
        ],
      },
      messages: [
        {
          id: uuid(0x701),
          channel: 'whatsapp',
          from: 'agent',
          onBehalfOf: 'Joana',
          text: 'Marina, você passou! Agora é uma conversa com o Pedro, que lidera o time. Quarta às 10h funciona?',
          at: minutesAgo(now, 17 * 60),
        },
        {
          id: uuid(0x702),
          channel: 'whatsapp',
          from: 'candidate',
          onBehalfOf: null,
          text: 'Funciona! Posso perguntar sobre a comissão?',
          at: minutesAgo(now, 16 * 60 + 40),
        },
        {
          id: uuid(0x703),
          channel: 'whatsapp',
          from: 'agent',
          onBehalfOf: 'Joana',
          text: 'Pode sim. Hoje ela vem a partir do segundo mês. Se viesse no primeiro, o fixo de R$ 2.000 funciona?',
          at: minutesAgo(now, 50),
        },
        {
          id: uuid(0x704),
          channel: 'whatsapp',
          from: 'candidate',
          onBehalfOf: null,
          text: 'Funciona sim, aí fecha a conta.',
          at: minutesAgo(now, 49),
        },
      ],
      groupSession: { by: recruiter, outcome: 'approved', notes: 'Puxou a conversa do grupo sem atropelar.' },
      interviews: [
        {
          id: exampleInterviewId,
          stage: 'Conversa com Gente',
          startsAt: minutesAgo(now, 3 * 24 * 60),
          interviewers: ['Joana'],
          recording: 'done',
          failure: null,
          durationSeconds: 2460,
          summary:
            'Confirmou a rotina de 60 ligações e contou como virou um "vou pensar" com prazo e opção menor. Ainda não mostrou como descobre quem assina numa venda grande.',
          signals: [
            {
              kind: 'strength',
              text: 'Explica a meta batida com números e o que fez nos meses ruins.',
              atSeconds: 312,
            },
            {
              kind: 'strength',
              text: 'Contorna preço oferecendo começar menor, sem desconto.',
              atSeconds: 1104,
            },
            {
              kind: 'to_check',
              text: 'Não perguntou quem decide quando a escola tem dono e diretora.',
              atSeconds: 1630,
            },
          ],
          criteria: [
            {
              criterion: 'Experiência com vendas por telefone',
              evidence: 'shown',
              note: 'Dois anos em loja, com meta mensal de ligações.',
              atSeconds: 245,
            },
            {
              criterion: 'Descobre quem decide a compra',
              evidence: 'unclear',
              note: 'Falou do caso da loja, mas não do caso com mais de um decisor.',
              atSeconds: 1630,
            },
          ],
          verdict: {
            suggestion: 'advance',
            reason: 'Mostrou vendas por telefone com meta batida; falta ver como acha quem decide.',
          },
          transcript: true,
          video: false,
        },
      ],
    },
    allowedActions: ['approve_for_offer', 'reject_with_feedback'],
    codingTrial: null,
    closure: null,
    waitingReply: {
      id: uuid(0x709),
      body: 'Combinado, Marina. O Pedro te espera na quarta, às 10h. O link da conversa chega no seu e-mail ainda hoje.',
      channel: 'whatsapp',
      windowClosed: false,
      at: minutesAgo(now, 48),
    },
    teamQuestions: [],
    timeline: [
      {
        ...emptyMoment,
        id: 'interview:example',
        kind: 'interview',
        at: minutesAgo(now, 3 * 24 * 60),
        stage: 'Conversa com Gente',
        met: 1,
        total: 2,
        durationSeconds: 2460,
        people: ['Joana'],
        target: { tab: 'interview', id: exampleInterviewId },
      },
      {
        ...emptyMoment,
        id: 'messages:example',
        kind: 'messages',
        at: minutesAgo(now, 5 * 24 * 60),
        count: 6,
        channel: 'whatsapp',
        target: { tab: 'messages', id: null },
      },
      {
        ...emptyMoment,
        id: 'trial:example',
        kind: 'trial',
        at: minutesAgo(now, 9 * 24 * 60),
        stage: 'Ligação com cliente',
        passed: true,
        score: 8.6,
        target: { tab: 'trial', id: uuid(0x601) },
      },
      {
        ...emptyMoment,
        id: 'assessment:example',
        kind: 'assessment',
        at: minutesAgo(now, 12 * 24 * 60),
        stage: 'Prova de IA',
        passed: true,
        score: 9.1,
        met: 3,
        total: 3,
        target: { tab: 'assessment', id: null },
      },
      {
        ...emptyMoment,
        id: 'screening:example',
        kind: 'screening',
        at: minutesAgo(now, 13 * 24 * 60),
        passed: true,
        target: { tab: 'screening', id: null },
      },
      {
        ...emptyMoment,
        id: 'applied:example',
        kind: 'applied',
        at: minutesAgo(now, 13 * 24 * 60 + 30),
        target: { tab: 'form', id: null },
      },
    ],
    stageDecision: {
      id: uuid(0x901),
      stage: 'Conversa com Gente',
      next: 'Conversa com líder',
      nextLeader: 'Pedro Almeida',
      suggestion: 'advance',
      reason: 'mostrou vendas por telefone com meta batida, e falta ver como acha quem decide a compra.',
      at: minutesAgo(now, 3 * 24 * 60 - 60),
    },
  }

  const igor: Application = {
    ...marina,
    id: exampleIds.igorApplication,
    candidate: { name: 'Igor Ramos', headline: 'Vendas por telefone, 1 ano', city: 'Rio de Janeiro' },
    form: { linkedinUrl: null, resumeUrl: null, heardFrom: null, referredBy: null, answers: [] },
    steps: marina.steps.map((step) =>
      step.stageId === 'leader' ? { ...step, result: 'Pedro', detail: 'qui 14h' } : step,
    ),
    brief: null,
    evidence: { calls: [], assessment: null, messages: [], groupSession: null },
    timeline: [],
    stageDecision: null,
    waitingReply: null,
  }

  const livia: Application = {
    id: exampleIds.liviaApplication,
    opening: { id: exampleIds.engineeringOpening, title: 'Engenheira de Software Pleno' },
    candidate: { name: 'Lívia Azevedo', headline: 'Desenvolvedora numa edtech, 3 anos', city: 'Recife' },
    form: { linkedinUrl: null, resumeUrl: null, heardFrom: null, referredBy: null, answers: [] },
    steps: [
      { stageId: 'screening', name: 'Triagem', status: 'done', result: 'LinkedIn', detail: null },
      { stageId: 'code', name: 'Desafio de código', status: 'done', result: '8,2', detail: '2 tentativas' },
      { stageId: 'tech', name: 'Entrevista técnica', status: 'current', result: null, detail: null },
      { stageId: 'leader', name: 'Conversa com líder', status: 'pending', result: null, detail: null },
    ],
    brief: null,
    evidence: {
      calls: [],
      coding: [
        {
          id: exampleCodingIds.stockTrial,
          name: 'Desafio de código',
          score: 8.2,
          durationSeconds: 42 * 60,
          checks: [
            { text: 'Devolução antes da compra', passed: true },
            { text: 'Reserva sem data', passed: false },
            { text: 'Arquivo de dados intacto', passed: true },
          ],
          criteria: [
            { label: 'Investigou a causa antes de corrigir', score: 9 },
            { label: 'Testes escondidos', score: 6.7 },
          ],
        },
      ],
      assessment: null,
      messages: [
        {
          id: uuid(0x711),
          channel: 'email',
          from: 'agent',
          onBehalfOf: examplePeople.recruiter.name,
          text: `Oi, Lívia! Que bom ter você com a gente. Para a sua admissão, mande estes documentos pelo link abaixo até sexta-feira:\n\n- RG ou CNH\n- CPF\n- Comprovante de endereço dos últimos 3 meses\n- Carteira de trabalho digital\n- Comprovante da conta bancária\n- Exame admissional (ASO)\n\n${exampleOrigin()}/public/admission/00000000-0000-4000-8000-000000000999.example-token\n\nO link é só seu: não compartilhe. Cada documento pode ser uma foto nítida ou um PDF.`,
          at: minutesAgo(now, 26 * 60),
        },
        {
          id: uuid(0x712),
          channel: 'email',
          from: 'candidate',
          onBehalfOf: null,
          text: 'Oi! Mandei o RG e o CPF. O comprovante de endereço pode ser a conta de luz no nome da minha mãe?',
          at: minutesAgo(now, 4 * 60),
        },
        {
          id: uuid(0x713),
          channel: 'email',
          from: 'agent',
          onBehalfOf: examplePeople.recruiter.name,
          text: 'Pode, sim. Junto com a conta, mande uma declaração simples dizendo que você mora no endereço.',
          at: minutesAgo(now, 3 * 60 + 58),
        },
        {
          id: uuid(0x714),
          channel: 'whatsapp',
          from: 'agent',
          onBehalfOf: examplePeople.recruiter.name,
          text: 'Ainda faltam a carteira de trabalho digital, o comprovante da conta e o exame admissional. É só mandar pelo mesmo link. Dúvidas sobre o exame vão para a Joana, do time de Gente: https://calendar.example.com/joana',
          at: minutesAgo(now, 3 * 60 + 57),
        },
      ],
      groupSession: null,
    },
    allowedActions: ['reject_with_feedback'],
    codingTrial: {
      id: exampleCodingIds.stockTrial,
      status: 'done',
      started: true,
      plan: {
        challengeIds: [exampleCodingIds.stockChallenge, exampleCodingIds.queueChallenge],
        minutes: 100,
        locale: 'pt',
        scheduledAt: null,
        format: 'home',
        model: null,
        budgetUsd: null,
      },
    },
    closure: null,
    waitingReply: null,
    teamQuestions: [],
  }

  const tomas: Application = {
    ...livia,
    id: exampleIds.tomasApplication,
    candidate: {
      name: 'Tomás Vieira',
      headline: 'Desenvolvedor numa loja on-line, 2 anos',
      city: 'Curitiba',
    },
    steps: [
      { stageId: 'screening', name: 'Triagem', status: 'done', result: 'Indicação', detail: null },
      {
        stageId: 'code',
        name: 'Desafio de código',
        status: 'current',
        result: null,
        detail: 'fazendo agora',
      },
      { stageId: 'tech', name: 'Entrevista técnica', status: 'pending', result: null, detail: null },
      { stageId: 'leader', name: 'Conversa com líder', status: 'pending', result: null, detail: null },
    ],
    evidence: {
      calls: [],
      coding: [
        {
          id: exampleLiveIds.tomasTrial,
          name: 'Desafio de código',
          score: null,
          durationSeconds: 0,
          checks: [],
          criteria: [],
        },
      ],
      assessment: null,
      messages: [],
      groupSession: null,
    },
    codingTrial: { id: exampleLiveIds.tomasTrial, status: 'invited', started: true, plan: null },
  }

  const rita: Application = {
    ...livia,
    id: exampleIds.ritaApplication,
    candidate: {
      name: 'Rita Moraes',
      headline: 'Desenvolvedora numa fintech, 4 anos',
      city: 'Belo Horizonte',
    },
    steps: [
      { stageId: 'screening', name: 'Triagem', status: 'done', result: 'LinkedIn', detail: null },
      {
        stageId: 'code',
        name: 'Desafio de código',
        status: 'current',
        result: null,
        detail: 'convite enviado',
      },
      { stageId: 'tech', name: 'Entrevista técnica', status: 'pending', result: null, detail: null },
      { stageId: 'leader', name: 'Conversa com líder', status: 'pending', result: null, detail: null },
    ],
    evidence: { calls: [], assessment: null, messages: [], groupSession: null },
    codingTrial: { id: exampleCodingIds.plannedTrial, status: 'invited', started: false, plan: null },
  }

  const liveSessions = buildExampleLiveSessions(now, recruiter)

  const assessments: AssessmentRow[] = [
    {
      id: uuid(0x801),
      name: 'Mensagem para escola que sumiu',
      kind: 'ai_writing',
      size: { unit: 'minutes', value: 20 },
      openings: ['SDR', 'Closer'],
      takenLast30Days: 58,
      averageScore: 7.1,
      aiCostCents: 4100,
      check: 'passed',
    },
    {
      id: uuid(0x802),
      name: 'Ligação para a diretora',
      kind: 'simulated_call',
      size: { unit: 'calls', value: 2 },
      openings: ['SDR'],
      takenLast30Days: 12,
      averageScore: 7.6,
      aiCostCents: 9600,
      check: null,
    },
    {
      id: uuid(0x803),
      name: 'Corrigir a IA do WhatsApp',
      kind: 'ai_instructions',
      size: { unit: 'tests', value: 3 },
      openings: ['SDR', 'Closer'],
      takenLast30Days: 9,
      averageScore: 6.4,
      aiCostCents: 2800,
      check: 'passed',
    },
    {
      id: uuid(0x804),
      name: 'Estoque de livros',
      kind: 'code',
      size: { unit: 'minutes', value: 60 },
      openings: ['Dev Pleno'],
      takenLast30Days: 4,
      averageScore: 6.8,
      aiCostCents: 5200,
      check: 'passed',
    },
    {
      id: uuid(0x805),
      name: 'Painel de leitura',
      kind: 'data',
      size: { unit: 'minutes', value: 45 },
      openings: ['Analista de Dados'],
      takenLast30Days: 0,
      averageScore: null,
      aiCostCents: null,
      check: 'reference_failed',
    },
  ]

  return {
    rows,
    draftRows,
    closedCount: 23,
    metrics: { averageDaysToOffer: 18, applicationsThisMonth: 1240, onTime: 3 },
    openings: [sdrOpening],
    setups: [sdrSetup],
    applications: [marina, igor, livia, tomas, rita],
    assessments,
    guidance: {
      company: {
        body: 'Leia a trajetória pelo que a pessoa fez, não pelo nome da faculdade ou da empresa. Experiência fora do mercado formal conta como experiência.',
        updatedBy: recruiter,
        updatedAt: minutesAgo(now, 60 * 24 * 12),
      },
      openings: {
        [exampleIds.sdrOpening]: {
          body: 'Atendimento em escola, loja ou telemarketing conta tanto quanto vendas para empresas.',
          updatedBy: recruiter,
          updatedAt: minutesAgo(now, 60 * 26),
        },
      },
    },
    rejections: {
      [exampleIds.sdrOpening]: {
        rejections: [
          {
            applicationId: exampleIds.caioApplication,
            candidate: { name: 'Caio Mendes' },
            stage: 'ai-test',
            reason: 'Nota 5,8 na prova, abaixo de 7. A mensagem não propõe um próximo passo.',
            score: 5.8,
            byAgent: true,
            by: null,
            rejectedAt: minutesAgo(now, 95),
            criteria: [
              {
                criterion: 'Retoma o contexto da escola',
                met: true,
                note: 'Cita a reunião de março e o nome da coordenação.',
              },
              { criterion: 'Propõe um próximo passo', met: false, note: 'Termina sem data nem pergunta.' },
              { criterion: 'Tom cordial e direto', met: true, note: 'Mensagem curta e educada.' },
            ],
            citesProtected: false,
          },
          {
            applicationId: exampleIds.helenaApplication,
            candidate: { name: 'Helena Prado' },
            stage: 'whatsapp',
            reason: 'Não pode trabalhar no horário da vaga.',
            score: 7.6,
            byAgent: false,
            by: recruiter,
            rejectedAt: minutesAgo(now, 60 * 26),
            criteria: [
              { criterion: 'Retoma o contexto da escola', met: true, note: 'Usa o histórico do CRM.' },
              { criterion: 'Propõe um próximo passo', met: true, note: 'Sugere uma conversa na quinta.' },
              { criterion: 'Tom cordial e direto', met: true, note: 'Claro e sem rodeios.' },
            ],
            citesProtected: false,
          },
          {
            applicationId: exampleIds.brunoApplication,
            candidate: { name: 'Bruno Teixeira' },
            stage: 'screening',
            reason: 'Mora longe do escritório e parece jovem demais para a vaga.',
            score: 6.2,
            byAgent: false,
            by: salesLead,
            rejectedAt: minutesAgo(now, 60 * 24 * 3),
            criteria: [],
            citesProtected: true,
          },
        ],
        byStage: [
          { stage: 'ai-test', byAgent: 1, byPerson: 0 },
          { stage: 'whatsapp', byAgent: 0, byPerson: 1 },
          { stage: 'screening', byAgent: 0, byPerson: 1 },
        ],
      },
    },
    waitingFeedback: {
      [exampleIds.sdrOpening]: [
        {
          id: exampleIds.caioApplication,
          candidateName: 'Caio Mendes',
          stage: 'Prova de IA',
          score: 5.8,
          reason: 'A mensagem não propõe um próximo passo.',
          byAgent: true,
          text: 'Oi, Caio! Obrigado pelo tempo que você deu ao nosso processo.\n\nDesta vez vamos seguir com outras pessoas. Na prova, sua mensagem foi gentil e clara, mas terminou sem dizer à escola qual era o próximo passo.\n\nUm jeito de melhorar isso é fechar com um convite simples, com dia e horário.\n\nSe outra vaga fizer sentido para você, vai ser bom te ver de novo por aqui.',
          rejectedAt: minutesAgo(now, 95),
          sendsAt: null,
          approved: false,
          failed: false,
        },
        {
          id: uuid(0x3f2),
          candidateName: 'Bruno Teixeira',
          stage: 'Triagem',
          score: 6.2,
          reason: 'O currículo não mostra experiência com vendas por telefone.',
          byAgent: true,
          text: 'Oi, Bruno! Obrigado por se candidatar.\n\nPara esta vaga procuramos quem já vendeu por telefone, e não encontramos essa experiência no seu currículo. Se você já fez isso, vale contar com um exemplo na próxima candidatura.\n\nDesejamos boa sorte na sua busca.',
          rejectedAt: minutesAgo(now, 60 * 5),
          sendsAt: null,
          approved: false,
          failed: false,
        },
        {
          id: uuid(0x3f3),
          candidateName: 'Rita Fontes',
          stage: 'WhatsApp',
          score: null,
          reason: 'O horário da vaga não encaixa na rotina da pessoa.',
          byAgent: false,
          text: 'Oi, Rita! Foi bom conversar com você.\n\nComo o horário da vaga não encaixa na sua rotina, vamos seguir com outras pessoas. Guardamos seu cadastro para uma vaga com outro horário.\n\nObrigado pela conversa.',
          rejectedAt: minutesAgo(now, 60 * 27),
          sendsAt: null,
          approved: false,
          failed: false,
        },
      ],
    },
    scenarios: buildExampleScenarios(),
    writingAssessments: [
      {
        id: uuid(0xa01),
        title: 'Responder um cliente irritado por e-mail',
        case: 'Uma diretora escreve pela terceira vez: os alunos não conseguem entrar no aplicativo desde segunda. Responda o e-mail dela: diga o que você vai fazer agora, o que precisa saber e quando volta a falar.',
        rubric: [
          'Reconhece o problema sem culpar a escola.',
          'Pede as informações que faltam para resolver.',
          'Dá um prazo concreto para o próximo contato.',
        ],
        timeLimitMinutes: 20,
        maxChars: 1500,
        status: 'active',
        check: 'passed',
        openings: [],
        updatedAt: now.toISOString(),
      },
      {
        id: uuid(0xa02),
        title: 'Explicar um número para a liderança',
        case: 'O número de leitores ativos caiu 12% em novembro. Escreva para a liderança o que você olharia primeiro e por quê.',
        rubric: ['Separa hipótese de fato.', 'Diz o primeiro dado que vai olhar e por quê.'],
        timeLimitMinutes: 30,
        maxChars: 2000,
        status: 'active',
        check: 'weak_passed',
        openings: [],
        updatedAt: now.toISOString(),
      },
    ],
    trialCalls: buildExampleTrialCalls(now),
    challenges: buildExampleChallenges(now),
    codingAttempts: {
      ...buildExampleCodingAttempts(now, examplePeople.recruiter),
      [exampleCodingIds.plannedTrial]: [],
      ...Object.fromEntries(
        liveSessions
          .filter((session) => !session.attempt.practice)
          .map((session) => [
            session.attempt.trialId,
            [
              {
                ...session.attempt,
                finishedAt: null,
                score: null,
                error: null,
                checks: null,
                evaluation: null,
                diff: null,
                aiCalls: session.aiCalls,
                remarks: session.remarks,
                hasRecording: false,
                agents: session.agents,
                saves: [],
                pastes: [],
                setup: session.setup,
                defense: null,
                traps: session.traps,
                reviews: [],
                reviewerScore: null,
                decision: null,
                decidedBy: null,
                decidedAt: null,
              },
            ],
          ]),
      ),
    },
    liveSessions,
  }
}

const exampleFinds = [
  {
    name: 'Larissa Nogueira',
    city: 'Campinas',
    headline: 'SDR em uma startup de software para escolas',
    where: 'palestra num encontro de vendas B2B',
    url: 'https://example.org/eventos/vendas-b2b',
    why: 'Faz prospecção para escolas há um ano e fala de cadência e de qualificação de lead.',
    opening:
      'Oi, Larissa. Vi sua fala sobre prospecção para escolas e achei que você pode gostar desta vaga: a Árvore procura uma pessoa SDR para conversar com redes de ensino. A rotina tem cadência, qualificação e muita conversa com coordenação pedagógica, que é parecido com o que você contou.',
  },
  {
    name: 'Diego Fontes',
    city: 'São Paulo',
    headline: 'Atendimento comercial em edtech',
    where: 'portfólio pessoal',
    url: 'https://example.org/diego-fontes',
    why: 'Vem do atendimento comercial de uma edtech e já usa CRM no dia a dia.',
    opening:
      'Oi, Diego. Passei pelo seu portfólio e vi que você trabalha com atendimento comercial em educação. A Árvore abriu uma vaga de SDR para falar com escolas e redes, e seu caminho no atendimento conta muito aqui.',
  },
  {
    name: 'Marina Prado',
    city: 'Belo Horizonte',
    headline: 'Pré-vendas em empresa de SaaS',
    where: 'artigo num blog de vendas',
    url: 'https://example.org/blog/pre-vendas',
    why: 'Escreveu sobre primeiro contato com cliente e tem dois anos de pré-vendas.',
    opening:
      'Oi, Marina. Li seu texto sobre o primeiro contato com o cliente e lembrei de uma vaga que temos: SDR na Árvore, falando com escolas de todo o país. Seus dois anos de pré-vendas encaixam bem no que a vaga pede.',
  },
  {
    name: 'Caio Bezerra',
    city: 'Recife',
    headline: 'Representante comercial de material didático',
    where: 'LinkedIn',
    url: 'https://www.linkedin.com/in/example-caio-bezerra',
    why: 'Vende material didático para escolas há três anos e fala com coordenação pedagógica.',
    opening:
      'A vaga é de SDR na Árvore: você abre a conversa com redes de ensino e leva a escola até a reunião com o time comercial. Sua rotina com coordenação pedagógica conta muito aqui, porque é com ela que a conversa começa.',
    note: 'Oi, Caio. Vi no seu perfil que você vende material didático para escolas há três anos. Tenho uma vaga que combina com isso e queria te contar.',
    email: false,
  },
] as const

export function exampleProspects(title: string): Prospect[] {
  return exampleFinds.map(
    (find, index): Prospect => ({
      id: uuid(0x900 + index),
      name: find.name,
      city: find.city,
      headline: find.headline,
      profileUrl: find.url,
      foundVia: 'web_search',
      foundWhere: find.where,
      why: find.why,
      hasEmail: !('email' in find),
      status: 'found',
      applicationId: null,
      contactedAt: null,
      repliedAt: null,
      channel: null,
      linkedIn: null,
      email: {
        subject: `Vaga de ${title.replace(/\s*\(.*\)$/, '')} na Árvore`,
        opening: find.opening,
        body: [
          find.opening,
          'Se fizer sentido, a inscrição leva uns 15 minutos: https://example.org/careers/sdr\nSe não for o momento, tudo bem, é só ignorar este e-mail.',
          'Joana',
          `Achei seu contato em ${find.where}. Para não receber mais mensagens nossas sobre vagas, abra o link no fim deste e-mail ou responda "sair".`,
        ].join('\n\n'),
        note: 'note' in find ? find.note : find.opening.slice(0, 280),
        manual: [
          ...('note' in find ? [find.note] : []),
          find.opening,
          'Se fizer sentido, a inscrição leva uns 15 minutos: https://example.org/careers/sdr',
          'Joana',
        ].join('\n\n'),
      },
    }),
  )
}
