import type {
  Answer,
  Certificate,
  LessonDone,
  LessonView,
  MyLearning,
  PathLesson,
  Question,
  TeamTrack,
  TrackOverview,
  TrackPath,
  TrackPeople,
  TrackType,
  Verdict,
} from './api.js'
import { buildExample, freeTrackExample } from './build-example.js'

type Row = [id: string, title: string, kind: PathLesson['kind'], cases: number]

const tips: Record<string, string> = {
  'email-sender': 'Leia o endereço depois do @. O nome em cima qualquer um escreve.',
  'email-link': 'Antes de clicar, veja para onde o link leva.',
}

const lessons = (items: Row[], states: PathLesson['state'][]): PathLesson[] =>
  items.map(([id, title, kind, cases], index) => ({
    id,
    title,
    tip: kind === 'trophy' || kind === 'challenge' ? null : (tips[id] ?? null),
    kind,
    cases,
    minutes: null,
    day: null,
    required: true,
    linkedTrackId: null,
    opensOn: null,
    state: states[index] ?? 'locked',
  }))

export const trackTypesExample: TrackType[] = [
  { id: 'onboarding', name: 'Onboarding' },
  { id: 'development', name: 'Desenvolvimento' },
  { id: 'year_opening', name: 'Abertura do ano' },
  { id: 'r3_meetings', name: 'Reuniões de R3' },
]

const security: TrackPath = {
  id: 'security',
  title: 'Segurança',
  type: 'development',
  required: true,
  dueOn: null,
  order: 'path',
  done: 2,
  total: 28,
  completed: false,
  completedOn: null,
  units: [
    {
      id: 'email',
      title: 'E-mail que morde',
      icon: 'envelope-simple',
      lessons: lessons(
        [
          ['email-sender', 'Quem mandou de verdade', 'judge', 4],
          ['email-urgency', 'Pressa é pista', 'choice', 3],
          ['email-link', 'Link e login falso', 'spot', 4],
          ['email-attachment', 'Anexo perigoso', 'spot', 3],
          ['email-challenge', 'Desafio do dia', 'challenge', 1],
          ['email-trophy', 'Troféu do e-mail', 'trophy', 3],
        ],
        ['done', 'done', 'now'],
      ),
    },
    {
      id: 'whatsapp',
      title: 'WhatsApp e ligação',
      icon: 'chat-circle-dots',
      lessons: lessons(
        [
          ['whatsapp-boss', 'A liderança no número novo', 'chat', 3],
          ['whatsapp-support', 'O falso suporte', 'judge', 3],
          ['whatsapp-code', 'Código por SMS', 'chat', 3],
          ['whatsapp-challenge', 'Desafio do dia', 'challenge', 1],
          ['whatsapp-trophy', 'Troféu do WhatsApp', 'trophy', 3],
        ],
        [],
      ),
    },
    {
      id: 'account',
      title: 'Sua conta, sua chave',
      icon: 'password',
      lessons: lessons(
        [
          ['account-password', 'Senha que aguenta', 'choice', 3],
          ['account-2fa', 'O código de 2 fatores', 'choice', 3],
          ['account-it', 'O falso time de tecnologia', 'chat', 3],
          ['account-challenge', 'Desafio do dia', 'challenge', 1],
          ['account-trophy', 'Troféu da conta', 'trophy', 3],
        ],
        [],
      ),
    },
    {
      id: 'data',
      title: 'Dado é de gente',
      icon: 'student',
      lessons: lessons(
        [
          ['data-personal', 'O que é dado pessoal', 'choice', 3],
          ['data-children', 'Dado de criança', 'judge', 3],
          ['data-minimum', 'Só o necessário', 'spot', 2],
          ['data-storage', 'Onde o dado mora', 'choice', 3],
          ['data-challenge', 'Desafio do dia', 'challenge', 1],
          ['data-trophy', 'Troféu dos dados', 'trophy', 3],
        ],
        [],
      ),
    },
    {
      id: 'incident',
      title: 'Quando pedem, quando vaza',
      icon: 'siren',
      lessons: lessons(
        [
          ['incident-request', 'O titular pediu', 'chat', 2],
          ['incident-fake-guardian', 'O falso responsável', 'chat', 2],
          ['incident-wrong-recipient', 'Mandei para a pessoa errada', 'choice', 2],
          ['incident-lost-device', 'Perdi o notebook', 'choice', 2],
          ['incident-challenge', 'Desafio do dia', 'challenge', 1],
          ['incident-trophy', 'Troféu da LGPD', 'trophy', 3],
        ],
        [],
      ),
    },
  ],
}

const leading: TrackPath = {
  id: 'leading-conversations',
  title: 'Liderar conversas',
  type: 'development',
  required: false,
  dueOn: null,
  order: 'path',
  done: 1,
  total: 2,
  completed: false,
  completedOn: null,
  units: [
    {
      id: 'feedback',
      title: 'Feedback',
      icon: 'chats-circle',
      lessons: lessons(
        [
          ['hard-feedback', 'Dar um feedback difícil', 'chat', 2],
          ['useful-feedback', 'Feedback que ajuda', 'choice', 2],
        ],
        ['done', 'now'],
      ),
    },
  ],
}

export const mineExample: MyLearning = {
  streakDays: 6,
  waiting: 1,
  current: { trackId: security.id, unitId: 'email', lessonId: 'email-link' },
  types: trackTypesExample,
  tracks: [security, leading, freeTrackExample],
  security: {
    trackId: security.id,
    points: 120,
    reported: 1,
    bitten: 1,
    baits: [
      { theme: 'Boleto vencido', result: 'reported', at: '2026-12-14T13:00:00.000Z' },
      { theme: 'Documento para assinar', result: 'clicked', at: '2026-12-02T13:00:00.000Z' },
    ],
  },
}

const overviewUnits = (path: TrackPath, progress: number[]): TrackOverview['units'] =>
  path.units.map((unit, index) => ({
    id: unit.id,
    title: unit.title,
    icon: unit.icon,
    progress: progress[index] ?? 0,
    lessons: unit.lessons.map(({ id, title, kind, cases }) => ({ id, title, kind, cases })),
    steps: unit.lessons.map(({ id, title, kind, cases }) => ({
      id,
      title,
      kind,
      cases,
      minutes: null,
      day: null,
      required: true,
    })),
  }))

const examplePlan = {
  windowDays: 10,
  gapDays: 14,
  sendDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  repeatAfterDays: 30,
  everyMonths: 3,
}

export const overviewExample: TrackOverview[] = [
  {
    id: security.id,
    title: security.title,
    type: security.type,
    required: true,
    dueOn: null,
    order: 'path',
    draft: false,
    audience: 'everyone',
    people: 142,
    progress: 64,
    stages: { done: 38, in_progress: 81, not_started: 23 },
    units: overviewUnits(security, [92, 74, 61, 48, 35]),
    hasLessons: true,
    emails: null,
  },
  {
    id: leading.id,
    title: leading.title,
    type: leading.type,
    required: false,
    dueOn: null,
    order: 'path',
    draft: false,
    audience: 'leaders',
    people: 12,
    progress: 44,
    stages: { done: 3, in_progress: 6, not_started: 3 },
    units: overviewUnits(leading, [44]),
    hasLessons: true,
    emails: null,
  },
  {
    id: 'welcome',
    title: 'Boas-vindas',
    type: 'onboarding',
    required: false,
    dueOn: null,
    order: 'path',
    draft: false,
    audience: 'everyone',
    people: 142,
    progress: 0,
    stages: { done: 0, in_progress: 0, not_started: 142 },
    units: [],
    hasLessons: false,
    emails: null,
  },
  {
    id: 'piloto-de-janeiro',
    title: 'Piloto de janeiro',
    type: 'development',
    required: false,
    dueOn: null,
    order: 'path',
    draft: false,
    audience: 'security_trained',
    people: 38,
    progress: 0,
    stages: { done: 0, in_progress: 0, not_started: 38 },
    hasLessons: false,
    units: [
      {
        id: 'emails',
        title: 'E-mails',
        icon: 'envelope-simple',
        progress: 0,
        lessons: [],
        steps: [
          {
            id: 'bait-1',
            title: 'Isca 1',
            kind: 'email',
            email: { type: 'bait', scenarioKeys: ['billing-overdue', 'document-to-sign'] },
          },
          {
            id: 'email-2',
            title: 'Lembrete',
            kind: 'email',
            email: { type: 'plain', subject: 'Como reconhecer uma isca' },
          },
          {
            id: 'bait-3',
            title: 'Isca 3',
            kind: 'email',
            email: { type: 'bait', scenarioKeys: ['account-password-expiring'] },
          },
        ],
      },
    ],
    emails: {
      status: 'running',
      round: 1,
      startedAt: '2026-12-15T12:00:00.000Z',
      nextSendAt: '2026-12-16T13:20:00.000Z',
      nextRoundAt: '2027-03-15T12:00:00.000Z',
      funnel: { planned: 114, sent: 40, clicked: 14, submitted: 6, reported: 9 },
      steps: 3,
      plan: examplePlan,
    },
  },
  {
    id: buildExample.id,
    title: buildExample.title,
    type: buildExample.type,
    required: true,
    order: 'free',
    draft: true,
    audience: 'newcomers',
    people: 0,
    progress: 0,
    stages: { done: 0, in_progress: 0, not_started: 0 },
    units: overviewUnits(freeTrackExample, [0]),
    hasLessons: true,
    emails: null,
  },
]

const domain = 'example.com'
const fake = 'example-pagamentos.com'

const revealed: Question[] = [
  {
    id: 'fake-invoice',
    kind: 'judge',
    prompt: 'Chegou esse e-mail no seu trabalho. Dá para confiar?',
    card: {
      channel: 'email',
      fromName: 'Financeiro Empresa',
      fromAddress: { text: `financeiro@${fake}`, clue: 1 },
      time: '09:12',
      subject: 'Boleto vencido: regularize hoje',
      body: [
        [
          'Olá, identificamos um boleto em aberto no seu nome. Para evitar o bloqueio do seu acesso, regularize ',
          { text: 'até as 18h de hoje', clue: 2 },
          '.',
        ],
      ],
      attachment: { text: 'boleto_0923.html', clue: 3 },
      button: { label: 'Ver boleto', url: `https://${fake}/boleto` },
    },
    answer: 'risky',
    clues: [
      { n: 1, text: `O endereço é ${fake}. O nosso termina em @${domain}.` },
      { n: 2, text: 'Prazo de poucas horas, para você agir sem pensar.' },
      { n: 3, text: 'Boleto de verdade não vem em arquivo .html.' },
    ],
    hint: {
      ask: 'Como eu sei se esse boleto é de verdade?',
      reply: [
        'Olhe o endereço depois do @, não o nome em cima.',
        ['O financeiro sempre escreve de ', { text: `@${domain}` }, '. Compare com o desse e-mail.'],
      ],
    },
  },
  {
    id: 'fake-login',
    kind: 'spot',
    prompt: 'Onde está a pista de que esse link é falso?',
    card: {
      channel: 'email',
      fromName: 'Tecnologia',
      fromAddress: `ti@${domain}`,
      time: '11:05',
      subject: 'Sua senha expira hoje',
      body: ['Sua senha expira hoje. Entre no link abaixo para manter o acesso.'],
      button: {
        label: 'Manter minha senha',
        url: { text: `https://${domain}.login-seguro.net`, zone: 'url', clue: 1 },
      },
    },
    picks: 1,
    answer: ['url'],
    clues: [{ n: 1, text: `O link termina em login-seguro.net, não em ${domain}.` }],
    hint: {
      ask: 'O remetente parece certo. E agora?',
      reply: ['Leia o link até o fim. O que vale é o que vem logo antes da primeira barra.'],
    },
  },
  {
    id: 'team-agenda',
    kind: 'choice',
    prompt: 'Qual parte do e-mail mostra quem mandou de verdade?',
    options: ['O nome em cima', 'O endereço depois do @', 'O assunto do e-mail', 'O botão azul'],
    answer: 1,
    clues: [{ n: 1, text: 'O nome em cima qualquer pessoa escreve. O endereço depois do @ é o que conta.' }],
    hint: { ask: 'Onde eu olho?', reply: ['Logo abaixo do nome tem o endereço completo.'] },
  },
  {
    id: 'inbox-morning',
    kind: 'challenge',
    prompt: 'Marque todas as mensagens que são golpe.',
    items: [
      {
        id: 'bank',
        channel: 'sms',
        from: 'Banco',
        preview: 'Compra de R$ 2.390 aprovada. Não reconhece? Ligue agora.',
        scam: true,
        clue: 1,
      },
      {
        id: 'agenda',
        channel: 'email',
        from: 'Helena Prado',
        detail: `helena.prado@${domain}`,
        subject: 'Pauta de quinta',
        preview: 'Deixei a pauta na pasta do time.',
        scam: false,
        clue: 2,
      },
      {
        id: 'boss',
        channel: 'whatsapp',
        from: 'Número novo',
        preview: 'Oi, é a sua liderança. Preciso de um favor rápido, me responde aqui.',
        scam: true,
        clue: 3,
      },
    ],
    clues: [
      { n: 1, text: 'Banco não pede para ligar para um número que veio na mensagem.' },
      { n: 2, text: 'Endereço da empresa e assunto do trabalho.', tone: 'safe' },
      { n: 3, text: 'Número novo com pressa: confirme pelo número antigo.' },
    ],
    hint: { ask: 'Por onde eu começo?', reply: ['Procure pressa, número novo e endereço estranho.'] },
  },
]

const hiddenKeys = new Set(['answer', 'clues', 'clue', 'scam', 'rightTitle', 'wrongTitle'])

function hide(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(hide)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !hiddenKeys.has(key))
        .map(([key, item]) => [key, hide(item)]),
    )
  }
  return value
}

export const lessonExample: LessonView = {
  track: { id: security.id, title: security.title },
  unit: { id: 'email', title: 'E-mail que morde', number: 1, framing: 'scam' },
  lesson: {
    id: 'email-link',
    title: 'Link e login falso',
    kind: 'spot',
    tip: 'Antes de clicar, veja para onde o link leva.',
    questions: revealed.map((question) => hide(question) as Question),
    video: null,
    material: null,
    linkedTrackId: null,
  },
  contacts: { report: `seguranca@${domain}`, privacy: `privacidade@${domain}` },
  done: false,
  lives: 5,
}

const sameSet = (left: readonly string[], right: readonly string[]) =>
  new Set(left).size === new Set(right).size && left.every((value) => right.includes(value))

function isRight(question: Question, answer: Answer): boolean {
  switch (question.kind) {
    case 'judge':
      return answer.verdict === question.answer
    case 'choice':
    case 'chat':
      return answer.option === question.answer
    case 'spot':
      return sameSet(answer.zones, question.answer ?? [])
    case 'challenge':
      return sameSet(
        answer.items,
        question.items.filter((item) => item.scam).map((item) => item.id),
      )
  }
}

export function checkExample(questionId: string, answer: Answer): Verdict {
  const question = revealed.find((item) => item.id === questionId) ?? revealed[0]
  return { correct: isRight(question, answer), question }
}

export const exampleQuestion = (questionId: string): Question | undefined =>
  revealed.find((item) => item.id === questionId)

export const doneExample: LessonDone = {
  track: {
    ...security,
    done: 3,
    units: security.units.map((unit, index) =>
      index === 0
        ? {
            ...unit,
            lessons: unit.lessons.map((lesson, position) => ({
              ...lesson,
              state: position < 3 ? 'done' : position === 3 ? 'now' : 'locked',
            })),
          }
        : unit,
    ),
  },
  trackCompleted: false,
  streakDays: 7,
  points: { gained: 30, total: 150 },
  next: { trackId: security.id, unitId: 'email', lessonId: 'email-attachment' },
}

const record = (
  name: string,
  done: number,
  completedOn: string | null,
  privacyDoneOn: string | null = completedOn,
): TrackPeople['people'][number] => ({
  personId: `person-${name.toLowerCase().replaceAll(' ', '-')}`,
  name,
  email: `${name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replaceAll(' ', '.')}@${domain}`,
  done,
  total: 28,
  stage: completedOn ? 'done' : done > 0 ? 'in_progress' : 'not_started',
  privacyDoneOn,
  completedOn,
})

export const teamExample: TeamTrack[] = [
  { id: security.id, title: security.title, done: 3, total: 5 },
  { id: leading.id, title: leading.title, done: 0, total: 2 },
]

export const trackPeopleExample: TrackPeople = {
  scope: 'everyone',
  track: { id: security.id, title: security.title, required: true, dueOn: null, hasPrivacy: true },
  people: [
    record('Rita Moraes', 28, '2026-12-14'),
    record('Otávio Lins', 28, '2026-12-11'),
    record('Clara Bastos', 28, '2026-12-09'),
    record('Hugo Prates', 22, null, '2026-12-12'),
    record('Lívia Couto', 15, null, null),
    record('Diego Saraiva', 6, null, null),
    record('Nina Valente', 2, null, null),
    record('Paulo Ribas', 0, null, null),
    record('Sofia Teles', 0, null, null),
  ],
}

export const teamPeopleExample: TrackPeople = {
  ...trackPeopleExample,
  scope: 'team',
  people: trackPeopleExample.people.slice(0, 5),
}

export const certificateExample: Certificate = {
  person: { id: 'person-rita-moraes', name: 'Rita Moraes', email: `rita.moraes@${domain}` },
  track: { id: security.id, title: security.title },
  units: security.units.map((unit) => ({
    title: unit.title,
    framing: unit.id === 'data' || unit.id === 'incident' ? 'privacy' : 'scam',
  })),
  completedOn: '2026-12-14',
  organization: 'Empresa',
}
