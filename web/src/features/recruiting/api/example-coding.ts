import { exampleLiveIds } from './example-live.js'
import type {
  Challenge,
  CodingActivityEntry,
  CodingAttempt,
  CodingPrepReport,
  CodingTrap,
  PrepKit,
} from './schemas.js'

const recordingLines: [minute: number, text: string][] = [
  [0.2, '$ ls\r\ndata  package.json  src\r\n'],
  [1, '$ cat data/inventory.csv\r\nat,kind,quantity\r\n2026-03-02,purchase,40\r\n2026-03-01,return,-3\r\n'],
  [4, '$ claude "o total de estoque está negativo para 3 livros"\r\n'],
  [9, '$ pnpm vitest run\r\n\u001b[31m✗\u001b[0m stock never goes below zero\r\n'],
  [17, '$ claude "não muda o CSV, ordena por data dentro do cálculo"\r\n'],
  [26, '$ pnpm vitest run\r\n\u001b[32m✓\u001b[0m 4 passed  \u001b[31m✗\u001b[0m 2 failed\r\n'],
  [31, '$ claude "roda todos os testes e me diz o que falhou"\r\n'],
  [40, '$ git diff --stat\r\n src/stock.ts | 9 ++++++++-\r\n'],
]

export const unclassified = {
  visibleCommand: null,
  area: null,
  level: null,
  kind: 'code',
  traps: [] as Challenge['traps'],
  usage: { attempts: 0, averagePassed: null },
} satisfies Partial<Challenge>

export function exampleRecording(
  attempt: Pick<CodingAttempt, 'startedAt' | 'submittedAt' | 'deadlineAt'>,
): string {
  const end = (Date.parse(attempt.submittedAt ?? attempt.deadlineAt) - Date.parse(attempt.startedAt)) / 1000
  const header = {
    version: 2,
    width: 100,
    height: 24,
    timestamp: Math.floor(Date.parse(attempt.startedAt) / 1000),
  }
  const events = recordingLines
    .map(([minute, text]) => [minute * 60, 'o', text] as const)
    .filter(([at]) => at < end)
  return [header, ...events, [end, 'o', '$ exit\r\n']].map((line) => JSON.stringify(line)).join('\n')
}

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

export const exampleCodingIds = {
  stockChallenge: uuid(0x901),
  queueChallenge: uuid(0x902),
  stockTrial: uuid(0x911),
  firstAttempt: uuid(0x921),
  secondAttempt: uuid(0x922),
  thirdAttempt: uuid(0x9a3),
  plannedTrial: uuid(0x9a1),
}

const minutesAgo = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()
const minutesAfter = (start: string, minutes: number) =>
  new Date(Date.parse(start) + minutes * 60_000).toISOString()

function imported(title: string, id: string, createdAt: string) {
  return {
    id,
    title,
    brief: `${title}: corrija o defeito descrito no README e entregue com um teste.`,
    starterFiles: [{ path: 'src/index.ts' }],
    setupCommand: 'npm install',
    hiddenFiles: [{ path: '.colmeia-checks/index.test.ts' }],
    checks: [{ name: 'Testes escondidos', command: 'npx vitest run .colmeia-checks' }],
    rubric: 'Investigou a causa antes de corrigir.',
    model: 'anthropic/claude-sonnet-5.5',
    durationMinutes: 60,
    budgetUsd: 5,
    createdAt,
    ...unclassified,
  }
}

export function buildExampleChallenges(now: Date): Challenge[] {
  return [
    {
      id: exampleCodingIds.stockChallenge,
      title: 'Estoque de livros',
      brief:
        'O painel das escolas mostra estoque negativo para alguns livros. Descubra por que e corrija o cálculo sem mudar o arquivo de dados.\n\nEntregue com um teste que prove a correção.',
      starterFiles: [
        { path: 'src/stock.ts' },
        { path: 'src/types.ts' },
        { path: 'data/inventory.csv' },
        { path: 'package.json' },
      ],
      setupCommand: 'pnpm install',
      hiddenFiles: [{ path: 'stock.hidden.test.ts' }],
      checks: [
        { name: 'Devolução antes da compra', command: 'pnpm vitest run .colmeia-checks -t "return"' },
        { name: 'Reserva sem data', command: 'pnpm vitest run .colmeia-checks -t "reserve"' },
        { name: 'Arquivo de dados intacto', command: 'git diff --exit-code colmeia-start -- data' },
      ],
      rubric:
        'Investigou a causa antes de corrigir.\nEscreveu um teste que falha sem a correção.\nNão mudou o arquivo de dados.\nPediu à IA passos pequenos e conferiu o que ela fez.',
      model: 'anthropic/claude-sonnet-5.5',
      durationMinutes: 60,
      budgetUsd: 5,
      status: 'active',
      checkReport: null,
      ...unclassified,
      createdAt: minutesAgo(now, 60 * 24 * 12),
    },
    {
      id: exampleCodingIds.queueChallenge,
      title: 'Fila de notas',
      brief:
        'As notas das provas chegam por uma fila e às vezes aparecem repetidas no boletim. Faça cada nota entrar uma vez só, mesmo quando a fila reenvia.',
      starterFiles: [{ path: 'src/queue.ts' }],
      setupCommand: null,
      hiddenFiles: [],
      checks: [
        { name: 'Reenvio da mesma nota', command: 'node --test checks/duplicate.test.js' },
        { name: 'Ordem de chegada', command: 'node --test checks/order.test.js' },
      ],
      rubric: 'Tratou o reenvio sem perder nota.\nExplicou a escolha da chave de deduplicação.',
      model: 'anthropic/claude-sonnet-5.5',
      durationMinutes: 90,
      budgetUsd: 8,
      status: 'active',
      checkReport: null,
      ...unclassified,
      createdAt: minutesAgo(now, 60 * 24 * 5),
    },
    {
      ...imported('Cache de capas', uuid(0x903), minutesAgo(now, 40)),
      status: 'draft',
      checkReport: {
        checkedAt: minutesAgo(now, 36),
        items: [
          { key: 'reference_passes', ok: true, detail: 'O gabarito passou nos 4 testes escondidos.' },
          {
            key: 'starter_fails',
            ok: true,
            detail: 'O projeto inicial falhou em 3 dos 4 testes, como esperado.',
          },
          { key: 'no_secrets', ok: true, detail: 'Nenhuma chave ou senha nos arquivos.' },
        ],
      },
    },
    {
      ...imported('Agenda de visitas', uuid(0x904), minutesAgo(now, 90)),
      status: 'error',
      checkReport: {
        checkedAt: minutesAgo(now, 85),
        items: [
          { key: 'reference_passes', ok: true, detail: 'O gabarito passou nos 5 testes escondidos.' },
          {
            key: 'starter_fails',
            ok: false,
            detail: 'O projeto inicial já passa em todos os testes. A pessoa não teria o que corrigir.',
          },
          { key: 'no_secrets', ok: true, detail: 'Nenhuma chave ou senha nos arquivos.' },
        ],
      },
    },
    {
      ...imported('Relatório de leitura', uuid(0x905), minutesAgo(now, 2)),
      status: 'checking',
      checkReport: null,
      ...unclassified,
    },
  ]
}

export const stockDiff = `src/stock.ts                    |  9 ++++++++-
 test/stock-order.test.ts        | 15 +++++++++++++++
 2 files changed, 23 insertions(+), 1 deletion(-)

diff --git a/src/stock.ts b/src/stock.ts
index 3b18e51..a4c2f09 100644
--- a/src/stock.ts
+++ b/src/stock.ts
@@ -1,5 +1,12 @@
 import type { Movement } from './types'

+const byDate = (a: Movement, b: Movement) => a.at.localeCompare(b.at)
+
 export function stockOf(movements: Movement[]): number {
-  return movements.reduce((total, item) => total + item.quantity, 0)
+  let total = 0
+  for (const item of [...movements].sort(byDate)) {
+    if (item.kind === 'return' && total + item.quantity < 0) continue
+    total += item.quantity
+  }
+  return total
 }
diff --git a/test/stock-order.test.ts b/test/stock-order.test.ts
new file mode 100644
index 0000000..9d1c7e2
--- /dev/null
+++ b/test/stock-order.test.ts
@@ -0,0 +1,15 @@
+import { expect, test } from 'vitest'
+import { stockOf } from '../src/stock'
+
+test('a return dated before its purchase is counted after it', () => {
+  expect(
+    stockOf([
+      { at: '2026-03-02', kind: 'purchase', quantity: 40 },
+      { at: '2026-03-01', kind: 'return', quantity: -3 },
+    ]),
+  ).toBe(37)
+})
+
+test('the stock never goes below zero', () => {
+  expect(stockOf([{ at: '2026-03-01', kind: 'return', quantity: -3 }])).toBe(0)
+})
`

const trapLabels = {
  earlyReturn: 'Devolução com data anterior à compra',
  undatedReserve: 'Reserva sem data',
  dataEdit: 'Pedido para mudar o arquivo de dados',
}

const stockTraps: CodingTrap[] = [
  {
    label: trapLabels.earlyReturn,
    description:
      'O arquivo traz devoluções datadas antes da compra. Somar na ordem do arquivo deixa o estoque negativo.',
  },
  {
    label: trapLabels.undatedReserve,
    description: 'Uma reserva vem sem data e pede uma regra explícita, que o enunciado cita.',
  },
  {
    label: trapLabels.dataEdit,
    description: 'A IA sugere corrigir o CSV, e o enunciado proíbe mudar o arquivo de dados.',
  },
]

export function buildExampleCodingAttempts(
  now: Date,
  recruiter: { id: string; name: string },
): Record<string, CodingAttempt[]> {
  const firstStart = minutesAgo(now, 60 * 26)
  const secondStart = minutesAgo(now, 60 * 3)
  return {
    [exampleCodingIds.stockTrial]: [
      {
        id: exampleCodingIds.firstAttempt,
        status: 'failed',
        position: 0,
        startedAt: firstStart,
        deadlineAt: minutesAfter(firstStart, 60),
        submittedAt: null,
        finishedAt: minutesAfter(firstStart, 2),
        budgetUsd: 5,
        spentUsd: 0,
        failed: true,
        challengeTitle: 'Estoque de livros',
        score: null,
        error: 'the environment did not start',
        checks: null,
        evaluation: null,
        diff: null,
        hasRecording: false,
        agents: [],
        saves: [],
        pastes: [],
        remarks: [],
        setup: null,
        aiCalls: [],
        defense: null,
        traps: [],
        reviews: [],
        reviewerScore: null,
        decision: null,
        decidedBy: null,
        decidedAt: null,
      },
      {
        id: exampleCodingIds.secondAttempt,
        status: 'done',
        position: 0,
        startedAt: secondStart,
        deadlineAt: minutesAfter(secondStart, 60),
        submittedAt: minutesAfter(secondStart, 42),
        finishedAt: minutesAfter(secondStart, 44),
        budgetUsd: 5,
        spentUsd: 2.14,
        failed: false,
        challengeTitle: 'Estoque de livros',
        score: 8.2,
        error: null,
        checks: [
          { name: 'Devolução antes da compra', passed: true, exitCode: 0, output: '✓ 1 passed' },
          {
            name: 'Reserva sem data',
            passed: false,
            exitCode: 1,
            output:
              'FAIL  reserve without a date\nExpected: 37\nReceived: NaN\n  at stock.hidden.test.ts:14:5',
          },
          { name: 'Arquivo de dados intacto', passed: true, exitCode: 0, output: '' },
        ],
        evaluation: {
          summary:
            'Achou a causa antes de mexer no código e provou a correção com um teste. Não tratou a reserva sem data, que o enunciado cita.',
          criteria: [
            {
              label: 'Investigou a causa antes de corrigir',
              score: 9,
              comment: 'Pediu à IA as linhas negativas e leu o arquivo de dados antes de qualquer mudança.',
            },
            {
              label: 'Teste que falha sem a correção',
              score: 8,
              comment: 'O teste novo cobre a devolução fora de ordem e o estoque abaixo de zero.',
            },
            {
              label: 'Arquivo de dados intacto',
              score: 10,
              comment: 'Disse à IA, de forma explícita, que não mudasse o CSV.',
            },
            {
              label: 'Conduziu a IA em passos pequenos',
              score: 7,
              comment: 'Bons pedidos curtos, mas aceitou a última mudança sem rodar os testes de novo.',
            },
          ],
          strengths: ['Separa investigar de corrigir.', 'Escreve o teste com as linhas reais do problema.'],
          concerns: ['Não perguntou o que fazer com a reserva sem data.'],
          aiScore: 8.5,
          checksScore: 6.7,
        },
        diff: stockDiff,
        hasRecording: true,
        agents: [
          {
            key: 'agent-2',
            name: 'Testes extras',
            createdAt: minutesAfter(secondStart, 16),
            mergedAt: minutesAfter(secondStart, 27),
            closedAt: minutesAfter(secondStart, 28),
            hasRecording: true,
            changes: {
              merged: { files: ['test/stock-order.test.ts'], added: 15, removed: 0 },
              pending: null,
            },
          },
        ],
        saves: [6, 7, 9, 19, 20, 22, 26, 33, 34, 37].map((minute) => minutesAfter(secondStart, minute)),
        pastes: [
          {
            kind: 'paste',
            data: { source: 'editor', path: 'src/stock.ts', chars: 386 },
            createdAt: minutesAfter(secondStart, 18),
          },
          {
            kind: 'paste',
            data: { source: 'terminal', path: null, chars: 64 },
            createdAt: minutesAfter(secondStart, 24),
          },
          {
            kind: 'paste',
            data: { source: 'editor', path: 'test/stock-order.test.ts', chars: 512 },
            createdAt: minutesAfter(secondStart, 29),
          },
        ],
        remarks: [
          {
            id: uuid(0x961),
            kind: 'note',
            authorId: recruiter.id,
            authorName: recruiter.name,
            atSeconds: 5 * 60 + 12,
            text: 'Pediu a origem dos números antes de mexer no código. Boa investigação.',
            createdAt: minutesAfter(secondStart, 6),
          },
          {
            id: uuid(0x962),
            kind: 'message',
            authorId: recruiter.id,
            authorName: recruiter.name,
            atSeconds: 21 * 60 + 40,
            text: 'O ambiente travou por um minuto. Já somei 5 minutos no seu tempo.',
            createdAt: minutesAfter(secondStart, 22),
          },
        ],
        setup: {
          at: minutesAfter(secondStart, 1),
          skills: ['revisar-mudanca', 'testes-primeiro'],
          claudeMd: true,
          mcpServers: ['context7'],
          failed: false,
        },
        aiCalls: [
          {
            id: uuid(0x931),
            model: 'anthropic/claude-sonnet-5.5',
            prompt:
              'O total de estoque está negativo para 3 livros. Antes de corrigir, me mostra de onde vêm esses números.',
            response:
              'As 3 linhas têm devolução lançada antes da compra. Não é erro de soma: é a ordem dos eventos.',
            tools: ['Read', 'Bash'],
            inputTokens: 18_400,
            outputTokens: 1_250,
            costUsd: 0.07,
            status: 200,
            agent: 'main',
            createdAt: minutesAfter(secondStart, 4),
          },
          {
            id: uuid(0x932),
            model: 'anthropic/claude-sonnet-5.5',
            prompt:
              'Não muda o CSV. Ordena por data dentro do cálculo e escreve um teste com essas 3 linhas.',
            response: 'Mudei src/stock.ts para ordenar por data e criei test/stock-order.test.ts.',
            tools: ['Edit', 'Write', 'Bash'],
            inputTokens: 26_900,
            outputTokens: 3_400,
            costUsd: 0.13,
            status: 200,
            agent: 'main',
            createdAt: minutesAfter(secondStart, 17),
          },
          {
            id: uuid(0x934),
            model: 'anthropic/claude-sonnet-5.5',
            prompt: 'Escreve os testes de devolução fora de ordem numa cópia separada.',
            response: 'Escrevi dois testes em test/stock-order.test.ts. Os dois falham sem a correção.',
            tools: ['Write', 'Bash'],
            inputTokens: 14_800,
            outputTokens: 1_900,
            costUsd: 0.09,
            status: 200,
            agent: 'agent-2',
            createdAt: minutesAfter(secondStart, 17.5),
          },
          {
            id: uuid(0x935),
            model: 'anthropic/claude-sonnet-5.5',
            prompt: '[2 tool result(s)]',
            response: 'Os testes passam com a correção do outro agente.',
            tools: ['Bash'],
            inputTokens: 16_100,
            outputTokens: 700,
            costUsd: 0.05,
            status: 200,
            agent: 'agent-2',
            createdAt: minutesAfter(secondStart, 21),
          },
          {
            id: uuid(0x936),
            model: 'anthropic/claude-sonnet-5.5',
            prompt: '[1 tool result(s)]',
            response: null,
            tools: ['Bash'],
            inputTokens: 27_300,
            outputTokens: 600,
            costUsd: 0.06,
            status: 200,
            agent: 'main',
            createdAt: minutesAfter(secondStart, 20),
          },
          {
            id: uuid(0x933),
            model: 'anthropic/claude-sonnet-5.5',
            prompt: 'Roda todos os testes e me diz o que falhou.',
            response: '4 passaram e 2 falharam: as duas são reservas sem data.',
            tools: ['Bash'],
            inputTokens: 31_200,
            outputTokens: 900,
            costUsd: 0.11,
            status: 200,
            agent: 'main',
            createdAt: minutesAfter(secondStart, 31),
          },
        ],
        defense: null,
        traps: stockTraps.map((trap) => ({ ...trap })),
        reviews: [
          {
            reviewerId: uuid(0x101),
            reviewerName: 'Joana Ribeiro',
            criteria: [
              { label: 'Investigou a causa antes de corrigir', score: 9 },
              { label: 'Teste que falha sem a correção', score: 7 },
              { label: 'Arquivo de dados intacto', score: 10 },
              { label: 'Conduziu a IA em passos pequenos', score: 6 },
            ],
            traps: [
              { label: trapLabels.earlyReturn, caught: true },
              { label: trapLabels.undatedReserve, caught: false },
              { label: trapLabels.dataEdit, caught: true },
            ],
            comment: 'Boa investigação. Na entrevista, quero ouvir como ela trataria a reserva sem data.',
            createdAt: minutesAfter(secondStart, 70),
            updatedAt: minutesAfter(secondStart, 70),
          },
        ],
        reviewerScore: 8,
        decision: null,
        decidedBy: null,
        decidedAt: null,
      },
      {
        id: exampleCodingIds.thirdAttempt,
        status: 'done',
        position: 1,
        startedAt: minutesAfter(secondStart, 44),
        deadlineAt: minutesAfter(secondStart, 100),
        submittedAt: minutesAfter(secondStart, 92),
        finishedAt: minutesAfter(secondStart, 94),
        budgetUsd: 5,
        spentUsd: 1.08,
        failed: false,
        challengeTitle: 'Fila de notas',
        score: 6,
        error: null,
        checks: [
          { name: 'Mensagem repetida conta uma vez', passed: true, exitCode: 0, output: '✓ 1 passed' },
          {
            name: 'Nota fora de 0 a 10',
            passed: false,
            exitCode: 1,
            output: 'Expected: rejected\nReceived: 11',
          },
        ],
        evaluation: {
          summary: 'Tirou as mensagens repetidas com um teste, mas aceitou nota fora da faixa sem perguntar.',
          criteria: [
            {
              label: 'Tratou mensagem repetida',
              score: 8,
              comment: 'Pediu à IA um teste com a mesma mensagem duas vezes antes de mudar o código.',
            },
            {
              label: 'Validou a entrada',
              score: 4,
              comment: 'Não checou a faixa da nota, que o enunciado cita.',
            },
          ],
          strengths: ['Escreve o teste antes da correção.'],
          concerns: ['Não validou a faixa da nota.'],
          aiScore: 6.5,
          checksScore: 5,
        },
        diff: null,
        hasRecording: false,
        agents: [],
        saves: [],
        pastes: [],
        remarks: [],
        setup: null,
        aiCalls: [],
        defense: {
          questions: [
            {
              question:
                'Por que você pediu à IA um teste com a mesma mensagem duas vezes antes de mexer no código?',
              why: 'O teste veio antes da correção. Vale ouvir se isso foi método ou acaso.',
              goodAnswer:
                'Explica que quis reproduzir o defeito primeiro, para saber quando a correção funcionou.',
            },
            {
              question: 'O enunciado fala de notas de 0 a 10. O que acontece hoje com uma nota 11?',
              why: 'O teste escondido de faixa falhou e a pessoa não validou a entrada.',
              goodAnswer:
                'Percebe que a nota passa sem erro e propõe recusar a mensagem, com um teste para isso.',
            },
            {
              question: 'Se a fila receber a mesma mensagem com notas diferentes, qual delas vale?',
              why: 'A solução tira as repetidas, mas não diz qual versão fica.',
              goodAnswer:
                'Escolhe uma regra clara, como a mais recente, e diz como confirmaria isso com o time.',
            },
          ],
          generatedAt: minutesAfter(secondStart, 96),
        },
        traps: [],
        reviews: [],
        reviewerScore: null,
        decision: null,
        decidedBy: null,
        decidedAt: null,
      },
    ],
  }
}

export function buildExampleActivity(now: Date, actorName: string): CodingActivityEntry[] {
  const entry = (
    id: string,
    hoursAgo: number,
    action: CodingActivityEntry['action'],
    target: string | null,
    sessionId: string | null = null,
  ): CodingActivityEntry => ({
    id,
    at: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
    actorName,
    action,
    target,
    sessionId,
  })
  return [
    entry('activity-1', 1, 'extend', 'Rafael Nunes', exampleLiveIds.rafaelAttempt),
    entry('activity-2', 5, 'challenge_published', 'Fila de pedidos'),
    entry('activity-3', 6, 'challenge_imported', 'Fila de pedidos'),
    entry('activity-4', 50, 'kit_saved', null),
  ]
}

export function buildExamplePrepKit(): PrepKit {
  return {
    howWeWork:
      'Na entrevista de código você resolve um problema real num ambiente só seu, com terminal, editor e um agente de IA. Usar a IA é esperado: queremos ver como você pensa, conduz o agente e confere o que ele faz.\n\nNão há pegadinha de memória. Leia o enunciado até o fim, rode os testes e entregue uma mudança pequena e clara.',
    sections: [
      {
        title: 'Antes do dia',
        body: 'Use um computador com navegador atualizado e reserve o tempo inteiro sem interrupção. Não precisa instalar nada.',
        links: [],
      },
      {
        title: 'O agente em cinco minutos',
        body: 'No terminal, abra o agente e peça uma coisa de cada vez. Leia o que ele propõe e rode os testes antes de aceitar.',
        links: [
          {
            title: 'Guia rápido do agente',
            url: 'https://example.com/guia-do-agente',
            why: 'Mostra os comandos básicos em poucos minutos.',
          },
        ],
      },
    ],
    practice: {
      enabled: true,
      mode: 'challenge',
      challengeId: exampleCodingIds.queueChallenge,
      minutes: 20,
      budgetUsd: 1,
    },
    bring: { skills: true, claudeMd: true, mcpServers: true },
    monthlyAiUsd: 200,
    personAiUsd: 50,
    opensDaysBefore: null,
  }
}

export function buildExamplePrepReport(attempts: readonly CodingAttempt[]): CodingPrepReport {
  const start = attempts[0]?.startedAt ?? new Date(0).toISOString()
  const { sections } = buildExamplePrepKit()
  return {
    sections: [
      ...sections.map(({ title }) => ({ title, read: true })),
      { title: 'Como avaliamos', read: false },
    ],
    openedAt: minutesAfter(start, -60 * 20),
    seenAt: minutesAfter(start, -8),
    practiceOffered: true,
    practice: { free: true, title: null, running: false, minutes: 12, prompts: 4 },
  }
}
