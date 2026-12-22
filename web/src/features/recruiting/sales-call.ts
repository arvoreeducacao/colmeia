import { interpolate } from '../../i18n/format.js'
import type { TrialCall, TrialCalls } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.salesCall

export type Turn = { speaker: 'candidate' | 'persona'; atSec: number; text: string }

const turnLine = /^\[(\d+):(\d{2})\]\s+(Candidato|Contato):\s?(.*)$/

export function parseTranscript(transcript: string | null): Turn[] {
  if (!transcript) return []
  const turns: Turn[] = []
  for (const raw of transcript.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const match = turnLine.exec(line)
    if (match) {
      turns.push({
        speaker: match[3] === 'Candidato' ? 'candidate' : 'persona',
        atSec: Number(match[1]) * 60 + Number(match[2]),
        text: match[4] ?? '',
      })
      continue
    }
    const last = turns.at(-1)
    if (last) last.text = last.text ? `${last.text} ${line}` : line
    else turns.push({ speaker: 'persona', atSec: 0, text: line })
  }
  return turns.filter((turn) => turn.text.length > 0)
}

export function activeTurn(turns: readonly Turn[], seconds: number | null): number {
  if (seconds === null) return -1
  let found = -1
  turns.forEach((turn, index) => {
    if (turn.atSec <= seconds) found = index
  })
  return found
}

const wordsIn = (value: string) => value.split(/\s+/).filter(Boolean).length

export function talkShare(review: TrialCalls): number | null {
  const turns = review.steps
    .flatMap((step) => step.calls.filter((call) => call.status === 'done'))
    .flatMap((call) => parseTranscript(call.transcript))
  const total = turns.reduce((sum, turn) => sum + wordsIn(turn.text), 0)
  if (total === 0) return null
  const mine = turns
    .filter((turn) => turn.speaker === 'candidate')
    .reduce((sum, turn) => sum + wordsIn(turn.text), 0)
  return Math.round((mine / total) * 100)
}

export type CallTab = { id: string; label: string; title: string; call: TrialCall; step: number }

export function callTabs(review: TrialCalls): CallTab[] {
  return review.steps.flatMap((step) =>
    step.calls.map((call, index) => {
      const base = interpolate(text.tab, { step: step.step })
      const label =
        step.calls.length > 1 ? `${base} · ${interpolate(text.attempt, { number: index + 1 })}` : base
      return { id: call.id, label, title: step.title, call, step: step.step }
    }),
  )
}

export function defaultCallTab(tabs: readonly CallTab[]): string | undefined {
  const first = tabs.find((tab) => tab.call.status === 'done')
  if (!first) return tabs[0]?.id
  return tabs.filter((tab) => tab.step === first.step && tab.call.status === 'done').at(-1)?.id
}

export function trialCallsPath(
  openingId: string,
  applicationId: string,
  trialId: string,
  base = '/openings',
): string {
  return `${base}/${openingId}/applications/${applicationId}/calls/${trialId}`
}
