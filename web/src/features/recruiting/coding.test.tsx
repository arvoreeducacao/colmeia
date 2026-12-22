import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { exampleCodingIds } from './api/example-coding.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import { type Application, type CodingAttempt, challengeInputSchema } from './api/schemas.js'
import { ApplicationView, evidenceTabs } from './application-page.js'
import { ChallengesView } from './challenges-page.js'
import {
  attemptTabs,
  type ChallengeForm,
  codingAttemptsPath,
  defaultAttemptTab,
  elapsedClock,
  emptyChallengeForm,
  formatDollars,
  parseDiff,
  usedMinutes,
  validateChallenge,
} from './coding.js'
import { CodingAttemptsView, type CodingData } from './coding-page.js'
import { feature } from './feature.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const livia = {
  ...(data.applications.find((application) => application.id === exampleIds.liviaApplication) as Application),
  codingTrial: null,
}
const attempts = (data.codingAttempts[exampleCodingIds.stockTrial] as CodingAttempt[]).slice(0, 2)
const done = attempts[1] as CodingAttempt
const noop = async () => {}

const filled = (): ChallengeForm => ({
  ...emptyChallengeForm(),
  title: ' Soma de pedidos ',
  brief: 'Corrija a soma.',
  rubric: 'Explicou a causa.',
  budgetUsd: '2,5',
  starterFiles: [{ key: 'a', path: ' src/sum.ts ', content: 'export const sum = 0\n' }],
  hiddenFiles: [{ key: 'b', path: '', content: '' }],
  checks: [{ key: 'c', name: ' Soma certa ', command: ' node --test ' }],
})

describe('challenge form', () => {
  it('turns the form into the input the server accepts', () => {
    const result = validateChallenge(filled())
    expect(result.errors).toBeUndefined()
    expect(result.input).toMatchObject({
      title: 'Soma de pedidos',
      setupCommand: null,
      starterFiles: [{ path: 'src/sum.ts', content: 'export const sum = 0\n' }],
      hiddenFiles: [],
      checks: [{ name: 'Soma certa', command: 'node --test' }],
      durationMinutes: 90,
      budgetUsd: 2.5,
      model: 'anthropic/claude-sonnet-5.5',
    })
    expect(challengeInputSchema.parse(result.input)).toEqual(result.input)
  })

  it('marks the missing fields, unsafe paths and limits', () => {
    const result = validateChallenge({
      ...emptyChallengeForm(),
      title: 'x'.repeat(201),
      durationMinutes: '10',
      budgetUsd: '80',
      starterFiles: [
        { key: 'a', path: '../fora.ts', content: '' },
        { key: 'b', path: 'a.ts', content: '' },
        { key: 'c', path: 'a.ts', content: '' },
      ],
      hiddenFiles: [{ key: 'd', path: '', content: 'teste' }],
      checks: [{ key: 'e', name: '', command: '' }],
    })
    expect(result.errors).toMatchObject({
      title: 'Use até 200 caracteres.',
      brief: 'Preencha este campo.',
      rubric: 'Preencha este campo.',
      durationMinutes: 'Use um número inteiro de 15 a 110.',
      budgetUsd: 'Use um valor de 0,5 a 50.',
      'starterFiles.0.path': 'Use um caminho relativo, sem .. e sem / no começo.',
      'starterFiles.2.path': 'Outro arquivo já usa este caminho.',
      'hiddenFiles.0.path': 'Preencha este campo.',
      'checks.0.name': 'Preencha este campo.',
      'checks.0.command': 'Preencha este campo.',
    })
    expect(result.errors).not.toHaveProperty('setupCommand')
    expect(result.errors).not.toHaveProperty('starterFiles.1.path')
  })
})

describe('diff', () => {
  it('reads each file with its lines and counts', () => {
    const files = parseDiff(done.diff)
    expect(files.map((file) => [file.path, file.change, file.added, file.removed])).toEqual([
      ['src/stock.ts', 'changed', 8, 1],
      ['test/stock-order.test.ts', 'added', 15, 0],
    ])
    expect(files[0]?.lines[0]).toMatchObject({ kind: 'hunk' })
    expect(files[0]?.lines.find((line) => line.kind === 'del')?.text).toContain('movements.reduce')
  })

  it('reads nothing from an empty diff', () => {
    expect(parseDiff(null)).toEqual([])
    expect(parseDiff('')).toEqual([])
  })
})

describe('attempt helpers', () => {
  it('names each attempt and opens the last graded one', () => {
    const tabs = attemptTabs(attempts)
    expect(tabs.map((tab) => tab.label)).toEqual(['Tentativa 1', 'Tentativa 2'])
    expect(defaultAttemptTab(tabs)).toBe(exampleCodingIds.secondAttempt)
  })

  it('measures time, clock and money', () => {
    expect(usedMinutes(done, now)).toBe(42)
    expect(elapsedClock(done.startedAt, done.aiCalls[0]?.createdAt ?? '')).toBe('4:00')
    expect(formatDollars(2.14)).toBe('US$ 2,14')
    expect(codingAttemptsPath('o', 'a', 't')).toBe('/openings/o/applications/a/coding/t')
    expect(codingAttemptsPath('o', 'a', 't', '/me/openings')).toBe('/me/openings/o/applications/a/coding/t')
  })
})

const renderAttempts = (override: Partial<CodingData> = {}, initialAttempt?: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CodingAttemptsView
        data={{ application: livia, attempts, ...override }}
        now={now}
        initialAttempt={initialAttempt}
      />
    </MemoryRouter>,
  )

describe('coding attempts view', () => {
  it('shows the numbers, the code change, the AI requests and the grade', () => {
    const html = renderAttempts()
    expect(html).toMatch(/aria-checked="true"[^>]*>Tentativa 2<\/button>/)
    expect(html).toContain('<h2 class="rc-call-title">Estoque de livros</h2>')
    expect(html).toContain('<b>42</b> <span class="rc-coding-stat-of">de 60 min</span>')
    expect(html).toContain('<b>US$ 2,14</b> <span class="rc-coding-stat-of">de US$ 5,00</span>')
    expect(html).toContain('<b>2</b> <span class="rc-coding-stat-of">de 3</span>')
    expect(html).toContain(
      '<code class="rc-diff-path"><span class="rc-path-part">src/</span><wbr/><span class="rc-path-part">stock.ts</span></code>',
    )
    expect(html).toContain('<span class="rc-path-part">stock-order.test.ts</span>')
    expect(html).toContain('arquivo novo')
    expect(html).toContain('+8 −1')
    expect(html).toContain('Ordena por data dentro do cálculo')
    expect(html).toContain('2 passos · Edit, Write, Bash')
    expect(html).toContain('Agentes em paralelo')
    expect(html).toContain('juntado · 1 arquivo +15 −0')
    expect(html).toContain('2 colagens grandes foram direto para o arquivo')
    expect(html).toContain('<b class="e-num">8,2</b> <span>de 10</span>')
    expect(html).toContain(
      'Nota da IA 8,5</span> <span class="rc-coding-split-part">· Nota dos testes 6,7</span>',
    )
    expect(html).toContain('<span class="e-visually-hidden">falhou: </span>Reserva sem data')
    expect(html).toContain('O que preocupa')
    expect(html).toContain(`href="/openings/${livia.opening.id}/applications/${livia.id}"`)
  })

  it('explains an attempt that stopped before the end', () => {
    const html = renderAttempts({}, exampleCodingIds.firstAttempt)
    expect(html).toContain('Esta tentativa parou antes do fim e não conta para a nota.')
    expect(html).toContain('sem nota')
    expect(html).toContain('A mudança do código aparece quando a pessoa entregar.')
    expect(html).toContain('A pessoa não pediu nada à IA.')
    expect(html).not.toContain('the environment did not start')
  })

  it('shows an empty state before any attempt', () => {
    expect(renderAttempts({ attempts: [] })).toContain('Nenhuma tentativa ainda')
  })

  it('opens from the application route with a skeleton', () => {
    const html = renderSignedIn(
      `/openings/${exampleIds.engineeringOpening}/applications/${livia.id}/coding/${exampleCodingIds.stockTrial}`,
      fixtureSession,
      [feature],
    )
    expect(html).toContain('<div class="e-body rc-call" role="status" aria-busy="true">')
  })
})

describe('coding on the application page', () => {
  it('opens the coding evidence with a link to the attempts', () => {
    expect(evidenceTabs(livia.evidence)).toEqual(['coding'])
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ApplicationView
          application={livia}
          now={now}
          conversation={{
            talk: { by: 'agent' },
            canHold: true,
            onTakeOver: () => {},
            onHandBack: () => {},
            onWrite: async () => null,
          }}
          onApprove={() => {}}
          onReject={() => {}}
          onAsk={async () => {}}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('Ver as tentativas')
    expect(html).toContain(
      `href="${codingAttemptsPath(livia.opening.id, livia.id, exampleCodingIds.stockTrial)}"`,
    )
    expect(html).toContain('Reserva sem data')
  })

  it('keeps working when the server does not send coding evidence', () => {
    const { coding: _coding, ...rest } = livia.evidence
    expect(evidenceTabs(rest)).toEqual([])
  })
})

describe('challenges view', () => {
  it('lists each challenge with its size and a way to archive it', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ChallengesView challenges={data.challenges} onAdd={noop} onArchive={noop} />
      </MemoryRouter>,
    )
    expect(html).toContain('Estoque de livros')
    expect(html).toContain('60 min')
    expect(html).toContain('até US$ 5,00 de IA')
    expect(html).toContain('4 arquivos iniciais')
    expect(html).toContain('3 testes escondidos')
    expect(html).toContain('aria-label="Arquivar o desafio Fila de notas"')
    expect(html).toContain('Novo desafio')
    expect(html).toContain('href="/assessments/coding/prep"')
  })

  it('shows an empty state without challenges', () => {
    expect(
      renderToStaticMarkup(
        <MemoryRouter>
          <ChallengesView challenges={[]} onAdd={noop} onArchive={noop} />
        </MemoryRouter>,
      ),
    ).toContain('Nenhum desafio ainda')
  })

  it('opens a form with labelled fields for files and hidden tests', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ChallengesView challenges={[]} onAdd={noop} onArchive={noop} initialAdding />
      </MemoryRouter>,
    )
    expect(html).toMatch(/<label[^>]*>Nome do desafio<\/label><input[^>]*maxLength="200"/)
    expect(html).toContain('Arquivo 1')
    expect(html).toContain('Teste 1')
    expect(html).toContain('Adicionar arquivo')
    expect(html).toContain('Adicionar teste')
    expect(html).toContain('value="anthropic/claude-sonnet-5.5"')
    expect(html).toContain('Criar desafio')
    expect(html).not.toContain('Nenhum desafio ainda')
  })

  it('opens from the assessments route with a skeleton', () => {
    const html = renderSignedIn('/assessments/coding', fixtureSession, [feature])
    expect(html).toContain('<div class="rc-card-list-loading" role="status" aria-busy="true">')
    expect(html).toContain('Desafios de código')
    expect(html.match(/<li class="rc-card rc-scenario">/g)).toHaveLength(3)
    expect(html).not.toContain('sk-cards')
  })
})
