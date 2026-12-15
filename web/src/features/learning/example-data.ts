import type {
  LessonDone,
  LessonView,
  MyLearning,
  PathLesson,
  TrackOverview,
  TrackPath,
  Verdict,
} from './api.js'

const lessons = (
  items: [id: string, title: string, kind: PathLesson['kind'], cases: number][],
  states: PathLesson['state'][],
): PathLesson[] =>
  items.map(([id, title, kind, cases], index) => ({
    id,
    title,
    kind,
    cases,
    state: states[index] ?? 'locked',
  }))

const leading: TrackPath = {
  id: 'leading-conversations',
  title: 'Liderar conversas',
  required: false,
  done: 3,
  total: 6,
  completed: false,
  units: [
    {
      id: 'listening',
      title: 'Escuta',
      icon: 'ear',
      lessons: lessons(
        [
          ['ask-first', 'Perguntar antes de responder', 'conversation', 4],
          ['silence', 'O silêncio ajuda', 'choose', 3],
        ],
        ['done', 'done'],
      ),
    },
    {
      id: 'feedback',
      title: 'Feedback',
      icon: 'chats-circle',
      lessons: lessons(
        [
          ['useful-feedback', 'Feedback que ajuda', 'choose', 3],
          ['hard-feedback', 'Dar um feedback difícil', 'conversation', 5],
          ['praise', 'Elogio específico', 'judge', 4],
          ['follow-up', 'Combinar o próximo passo', 'challenge', 1],
        ],
        ['done', 'now'],
      ),
    },
  ],
}

const security: TrackPath = {
  id: 'security',
  title: 'Segurança',
  required: true,
  done: 7,
  total: 7,
  completed: true,
  units: [
    {
      id: 'phishing',
      title: 'E-mail falso',
      icon: 'envelope-simple',
      lessons: lessons(
        [
          ['scam-or-not', 'Golpe ou não?', 'judge', 8],
          ['spot-the-sign', 'Ache o sinal', 'point', 4],
          ['scammer-insists', 'O golpista insiste', 'conversation', 5],
        ],
        ['done', 'done', 'done'],
      ),
    },
    {
      id: 'account',
      title: 'Sua conta',
      icon: 'password',
      lessons: lessons(
        [
          ['passwords-and-keys', 'Senha, 2FA e passkey', 'choose', 9],
          ['turn-on-passkey', 'Ligue a passkey agora', 'challenge', 1],
        ],
        ['done', 'done'],
      ),
    },
    {
      id: 'student-data',
      title: 'Dado de aluno',
      icon: 'student',
      lessons: lessons(
        [
          ['can-i-send', 'Pode mandar?', 'judge', 6],
          ['school-asks-sheet', 'A escola pede uma planilha', 'conversation', 3],
        ],
        ['done', 'done'],
      ),
    },
  ],
}

const everyday: TrackPath = {
  id: 'ai-every-day',
  title: 'IA no dia a dia',
  required: false,
  done: 3,
  total: 5,
  completed: false,
  units: [
    {
      id: 'basics',
      title: 'Primeiros passos',
      icon: null,
      lessons: lessons(
        [
          ['good-prompt', 'Um bom pedido', 'choose', 4],
          ['check-answer', 'Confira a resposta', 'judge', 5],
          ['what-to-paste', 'O que pode colar', 'judge', 4],
          ['daily-task', 'Uma tarefa da semana', 'challenge', 1],
          ['share', 'Mostre ao time', 'conversation', 3],
        ],
        ['done', 'done', 'done', 'now'],
      ),
    },
  ],
}

export const mineExample: MyLearning = {
  streakDays: 6,
  waiting: 0,
  current: { trackId: leading.id, unitId: 'feedback', lessonId: 'hard-feedback' },
  tracks: [leading, security, everyday],
}

const overviewUnits = (path: TrackPath, progress: number[]): TrackOverview['units'] =>
  path.units.map((unit, index) => ({
    id: unit.id,
    title: unit.title,
    icon: unit.icon,
    progress: progress[index] ?? 0,
    lessons: unit.lessons.map(({ id, title, kind, cases }) => ({ id, title, kind, cases })),
  }))

export const overviewExample: TrackOverview[] = [
  {
    id: 'welcome',
    title: 'Boas-vindas',
    required: false,
    audience: 'everyone',
    people: 142,
    progress: 96,
    units: [],
  },
  {
    id: security.id,
    title: security.title,
    required: true,
    audience: 'everyone',
    people: 142,
    progress: 71,
    units: overviewUnits(security, [92, 74, 48]),
  },
  {
    id: everyday.id,
    title: everyday.title,
    required: false,
    audience: 'everyone',
    people: 142,
    progress: 58,
    units: overviewUnits(everyday, [58]),
  },
  {
    id: 'calling-schools',
    title: 'Ligação para escola',
    required: false,
    audience: 'positions',
    people: 18,
    progress: 80,
    units: [],
  },
  {
    id: leading.id,
    title: leading.title,
    required: false,
    audience: 'leaders',
    people: 12,
    progress: 44,
    units: overviewUnits(leading, [61, 30]),
  },
]

const answers: Record<string, { right: string; feedback: string }> = {
  'in-public': {
    right: 'own-it',
    feedback: 'Reconhecer o erro e levar a conversa para um lugar reservado abre espaço para ouvir.',
  },
  recognition: { right: 'listen', feedback: 'Perguntar antes de responder mostra que o esforço foi visto.' },
  deadline: { right: 'ask', feedback: 'Combinar junto o prazo faz a pessoa assumir o próximo passo.' },
}

export const lessonExample: LessonView = {
  track: { id: leading.id, title: leading.title },
  unit: { id: 'feedback', title: 'Feedback', number: 2 },
  lesson: {
    id: 'hard-feedback',
    title: 'Dar um feedback difícil',
    kind: 'conversation',
    exercises: [
      {
        id: 'in-public',
        prompt: 'O que você responde?',
        from: { name: 'Pessoa do time' },
        body: 'Achei injusto você falar da minha meta na frente do time.',
        options: [
          { id: 'dismiss', text: 'Era só um exemplo, não leve para o lado pessoal.' },
          { id: 'own-it', text: 'Você tem razão. Vamos falar disso a sós agora?' },
          { id: 'same-goal', text: 'A meta é a mesma para todo mundo.' },
        ],
      },
      {
        id: 'recognition',
        prompt: 'O que você responde?',
        from: { name: 'Pessoa do time' },
        body: 'Eu me esforcei muito nessa entrega e ninguém reconheceu.',
        options: [
          { id: 'job', text: 'Faz parte do trabalho.' },
          { id: 'listen', text: 'Me conta o que deu mais trabalho. Quero entender e reconhecer isso.' },
          { id: 'later', text: 'Na próxima, eu reconheço.' },
        ],
      },
      {
        id: 'deadline',
        prompt: 'O que você responde?',
        from: { name: 'Pessoa do time' },
        body: 'Então o que você espera que eu faça diferente?',
        options: [
          { id: 'everything', text: 'Tudo. Você precisa melhorar bastante.' },
          { id: 'ask', text: 'Vamos escolher juntos uma coisa para mudar até a próxima conversa?' },
          { id: 'think', text: 'Pense e me diga depois.' },
        ],
      },
    ],
  },
}

export function checkExample(exerciseId: string, optionId: string): Verdict {
  const answer = answers[exerciseId]
  return {
    correct: answer?.right === optionId,
    feedback: answer?.feedback ?? null,
    rightOptionIds: answer ? [answer.right] : [],
  }
}

export const doneExample: LessonDone = {
  track: {
    ...leading,
    done: 4,
    units: [
      leading.units[0],
      {
        ...leading.units[1],
        lessons: leading.units[1].lessons.map((lesson, index) => ({
          ...lesson,
          state: index < 2 ? 'done' : index === 2 ? 'now' : 'locked',
        })),
      },
    ],
  },
  trackCompleted: false,
  streakDays: 7,
  next: { trackId: leading.id, unitId: 'feedback', lessonId: 'praise' },
}
