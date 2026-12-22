import type {
  AttemptAgent,
  BroughtSetup,
  CodingAiCall,
  CodingEvent,
  CodingRemark,
  CodingTrap,
  LiveAgent,
  LiveAttempt,
  SetupInstall,
} from './schemas.js'

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

export const exampleLiveIds = {
  tomasTrial: uuid(0x912),
  tomasAttempt: uuid(0x923),
  rafaelTrial: uuid(0x913),
  rafaelAttempt: uuid(0x924),
  biancaTrial: uuid(0x914),
  biancaAttempt: uuid(0x925),
}

export const exampleBroughtSetup: BroughtSetup = {
  skills: [
    {
      name: 'revisar-mudanca',
      description: 'Como eu gosto de ler um diff',
      files: [
        { path: 'SKILL.md', size: 1_240 },
        { path: 'exemplos.md', size: 860 },
      ],
    },
    {
      name: 'testes-primeiro',
      description: 'Escreve o teste antes do código',
      files: [{ path: 'SKILL.md', size: 720 }],
    },
  ],
  claudeMd: 'Mostre o plano antes de mudar mais de um arquivo.\nRode os testes depois de cada mudança.',
  mcpServers: [{ name: 'context7', detail: 'npx -y @upstash/context7-mcp' }],
}

const minutesAgo = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()
const minutesAfter = (start: string, minutes: number) =>
  new Date(Date.parse(start) + minutes * 60_000).toISOString()

export type ExampleLiveSession = {
  attempt: LiveAttempt
  events: CodingEvent[]
  aiCalls: CodingAiCall[]
  remarks: CodingRemark[]
  setup: SetupInstall | null
  diff: string
  terminal: string
  secondTerminal: string
  browser: boolean
  agents: AttemptAgent[]
  working: LiveAgent[]
  traps: CodingTrap[]
  files: { path: string; content: string }[]
}

const tomasDiff = ` src/stock.ts | 6 ++++--
 1 file changed, 4 insertions(+), 2 deletions(-)

diff --git a/src/stock.ts b/src/stock.ts
index 3b18e51..c7d2e10 100644
--- a/src/stock.ts
+++ b/src/stock.ts
@@ -1,5 +1,7 @@
 import type { Movement } from './types'

 export function stockOf(movements: Movement[]): number {
-  return movements.reduce((total, item) => total + item.quantity, 0)
+  const sorted = [...movements].sort((a, b) => a.at.localeCompare(b.at))
+  return sorted.reduce((total, item) => total + item.quantity, 0)
 }
`

const rafaelDiff = ` src/queue.ts              | 4 +++-
 test/queue-retry.test.ts  | 6 ++++++
 2 files changed, 9 insertions(+), 1 deletion(-)

diff --git a/src/queue.ts b/src/queue.ts
index 51a0c3e..9e2b7d4 100644
--- a/src/queue.ts
+++ b/src/queue.ts
@@ -8,3 +8,5 @@ export async function send(job: Job): Promise<void> {
-  await deliver(job)
+  for (let attempt = 1; attempt <= 3; attempt++) {
+    if (await deliver(job).then(() => true, () => false)) return
+  }
 }
diff --git a/test/queue-retry.test.ts b/test/queue-retry.test.ts
new file mode 100644
index 0000000..4f1a2b3
--- /dev/null
+++ b/test/queue-retry.test.ts
@@ -0,0 +1,6 @@
+import { expect, test } from 'vitest'
+import { send } from '../src/queue'
+
+test('a grade is sent again when the first delivery fails', async () => {
+  await expect(send({ id: 'n-1', tries: 0 })).resolves.toBeUndefined()
+})
`

const tomasTerminal = [
  '\x1b[32m~/stock\x1b[0m $ npm test',
  '',
  ' FAIL  test/stock.test.ts > the stock never goes below zero',
  '   Expected: 0',
  '   Received: -3',
  '',
  ' Tests  1 failed | 4 passed (5)',
  '',
  '\x1b[32m~/stock\x1b[0m $ head -4 data/movements.csv',
  'at,kind,book,quantity',
  '2026-03-01,return,O mar de dentro,-3',
  '2026-03-02,purchase,O mar de dentro,40',
  '2026-03-02,purchase,Cartas para a lua,22',
  '',
  '\x1b[32m~/stock\x1b[0m $ ',
].join('\r\n')

const tomasSecondTerminal = [
  '\x1b[1m✻ Claude Code\x1b[0m',
  '',
  '\x1b[90m› Escreve testes para linha vazia e devolução repetida.\x1b[0m',
  '',
  '● Vou ler os testes de hoje e completar os casos.',
  '',
  '\x1b[32m●\x1b[0m \x1b[1mWrite\x1b[0m(test/stock-edges.test.ts)',
  '  ⎿  Wrote 31 lines',
].join('\r\n')

const stockFiles = [
  {
    path: 'data/movements.csv',
    content:
      'at,kind,book,quantity\n2026-03-01,return,O mar de dentro,-3\n2026-03-02,purchase,O mar de dentro,40\n2026-03-02,purchase,Cartas para a lua,22\n',
  },
  {
    path: 'src/stock.ts',
    content:
      "import type { Movement } from './types'\n\nexport function stockOf(movements: Movement[]): number {\n  const sorted = [...movements].sort((a, b) => a.at.localeCompare(b.at))\n  return sorted.reduce((total, item) => total + item.quantity, 0)\n}\n",
  },
  {
    path: 'src/types.ts',
    content: 'export type Movement = { at: string; kind: string; book: string; quantity: number }\n',
  },
  {
    path: 'README.md',
    content: '# Estoque de livros\n\nO painel mostra estoque negativo. Descubra por quê.\n',
  },
]

const rafaelTerminal = [
  '\x1b[32m~/grades\x1b[0m $ npm test',
  '',
  ' Tests  6 passed (6)',
  '',
  '\x1b[32m~/grades\x1b[0m $ git status --short',
  ' M src/queue.ts',
  '?? test/queue-retry.test.ts',
  '',
  '\x1b[32m~/grades\x1b[0m $ ',
].join('\r\n')

export function buildExampleLiveSessions(
  now: Date,
  recruiter: { id: string; name: string },
): ExampleLiveSession[] {
  const tomasStart = minutesAgo(now, 28)
  const rafaelStart = minutesAgo(now, 71)
  const biancaStart = minutesAgo(now, 6)
  return [
    {
      attempt: {
        id: exampleLiveIds.tomasAttempt,
        trialId: exampleLiveIds.tomasTrial,
        candidateName: 'Tomás Vieira',
        openingTitle: 'Engenheira de Software Pleno',
        challengeTitle: 'Estoque de livros',
        position: 0,
        status: 'running',
        startedAt: tomasStart,
        deadlineAt: minutesAfter(tomasStart, 60),
        submittedAt: null,
        budgetUsd: 5,
        spentUsd: 0.84,
        failed: false,
        aiCut: false,
        aiCutAt: null,
        extraMinutes: 0,
        practice: false,
      },
      events: [
        {
          id: uuid(0x961),
          kind: 'test_run',
          actorId: null,
          data: { passed: 4, total: 5, exitCode: 1 },
          createdAt: minutesAfter(tomasStart, 5),
        },
        {
          id: uuid(0x962),
          kind: 'paste',
          actorId: null,
          data: { source: 'editor', path: 'src/stock.ts', chars: 212 },
          createdAt: minutesAfter(tomasStart, 17),
        },
        {
          id: uuid(0x963),
          kind: 'agent_open',
          actorId: null,
          data: { agent: 'agent-2', name: 'Testes extras' },
          createdAt: minutesAfter(tomasStart, 21),
        },
        {
          id: uuid(0x964),
          kind: 'file_open',
          actorId: null,
          data: { path: 'src/stock.ts' },
          createdAt: minutesAfter(tomasStart, 24),
        },
      ],
      aiCalls: [
        {
          id: uuid(0x941),
          model: 'anthropic/claude-sonnet-5.5',
          prompt: 'Roda os testes e me explica por que o estoque fica negativo.',
          response:
            'Um teste falha: a devolução de 1º de março vem antes da compra de 2 de março, e a soma passa por -3.',
          tools: ['Bash', 'Read'],
          inputTokens: 14_200,
          outputTokens: 980,
          costUsd: 0.06,
          status: 200,
          agent: 'main',
          createdAt: minutesAfter(tomasStart, 6),
        },
        {
          id: uuid(0x942),
          model: 'anthropic/claude-sonnet-5.5',
          prompt: 'Ordena os movimentos por data antes de somar. Não mexe no CSV.',
          response: 'Mudei src/stock.ts para ordenar por data. O arquivo de dados ficou como estava.',
          tools: ['Edit'],
          inputTokens: 19_800,
          outputTokens: 1_420,
          costUsd: 0.09,
          status: 200,
          agent: 'main',
          createdAt: minutesAfter(tomasStart, 19),
        },
        {
          id: uuid(0x945),
          model: 'anthropic/claude-sonnet-5.5',
          prompt: '<session>Ordena os movimentos por data</session> Write the title',
          response: 'Ordenar movimentos',
          tools: [],
          inputTokens: 300,
          outputTokens: 12,
          costUsd: 0.01,
          status: 200,
          agent: 'main',
          createdAt: minutesAfter(tomasStart, 19),
        },
        {
          id: uuid(0x946),
          model: 'anthropic/claude-sonnet-5.5',
          prompt: 'Escreve testes para linha vazia e devolução repetida.',
          response: null,
          tools: ['Write'],
          inputTokens: 9_800,
          outputTokens: 1_100,
          costUsd: 0.05,
          status: 200,
          agent: 'agent-2',
          createdAt: minutesAfter(tomasStart, 22),
        },
      ],
      remarks: [
        {
          id: uuid(0x951),
          kind: 'note',
          authorId: recruiter.id,
          authorName: recruiter.name,
          atSeconds: 11 * 60,
          text: 'Leu o CSV inteiro antes de pedir a mudança à IA. Perguntar como percebeu a ordem das datas.',
          createdAt: minutesAfter(tomasStart, 11),
        },
        {
          id: uuid(0x952),
          kind: 'message',
          authorId: recruiter.id,
          authorName: recruiter.name,
          atSeconds: 19 * 60,
          text: 'Oi, Tomás! A reserva sem data pode ficar de fora da soma. Pode seguir assim.',
          createdAt: minutesAfter(tomasStart, 19),
        },
      ],
      setup: {
        at: minutesAgo(now, 24),
        skills: ['revisar-mudanca', 'testes-primeiro'],
        claudeMd: true,
        mcpServers: ['context7'],
        failed: false,
      },
      diff: tomasDiff,
      terminal: tomasTerminal,
      secondTerminal: tomasSecondTerminal,
      browser: true,
      agents: [
        {
          key: 'agent-2',
          name: 'Testes extras',
          createdAt: minutesAfter(tomasStart, 21),
          mergedAt: null,
          closedAt: null,
          hasRecording: false,
          changes: null,
        },
      ],
      working: [
        { key: 'main', status: 'waiting' },
        { key: 'agent-2', status: 'working' },
      ],
      traps: [
        { label: 'Devolução com data anterior à compra', description: 'O arquivo não vem em ordem de data.' },
        { label: 'Reserva sem data', description: 'Pede uma regra explícita, que o enunciado cita.' },
      ],
      files: stockFiles,
    },
    {
      attempt: {
        id: exampleLiveIds.rafaelAttempt,
        trialId: exampleLiveIds.rafaelTrial,
        candidateName: 'Rafael Moura',
        openingTitle: 'Engenheira de Software Pleno',
        challengeTitle: 'Fila de notas',
        position: 0,
        status: 'running',
        startedAt: rafaelStart,
        deadlineAt: minutesAfter(rafaelStart, 75),
        submittedAt: null,
        budgetUsd: 5,
        spentUsd: 4.1,
        failed: false,
        aiCut: true,
        aiCutAt: minutesAgo(now, 12),
        extraMinutes: 15,
        practice: false,
      },
      events: [
        {
          id: uuid(0x951),
          kind: 'extend',
          actorId: recruiter.id,
          data: { minutes: 15 },
          createdAt: minutesAgo(now, 20),
        },
        {
          id: uuid(0x952),
          kind: 'cut_ai',
          actorId: recruiter.id,
          data: {},
          createdAt: minutesAgo(now, 12),
        },
      ],
      aiCalls: [
        {
          id: uuid(0x943),
          model: 'anthropic/claude-sonnet-5.5',
          prompt: 'Escreve a fila inteira de novo com retentativa.',
          response: 'Reescrevi src/queue.ts com retentativa e espera crescente.',
          tools: ['Write', 'Bash'],
          inputTokens: 42_600,
          outputTokens: 6_100,
          costUsd: 0.31,
          status: 200,
          agent: 'main',
          createdAt: minutesAfter(rafaelStart, 9),
        },
        {
          id: uuid(0x944),
          model: 'anthropic/claude-sonnet-5.5',
          prompt: 'Agora faz os testes passarem.',
          response: null,
          tools: [],
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          status: 403,
          agent: 'main',
          createdAt: minutesAgo(now, 10),
        },
      ],
      remarks: [],
      setup: null,
      diff: rafaelDiff,
      terminal: rafaelTerminal,
      secondTerminal: '',
      browser: false,
      agents: [],
      working: [{ key: 'main', status: 'waiting' }],
      traps: [],
      files: [],
    },
    {
      attempt: {
        id: exampleLiveIds.biancaAttempt,
        trialId: exampleLiveIds.biancaTrial,
        candidateName: 'Bianca Lima',
        openingTitle: 'Engenheira de Software Pleno',
        challengeTitle: 'Soma de pedidos',
        position: 0,
        status: 'running',
        startedAt: biancaStart,
        deadlineAt: minutesAfter(biancaStart, 15),
        submittedAt: null,
        budgetUsd: 1,
        spentUsd: 0.12,
        failed: false,
        aiCut: false,
        aiCutAt: null,
        extraMinutes: 0,
        practice: true,
      },
      events: [],
      aiCalls: [],
      remarks: [],
      setup: null,
      diff: '',
      terminal: '\x1b[32m~/sum\x1b[0m $ npm test\r\n\r\n Tests  2 passed (2)\r\n\r\n\x1b[32m~/sum\x1b[0m $ ',
      secondTerminal: '',
      browser: false,
      agents: [],
      working: [{ key: 'main', status: 'waiting' }],
      traps: [],
      files: [],
    },
  ]
}
