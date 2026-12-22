import { logFailure, RecruitingError } from '../context.js'
import type { AgentClient, AgentFactory } from './agent.js'
import type { Challenge, ChallengeCheckItem, ChallengeCheckReport } from './challenge.js'
import { clip } from './grading.js'
import { agentToken, type SandboxDriver, type SandboxNetwork, SandboxUnavailableError } from './sandbox.js'
import type { CodingStore } from './store.js'
import { hiddenCounts, type TestCounts } from './visible-tests.js'

const CHECK_START_TIMEOUT_MS = 10 * 60_000
const SETUP_TIMEOUT_MS = 8 * 60_000
const CHECK_TIMEOUT_MS = 5 * 60_000

const SECRET_PATTERNS = [
  /sk-ant-[\w-]{10,}/,
  /\bsk-[A-Za-z0-9]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/,
]

export type CheckerDeps = {
  store: CodingStore
  sandbox: SandboxDriver | null
  network: SandboxNetwork | null
  agentSecret: string
  agents: AgentFactory
  now: () => Date
}

type File = { path: string; content: string; encoding?: 'base64' }

export const checkScope = (challengeId: string) => `challenge-${challengeId}`

export function secretFiles(files: File[]): string[] {
  return files
    .filter((file) =>
      /(^|\/)\.env(\.[\w-]+)?$/.test(file.path) && !/\.(example|sample|template)$/.test(file.path)
        ? true
        : !file.encoding && SECRET_PATTERNS.some((pattern) => pattern.test(file.content)),
    )
    .map((file) => file.path)
}

const LOOSE =
  /^(solution|solutions|solucao|solução|gabarito|answer|answers|resposta|respostas|reference[-_]solution|hidden[-_]?tests?|testes?[-_](ocultos?|escondidos?))(\.[^/]*)?$/i

export function looseFiles(files: readonly { path: string }[]): string[] {
  return files.map((file) => file.path).filter((path) => LOOSE.test(path.split('/').at(-1) ?? ''))
}

export function briefLeaks(
  challenge: Pick<Challenge, 'brief' | 'starterFiles' | 'hiddenFiles' | 'referenceFiles'>,
) {
  const names = (files: readonly { path: string }[]) =>
    files.map((file) => file.path.split('/').at(-1) ?? file.path)
  const shown = new Set(names(challenge.starterFiles))
  return [...new Set(names([...challenge.hiddenFiles, ...challenge.referenceFiles]))].filter(
    (name) => !shown.has(name) && challenge.brief.includes(name),
  )
}

function answerChecks(challenge: Challenge): ChallengeCheckItem[] {
  const loose = looseFiles(challenge.starterFiles)
  const leaks = briefLeaks(challenge)
  return [
    {
      key: 'no_loose_answers',
      ok: loose.length === 0,
      detail: loose.length
        ? `A pessoa recebe arquivos com nome de resposta: ${loose.slice(0, 5).join(', ')}.`
        : 'Nenhum arquivo com nome de resposta vai para a pessoa.',
    },
    {
      key: 'brief_is_clean',
      ok: leaks.length === 0,
      detail: leaks.length
        ? `O enunciado cita arquivos que só o time vê: ${leaks.slice(0, 5).join(', ')}.`
        : 'O enunciado não cita arquivos que só o time vê.',
    },
  ]
}

export function overlay(base: File[], top: File[]): File[] {
  const paths = new Set(top.map((file) => file.path))
  return [...base.filter((file) => !paths.has(file.path)), ...top]
}

export class ChallengeChecker {
  private readonly busy = new Set<string>()

  constructor(private readonly deps: CheckerDeps) {}

  get enabled(): boolean {
    return this.deps.sandbox !== null && this.deps.network !== null
  }

  async start(challengeId: string): Promise<Challenge> {
    const { sandbox, network } = this.deps
    if (!sandbox || !network) throw new SandboxUnavailableError()
    const challenge = await this.deps.store.challenge(challengeId)
    if (!challenge) throw new RecruitingError('not_found', 'challenge not found')
    if (!['draft', 'error'].includes(challenge.status))
      throw new RecruitingError('invalid_state', 'only a draft can be checked')
    if (!(await this.deps.store.startChallengeCheck(challenge.id, null)))
      throw new RecruitingError('invalid_state', 'only a draft can be checked')
    try {
      const taskArn = await sandbox.start({
        sessionId: checkScope(challenge.id),
        role: 'main',
        env: {
          AGENT_TOKEN: agentToken(this.deps.agentSecret, checkScope(challenge.id), 'main'),
          HTTP_PROXY: network.proxyUrl,
          HTTPS_PROXY: network.proxyUrl,
          http_proxy: network.proxyUrl,
          https_proxy: network.proxyUrl,
          NODE_USE_ENV_PROXY: '1',
          NO_PROXY: 'localhost,127.0.0.1',
          no_proxy: 'localhost,127.0.0.1',
        },
      })
      await this.deps.store.startChallengeCheck(challenge.id, taskArn)
    } catch (error) {
      logFailure('challenge check start', challenge.id)(error)
      await this.finish(challenge.id, [
        { key: 'reference_passes', ok: false, detail: 'O ambiente de conferência não conseguiu subir.' },
      ])
    }
    return (await this.deps.store.challenge(challenge.id)) as Challenge
  }

  async poll(): Promise<number> {
    if (!this.deps.sandbox) return 0
    const checking = await this.deps.store.checkingChallenges()
    const done = await Promise.all(
      checking.map(async (challenge) => {
        if (this.busy.has(challenge.id)) return false
        this.busy.add(challenge.id)
        try {
          return await this.step(challenge)
        } catch (error) {
          logFailure('challenge check', challenge.id)(error)
          await this.stop(challenge)
          return this.finish(challenge.id, [
            { key: 'reference_passes', ok: false, detail: 'A conferência não terminou. Rode de novo.' },
          ])
        } finally {
          this.busy.delete(challenge.id)
        }
      }),
    )
    return done.filter(Boolean).length
  }

  private async step(challenge: Challenge & { checkStartedAt: string }): Promise<boolean> {
    const sandbox = this.deps.sandbox as SandboxDriver
    const waited = this.deps.now().getTime() - Date.parse(challenge.checkStartedAt)
    if (!challenge.checkTaskArn) {
      if (waited < 60_000) return false
      return this.finish(challenge.id, [
        { key: 'reference_passes', ok: false, detail: 'O ambiente de conferência não conseguiu subir.' },
      ])
    }
    const state = await sandbox.state(challenge.checkTaskArn)
    const agent =
      state.status === 'running'
        ? this.deps.agents(
            state.host,
            agentToken(this.deps.agentSecret, checkScope(challenge.id), 'main'),
            checkScope(challenge.id),
          )
        : null
    if (state.status === 'stopped' || (waited > CHECK_START_TIMEOUT_MS && !(await agent?.health()))) {
      await this.stop(challenge)
      return this.finish(challenge.id, [
        { key: 'reference_passes', ok: false, detail: 'O ambiente de conferência parou antes de terminar.' },
      ])
    }
    if (!agent || !(await agent.health())) return false
    const items = await this.run(agent, challenge)
    await this.stop(challenge)
    return this.finish(challenge.id, items)
  }

  private async run(agent: AgentClient, challenge: Challenge): Promise<ChallengeCheckItem[]> {
    const secrets = secretFiles([
      ...challenge.starterFiles,
      ...challenge.hiddenFiles,
      ...challenge.referenceFiles,
    ])
    const starter = await this.runChecks(agent, challenge, challenge.starterFiles)
    const items: ChallengeCheckItem[] = [
      {
        key: 'starter_fails',
        ok: starter.passed < starter.total,
        detail:
          starter.passed < starter.total
            ? `O código inicial passa em ${starter.passed} de ${starter.total} testes escondidos, como esperado.`
            : `O código inicial já passa em todos os testes escondidos: a pessoa não teria o que resolver.\n${starter.output}`,
      },
    ]
    if (challenge.referenceFiles.length) {
      const reference = await this.runChecks(
        agent,
        challenge,
        overlay(challenge.starterFiles, challenge.referenceFiles),
      )
      items.unshift({
        key: 'reference_passes',
        ok: reference.passed === reference.total,
        detail:
          reference.passed === reference.total
            ? `A solução de referência passa em todos os ${reference.total} testes escondidos.`
            : `A solução de referência passa em ${reference.passed} de ${reference.total} testes escondidos.\n${reference.output}`,
      })
    } else {
      items.unshift({
        key: 'has_reference',
        ok: false,
        detail:
          'Sem solução de referência: a conferência não prova que os testes escondidos têm solução. Recomendamos incluir uma.',
      })
    }
    items.push({
      key: 'no_secrets',
      ok: secrets.length === 0,
      detail: secrets.length
        ? `Parece haver chave ou segredo em: ${secrets.slice(0, 10).join(', ')}.`
        : 'Nenhuma chave ou segredo nos arquivos.',
    })
    return [...items, ...answerChecks(challenge)]
  }

  private async runChecks(agent: AgentClient, challenge: Challenge, files: File[]) {
    await agent.writeFiles([...files, ...challenge.hiddenFiles], true)
    if (challenge.setupCommand) await agent.exec(challenge.setupCommand, SETUP_TIMEOUT_MS)
    const counts: TestCounts = { passed: 0, total: 0 }
    const failures: string[] = []
    for (const check of challenge.checks) {
      const run = await agent.exec(check.command, CHECK_TIMEOUT_MS)
      const tests = hiddenCounts(run.output, run.exitCode)
      counts.passed += tests.passed
      counts.total += tests.total
      if (run.exitCode !== 0) failures.push(`${check.name}: ${clip(run.output, 1_500)}`)
    }
    return { ...counts, output: clip(failures.join('\n'), 4_000) }
  }

  private async stop(challenge: Challenge): Promise<void> {
    if (!challenge.checkTaskArn || !this.deps.sandbox) return
    await this.deps.sandbox
      .stop(challenge.checkTaskArn, 'challenge check finished')
      .catch(logFailure('challenge check stop', challenge.id))
  }

  private finish(challengeId: string, items: ChallengeCheckItem[]): Promise<boolean> {
    const report: ChallengeCheckReport = { items, checkedAt: this.deps.now().toISOString() }
    return this.deps.store.finishChallengeCheck(challengeId, report)
  }
}
