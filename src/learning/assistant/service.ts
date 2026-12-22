import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../../agents/actions.js'
import type { ModelGateway } from '../../agents/gateway.js'
import type { Viewer } from '../../core/types.js'
import { pointsPerReport } from '../model.js'
import type { BaitReport } from '../ports.js'
import { canManageLearning, LearningError } from '../service.js'
import { type Asker, withoutAsker } from './redact.js'
import type { QuestionStore, SecurityQuestion } from './store.js'
import { analyze, askForContent, classify, lacksContent, rulesReply, type Verdict } from './triage.js'
import { writeReply } from './writer.js'

export const maxQuestionLength = 8000
const questionsPerMinute = 20
const shownQuestions = 200
const writerMs = 8000

export type AssistantAnswer = {
  reply: string
  verdict: Verdict | null
  signals: string[]
  reported: boolean
}

export type AssistantDeps = {
  store: QuestionStore
  orgDomain: string
  reportEmail: string | null
  reportBait: (personId: string, token: string) => Promise<BaitReport | undefined>
  askerOf: (personId: string) => Promise<Asker | undefined>
  gateway?: ModelGateway
  actions?: AgentActionLog
  now?: () => Date
}

const baitLink = /\S*\/public\/phishing\/[A-Za-z0-9_-]+\S*/g
const baitToken = (text: string) => text.match(/\/public\/phishing\/([A-Za-z0-9_-]{16,64})/)?.[1]

function baitReply({ clues, first }: BaitReport): string {
  return [
    first ? 'Boa! Você reportou.' : 'Você já tinha reportado esta.',
    'Era uma isca de treino, não um golpe de verdade.',
    ...(clues.length > 0 ? [`As pistas estavam em: ${clues.join('; ')}.`] : []),
    ...(first ? [`Você ganhou ${pointsPerReport} pontos.`] : []),
  ].join(' ')
}

export class SecurityAssistant {
  private readonly asked = new Map<string, number[]>()

  constructor(private readonly deps: AssistantDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private count(personId: string) {
    const since = this.now().getTime() - 60_000
    for (const [id, times] of this.asked) if ((times.at(-1) ?? 0) <= since) this.asked.delete(id)
    const recent = (this.asked.get(personId) ?? []).filter((time) => time > since)
    if (recent.length >= questionsPerMinute) throw new LearningError('too_many_questions')
    this.asked.set(personId, [...recent, this.now().getTime()])
  }

  async ask(viewer: Viewer, text: string): Promise<AssistantAnswer> {
    this.count(viewer.personId)
    const token = baitToken(text)
    const report = token ? await this.deps.reportBait(viewer.personId, token) : undefined
    if (report) return { reply: baitReply(report), verdict: null, signals: [], reported: true }
    const analysis = analyze(text, this.deps.orgDomain)
    if (lacksContent(text, analysis))
      return { reply: askForContent, verdict: null, signals: [], reported: false }
    const verdict = classify(analysis)
    const id = randomUUID()
    const kept = withoutAsker(text, await this.deps.askerOf(viewer.personId))
    if (!token) await this.deps.store.add({ id, text: kept, verdict, askedAt: this.now().toISOString() })
    const { signals, compromised } = analysis
    const { reportEmail } = this.deps
    const written = await this.write(id, {
      text: kept.replace(baitLink, '[link]'),
      verdict,
      signals,
      compromised,
      reportEmail,
    })
    return { reply: written ?? rulesReply(analysis, verdict, reportEmail), verdict, signals, reported: false }
  }

  private async write(id: string, input: Parameters<typeof writeReply>[3]): Promise<string | null> {
    const { gateway, actions } = this.deps
    if (!gateway || !actions) return null
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), writerMs)
    })
    try {
      return await Promise.race([writeReply(gateway, actions, id, input).catch(() => null), late])
    } finally {
      clearTimeout(timer)
    }
  }

  async questions(viewer: Viewer): Promise<SecurityQuestion[]> {
    if (!canManageLearning(viewer)) throw new LearningError('forbidden')
    const saved = await this.deps.store.list(
      { personId: viewer.personId, purpose: 'security_questions' },
      shownQuestions,
    )
    return saved.filter((question) => !baitToken(question.text))
  }
}
